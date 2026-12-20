import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { createNotification } from '../modules/communication';
import { outboxDispatcher } from '../realtime/outbox';

const app = createApp();

describe('Checkpoint 3D — Actionable Smart Notifications', () => {
  let opsToken = '';
  let paxAToken = '';
  let paxAId = '';
  let paxBToken = '';
  let paxBId = '';
  let schedule89101Id = 0;
  let bookingAId = '';
  let trainRunId = 0;

  const dayOffset = (Math.floor(Date.now() / 1000) % 1500) + 6000;
  const travelDate = new Date(Date.UTC(2030, 0, 1) + dayOffset * 86400000)
    .toISOString()
    .slice(0, 10);

  before(async () => {
    await runMigrations();
    await seedDatabase();

    const opsLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    opsToken = opsLogin.body.token;

    const paxA = await request(app).post('/api/auth/guest').send({ fullName: 'Notif Pax A' });
    const paxB = await request(app).post('/api/auth/guest').send({ fullName: 'Notif Pax B' });
    paxAToken = paxA.body.token;
    paxAId = paxA.body.user.id;
    paxBToken = paxB.body.token;
    paxBId = paxB.body.user.id;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    schedule89101Id = search.body.trains[0].scheduleId;

    const seatsRes = await request(app)
      .get(`/api/trains/${schedule89101Id}/seats`)
      .query({ date: travelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxAToken}`);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({
        scheduleId: schedule89101Id,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Notif Pax A', age: 27, gender: 'MALE', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    bookingAId = bookRes.body.booking.id;
    trainRunId = Number(bookRes.body.booking.trainRunId);
  });

  after(async () => {
    await outboxDispatcher.stop();
    await pool.end();
  });

  it('deduplicates notifications, prioritizes CRITICAL/HIGH unread alerts, and marks superseded or expired notifications stale', async () => {
    const key = `DEDUPE-TEST-${Date.now()}`;
    const first = await createNotification({
      userId: paxAId,
      bookingId: bookingAId,
      trainRunId,
      eventType: 'PLATFORM_CHANGED',
      priority: 'HIGH',
      title: 'Platform Changed -> PF 2',
      body: 'Proceed to PF 2',
      templateKey: 'notif.platform_changed',
      action: {
        type: 'OPEN_STATION_NAV',
        labelKey: 'action.view_updated_route',
        params: { stationCode: 'MUM', platform: 2 },
      },
      dedupeKey: key,
    });
    assert.equal(first.created, true);

    const dup = await createNotification({
      userId: paxAId,
      bookingId: bookingAId,
      trainRunId,
      eventType: 'PLATFORM_CHANGED',
      priority: 'HIGH',
      title: 'Duplicate ignored',
      body: 'Should not duplicate',
      dedupeKey: key,
    });
    assert.equal(dup.created, false);

    // Issue superseding platform alert -> marks first notification stale
    const second = await createNotification({
      userId: paxAId,
      bookingId: bookingAId,
      trainRunId,
      eventType: 'PLATFORM_CHANGED',
      priority: 'HIGH',
      title: 'Platform Changed -> PF 5',
      body: 'Proceed to PF 5',
      action: {
        type: 'OPEN_STATION_NAV',
        labelKey: 'action.view_updated_route',
        params: { stationCode: 'MUM', platform: 5 },
      },
      supersedeEventTypes: ['PLATFORM_CHANGED'],
      dedupeKey: `${key}-v2`,
    });
    assert.equal(second.created, true);

    // Issue an already-expired low priority reminder -> reported as stale cleanly
    await createNotification({
      userId: paxAId,
      bookingId: bookingAId,
      trainRunId,
      eventType: 'DEPARTURE_REMINDER',
      priority: 'LOW',
      title: 'Past Reminder',
      body: 'Expired reminder',
      expiresAt: new Date(Date.now() - 60000).toISOString(),
      dedupeKey: `EXP-${Date.now()}`,
    });

    // Issue CRITICAL alert -> sorted ahead of HIGH/NORMAL in unread active list
    await createNotification({
      userId: paxAId,
      bookingId: bookingAId,
      trainRunId,
      eventType: 'TRAIN_CANCELLED',
      priority: 'CRITICAL',
      title: 'Service Cancelled',
      body: 'View recovery options',
      action: {
        type: 'OPEN_RECOVERY_OFFER',
        labelKey: 'action.view_recovery',
        params: { bookingId: bookingAId },
      },
      dedupeKey: `CRIT-${Date.now()}`,
    });

    const listRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.pushDeliveryMode, 'IN_APP_SOCKET_AND_REPLAY');

    const notifications = listRes.body.notifications as Array<{
      id: string;
      priority: string;
      isStale: boolean;
      title: string;
      action: { type: string } | null;
    }>;

    assert.equal(notifications[0].priority, 'CRITICAL');
    assert.equal(notifications[0].action?.type, 'OPEN_RECOVERY_OFFER');

    const pf2 = notifications.find((n) => n.title === 'Platform Changed -> PF 2');
    const pf5 = notifications.find((n) => n.title === 'Platform Changed -> PF 5');
    const expired = notifications.find((n) => n.title === 'Past Reminder');
    assert.equal(pf2?.isStale, true);
    assert.equal(pf5?.isStale, false);
    assert.equal(expired?.isStale, true);
  });

  it('respects user notification preferences for non-critical alerts while always delivering CRITICAL alerts', async () => {
    const prefRes = await request(app)
      .patch('/api/auth/preferences')
      .set('Authorization', `Bearer ${paxBToken}`)
      .send({ notificationPrefs: { platformChanges: false } });
    assert.equal(prefRes.status, 200);

    const suppressed = await createNotification({
      userId: paxBId,
      eventType: 'PLATFORM_CHANGED',
      priority: 'HIGH',
      title: 'Muted platform change',
      body: 'Should respect opt-out',
      dedupeKey: `MUTE-${Date.now()}`,
    });
    assert.equal(suppressed.created, false);
    assert.equal(suppressed.skippedByPreference, true);

    const mandatory = await createNotification({
      userId: paxBId,
      eventType: 'BOARDING_CLOSING_SOON',
      priority: 'CRITICAL',
      title: 'Gate Closing Immediately',
      body: 'Critical alert bypasses mute',
      action: {
        type: 'OPEN_STATION_NAV',
        labelKey: 'action.navigate_to_gate',
        params: { stationCode: 'MUM', platform: 1 },
      },
      dedupeKey: `MAND-${Date.now()}`,
    });
    assert.equal(mandatory.created, true);

    // Outbox end-to-end check on platform change triggers actionable smart notification for Pax A
    const assignRes = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        scheduleId: schedule89101Id,
        stationCode: 'MUM',
        newPlatform: 4,
        newGate: 'G-BKC-4',
        runDate: travelDate,
        trainRunId,
      });
    assert.equal(assignRes.status, 200, JSON.stringify(assignRes.body));
    await outboxDispatcher.drainPending();

    const paxAList = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${paxAToken}`);
    const latestPf = paxAList.body.notifications.find(
      (n: { eventType: string; isStale: boolean; metadata: { newPlatform?: number } }) =>
        n.eventType === 'PLATFORM_CHANGED' && !n.isStale && n.metadata?.newPlatform === 4
    );
    assert.ok(latestPf, 'Expected non-stale actionable PLATFORM_CHANGED notification');
    assert.equal(latestPf.action.type, 'OPEN_STATION_NAV');
  });
});
