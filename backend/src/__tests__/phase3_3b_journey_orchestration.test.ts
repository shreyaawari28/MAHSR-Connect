import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool, query } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { calculateBoardingReadiness } from '../modules/journey-orchestration';
import { outboxDispatcher } from '../realtime/outbox';

const app = createApp();

describe('Checkpoint 3B — Intelligent Journey Orchestration Engine', () => {
  let opsToken = '';
  let paxAToken = '';
  let paxBToken = '';
  let schedule89101Id = 0;
  let bookingId = '';
  let trainRunId = 0;
  const runDayOffset = (Math.floor(Date.now() / 1000) % 200) + 400;
  const travelDate = new Date(Date.UTC(2028, 0, 1) + runDayOffset * 86400000)
    .toISOString()
    .slice(0, 10);

  before(async () => {
    await runMigrations();
    await seedDatabase();

    const opsLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    opsToken = opsLogin.body.token;

    const paxA = await request(app).post('/api/auth/guest').send({ fullName: 'Orch Pax A' });
    const paxB = await request(app).post('/api/auth/guest').send({ fullName: 'Orch Pax B' });
    paxAToken = paxA.body.token;
    paxBToken = paxB.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    assert.equal(search.status, 200);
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
        passengers: [{ fullName: 'Orch Pax A', age: 30, gender: 'MALE', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    bookingId = bookRes.body.booking.id;
    trainRunId = bookRes.body.booking.trainRunId;
  });

  after(async () => {
    await outboxDispatcher.stop();
    await pool.end();
  });

  it('computes deterministic boarding readiness categories from remaining time, walk, security, accessibility & safety buffers', () => {
    const base = {
      journeyState: 'BOOKED' as const,
      checkpoint: 'AT_ENTRANCE' as const,
      runPhase: 'BOARDING' as const,
      boardingWindowStatus: 'OPEN' as const,
      estimatedDepartureMin: 400,
      runDate: travelDate,
      clockActiveRunDate: travelDate,
      estimatedWalkMin: 5,
      navigationReachable: true,
      stepFreeOnly: true,
      wheelchairRequired: false,
    };
    // Total buffer needed: walk 5 + sec 3 + acc 2 + safety 3 = 13 min. Close at 398 min.
    const onTrack = calculateBoardingReadiness({ ...base, currentSimMinutesSinceMidnight: 370 });
    assert.equal(onTrack.category, 'ON_TRACK');
    assert.equal(onTrack.netBufferMin, 15);

    const attention = calculateBoardingReadiness({ ...base, currentSimMinutesSinceMidnight: 379 });
    assert.equal(attention.category, 'ATTENTION_REQUIRED');
    assert.equal(attention.netBufferMin, 6);

    const atRisk = calculateBoardingReadiness({ ...base, currentSimMinutesSinceMidnight: 383 });
    assert.equal(atRisk.category, 'AT_RISK');
    assert.equal(atRisk.netBufferMin, 2);

    const critical = calculateBoardingReadiness({ ...base, currentSimMinutesSinceMidnight: 390 });
    assert.equal(critical.category, 'CRITICAL');
    assert.equal(critical.netBufferMin, -5);
  });

  it('evaluates checkpoint-driven recommendations without inventing unverified location and prevents duplicates', async () => {
    const initRes = await request(app)
      .get(`/api/bookings/${bookingId}/orchestration`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(initRes.status, 200);
    assert.equal(initRes.body.orchestration.currentCheckpoint, 'NONE');
    assert.equal(initRes.body.orchestration.primaryRecommendation.actionId, 'PREPARE_FOR_STATION');

    // Second evaluation with unchanged state does NOT create duplicate active recommendation rows
    await request(app)
      .get(`/api/bookings/${bookingId}/orchestration`)
      .set('Authorization', `Bearer ${paxAToken}`);
    const countSame = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM journey_recommendations WHERE booking_id = $1 AND status = 'ACTIVE'`,
      [bookingId]
    );
    assert.equal(Number(countSame.rows[0].c), 1);

    // Acknowledge current recommendation -> stays acknowledged across re-reads
    const recId = initRes.body.orchestration.primaryRecommendation.id;
    const ackRes = await request(app)
      .post(`/api/orchestration/recommendations/${recId}/acknowledge`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({});
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.body.recommendation.status, 'ACKNOWLEDGED');

    // Advance checkpoint to AT_ENTRANCE -> generates PROCEED_TO_SECURITY & promotes BOOKED -> AT_STATION
    const c1 = await request(app)
      .post(`/api/bookings/${bookingId}/checkpoint`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ checkpoint: 'AT_ENTRANCE' });
    assert.equal(c1.status, 200);
    assert.equal(c1.body.orchestration.journeyState, 'AT_STATION');
    assert.equal(c1.body.orchestration.primaryRecommendation.actionId, 'PROCEED_TO_SECURITY');

    // Advance PASSED_SECURITY -> COMPLETE_TICKET_VERIFICATION, invalidating AT_ENTRANCE recommendation
    const c2 = await request(app)
      .post(`/api/bookings/${bookingId}/checkpoint`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ checkpoint: 'PASSED_SECURITY' });
    assert.equal(c2.status, 200);
    assert.equal(c2.body.orchestration.primaryRecommendation.actionId, 'COMPLETE_TICKET_VERIFICATION');

    const invalidatedPrev = await query<{ status: string }>(
      `SELECT status FROM journey_recommendations WHERE booking_id = $1 AND action_id = 'PROCEED_TO_SECURITY'`,
      [bookingId]
    );
    assert.equal(invalidatedPrev.rows[0].status, 'INVALIDATED');

    // Advance ON_PLATFORM -> PROCEED_TO_COACH
    const c3 = await request(app)
      .post(`/api/bookings/${bookingId}/checkpoint`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ checkpoint: 'ON_PLATFORM' });
    assert.equal(c3.status, 200);
    assert.equal(c3.body.orchestration.primaryRecommendation.actionId, 'PROCEED_TO_COACH');
  });

  it('re-evaluates automatically on platform change, prioritizes updated route/recovery, and enforces ownership', async () => {
    // Unauthorized user blocked on all 3 orchestration endpoints
    const unauthRead = await request(app)
      .get(`/api/bookings/${bookingId}/orchestration`)
      .set('Authorization', `Bearer ${paxBToken}`);
    assert.equal(unauthRead.status, 403);

    const unauthCheckpoint = await request(app)
      .post(`/api/bookings/${bookingId}/checkpoint`)
      .set('Authorization', `Bearer ${paxBToken}`)
      .send({ checkpoint: 'TICKET_VERIFIED' });
    assert.equal(unauthCheckpoint.status, 403);

    // Move checkpoint back to TICKET_VERIFIED so concourse reroute applies cleanly
    await request(app)
      .post(`/api/bookings/${bookingId}/checkpoint`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ checkpoint: 'TICKET_VERIFIED' });

    // Operations reassigns Platform -> domain outbox event triggers orchestration reevaluation
    const assignRes = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        scheduleId: schedule89101Id,
        stationCode: 'MUM',
        newPlatform: 3,
        newGate: 'G-BKC-3',
        runDate: travelDate,
      });
    assert.equal(assignRes.status, 200);
    await outboxDispatcher.drainPending();

    const afterPlatformChange = await request(app)
      .get(`/api/bookings/${bookingId}/orchestration`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(afterPlatformChange.status, 200);
    assert.equal(afterPlatformChange.body.orchestration.assignedPlatform, 3);
    assert.equal(afterPlatformChange.body.orchestration.primaryRecommendation.actionId, 'FOLLOW_UPDATED_ROUTE');

    // Inject severe delay (+35 min) -> prioritizes REVIEW_RECOVERY_OPTIONS (score 100) over FOLLOW_UPDATED_ROUTE (score 91)
    const delayRes = await request(app)
      .post(`/api/simulator/${schedule89101Id}/delay`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        delayMinutes: 35,
        runDate: travelDate,
        ...(trainRunId ? { trainRunId: Number(trainRunId) } : {}),
      });
    assert.equal(delayRes.status, 200, JSON.stringify(delayRes.body));
    await outboxDispatcher.drainPending();

    const afterDelay = await request(app)
      .get(`/api/bookings/${bookingId}/orchestration`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(afterDelay.status, 200);
    assert.equal(afterDelay.body.orchestration.primaryRecommendation.actionId, 'REVIEW_RECOVERY_OPTIONS');
    assert.equal(afterDelay.body.orchestration.primaryRecommendation.priority, 'CRITICAL');
  });

  it('automatically reevaluates readiness when simulated clock advances, ignores stale offline replays, and excludes ONBOARD/COMPLETED from recovery', async () => {
    const paxClock = await request(app).post('/api/auth/guest').send({ fullName: 'Clock Auto Reeval Pax' });
    assert.equal(paxClock.status, 201);
    const paxToken = paxClock.body.token;

    // Reset LIVE clock to travelDate 05:25 IST (325 min) cleanly
    const liveClockBefore = await request(app).get('/api/simulator/clock?environment=LIVE');
    const origClockDate = liveClockBefore.body.clock.activeRunDate;
    const origClockMin = liveClockBefore.body.clock.simMinutesSinceMidnight;

    try {
      const resetRes = await request(app)
        .post('/api/simulator/clock/reset')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', activeRunDate: travelDate, simMinutesSinceMidnight: 325 });
      assert.equal(resetRes.status, 200);

      // Search & book Train 89101 (departs MUM at 06:00 = 360 min)
      const seatsRes = await request(app)
        .get(`/api/trains/${schedule89101Id}/seats`)
        .query({ date: travelDate, from: 'MUM', to: 'SBR' })
        .set('Authorization', `Bearer ${paxToken}`);
      const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
      const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

      const bookRes = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${paxToken}`)
        .send({
          scheduleId: schedule89101Id,
          originCode: 'MUM',
          destinationCode: 'SBR',
          travelDate,
          coachClass: 'STANDARD',
          passengers: [{ fullName: 'Clock Auto Reeval Pax', age: 27, gender: 'MALE', seatId: freeSeat.id }],
        });
      assert.equal(bookRes.status, 201);
      const clockBookingId = bookRes.body.booking.id;

      // Advance checkpoint to PASSED_SECURITY
      const ckptRes = await request(app)
        .post(`/api/bookings/${clockBookingId}/checkpoint`)
        .set('Authorization', `Bearer ${paxToken}`)
        .send({ checkpoint: 'PASSED_SECURITY' });
      assert.equal(ckptRes.status, 200);

      const initialOrch = await request(app)
        .get(`/api/bookings/${clockBookingId}/orchestration`)
        .set('Authorization', `Bearer ${paxToken}`);
      assert.equal(initialOrch.status, 200);
      assert.equal(initialOrch.body.orchestration.readiness.category, 'ON_TRACK');

      // Advance simulation clock automatically to ~2 min before boarding closes without passenger touching checkpoint
      const minsLeftBeforeAdvance = Number(
        initialOrch.body.orchestration.readiness.timeRemainingToBoardingCloseMin ?? 80
      );
      const jumpMin = Math.min(180, Math.max(5, Math.round(minsLeftBeforeAdvance - 2)));
      const advRes = await request(app)
        .post('/api/simulator/clock/advance')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', deltaSimMinutes: jumpMin });
      assert.equal(advRes.status, 200);
      await outboxDispatcher.drainPending();

      const storedRec = await query<{ readiness_category: string; readiness_buffer_min: string }>(
        `SELECT readiness_category, readiness_buffer_min::text
         FROM journey_recommendations
         WHERE booking_id = $1 AND status = 'ACTIVE'
         ORDER BY priority_score DESC LIMIT 1`,
        [clockBookingId]
      );
      assert.ok(storedRec.rowCount && storedRec.rowCount > 0);
      assert.notEqual(
        storedRec.rows[0].readiness_category,
        'ON_TRACK',
        'Expected automatic time progression to reevaluate pre-boarding readiness out of ON_TRACK'
      );

      // Check #7: Stale clientUpdatedAt & lower-rank checkpoint regression ignored cleanly
      const staleTs = new Date(Date.now() - 3600_000).toISOString();
      const staleCheckpoint = await request(app)
        .post(`/api/bookings/${clockBookingId}/checkpoint`)
        .set('Authorization', `Bearer ${paxToken}`)
        .send({ checkpoint: 'AT_ENTRANCE', clientUpdatedAt: staleTs });
      assert.equal(staleCheckpoint.status, 200);
      assert.equal(staleCheckpoint.body.orchestration.currentCheckpoint, 'PASSED_SECURITY');

      // Check #7: Stale preference overwrite cannot overwrite newer authoritative server preference
      const freshPref = await request(app)
        .patch('/api/auth/preferences')
        .set('Authorization', `Bearer ${paxToken}`)
        .send({ preferredLanguage: 'hi', accessibilityPrefs: { stepFreeRouteOnly: true } });
      assert.equal(freshPref.status, 200);
      assert.equal(freshPref.body.user.preferredLanguage, 'hi');

      const stalePref = await request(app)
        .patch('/api/auth/preferences')
        .set('Authorization', `Bearer ${paxToken}`)
        .send({
          preferredLanguage: 'gu',
          accessibilityPrefs: { stepFreeRouteOnly: false },
          clientUpdatedAt: staleTs,
        });
      assert.equal(stalePref.status, 200);
      assert.equal(stalePref.body.user.preferredLanguage, 'hi');
      assert.equal(stalePref.body.user.accessibilityPrefs.stepFreeRouteOnly, true);

      // Check #3: Once ONBOARD or COMPLETED, delay/time rules never recommend recovery
      await query(`UPDATE bookings SET journey_state = 'ONBOARD' WHERE id = $1`, [clockBookingId]);
      const onboardOrch = await request(app)
        .get(`/api/bookings/${clockBookingId}/orchestration`)
        .set('Authorization', `Bearer ${paxToken}`);
      assert.equal(onboardOrch.status, 200);
      assert.equal(onboardOrch.body.orchestration.readiness.category, 'ON_TRACK');
      assert.equal(
        onboardOrch.body.orchestration.activeRecommendations.some(
          (r: { actionId: string }) => r.actionId === 'REVIEW_RECOVERY_OPTIONS'
        ),
        false
      );

      await query(`UPDATE bookings SET journey_state = 'COMPLETED' WHERE id = $1`, [clockBookingId]);
      const completedOrch = await request(app)
        .get(`/api/bookings/${clockBookingId}/orchestration`)
        .set('Authorization', `Bearer ${paxToken}`);
      assert.equal(completedOrch.status, 200);
      assert.equal(completedOrch.body.orchestration.readiness.category, 'ON_TRACK');
      assert.equal(completedOrch.body.orchestration.primaryRecommendation?.actionId ?? null, null);
    } finally {
      await request(app)
        .post('/api/simulator/clock/reset')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', activeRunDate: origClockDate, simMinutesSinceMidnight: origClockMin });
    }
  });
});
