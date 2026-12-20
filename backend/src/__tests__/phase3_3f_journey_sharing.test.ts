import crypto from 'crypto';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool, query } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { resetShareRateLimiterForTests } from '../modules/journey-sharing';
import { outboxDispatcher } from '../realtime/outbox';

const app = createApp();

describe('Checkpoint 3F — Secure Journey Sharing', () => {
  let paxAToken = '';
  let paxBToken = '';
  let bookingId = '';

  const dayOffset = (Math.floor(Date.now() / 1000) % 200) + 1150;
  const travelDate = new Date(Date.UTC(2028, 0, 1) + dayOffset * 86400000)
    .toISOString()
    .slice(0, 10);

  before(async () => {
    await runMigrations();
    await seedDatabase();
    resetShareRateLimiterForTests();

    const paxA = await request(app).post('/api/auth/guest').send({ fullName: 'Share Secret Name' });
    const paxB = await request(app).post('/api/auth/guest').send({ fullName: 'Unauthorized Intruder' });
    paxAToken = paxA.body.token;
    paxBToken = paxB.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    const scheduleId = search.body.trains[0].scheduleId;

    const seatsRes = await request(app)
      .get(`/api/trains/${scheduleId}/seats`)
      .query({ date: travelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxAToken}`);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({
        scheduleId,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate,
        coachClass: 'STANDARD',
        passengers: [
          {
            fullName: 'Share Secret Name',
            age: 29,
            gender: 'FEMALE',
            idType: 'AADHAAR',
            idLast4: '8765',
            seatId: freeSeat.id,
          },
        ],
      });
    assert.equal(bookRes.status, 201);
    bookingId = bookRes.body.booking.id;
  });

  after(async () => {
    resetShareRateLimiterForTests();
    await outboxDispatcher.stop();
    await pool.end();
  });

  it('stores only SHA-256 token hashes at rest, enforces strict PII exclusion publicly, and blocks unauthorized access', async () => {
    // Cross-user creation forbidden
    const crossCreate = await request(app)
      .post(`/api/bookings/${bookingId}/share-links`)
      .set('Authorization', `Bearer ${paxBToken}`)
      .send({ expiresInHours: 4, label: 'Family' });
    assert.equal(crossCreate.status, 403);

    const createRes = await request(app)
      .post(`/api/bookings/${bookingId}/share-links`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ expiresInHours: 4, label: 'Family Pickup' });
    assert.equal(createRes.status, 201);
    const { shareLink, shareToken, shareUrl, isLocalDevUrl, urlGuidance } = createRes.body;
    assert.ok(shareToken.length >= 32);
    assert.ok(shareUrl.endsWith(`/track/${shareToken}`));
    assert.equal(shareUrl.startsWith('*'), false, 'Share URL must never begin with CORS wildcard *');
    assert.match(shareUrl, /^https?:\/\//);
    assert.equal(isLocalDevUrl, true);
    assert.match(String(urlGuidance), /PUBLIC_WEB_URL|adb reverse/i);

    // Raw token MUST NOT appear in PostgreSQL; only SHA-256 digest stored
    const expectedHash = crypto.createHash('sha256').update(shareToken).digest('hex');
    const dbRow = await query<{ token_hash: string }>(
      `SELECT token_hash FROM journey_share_links WHERE id = $1`,
      [shareLink.id]
    );
    assert.equal(dbRow.rows[0].token_hash, expectedHash);
    assert.notEqual(dbRow.rows[0].token_hash, shareToken);

    // Public read-only tracking returns progress + simulated disclaimer and ZERO PII/ticket secrets
    const publicRes = await request(app).get(`/api/share/${shareToken}`);
    assert.equal(publicRes.status, 200);
    const sj = publicRes.body.sharedJourney;
    assert.equal(sj.originCode, 'MUM');
    assert.equal(sj.destinationCode, 'SBR');
    assert.equal(sj.isSimulated, true);
    assert.equal(sj.telemetrySource, 'VIRTUAL_ENGINE');

    const serialized = JSON.stringify(publicRes.body);
    assert.equal(serialized.includes('Share Secret Name'), false);
    assert.equal(serialized.includes('8765'), false);
    assert.equal(serialized.includes('MAHSR1.'), false);
    assert.equal('bookingRef' in sj, false);
    assert.equal('qrPayload' in sj, false);
    assert.equal('currentCheckpoint' in sj, false);

    // Cross-user list & revoke forbidden
    const crossList = await request(app)
      .get(`/api/bookings/${bookingId}/share-links`)
      .set('Authorization', `Bearer ${paxBToken}`);
    assert.equal(crossList.status, 403);

    const crossRevoke = await request(app)
      .delete(`/api/share-links/${shareLink.id}`)
      .set('Authorization', `Bearer ${paxBToken}`);
    assert.equal(crossRevoke.status, 403);

    // Owner revocation immediately blocks public access (410)
    const revokeRes = await request(app)
      .delete(`/api/share-links/${shareLink.id}`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.shareLink.isActive, false);

    const afterRevoke = await request(app).get(`/api/share/${shareToken}`);
    assert.equal(afterRevoke.status, 410);
    assert.equal(afterRevoke.body.code, 'SHARE_LINK_REVOKED');
  });

  it('rejects expired sharing links cleanly and rate-limits excessive public tracking requests', async () => {
    const createRes = await request(app)
      .post(`/api/bookings/${bookingId}/share-links`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ expiresInHours: 1, label: 'Expiring Link' });
    assert.equal(createRes.status, 201);
    const { shareLink, shareToken } = createRes.body;

    // Expire link in PostgreSQL
    await query(
      `UPDATE journey_share_links SET expires_at = NOW() - INTERVAL '5 minutes' WHERE id = $1`,
      [shareLink.id]
    );

    const expiredRes = await request(app).get(`/api/share/${shareToken}`);
    assert.equal(expiredRes.status, 410);
    assert.equal(expiredRes.body.code, 'SHARE_LINK_EXPIRED');

    // Verify rate limiter enforces 429 after 60 hits/min
    resetShareRateLimiterForTests();
    let got429 = false;
    for (let i = 0; i < 65; i += 1) {
      const r = await request(app).get(`/api/share/${shareToken}`);
      if (r.status === 429) {
        assert.equal(r.body.code, 'RATE_LIMIT_EXCEEDED');
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected rate limiter to return HTTP 429');
  });
});
