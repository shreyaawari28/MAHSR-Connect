import assert from 'node:assert/strict';
import express from 'express';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { pool, query } from '../db/pool';
import { runMigrations } from '../db/migrate';
import { errorHandler } from '../middleware/errorHandler';
import { createAuthRouter } from '../modules/identity-access';

const realApp = createApp();

describe('Phone Number OTP Authentication API', () => {
  const testPhone = '+919876543210';
  let capturedOtp = '';

  const configuredApp = express();
  configuredApp.use(express.json());
  configuredApp.use(
    '/api/auth',
    createAuthRouter({
      isConfigured: () => true,
      getProviderName: () => 'test-gateway',
      sendSms: async (_phone, otp) => {
        capturedOtp = otp;
      },
    })
  );
  configuredApp.use(errorHandler);

  before(async () => {
    await runMigrations();
    await query('DELETE FROM otp_challenges WHERE phone = $1', [testPhone]);
    await query('DELETE FROM users WHERE phone = $1', [testPhone]);
  });

  after(async () => {
    await query('DELETE FROM otp_challenges WHERE phone = $1', [testPhone]);
    await query('DELETE FROM users WHERE phone = $1', [testPhone]);
    await pool.end();
  });

  it('reports unconfigured SMS provider honestly without simulating delivery', async () => {
    const statusRes = await request(realApp).get('/api/auth/otp/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.smsConfigured, false);

    const reqRes = await request(realApp)
      .post('/api/auth/otp/request')
      .send({ phone: testPhone });
    assert.equal(reqRes.status, 503);
    assert.equal(reqRes.body.code, 'SMS_PROVIDER_NOT_CONFIGURED');
  });

  it('rejects invalid Indian mobile numbers', async () => {
    const res = await request(configuredApp)
      .post('/api/auth/otp/request')
      .send({ phone: '+911234567890' });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'INVALID_PHONE_NUMBER');
  });

  it('issues server-side OTP, enforces resend cooldown, rejects wrong OTP, and verifies valid OTP', async () => {
    const reqRes = await request(configuredApp)
      .post('/api/auth/otp/request')
      .send({ phone: testPhone });
    assert.equal(reqRes.status, 200);
    assert.equal(reqRes.body.sent, true);
    assert.match(capturedOtp, /^\d{6}$/);

    // Resend cooldown enforced
    const resendRes = await request(configuredApp)
      .post('/api/auth/otp/request')
      .send({ phone: testPhone });
    assert.equal(resendRes.status, 429);
    assert.equal(resendRes.body.code, 'OTP_RESEND_COOLDOWN');

    // Wrong OTP rejected
    const wrongOtp = capturedOtp === '000000' ? '999999' : '000000';
    const badVerify = await request(configuredApp)
      .post('/api/auth/otp/verify')
      .send({ phone: testPhone, otp: wrongOtp });
    assert.equal(badVerify.status, 401);
    assert.equal(badVerify.body.code, 'OTP_INVALID');
    assert.equal(badVerify.body.remainingAttempts, 4);

    // Correct OTP issues real JWT and persists verified user
    const goodVerify = await request(configuredApp)
      .post('/api/auth/otp/verify')
      .send({ phone: testPhone, otp: capturedOtp, preferredLanguage: 'hi' });
    assert.equal(goodVerify.status, 200);
    assert.ok(goodVerify.body.token);
    assert.equal(goodVerify.body.user.phone, testPhone);
    assert.equal(goodVerify.body.user.phoneVerified, true);
    assert.equal(goodVerify.body.user.preferredLanguage, 'hi');
  });

  it('rejects expired OTP challenges', async () => {
    await query('DELETE FROM otp_challenges WHERE phone = $1', [testPhone]);
    const reqRes = await request(configuredApp)
      .post('/api/auth/otp/request')
      .send({ phone: testPhone });
    assert.equal(reqRes.status, 200);

    await query(
      `UPDATE otp_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE phone = $1`,
      [testPhone]
    );

    const verifyRes = await request(configuredApp)
      .post('/api/auth/otp/verify')
      .send({ phone: testPhone, otp: capturedOtp });
    assert.equal(verifyRes.status, 400);
    assert.equal(verifyRes.body.code, 'OTP_EXPIRED');
  });
});
