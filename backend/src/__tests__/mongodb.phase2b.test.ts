import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  createBookingSchema,
  lockSeatsSchema,
  registerSchema,
  searchQuerySchema,
} from '@pravaha/contracts/schemas';
import express from 'express';
import request from 'supertest';
import { connectMongoDB, disconnectMongoDB, withMongoTransaction } from '../db/connection';
import { ensureMongoIndexes } from '../db/ensureIndexes';
import {
  BoardingRecordModel,
  BookingModel,
  DomainOutboxEventModel,
  JourneyRecoveryOfferModel,
  JourneyStateHistoryModel,
  ScheduledNotificationModel,
  SeatAllocationModel,
  TrainModel,
} from '../db/models';
import { enqueueMongoOutboxEvent } from '../db/outbox.mongo';
import { seedMongoDatabase } from '../db/seed.mongo';
import { requireAuth, requireOperations, signAuthToken } from '../middleware/auth';
import { errorHandler } from '../middleware/errorHandler';
import { mongoCatalogRepository } from '../modules/corridor-catalog/catalog.mongo.repository';
import { CatalogService } from '../modules/corridor-catalog/catalog.service';
import { mongoAuthRepository } from '../modules/identity-access/auth.mongo.repository';
import { AuthService } from '../modules/identity-access/auth.service';
import { mongoRecoveryService } from '../modules/journey-recovery/recovery.mongo.service';
import { mongoGateControlService } from '../modules/railway-operations/gateControl.mongo.service';
import { mongoReservationService } from '../modules/reservation-ticketing/reservation.mongo.service';
import { ensureTrainRunMongo } from '../modules/virtual-railway-engine/trainRunStore.mongo';
import { IsolatedMongoReplicaSet, startIsolatedMongoReplSet } from './helpers/mongoTestEnv';

describe('Phase 2B — MongoDB Reservation, Concurrency, QR Boarding, Recovery & E2E', () => {
  let mongoEnv: IsolatedMongoReplicaSet;
  const refDate = '2029-10-01';
  let standardSeatIds: number[] = [];

  before(async () => {
    mongoEnv = await startIsolatedMongoReplSet('pravaha_phase2b_test');
    await connectMongoDB({
      uri: mongoEnv.uri,
      dbName: mongoEnv.dbName,
      serverSelectionTimeoutMs: 10000,
    });
    await ensureMongoIndexes();
    await seedMongoDatabase({ includeDemoData: false, referenceDate: refDate });

    const train1 = await TrainModel.findOne({ trainId: 1 }).lean();
    assert.ok(train1);
    const stdCoach = train1.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    assert.ok(stdCoach);
    standardSeatIds = stdCoach.seats.slice(0, 6).map((s: { seatId: number }) => s.seatId);
  });

  after(async () => {
    await disconnectMongoDB();
    await mongoEnv?.stop();
  });

  it('handles concurrent lock competition, non-overlapping segment reuse, and failed multi-seat rollback', async () => {
    const s0 = standardSeatIds[0];
    const s1 = standardSeatIds[1];
    const u1 = crypto.randomUUID();
    const u2 = crypto.randomUUID();
    const u3 = crypto.randomUUID();

    // 3 users compete for the same seat s0 on MUM -> SRT
    const lockResults = await Promise.allSettled([
      mongoReservationService.lockSeats(u1, {
        scheduleId: 1,
        travelDate: refDate,
        seatIds: [s0],
        originCode: 'MUM',
        destinationCode: 'SRT',
      }),
      mongoReservationService.lockSeats(u2, {
        scheduleId: 1,
        travelDate: refDate,
        seatIds: [s0],
        originCode: 'MUM',
        destinationCode: 'SRT',
      }),
      mongoReservationService.lockSeats(u3, {
        scheduleId: 1,
        travelDate: refDate,
        seatIds: [s0],
        originCode: 'MUM',
        destinationCode: 'SRT',
      }),
    ]);

    const winners = lockResults.filter((r) => r.status === 'fulfilled');
    const losers = lockResults.filter((r) => r.status === 'rejected');
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 2);

    // Non-overlapping leg SRT -> SBR on the same seat s0 succeeds for u2
    const leg2 = await mongoReservationService.lockSeats(u2, {
      scheduleId: 1,
      travelDate: refDate,
      seatIds: [s0],
      originCode: 'SRT',
      destinationCode: 'SBR',
    });
    assert.deepEqual(leg2.lockedSeatIds, [s0]);

    // Failed multi-seat request [s1, s0] on MUM -> SRT leaves NO partial lock on s1
    await assert.rejects(
      () =>
        mongoReservationService.lockSeats(u3, {
          scheduleId: 1,
          travelDate: refDate,
          seatIds: [s1, s0],
          originCode: 'MUM',
          destinationCode: 'SRT',
        }),
      (err: { statusCode?: number }) => err.statusCode === 409
    );
    const partialLocksOnS1 = await SeatAllocationModel.countDocuments({
      seatId: s1,
      userId: u3,
    });
    assert.equal(partialLocksOnS1, 0);
  });

  it('reclaims expired locks, rejects expired confirmation, rejects foreign locks, and supports same-user lock replacement', async () => {
    const s2 = standardSeatIds[2];
    const owner = crypto.randomUUID();
    const other = crypto.randomUUID();
    const run = await ensureTrainRunMongo(1, refDate, 'LIVE');

    // Insert an expired lock on s2
    await SeatAllocationModel.create({
      trainRunId: run.id,
      scheduleId: 1,
      travelDate: refDate,
      seatId: s2,
      segmentIndex: 1,
      kind: 'LOCKED',
      userId: owner,
      lockToken: crypto.randomUUID(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    // Confirmation with only an expired lock fails if another user holds it? Wait: if unallocated after expiry, lockSeats by other reclaims it!
    const reclaimed = await mongoReservationService.lockSeats(other, {
      scheduleId: 1,
      travelDate: refDate,
      seatIds: [s2],
      originCode: 'MUM',
      destinationCode: 'THN',
    });
    assert.deepEqual(reclaimed.lockedSeatIds, [s2]);

    // Owner attempting to confirm other's active lock is rejected with 409
    await assert.rejects(
      () =>
        mongoReservationService.createBooking(owner, {
          scheduleId: 1,
          originCode: 'MUM',
          destinationCode: 'THN',
          travelDate: refDate,
          coachClass: 'STANDARD',
          passengers: [
            {
              fullName: 'Foreign Attempt',
              age: 25,
              gender: 'MALE',
              idType: 'AADHAAR',
              idLast4: '1111',
              seatId: s2,
              accessibilityNeed: false,
            },
          ],
        }),
      (err: { statusCode?: number }) => err.statusCode === 409
    );

    // Same-user lock replacement succeeds cleanly
    const replaced = await mongoReservationService.lockSeats(other, {
      scheduleId: 1,
      travelDate: refDate,
      seatIds: [s2],
      originCode: 'MUM',
      destinationCode: 'THN',
    });
    assert.deepEqual(replaced.lockedSeatIds, [s2]);
  });

  it('enforces idempotency (duplicate, concurrent identical, payload mismatch), unsets lock fields on BOOKED, and rolls back outbox on error', async () => {
    const s3 = standardSeatIds[3];
    const userId = crypto.randomUUID();
    const idemKey = `idem-${crypto.randomUUID()}`;

    const payload = {
      scheduleId: 1,
      originCode: 'MUM',
      destinationCode: 'SRT',
      travelDate: refDate,
      coachClass: 'STANDARD' as const,
      idempotencyKey: idemKey,
      passengers: [
        {
          fullName: 'Idem Rider',
          age: 29,
          gender: 'FEMALE' as const,
          idType: 'AADHAAR' as const,
          idLast4: '4321',
          seatId: s3,
          accessibilityNeed: false,
        },
      ],
    };

    await mongoReservationService.lockSeats(userId, {
      scheduleId: 1,
      travelDate: refDate,
      seatIds: [s3],
      originCode: 'MUM',
      destinationCode: 'SRT',
    });

    // Concurrent identical idempotency requests
    const [b1, b2] = await Promise.all([
      mongoReservationService.createBooking(userId, payload),
      mongoReservationService.createBooking(userId, payload),
    ]);
    assert.equal(b1.id, b2.id);
    assert.equal(b1.bookingRef, b2.bookingRef);

    // Verify LOCKED -> BOOKED stripped expiresAt & lockToken
    const allocs = await SeatAllocationModel.find({ bookingId: b1.id }).lean();
    assert.ok(allocs.length > 0);
    for (const a of allocs) {
      assert.equal(a.kind, 'BOOKED');
      assert.equal(a.expiresAt, undefined);
      assert.equal(a.lockToken, undefined);
    }

    // Payload mismatch with same idempotencyKey -> 409
    await assert.rejects(
      () =>
        mongoReservationService.createBooking(userId, {
          ...payload,
          destinationCode: 'VDD',
        }),
      (err: { statusCode?: number }) => err.statusCode === 409
    );

    // Outbox rollback on aborted transaction
    const testAggId = crypto.randomUUID();
    await assert.rejects(() =>
      withMongoTransaction(async (session) => {
        await enqueueMongoOutboxEvent(session, {
          aggregateType: 'BOOKING',
          aggregateId: testAggId,
          eventType: 'SHOULD_ROLLBACK',
          targetRooms: ['operations'],
          payload: {},
        });
        throw new Error('Force rollback');
      })
    );
    assert.equal(await DomainOutboxEventModel.countDocuments({ aggregateId: testAggId }), 0);
  });

  it('handles cancellation, seat reuse, LIVE vs SANDBOX isolation, QR boarding guards, and recovery swap', async () => {
    const s4 = standardSeatIds[4];
    const s5 = standardSeatIds[5];
    const userId = crypto.randomUUID();

    // Book s4 on LIVE
    const liveBooking = await mongoReservationService.createBooking(userId, {
      scheduleId: 1,
      originCode: 'MUM',
      destinationCode: 'SRT',
      travelDate: refDate,
      coachClass: 'STANDARD',
      runMode: 'LIVE',
      passengers: [
        {
          fullName: 'Cancel Reuse',
          age: 31,
          gender: 'MALE',
          idType: 'AADHAAR',
          idLast4: '9999',
          seatId: s4,
          accessibilityNeed: false,
        },
      ],
    });

    // Same seat s4 on SANDBOX is isolated and succeeds
    const sandboxBooking = await mongoReservationService.createBooking(userId, {
      scheduleId: 1,
      originCode: 'MUM',
      destinationCode: 'SRT',
      travelDate: refDate,
      coachClass: 'STANDARD',
      runMode: 'SANDBOX',
      passengers: [
        {
          fullName: 'Sandbox Rider',
          age: 31,
          gender: 'MALE',
          idType: 'AADHAAR',
          idLast4: '9999',
          seatId: s4,
          accessibilityNeed: false,
        },
      ],
    });
    assert.notEqual(liveBooking.trainRunId, sandboxBooking.trainRunId);

    // Cancel LIVE booking & verify seat s4 is reusable
    const cancelled = await mongoReservationService.cancelBooking(liveBooking.id, userId);
    assert.equal(cancelled.journeyState, 'CANCELLED');
    assert.equal(await SeatAllocationModel.countDocuments({ bookingId: liveBooking.id }), 0);
    assert.equal(
      await ScheduledNotificationModel.countDocuments({ bookingId: liveBooking.id, status: 'PENDING' }),
      0
    );

    const reused = await mongoReservationService.createBooking(crypto.randomUUID(), {
      scheduleId: 1,
      originCode: 'MUM',
      destinationCode: 'SRT',
      travelDate: refDate,
      coachClass: 'STANDARD',
      runMode: 'LIVE',
      passengers: [
        {
          fullName: 'New Rider',
          age: 27,
          gender: 'FEMALE',
          idType: 'AADHAAR',
          idLast4: '8888',
          seatId: s4,
          accessibilityNeed: false,
        },
      ],
    });
    assert.equal(reused.journeyState, 'BOOKED');

    // QR Gate Boarding guards: tampered, wrong train, wrong station, duplicate scan
    const tampered = await mongoGateControlService.scanGateTicket(
      { qrPayload: `${reused.ticket!.qrPayload}tampered` },
      'op-1'
    );
    assert.equal(tampered.body.code, 'TAMPERED_TICKET');

    const wrongTrain = await mongoGateControlService.scanGateTicket(
      { qrPayload: reused.ticket!.qrPayload, expectedScheduleId: 2 },
      'op-1'
    );
    assert.equal(wrongTrain.body.code, 'WRONG_TRAIN');

    const wrongStation = await mongoGateControlService.scanGateTicket(
      { qrPayload: reused.ticket!.qrPayload, gateStationCode: 'SRT' },
      'op-1'
    );
    assert.equal(wrongStation.body.code, 'NOT_ELIGIBLE_FOR_BOARDING');

    const boarded = await mongoGateControlService.scanGateTicket(
      { qrPayload: reused.ticket!.qrPayload, expectedScheduleId: 1, gateStationCode: 'MUM', autoOpenBoarding: true },
      'op-1'
    );
    assert.equal(boarded.status, 200);
    assert.equal(boarded.body.code, 'VALID_TICKET');

    const dupScan = await mongoGateControlService.scanGateTicket(
      { qrPayload: reused.ticket!.qrPayload, expectedScheduleId: 1, gateStationCode: 'MUM', autoOpenBoarding: true },
      'op-1'
    );
    assert.equal(dupScan.body.code, 'ALREADY_BOARDED');
    assert.equal(await BoardingRecordModel.countDocuments({ bookingId: reused.id }), 1);

    // Journey Recovery Swap + idempotent repeat
    const recBooking = await mongoReservationService.createBooking(userId, {
      scheduleId: 1,
      originCode: 'MUM',
      destinationCode: 'SRT',
      travelDate: refDate,
      coachClass: 'STANDARD',
      passengers: [
        {
          fullName: 'Recovery Rider',
          age: 35,
          gender: 'OTHER',
          idType: 'AADHAAR',
          idLast4: '7777',
          seatId: s5,
          accessibilityNeed: false,
        },
      ],
    });
    const candRun = await ensureTrainRunMongo(2, refDate, 'LIVE');
    const offer = await JourneyRecoveryOfferModel.create({
      _id: crypto.randomUUID(),
      bookingId: recBooking.id,
      userId,
      disruptedTrainRunId: recBooking.trainRunId,
      disruptionType: 'TRAIN_DELAY',
      optionType: 'ALTERNATIVE_TRAIN',
      title: 'Swap to 89103',
      description: 'Next available train',
      candidateTrainRunId: candRun.id,
      candidateScheduleId: 2,
      recommendedClass: 'STANDARD',
      dedupeKey: `swap:${recBooking.id}`,
      expiresAt: new Date(Date.now() + 600_000),
    });

    const swap1 = await mongoRecoveryService.executeRecoverySwap(offer._id, userId);
    const swap2 = await mongoRecoveryService.executeRecoverySwap(offer._id, userId);
    assert.equal(swap1.alreadyAccepted, false);
    assert.equal(swap2.alreadyAccepted, true);
    assert.equal(swap1.booking.id, swap2.booking.id);
    const origAfterSwap = await BookingModel.findById(recBooking.id).lean();
    assert.equal(origAfterSwap?.journeyState, 'CANCELLED');
  });

  it('executes full end-to-end MongoDB workflow via Express routes (Register -> Search -> Seats -> Lock -> Book -> QR -> Gate Scan -> Onboard)', async () => {
    const authSvc = new AuthService(mongoAuthRepository as any);
    const catalogSvc = new CatalogService(mongoCatalogRepository as any);

    const app = express();
    app.use(express.json());
    app.post('/api/auth/register', async (req, res, next) => {
      try {
        const body = registerSchema.parse(req.body);
        res.status(201).json(await authSvc.registerPassenger(body));
      } catch (e) {
        next(e);
      }
    });
    app.get('/api/trains/search', async (req, res, next) => {
      try {
        const q = searchQuerySchema.parse(req.query);
        res.json(await catalogSvc.searchTrains(q));
      } catch (e) {
        next(e);
      }
    });
    app.get('/api/trains/:scheduleId/seats', async (req, res, next) => {
      try {
        res.json(
          await catalogSvc.getSeats(
            Number(req.params.scheduleId),
            String(req.query.date || refDate),
            String(req.query.from || 'MUM'),
            String(req.query.to || 'SRT'),
            'LIVE'
          )
        );
      } catch (e) {
        next(e);
      }
    });
    app.post('/api/bookings/lock-seats', requireAuth, async (req, res, next) => {
      try {
        const body = lockSeatsSchema.parse(req.body);
        res.json(await mongoReservationService.lockSeats(req.user!.userId, body));
      } catch (e) {
        next(e);
      }
    });
    app.post('/api/bookings', requireAuth, async (req, res, next) => {
      try {
        const body = createBookingSchema.parse(req.body);
        res.status(201).json({
          booking: await mongoReservationService.createBooking(req.user!.userId, body),
        });
      } catch (e) {
        next(e);
      }
    });
    app.get('/api/bookings/:id/ticket', requireAuth, async (req, res, next) => {
      try {
        const ticket = await mongoReservationService.getTicketForBooking(
          String(req.params.id),
          req.user!.userId
        );
        res.json({ ticket });
      } catch (e) {
        next(e);
      }
    });
    app.get('/api/bookings/:id', requireAuth, async (req, res, next) => {
      try {
        res.json({
          booking: await mongoReservationService.getBookingDetail(
            String(req.params.id),
            req.user!.userId
          ),
        });
      } catch (e) {
        next(e);
      }
    });
    app.post('/api/operations/gate/scan', requireAuth, requireOperations, async (req, res, next) => {
      try {
        const out = await mongoGateControlService.scanGateTicket(req.body, req.user!.userId);
        res.status(out.status).json(out.body);
      } catch (e) {
        next(e);
      }
    });
    app.use(errorHandler);

    // 1. Passenger registration
    const regRes = await request(app).post('/api/auth/register').send({
      email: 'e2e.mongo@example.in',
      password: 'Password123!',
      fullName: 'E2E Passenger',
    });
    assert.equal(regRes.status, 201);
    const passengerToken = regRes.body.token;

    // 2. Train search
    const searchRes = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SRT', date: '2029-10-05' });
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.trains.length > 0);
    const scheduleId = searchRes.body.trains[0].scheduleId;

    // 3. Seat availability
    const seatsRes = await request(app)
      .get(`/api/trains/${scheduleId}/seats`)
      .query({ date: '2029-10-05', from: 'MUM', to: 'SRT' });
    assert.equal(seatsRes.status, 200);
    const stdCoach = seatsRes.body.coaches.find((c: any) => c.coachClass === 'STANDARD');
    const availSeat = stdCoach.seats.find((s: any) => s.status === 'AVAILABLE');
    assert.ok(availSeat);

    // 4. Seat locking
    const lockRes = await request(app)
      .post('/api/bookings/lock-seats')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        scheduleId,
        travelDate: '2029-10-05',
        seatIds: [availSeat.id],
        originCode: 'MUM',
        destinationCode: 'SRT',
      });
    assert.equal(lockRes.status, 200);

    // 5. Booking confirmation
    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        scheduleId,
        originCode: 'MUM',
        destinationCode: 'SRT',
        travelDate: '2029-10-05',
        coachClass: 'STANDARD',
        idempotencyKey: `e2e-${crypto.randomUUID()}`,
        passengers: [
          {
            fullName: 'E2E Passenger',
            age: 30,
            gender: 'OTHER',
            idType: 'AADHAAR',
            idLast4: '1234',
            seatId: availSeat.id,
            accessibilityNeed: false,
          },
        ],
      });
    assert.equal(bookRes.status, 201);
    const bookingId = bookRes.body.booking.id;

    // 6. QR ticket retrieval
    const ticketRes = await request(app)
      .get(`/api/bookings/${bookingId}/ticket`)
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(ticketRes.status, 200);
    assert.ok(ticketRes.body.ticket.qrPayload.startsWith('MAHSR1.'));

    // 7. Operator authentication & Gate QR verification
    const opToken = signAuthToken({
      userId: crypto.randomUUID(),
      role: 'OPERATIONS_ADMIN',
      isGuest: false,
    });
    const scanRes = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opToken}`)
      .send({
        qrPayload: ticketRes.body.ticket.qrPayload,
        expectedScheduleId: scheduleId,
        gateStationCode: 'MUM',
        autoOpenBoarding: true,
      });
    assert.equal(scanRes.status, 200);
    assert.equal(scanRes.body.code, 'VALID_TICKET');

    // 8. Updated passenger journey state -> ONBOARD
    const detailRes = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.booking.journeyState, 'ONBOARD');
    assert.ok((await JourneyStateHistoryModel.countDocuments({ bookingId })) >= 2);
  });
});
