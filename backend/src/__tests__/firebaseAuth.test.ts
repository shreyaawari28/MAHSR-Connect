import assert from 'node:assert/strict';
import express from 'express';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { pool, query } from '../db/pool';
import { runMigrations } from '../db/migrate';
import { errorHandler } from '../middleware/errorHandler';
import { createAuthRouter, FirebaseVerificationError } from '../modules/identity-access';

const realApp = createApp();

describe('Firebase Phone Authentication API', () => {
  const testPhone = '+916505559876';
  const fakeValidToken = 'eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJmaXJlYmFzZS11aWQifQ.sig';

  const stubApp = express();
  stubApp.use(express.json());
  stubApp.use(
    '/api/auth',
    createAuthRouter({
      isConfigured: () => false,
      getProviderName: () => 'none',
      sendSms: async () => undefined,
      getFirebaseStatus: () => ({
        enabled: true,
        projectId: 'mahsr-connect-eb0b5',
        revocationCheckEnabled: false,
      }),
      verifyFirebaseIdToken: async (idToken: string) => {
        if (idToken === fakeValidToken) {
          return {
            uid: 'firebase-test-uid-001',
            phoneNumber: testPhone,
            signInProvider: 'phone',
          };
        }
        if (idToken.startsWith('expired.')) {
          throw new FirebaseVerificationError(
            'Firebase authentication session expired.',
            401,
            'FIREBASE_TOKEN_EXPIRED'
          );
        }
        if (idToken.startsWith('nonphone.')) {
          throw new FirebaseVerificationError(
            'Firebase token must originate from Phone Authentication.',
            401,
            'FIREBASE_PHONE_PROVIDER_REQUIRED'
          );
        }
        throw new FirebaseVerificationError(
          'Invalid Firebase token.',
          401,
          'FIREBASE_TOKEN_INVALID'
        );
      },
    })
  );
  stubApp.use(errorHandler);

  before(async () => {
    await runMigrations();
    await query('DELETE FROM users WHERE phone = $1', [testPhone]);
  });

  after(async () => {
    await query('DELETE FROM users WHERE phone = $1', [testPhone]);
    await pool.end();
  });

  it('exposes Firebase Auth status with configured project ID', async () => {
    const res = await request(realApp).get('/api/auth/firebase/status');
    assert.equal(res.status, 200);
    assert.equal(res.body.enabled, true);
    assert.equal(res.body.projectId, 'mahsr-connect-eb0b5');
  });

  it('rejects unverified/forged Firebase ID tokens using real firebase-admin verifier', async () => {
    const res = await request(realApp)
      .post('/api/auth/firebase-phone')
      .send({ idToken: fakeValidToken });
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'FIREBASE_TOKEN_INVALID');
  });

  it('rejects missing or malformed request payloads with 400', async () => {
    const res = await request(realApp)
      .post('/api/auth/firebase-phone')
      .send({ idToken: 'short' });
    assert.equal(res.status, 400);
  });

  it('propagates expired and non-phone Firebase token errors cleanly', async () => {
    const expiredRes = await request(stubApp)
      .post('/api/auth/firebase-phone')
      .send({ idToken: 'expired.header.payload.signature' });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.code, 'FIREBASE_TOKEN_EXPIRED');

    const nonPhoneRes = await request(stubApp)
      .post('/api/auth/firebase-phone')
      .send({ idToken: 'nonphone.header.payload.signature' });
    assert.equal(nonPhoneRes.status, 401);
    assert.equal(nonPhoneRes.body.code, 'FIREBASE_PHONE_PROVIDER_REQUIRED');
  });

  it('creates passenger account on verified Firebase token, issues usable MAHSR JWT, and reuses existing account', async () => {
    const firstRes = await request(stubApp)
      .post('/api/auth/firebase-phone')
      .send({
        idToken: fakeValidToken,
        fullName: 'Aarav Patel',
        preferredLanguage: 'gu',
      });

    assert.equal(firstRes.status, 200);
    assert.equal(firstRes.body.authProvider, 'firebase');
    assert.ok(firstRes.body.token);
    assert.equal(firstRes.body.user.phone, testPhone);
    assert.equal(firstRes.body.user.phoneVerified, true);
    assert.equal(firstRes.body.user.isGuest, false);
    assert.equal(firstRes.body.user.preferredLanguage, 'gu');
    assert.equal(firstRes.body.user.fullName, 'Aarav Patel');

    // Verify issued MAHSR JWT works on protected /api/auth/me endpoint
    const meRes = await request(realApp)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${firstRes.body.token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.id, firstRes.body.user.id);
    assert.equal(meRes.body.user.phone, testPhone);

    // Second login returns the same passenger user ID without duplicating accounts
    const secondRes = await request(stubApp)
      .post('/api/auth/firebase-phone')
      .send({ idToken: fakeValidToken });
    assert.equal(secondRes.status, 200);
    assert.equal(secondRes.body.user.id, firstRes.body.user.id);
  });
});
