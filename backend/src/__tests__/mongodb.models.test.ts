import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { connectMongoDB, disconnectMongoDB, withMongoTransaction } from '../db/connection';
import { ensureCounterAtLeast, getNextSequence } from '../db/counters';
import { ensureMongoIndexes } from '../db/ensureIndexes';
import {
  BoardingRecordModel,
  BookingModel,
  DomainOutboxEventModel,
  JourneyStateHistoryModel,
  NotificationModel,
  ProcessedDomainEventModel,
  ScheduleModel,
  SeatAllocationModel,
  SimulationClockModel,
  StationModel,
  StationNavigationGraphModel,
  TrainModel,
  TrainRunModel,
  UserModel,
} from '../db/models';
import { seedMongoDatabase } from '../db/seed.mongo';
import { verifySignedQrTicket } from '../modules/reservation-ticketing/qrTicket';
import { IsolatedMongoReplicaSet, startIsolatedMongoReplSet } from './helpers/mongoTestEnv';

describe('Phase 1B — Mongoose Models, Indexes, Sequences, Seat Allocations & Seeding', () => {
  let mongoEnv: IsolatedMongoReplicaSet;

  before(async () => {
    mongoEnv = await startIsolatedMongoReplSet('pravaha_phase1b_test');
    await connectMongoDB({
      uri: mongoEnv.uri,
      dbName: mongoEnv.dbName,
      serverSelectionTimeoutMs: 10000,
    });
    await ensureMongoIndexes();
  });

  after(async () => {
    await disconnectMongoDB();
    await mongoEnv?.stop();
  });

  it('enforces schema validation & required fields across core models', async () => {
    // Missing fullName on User
    await assert.rejects(
      () => UserModel.create({ role: 'PASSENGER' }),
      (err: Error) => err.name === 'ValidationError'
    );

    // Invalid stop order on Booking (originStopSequence >= destinationStopSequence)
    await assert.rejects(
      () =>
        BookingModel.create({
          bookingRef: 'MHINVALID1',
          userId: crypto.randomUUID(),
          scheduleId: 1,
          trainRunId: 1,
          originStationId: 1,
          destinationStationId: 7,
          originCode: 'MUM',
          destinationCode: 'SRT',
          originStopSequence: 4,
          destinationStopSequence: 2,
          travelDate: '2029-05-01',
          coachClass: 'STANDARD',
          totalFareInr: 1200,
          assignedPlatform: 1,
          boardingGate: 'G-BKC-1',
          passengers: [
            {
              fullName: 'Test Passenger',
              age: 28,
              gender: 'MALE',
              seatId: 1,
              coachCode: 'C1',
              seatNumber: '1A',
              passengerFareInr: 1200,
            },
          ],
        }),
      (err: Error) => err.name === 'ValidationError'
    );

    // LOCKED SeatAllocation requires lockToken and expiresAt
    await assert.rejects(
      () =>
        SeatAllocationModel.create({
          trainRunId: 99,
          scheduleId: 1,
          travelDate: '2029-05-01',
          seatId: 10,
          segmentIndex: 1,
          kind: 'LOCKED',
          userId: crypto.randomUUID(),
        }),
      (err: Error) => err.name === 'ValidationError'
    );

    // BOOKED SeatAllocation requires bookingId and strips expiresAt so TTL never removes sold seats
    const bookedAlloc = await SeatAllocationModel.create({
      trainRunId: 9901,
      scheduleId: 1,
      travelDate: '2029-05-01',
      seatId: 10,
      segmentIndex: 1,
      kind: 'BOOKED',
      userId: crypto.randomUUID(),
      bookingId: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    assert.equal(bookedAlloc.expiresAt, undefined);
    await SeatAllocationModel.deleteOne({ _id: bookedAlloc._id });
  });

  it('enforces partial unique optional identity fields while allowing multiple guests without email/phone/googleSub/clerkUserId', async () => {
    const guest1 = await UserModel.create({
      fullName: 'Guest Traveler One',
      isGuest: true,
      authProvider: 'guest',
    });
    const guest2 = await UserModel.create({
      fullName: 'Guest Traveler Two',
      isGuest: true,
      authProvider: 'guest',
    });
    assert.notEqual(guest1._id, guest2._id);

    await UserModel.create({
      email: 'Passenger.Case@Example.IN',
      phone: '+91 98200 12345',
      googleSub: 'google-sub-001',
      clerkUserId: 'user_clerk_001',
      fullName: 'Primary Rider',
      isGuest: false,
      authProvider: 'email',
    });

    // Normalized email collision (case-insensitive)
    await assert.rejects(
      () =>
        UserModel.create({
          email: 'passenger.case@example.in',
          fullName: 'Duplicate Email Rider',
          isGuest: false,
          authProvider: 'email',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    // Normalized phone collision (spacing variation)
    await assert.rejects(
      () =>
        UserModel.create({
          phone: '+919820012345',
          fullName: 'Duplicate Phone Rider',
          isGuest: false,
          authProvider: 'phone',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    // Partial unique Google sub & Clerk userId collisions
    await assert.rejects(
      () =>
        UserModel.create({
          googleSub: 'google-sub-001',
          fullName: 'Duplicate Google',
          isGuest: false,
          authProvider: 'google',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    await assert.rejects(
      () =>
        UserModel.create({
          clerkUserId: 'user_clerk_001',
          fullName: 'Duplicate Clerk',
          isGuest: false,
          authProvider: 'clerk',
        }),
      (err: { code?: number }) => err.code === 11000
    );
  });

  it('enforces booking idempotency partial unique index only when idempotencyKey is a string', async () => {
    const userId = crypto.randomUUID();
    const baseBooking = (ref: string, idempotencyKey?: string) => ({
      bookingRef: ref,
      userId,
      scheduleId: 1,
      trainRunId: 500,
      originStationId: 1,
      destinationStationId: 7,
      originCode: 'MUM',
      destinationCode: 'SRT',
      originStopSequence: 1,
      destinationStopSequence: 3,
      travelDate: '2029-05-02',
      coachClass: 'STANDARD' as const,
      totalFareInr: 1500,
      assignedPlatform: 1,
      boardingGate: 'G-BKC-1',
      ...(idempotencyKey ? { idempotencyKey } : {}),
      passengers: [
        {
          fullName: 'Idem Passenger',
          age: 30,
          gender: 'FEMALE' as const,
          seatId: 5,
          coachCode: 'C1',
          seatNumber: '1E',
          passengerFareInr: 1500,
        },
      ],
    });

    // Multiple bookings without idempotencyKey succeed cleanly
    await BookingModel.create(baseBooking('MHNOKEY1'));
    await BookingModel.create(baseBooking('MHNOKEY2'));

    // Duplicate (userId, idempotencyKey) string fails with 11000
    await BookingModel.create(baseBooking('MHIDEM1', 'client-idem-key-1'));
    await assert.rejects(
      () => BookingModel.create(baseBooking('MHIDEM2', 'client-idem-key-1')),
      (err: { code?: number }) => err.code === 11000
    );

    // Partial unique ticket.ticketId & ticket.ticketCode indexes reject duplicates when present
    const sharedTicketId = crypto.randomUUID();
    await BookingModel.create({
      ...baseBooking('MHTKT1'),
      ticket: {
        ticketId: sharedTicketId,
        ticketCode: 'TKTUNIQUE001',
        qrPayload: 'MAHSR1.stub.sig1',
        qrSignature: 'sig1',
        status: 'VALID',
        issuedAt: new Date(),
      },
    });
    await assert.rejects(
      () =>
        BookingModel.create({
          ...baseBooking('MHTKT2'),
          ticket: {
            ticketId: sharedTicketId,
            ticketCode: 'TKTUNIQUE002',
            qrPayload: 'MAHSR1.stub.sig2',
            qrSignature: 'sig2',
            status: 'VALID',
            issuedAt: new Date(),
          },
        }),
      (err: { code?: number }) => err.code === 11000
    );
  });

  it('prevents overlapping seat segments, permits disjoint [A, B) segments, and enforces explicit lock expiration', async () => {
    const runId = 777;
    const seatId = 42;
    const passengerA = crypto.randomUUID();
    const passengerB = crypto.randomUUID();
    const bookingA = crypto.randomUUID();

    // Passenger A books MUM -> SRT [1, 3) => segments 1, 2
    await SeatAllocationModel.insertMany([
      {
        trainRunId: runId,
        scheduleId: 1,
        travelDate: '2029-05-05',
        seatId,
        segmentIndex: 1,
        kind: 'BOOKED',
        userId: passengerA,
        bookingId: bookingA,
      },
      {
        trainRunId: runId,
        scheduleId: 1,
        travelDate: '2029-05-05',
        seatId,
        segmentIndex: 2,
        kind: 'BOOKED',
        userId: passengerA,
        bookingId: bookingA,
      },
    ]);

    // Overlapping segment (segment 2) for Passenger B rejected by unique index
    await assert.rejects(
      () =>
        SeatAllocationModel.create({
          trainRunId: runId,
          scheduleId: 1,
          travelDate: '2029-05-05',
          seatId,
          segmentIndex: 2,
          kind: 'BOOKED',
          userId: passengerB,
          bookingId: crypto.randomUUID(),
        }),
      (err: { code?: number }) => err.code === 11000
    );

    // Non-overlapping leg SRT -> SBR [3, 6) => segments 3, 4, 5 succeeds for the same seat & run
    const leg2 = await SeatAllocationModel.insertMany([
      {
        trainRunId: runId,
        scheduleId: 1,
        travelDate: '2029-05-05',
        seatId,
        segmentIndex: 3,
        kind: 'BOOKED',
        userId: passengerB,
        bookingId: crypto.randomUUID(),
      },
      {
        trainRunId: runId,
        scheduleId: 1,
        travelDate: '2029-05-05',
        seatId,
        segmentIndex: 4,
        kind: 'BOOKED',
        userId: passengerB,
        bookingId: crypto.randomUUID(),
      },
      {
        trainRunId: runId,
        scheduleId: 1,
        travelDate: '2029-05-05',
        seatId,
        segmentIndex: 5,
        kind: 'BOOKED',
        userId: passengerB,
        bookingId: crypto.randomUUID(),
      },
    ]);
    assert.equal(leg2.length, 3);

    // Explicit lock expiration check (independent of async ~60s MongoDB TTL background sweep):
    // expired LOCKED hold on segment 6 is explicitly purged inside transaction before new allocation acquires it.
    const expiredAt = new Date(Date.now() - 120_000);
    await SeatAllocationModel.create({
      trainRunId: runId,
      scheduleId: 1,
      travelDate: '2029-05-05',
      seatId,
      segmentIndex: 6,
      kind: 'LOCKED',
      userId: passengerA,
      lockToken: crypto.randomUUID(),
      expiresAt: expiredAt,
    });

    await withMongoTransaction(async (session) => {
      const now = new Date();
      await SeatAllocationModel.deleteMany(
        {
          trainRunId: runId,
          seatId,
          kind: 'LOCKED',
          expiresAt: { $lte: now },
        },
        { session }
      );
      await SeatAllocationModel.create(
        [
          {
            trainRunId: runId,
            scheduleId: 1,
            travelDate: '2029-05-05',
            seatId,
            segmentIndex: 6,
            kind: 'LOCKED',
            userId: passengerB,
            lockToken: crypto.randomUUID(),
            expiresAt: new Date(now.getTime() + 300_000),
          },
        ],
        { session }
      );
    });

    const activeHold = await SeatAllocationModel.findOne({
      trainRunId: runId,
      seatId,
      segmentIndex: 6,
    }).lean();
    assert.ok(activeHold);
    assert.equal(activeHold.kind, 'LOCKED');
    assert.equal(activeHold.userId, passengerB);
  });

  it('enforces LIVE and SANDBOX run isolation, notification dedupe, consumer dedupe, boarding uniqueness, and sequence generation', async () => {
    await TrainRunModel.create([
      {
        trainRunId: 8801,
        scheduleId: 1,
        trainId: 1,
        runDate: '2029-06-10',
        runMode: 'LIVE',
      },
      {
        trainRunId: 8802,
        scheduleId: 1,
        trainId: 1,
        runDate: '2029-06-10',
        runMode: 'SANDBOX',
      },
    ]);

    // Same (scheduleId, runDate, runMode) cannot duplicate
    await assert.rejects(
      () =>
        TrainRunModel.create({
          trainRunId: 8803,
          scheduleId: 1,
          trainId: 1,
          runDate: '2029-06-10',
          runMode: 'LIVE',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    // Sandbox delay update never mutates LIVE run
    await TrainRunModel.updateOne(
      { scheduleId: 1, runDate: '2029-06-10', runMode: 'SANDBOX' },
      { $set: { delayMinutes: 25 } }
    );
    const liveCheck = await TrainRunModel.findOne({ trainRunId: 8801 }).lean();
    assert.equal(liveCheck?.delayMinutes, 0);

    // BoardingRecord single-boarding uniqueness + Notification/Consumer dedupe
    const bId = crypto.randomUUID();
    const tId = crypto.randomUUID();
    await BoardingRecordModel.create({
      bookingId: bId,
      ticketId: tId,
      trainRunId: 8801,
      gateScanned: 'G-BKC-1',
      platformUsed: 1,
      verifiedBy: 'OPS_SCAN:admin',
    });
    await assert.rejects(
      () =>
        BoardingRecordModel.create({
          bookingId: bId,
          ticketId: tId,
          trainRunId: 8801,
          gateScanned: 'G-BKC-1',
          platformUsed: 1,
          verifiedBy: 'OPS_SCAN:admin',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    const uId = crypto.randomUUID();
    await NotificationModel.create({
      userId: uId,
      eventType: 'BOOKING_CONFIRMED',
      title: 'Confirmed',
      body: 'Booked',
      dedupeKey: 'booking:confirm:1',
    });
    await assert.rejects(
      () =>
        NotificationModel.create({
          userId: uId,
          eventType: 'BOOKING_CONFIRMED',
          title: 'Duplicate',
          body: 'Duplicate',
          dedupeKey: 'booking:confirm:1',
        }),
      (err: { code?: number }) => err.code === 11000
    );

    const evId = crypto.randomUUID();
    await ProcessedDomainEventModel.create({
      consumerName: 'journey-lifecycle',
      eventId: evId,
    });
    await assert.rejects(
      () =>
        ProcessedDomainEventModel.create({
          consumerName: 'journey-lifecycle',
          eventId: evId,
        }),
      (err: { code?: number }) => err.code === 11000
    );

    // Atomic sequential counters without duplicates under concurrent increments
    await ensureCounterAtLeast('testSeq', 10);
    const seqs = await Promise.all([
      getNextSequence('testSeq'),
      getNextSequence('testSeq'),
      getNextSequence('testSeq'),
      getNextSequence('testSeq'),
    ]);
    assert.deepEqual([...seqs].sort((a, b) => a - b), [11, 12, 13, 14]);
  });

  it('rolls back multi-collection Mongoose transactions cleanly on error', async () => {
    const outboxEventId = crypto.randomUUID();
    const bookingId = crypto.randomUUID();
    const historySeq = await getNextSequence('journeyHistoryId');

    await assert.rejects(
      () =>
        withMongoTransaction(async (session) => {
          await JourneyStateHistoryModel.create(
            [
              {
                historyId: historySeq,
                bookingId,
                fromState: 'BOOKED',
                toState: 'BOARDING',
                triggeredBy: 'TEST',
              },
            ],
            { session }
          );
          await DomainOutboxEventModel.create(
            [
              {
                eventId: outboxEventId,
                aggregateType: 'BOOKING',
                aggregateId: bookingId,
                eventType: 'BOOKING_UPDATED',
                targetRooms: [`user:test`],
                payload: { bookingId },
              },
            ],
            { session }
          );
          throw new Error('Abort atomic outbox + history commit');
        }),
      /Abort atomic/
    );

    assert.equal(await JourneyStateHistoryModel.findOne({ historyId: historySeq }), null);
    assert.equal(await DomainOutboxEventModel.findOne({ eventId: outboxEventId }), null);
  });

  it('seeds deterministically and idempotently across repeated executions without duplicating or overwriting runtime state', async () => {
    // Clear pre-test fixtures first so seeded counts match production defaults cleanly
    await Promise.all([
      UserModel.deleteMany({}),
      StationModel.deleteMany({}),
      TrainModel.deleteMany({}),
      ScheduleModel.deleteMany({}),
      TrainRunModel.deleteMany({}),
      BookingModel.deleteMany({}),
      SeatAllocationModel.deleteMany({}),
      SimulationClockModel.deleteMany({}),
      StationNavigationGraphModel.deleteMany({}),
    ]);

    const refDate = '2029-07-15';

    // Run 1: Without demo opt-in -> zero demo users & zero sample bookings
    const prodSeed = await seedMongoDatabase({ includeDemoData: false, referenceDate: refDate });
    assert.equal(prodSeed.stationsUpserted, 12);
    assert.equal(prodSeed.trainsUpserted, 8);
    assert.equal(prodSeed.schedulesUpserted, 8);
    assert.equal(prodSeed.simulationClocksEnsured, 2);
    assert.equal(prodSeed.trainRunsEnsured, 16);
    assert.equal(prodSeed.navigationGraphsEnsured, 12);
    assert.equal(prodSeed.demoUsersEnsured, 0);
    assert.equal(prodSeed.sampleBookingsEnsured, 0);
    assert.equal(await UserModel.countDocuments({}), 0);
    assert.equal(await BookingModel.countDocuments({}), 0);

    // Mutate runtime state (LIVE clock + LIVE run delay) to verify seed never overwrites operational mutations
    await SimulationClockModel.updateOne(
      { _id: 'LIVE' },
      { $set: { simMinutesSinceMidnight: 515, isRunning: true, version: 9 } }
    );
    await TrainRunModel.updateOne(
      { scheduleId: 1, runDate: refDate, runMode: 'LIVE' },
      { $set: { delayMinutes: 14, phase: 'EN_ROUTE' } }
    );

    // Run 2 & Run 3: Repeated opt-in demo seed (3 class-coherent bookings × 4 trains × 2 dates = 24 bookings)
    const demoRun1 = await seedMongoDatabase({ includeDemoData: true, referenceDate: refDate });
    assert.equal(demoRun1.demoUsersEnsured, 3);
    assert.equal(demoRun1.sampleBookingsEnsured, 24);
    assert.equal(prodSeed.platformsCount, 46);

    // Verify every seeded booking passes full Mongoose validation (1..6 passengers) and has a valid HMAC QR ticket
    const seededBookings = await BookingModel.find({});
    assert.equal(seededBookings.length, 24);
    for (const b of seededBookings) {
      await b.validate();
      assert.ok(b.passengers.length >= 1 && b.passengers.length <= 6);
      assert.ok(b.ticket?.qrPayload);
      const qrCheck = verifySignedQrTicket(b.ticket.qrPayload);
      assert.equal(qrCheck.valid, true, `Expected valid HMAC QR for ${b.bookingRef}`);
      assert.equal(qrCheck.data?.bookingRef, b.bookingRef);
      assert.equal(qrCheck.data?.ticketCode, b.ticket.ticketCode);
    }

    const bookingsAfterFirstDemo = await BookingModel.countDocuments({});
    const allocsAfterFirstDemo = await SeatAllocationModel.countDocuments({});
    const trainsAfterFirstDemo = await TrainModel.countDocuments({});
    const graphsAfterFirstDemo = await StationNavigationGraphModel.countDocuments({});

    const demoRun2 = await seedMongoDatabase({ includeDemoData: true, referenceDate: refDate });
    assert.equal(demoRun2.sampleBookingsEnsured, 0);

    // Zero duplicate records on repeated execution
    assert.equal(await StationModel.countDocuments({}), 12);
    assert.equal(await TrainModel.countDocuments({}), trainsAfterFirstDemo);
    assert.equal(await ScheduleModel.countDocuments({}), 8);
    assert.equal(await UserModel.countDocuments({}), 3);
    assert.equal(await BookingModel.countDocuments({}), bookingsAfterFirstDemo);
    assert.equal(await SeatAllocationModel.countDocuments({}), allocsAfterFirstDemo);
    assert.equal(await StationNavigationGraphModel.countDocuments({}), graphsAfterFirstDemo);

    // Live operational clock & run state remained intact
    const liveClock = await SimulationClockModel.findById('LIVE').lean();
    assert.equal(liveClock?.simMinutesSinceMidnight, 515);
    assert.equal(liveClock?.isRunning, true);
    assert.equal(liveClock?.version, 9);

    const liveRun1 = await TrainRunModel.findOne({
      scheduleId: 1,
      runDate: refDate,
      runMode: 'LIVE',
    }).lean();
    assert.equal(liveRun1?.delayMinutes, 14);
    assert.equal(liveRun1?.phase, 'EN_ROUTE');

    // Cancelled seeded booking must NOT have its SeatAllocations recreated on repeated demo seeding
    const oneSeeded = await BookingModel.findOne({}).lean();
    assert.ok(oneSeeded);
    await BookingModel.updateOne({ _id: oneSeeded._id }, { $set: { journeyState: 'CANCELLED' } });
    await SeatAllocationModel.deleteMany({ bookingId: oneSeeded._id });
    await seedMongoDatabase({ includeDemoData: true, referenceDate: refDate });
    assert.equal(await SeatAllocationModel.countDocuments({ bookingId: oneSeeded._id }), 0);

    // Counter floor sits safely at/above seeded numeric trainRunId, scheduleId, trainId, seatId
    const nextRunId = await getNextSequence('trainRunId');
    assert.ok(nextRunId > 20);
  });
});
