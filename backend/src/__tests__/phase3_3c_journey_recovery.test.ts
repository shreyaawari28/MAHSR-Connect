import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool, query } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { scoreCandidateRecoveryRun } from '../modules/journey-recovery';
import { outboxDispatcher } from '../realtime/outbox';

const app = createApp();

describe('Checkpoint 3C — Intelligent Journey Recovery', () => {
  let opsToken = '';
  let paxAToken = '';
  let paxBToken = '';
  let schedule89101Id = 0;
  let bookingId = '';
  let trainRunId = 0;
  let origSeatId = 0;

  const dayOffset = (Math.floor(Date.now() / 1000) % 200) + 650;
  const travelDate = new Date(Date.UTC(2028, 0, 1) + dayOffset * 86400000)
    .toISOString()
    .slice(0, 10);

  before(async () => {
    await runMigrations();
    await seedDatabase();

    const opsLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    opsToken = opsLogin.body.token;

    const paxA = await request(app).post('/api/auth/guest').send({ fullName: 'Recovery Pax A' });
    const paxB = await request(app).post('/api/auth/guest').send({ fullName: 'Recovery Pax B' });
    paxAToken = paxA.body.token;
    paxBToken = paxB.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    assert.equal(search.status, 200);
    const firstTrain = search.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89101');
    schedule89101Id = firstTrain.scheduleId;

    const seatsRes = await request(app)
      .get(`/api/trains/${schedule89101Id}/seats`)
      .query({ date: travelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxAToken}`);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');
    origSeatId = freeSeat.id;

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({
        scheduleId: schedule89101Id,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Recovery Pax A', age: 34, gender: 'FEMALE', seatId: origSeatId }],
      });
    assert.equal(bookRes.status, 201);
    bookingId = bookRes.body.booking.id;
    trainRunId = Number(bookRes.body.booking.trainRunId);
  });

  after(async () => {
    await outboxDispatcher.stop();
    await pool.end();
  });

  it('ranks candidate alternatives accurately by seat availability, departure proximity, arrival impact & accessibility', () => {
    const base = {
      trainRunId: 2,
      scheduleId: 2,
      trainNumber: '89103',
      originalDepartureMin: 375,
      originalArrivalMin: 502,
      delayMinutes: 0,
      requiredSeats: 1,
      preferredClass: 'STANDARD' as const,
      stepFreeRouteAvailable: true,
      accessibilityRequired: true,
    };

    const closeWithSeats = scoreCandidateRecoveryRun({
      ...base,
      departureMin: 405,
      arrivalMin: 530,
      availableByClass: { STANDARD: 12, EXECUTIVE: 4, BUSINESS: 2 },
    });
    const laterWithSeats = scoreCandidateRecoveryRun({
      ...base,
      departureMin: 645,
      arrivalMin: 770,
      availableByClass: { STANDARD: 12, EXECUTIVE: 4, BUSINESS: 2 },
    });
    const soldOutNeedsAssist = scoreCandidateRecoveryRun({
      ...base,
      departureMin: 405,
      arrivalMin: 530,
      availableByClass: { STANDARD: 0, EXECUTIVE: 0, BUSINESS: 0 },
    });

    assert.equal(closeWithSeats.isSelfServiceConfirmable, true);
    assert.equal(closeWithSeats.requiresOperatorAssistance, false);
    assert.ok(closeWithSeats.rankScore > laterWithSeats.rankScore);
    assert.equal(soldOutNeedsAssist.isSelfServiceConfirmable, false);
    assert.equal(soldOutNeedsAssist.requiresOperatorAssistance, true);
    assert.ok(closeWithSeats.rankScore > soldOutNeedsAssist.rankScore);
  });

  it('detects run cancellation without auto-cancelling the booking and performs atomic recovery swap on passenger confirmation', async () => {
    // Search northbound corridor on travelDate so downstream runs (89103/89105/89107) exist on travelDate
    await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });

    // Cancel 89101 run
    const cancelRunRes = await request(app)
      .post(`/api/simulator/${schedule89101Id}/cancel`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ reason: 'Overhead power maintenance', runDate: travelDate, trainRunId });
    assert.equal(cancelRunRes.status, 200);
    assert.equal(cancelRunRes.body.simulation.phase, 'CANCELLED');
    await outboxDispatcher.drainPending();

    // Critical requirement: Existing confirmed booking MUST NOT be automatically cancelled or modified!
    const preConfirmBooking = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(preConfirmBooking.status, 200);
    assert.equal(preConfirmBooking.body.booking.journeyState, 'BOOKED');

    // Cross-user authorization check
    const unauthOffers = await request(app)
      .get(`/api/bookings/${bookingId}/recovery`)
      .set('Authorization', `Bearer ${paxBToken}`);
    assert.equal(unauthOffers.status, 403);

    // Passenger fetches ranked recovery options
    const recRes = await request(app)
      .get(`/api/bookings/${bookingId}/recovery`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(recRes.status, 200);
    assert.ok(recRes.body.disruptionsDetected.includes('TRAIN_CANCELLED'));
    const altOffer = recRes.body.offers.find(
      (o: { optionType: string; isSelfServiceConfirmable: boolean }) =>
        o.optionType === 'ALTERNATIVE_TRAIN' && o.isSelfServiceConfirmable
    );
    assert.ok(altOffer, 'Expected at least one self-service confirmable alternate train offer');

    // Passenger explicitly confirms swap -> old booking cancelled, original segment released, new booking + QR created atomically
    const acceptRes = await request(app)
      .post(`/api/recovery/offers/${altOffer.id}/accept`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({});
    assert.equal(acceptRes.status, 200, JSON.stringify(acceptRes.body));
    assert.equal(acceptRes.body.offer.status, 'ACCEPTED');
    assert.ok(acceptRes.body.replacementBooking.id);
    assert.notEqual(acceptRes.body.replacementBooking.id, bookingId);
    assert.equal(acceptRes.body.replacementBooking.journeyState, 'BOOKED');

    // Verify original booking cancelled & its seat segments released cleanly
    const oldBookingAfter = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(oldBookingAfter.body.booking.journeyState, 'CANCELLED');

    const releasedSegs = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM booking_seat_segments WHERE booking_id = $1`,
      [bookingId]
    );
    assert.equal(Number(releasedSegs.rows[0].c), 0);

    // Re-accepting already ACCEPTED offer returns 409
    const replayAccept = await request(app)
      .post(`/api/recovery/offers/${altOffer.id}/accept`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({});
    assert.equal(replayAccept.status, 409);

    // Check #6: Verify fareDeltaInr exactness, old QR invalidation, and replacement QR validity
    assert.equal(
      acceptRes.body.offer.fareDeltaInr,
      acceptRes.body.replacementBooking.totalFareInr - preConfirmBooking.body.booking.totalFareInr
    );
    const oldTicketRes = await request(app)
      .post('/api/tickets/validate')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload: preConfirmBooking.body.booking.ticket.qrPayload, markBoarded: false });
    assert.equal(oldTicketRes.status, 409);
    assert.equal(oldTicketRes.body.code, 'CANCELLED_BOOKING');

    const newTicketRes = await request(app)
      .post('/api/tickets/validate')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload: acceptRes.body.replacementBooking.ticket.qrPayload, markBoarded: false });
    assert.equal(newTicketRes.status, 200);
    assert.equal(newTicketRes.body.valid, true);
  });

  it('preserves original booking if alternative seats vanish, serializes concurrent swaps, skips ONBOARD/COMPLETED recovery, and keeps assistance idempotent', async () => {
    const paxD = await request(app).post('/api/auth/guest').send({ fullName: 'Concurrent Swap Pax' });
    const paxDToken = paxD.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    const train89103 = search.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89103');
    assert.ok(train89103);

    const seatsRes = await request(app)
      .get(`/api/trains/${train89103.scheduleId}/seats`)
      .query({ date: travelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxDToken}`);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxDToken}`)
      .send({
        scheduleId: train89103.scheduleId,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Concurrent Swap Pax', age: 31, gender: 'MALE', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    const b3Id = bookRes.body.booking.id;
    const b3RunId = Number(bookRes.body.booking.trainRunId);
    const b3OrigQr = bookRes.body.booking.ticket.qrPayload;

    // Cancel 89103 so alternative offers are generated for b3Id
    await request(app)
      .post(`/api/simulator/${train89103.scheduleId}/cancel`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ reason: 'Concurrent swap check', runDate: travelDate, trainRunId: b3RunId });
    await outboxDispatcher.drainPending();

    const recRes = await request(app)
      .get(`/api/bookings/${b3Id}/recovery`)
      .set('Authorization', `Bearer ${paxDToken}`);
    assert.equal(recRes.status, 200);
    const offers = recRes.body.offers.filter(
      (o: { isSelfServiceConfirmable: boolean }) => o.isSelfServiceConfirmable
    );
    assert.ok(offers.length >= 1, 'Expected at least 1 confirmable offer');

    // Check #5: If all seats in target class on offer[0]'s candidate run are blocked right before confirmation, fail cleanly and preserve original booking!
    const offer0 = offers[0];
    if (offers.length >= 2) {
      const targetRunId = offer0.candidateTrainRunId;
      const targetClass = offer0.recommendedClass;
      const candidateSeats = await query<{ id: number }>(
        `SELECT s.id FROM seats s
         JOIN coaches c ON c.id = s.coach_id
         WHERE c.train_id = (SELECT train_id FROM train_runs WHERE id = $1)
           AND c.coach_class = $2`,
        [targetRunId, targetClass]
      );
      const seatIds = candidateSeats.rows.map((r) => r.id);
      if (seatIds.length > 0) {
        // Temporarily reserve segments in DB to simulate last-millisecond sellout, then clean them up right after
        await query(
          `INSERT INTO booking_seat_segments (train_run_id, seat_id, segment_index, booking_id)
           SELECT $1, s_id, seg_idx, $2
           FROM UNNEST($3::int[]) AS s_id
           CROSS JOIN generate_series(1, 11) AS seg_idx
           ON CONFLICT DO NOTHING`,
          [targetRunId, b3Id, seatIds]
        );
        try {
          const soldOutRes = await request(app)
            .post(`/api/recovery/offers/${offer0.id}/accept`)
            .set('Authorization', `Bearer ${paxDToken}`)
            .send({});
          assert.equal(soldOutRes.status, 409);

          // Verify original booking AND QR stayed completely intact!
          const preserved = await request(app)
            .get(`/api/bookings/${b3Id}`)
            .set('Authorization', `Bearer ${paxDToken}`);
          assert.equal(preserved.body.booking.journeyState, 'BOOKED');
          const origQrValid = await request(app)
            .post('/api/tickets/validate')
            .set('Authorization', `Bearer ${opsToken}`)
            .send({ qrPayload: b3OrigQr, markBoarded: false });
          assert.equal(origQrValid.status, 200);
          assert.equal(origQrValid.body.valid, true);
        } finally {
          await query(
            `DELETE FROM booking_seat_segments WHERE booking_id = $1 AND train_run_id = $2`,
            [b3Id, targetRunId]
          );
        }
      }
    }

    // Check #6: Concurrent Promise.all on the exact same recovery offer -> strictly 1 succeeds (200), others fail cleanly (409)
    const [r1, r2, r3] = await Promise.all([
      request(app).post(`/api/recovery/offers/${offer0.id}/accept`).set('Authorization', `Bearer ${paxDToken}`).send({}),
      request(app).post(`/api/recovery/offers/${offer0.id}/accept`).set('Authorization', `Bearer ${paxDToken}`).send({}),
      request(app).post(`/api/recovery/offers/${offer0.id}/accept`).set('Authorization', `Bearer ${paxDToken}`).send({}),
    ]);
    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.deepEqual(statuses, [200, 409, 409]);

    const winner = [r1, r2, r3].find((r) => r.status === 200)!;
    const replacementId = winner.body.replacementBooking.id;

    // Check #7: Booking assistance is idempotent & blocked once COMPLETED
    const idemKey = 'idem-assist-phase3-001';
    const a1 = await request(app)
      .post(`/api/bookings/${replacementId}/assistance`)
      .set('Authorization', `Bearer ${paxDToken}`)
      .send({ note: 'Wheelchair escort at BKC', idempotencyKey: idemKey });
    assert.equal(a1.status, 200);
    assert.equal(a1.body.booking.assistanceRequested, true);

    const a2 = await request(app)
      .post(`/api/bookings/${replacementId}/assistance`)
      .set('Authorization', `Bearer ${paxDToken}`)
      .send({ note: 'Wheelchair escort at BKC', idempotencyKey: idemKey });
    assert.equal(a2.status, 200);
    assert.equal(a2.body.booking.assistanceNote, 'Wheelchair escort at BKC');

    // Check #3: ONBOARD and COMPLETED bookings never receive active recovery disruptions/offers
    await query(`UPDATE bookings SET journey_state = 'ONBOARD' WHERE id = $1`, [replacementId]);
    const onboardRec = await request(app)
      .get(`/api/bookings/${replacementId}/recovery`)
      .set('Authorization', `Bearer ${paxDToken}`);
    assert.equal(onboardRec.status, 200);
    assert.deepEqual(onboardRec.body.disruptionsDetected, []);
    assert.deepEqual(onboardRec.body.offers, []);

    await query(`UPDATE bookings SET journey_state = 'COMPLETED' WHERE id = $1`, [replacementId]);
    const completedRec = await request(app)
      .get(`/api/bookings/${replacementId}/recovery`)
      .set('Authorization', `Bearer ${paxDToken}`);
    assert.equal(completedRec.status, 200);
    assert.deepEqual(completedRec.body.disruptionsDetected, []);
    assert.deepEqual(completedRec.body.offers, []);

    const completedAssistFail = await request(app)
      .post(`/api/bookings/${replacementId}/assistance`)
      .set('Authorization', `Bearer ${paxDToken}`)
      .send({ note: 'Too late', idempotencyKey: 'idem-assist-late' });
    assert.equal(completedAssistFail.status, 409);
  });

  it('distinguishes operator-assisted suggestions from self-service swaps and persists assistance escalation', async () => {
    const paxC = await request(app).post('/api/auth/guest').send({ fullName: 'Blocked Gate Pax' });
    const paxCToken = paxC.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    const train2 = search.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89105');
    assert.ok(train2);

    const seatsRes = await request(app)
      .get(`/api/trains/${train2.scheduleId}/seats`)
      .query({ date: travelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxCToken}`);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxCToken}`)
      .send({
        scheduleId: train2.scheduleId,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Blocked Gate Pax', age: 40, gender: 'OTHER', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    const b2Id = bookRes.body.booking.id;

    // Close gate 1 edge on MUM temporarily so PATH_UNAVAILABLE / GATE_CLOSURE assistance offer triggers
    const edgesRes = await request(app)
      .get('/api/operations/stations/MUM/navigation-edges')
      .set('Authorization', `Bearer ${opsToken}`);
    const gate1Edge = edgesRes.body.edges.find(
      (e: { edgeCode: string }) => e.edgeCode === 'E_GATE_1_TO_PLATFORM_1'
    );
    await request(app)
      .patch(`/api/operations/navigation/edges/${gate1Edge.id}`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ isTemporarilyClosed: true, closureReason: 'Security perimeter check' });

    try {
      const recRes = await request(app)
        .get(`/api/bookings/${b2Id}/recovery`)
        .set('Authorization', `Bearer ${paxCToken}`);
      assert.equal(recRes.status, 200);
      const assistOffer = recRes.body.offers.find(
        (o: { requiresOperatorAssistance: boolean; isSelfServiceConfirmable: boolean }) =>
          o.requiresOperatorAssistance && !o.isSelfServiceConfirmable
      );
      assert.ok(assistOffer, 'Expected operator-assistance recovery option');

      // Cannot self-confirm operator-assisted offer
      const selfConfirmFail = await request(app)
        .post(`/api/recovery/offers/${assistOffer.id}/accept`)
        .set('Authorization', `Bearer ${paxCToken}`)
        .send({});
      assert.equal(selfConfirmFail.status, 400);

      // Request assistance escalates cleanly
      const escRes = await request(app)
        .post(`/api/recovery/offers/${assistOffer.id}/request-assistance`)
        .set('Authorization', `Bearer ${paxCToken}`)
        .send({ note: 'Need alternate gate access' });
      assert.equal(escRes.status, 200);
      assert.equal(escRes.body.offer.status, 'ASSISTANCE_REQUESTED');

      const bCheck = await request(app)
        .get(`/api/bookings/${b2Id}`)
        .set('Authorization', `Bearer ${paxCToken}`);
      assert.equal(bCheck.body.booking.assistanceRequested, true);
    } finally {
      await request(app)
        .patch(`/api/operations/navigation/edges/${gate1Edge.id}`)
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ isTemporarilyClosed: false, closureReason: null });
    }
  });
});
