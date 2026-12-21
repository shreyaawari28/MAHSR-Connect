import crypto from 'node:crypto';
import {
  CoachClass,
  computeBookingFareBreakdown,
  computeCoachClassFareInr,
  computeDistanceRatio,
  computeSegmentKm,
  JourneyState,
  RunMode,
} from '@pravaha/contracts';
import { withMongoTransaction } from '../../db/connection';
import {
  BookingModel,
  IBooking,
  IJourneyStateHistory,
  ISchedule,
  IStation,
  ITrain,
  ITrainRun,
  JourneyStateHistoryModel,
  ScheduleModel,
  SeatAllocationModel,
  StationModel,
  TrainModel,
  TrainRunModel,
} from '../../db/models';
import { isUnknownCommitResultError } from '../../db/mongoErrors';
import {
  cancelMongoBookingRemindersInTx,
  createMongoNotificationInTx,
  enqueueMongoOutboxEvent,
  recordMongoJourneyHistory,
  scheduleMongoBookingRemindersInTx,
} from '../../db/outbox.mongo';
import { ensureTrainRunMongo } from '../virtual-railway-engine/trainRunStore.mongo';
import { createSignedQrTicket, verifySignedQrTicket } from './qrTicket';

function createHttpError(message: string, statusCode: number, code?: string): Error & { statusCode: number; code?: string } {
  const err = new Error(message) as Error & { statusCode: number; code?: string };
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function generateBookingRef(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'MH';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

export function computeBookingRequestHash(params: {
  scheduleId: number;
  originCode: string;
  destinationCode: string;
  travelDate: string;
  coachClass: CoachClass;
  runMode: RunMode;
  passengers: Array<{
    fullName: string;
    age: number;
    gender: string;
    idType: string;
    idLast4: string;
    seatId: number;
    accessibilityNeed: boolean;
  }>;
}): string {
  const canonical = {
    scheduleId: params.scheduleId,
    originCode: params.originCode.toUpperCase(),
    destinationCode: params.destinationCode.toUpperCase(),
    travelDate: params.travelDate,
    coachClass: params.coachClass,
    runMode: params.runMode,
    passengers: [...params.passengers]
      .map((p) => ({
        fullName: p.fullName.trim(),
        age: p.age,
        gender: p.gender,
        idType: p.idType,
        idLast4: p.idLast4,
        seatId: p.seatId,
        accessibilityNeed: Boolean(p.accessibilityNeed),
      }))
      .sort((a, b) => a.seatId - b.seatId),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export async function hydrateMongoBooking(b: IBooking) {
  const [sched, train, stations, trainRun, history] = await Promise.all([
    ScheduleModel.findOne({ scheduleId: b.scheduleId }).lean<ISchedule>(),
    TrainModel.findOne({ trainId: b.trainId }).lean<ITrain>(),
    StationModel.find({
      stationId: { $in: [b.originStationId, b.destinationStationId] },
    }).lean<IStation[]>(),
    TrainRunModel.findOne({ trainRunId: b.trainRunId }).lean<ITrainRun>(),
    JourneyStateHistoryModel.find({ bookingId: b._id })
      .sort({ createdAt: 1 })
      .lean<IJourneyStateHistory[]>(),
  ]);

  const origStation = stations.find((s) => s.stationId === b.originStationId);
  const destStation = stations.find((s) => s.stationId === b.destinationStationId);
  const origStop = sched?.stops.find((s) => s.stopSequence === b.originStopSequence);
  const destStop = sched?.stops.find((s) => s.stopSequence === b.destinationStopSequence);

  const durationMinutes =
    origStop && destStop ? destStop.arrivalOffsetMin - origStop.departureOffsetMin : sched?.durationMinutes ?? 0;

  return {
    id: b._id,
    bookingRef: b.bookingRef,
    userId: b.userId,
    trainRunId: b.trainRunId,
    originStopSequence: b.originStopSequence,
    destinationStopSequence: b.destinationStopSequence,
    runMode: b.runMode ?? 'LIVE',
    scheduleId: b.scheduleId,
    trainId: b.trainId ?? sched?.trainId ?? null,
    trainNumber: train?.trainNumber ?? sched?.trainNumber ?? '',
    trainName: train?.trainName ?? '',
    serviceType: train?.serviceType ?? 'ALL_STOP',
    direction: train?.direction ?? sched?.direction ?? 'NORTHBOUND',
    travelDate: b.travelDate,
    origin: {
      code: b.originCode,
      name: origStation?.name ?? b.originCode,
      city: origStation?.city ?? '',
      departureTime: origStop?.scheduledDeparture ?? sched?.departureTimeIst ?? '',
    },
    destination: {
      code: b.destinationCode,
      name: destStation?.name ?? b.destinationCode,
      city: destStation?.city ?? '',
      arrivalTime: destStop?.scheduledArrival ?? sched?.arrivalTimeIst ?? '',
    },
    durationMinutes,
    coachClass: b.coachClass,
    journeyState: b.journeyState,
    totalFareInr: b.totalFareInr,
    fareBreakdown: b.fareBreakdown,
    assignedPlatform: b.assignedPlatform,
    boardingGate: b.boardingGate,
    boardingStatus: trainRun?.boardingStatus ?? b.boardingStatus,
    paymentStatus: b.paymentStatus,
    assistanceRequested: b.assistanceRequested,
    assistanceNote: b.assistanceNote ?? null,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    passengers: b.passengers.map((p) => ({
      id: p.passengerId,
      fullName: p.fullName,
      age: p.age,
      gender: p.gender,
      idType: p.idType,
      idLast4: p.idLast4,
      seatId: p.seatId,
      coachCode: p.coachCode,
      coachPosition: p.coachPosition,
      seatNumber: p.seatNumber,
      passengerFareInr: p.passengerFareInr,
      accessibilityNeed: p.accessibilityNeed,
    })),
    ticket: b.ticket
      ? {
          id: b.ticket.ticketId,
          ticketCode: b.ticket.ticketCode,
          qrPayload: b.ticket.qrPayload,
          qrSignature: b.ticket.qrSignature,
          status: b.ticket.status,
          issuedAt: b.ticket.issuedAt,
        }
      : null,
    journeyHistory: history.map((h) => ({
      id: h.historyId,
      fromState: h.fromState ?? null,
      toState: h.toState,
      reason: h.reason ?? null,
      triggeredBy: h.triggeredBy,
      createdAt: h.createdAt,
    })),
    simulation: trainRun
      ? {
          trainRunId: trainRun.trainRunId,
          phase: trainRun.phase,
          boardingStatus: trainRun.boardingStatus,
          delayMinutes: trainRun.delayMinutes,
          activePlatform: trainRun.activePlatform,
        }
      : null,
  };
}

export class MongoReservationService {
  async lockSeats(
    userId: string,
    params: {
      scheduleId: number;
      travelDate: string;
      seatIds: number[];
      originCode?: string;
      destinationCode?: string;
      runMode?: RunMode;
    }
  ) {
    const runMode: RunMode = params.runMode === 'SANDBOX' ? 'SANDBOX' : 'LIVE';
    const uniqueSeatIds = [...new Set(params.seatIds)];
    if (uniqueSeatIds.length !== params.seatIds.length) {
      throw createHttpError('Duplicate seat IDs are not allowed in a lock request', 400);
    }

    const sched = await ScheduleModel.findOne({ scheduleId: params.scheduleId }).lean<ISchedule>();
    if (!sched) throw createHttpError('Schedule not found', 404);

    const train = await TrainModel.findOne({ trainId: sched.trainId }).lean<ITrain>();
    if (!train) throw createHttpError('Train not found', 404);

    const sortedStops = [...sched.stops].sort((a, b) => a.stopSequence - b.stopSequence);
    const originStop = params.originCode
      ? sortedStops.find((s) => s.stationCode === params.originCode!.toUpperCase())
      : sortedStops[0];
    const destStop = params.destinationCode
      ? sortedStops.find((s) => s.stationCode === params.destinationCode!.toUpperCase())
      : sortedStops[sortedStops.length - 1];

    if (!originStop || !destStop || originStop.stopSequence >= destStop.stopSequence) {
      throw createHttpError('Invalid origin and destination stop order for this schedule', 400);
    }

    const validSeatIds = new Set<number>();
    for (const c of train.coaches) {
      for (const s of c.seats) validSeatIds.add(s.seatId);
    }
    for (const sid of uniqueSeatIds) {
      if (!validSeatIds.has(sid)) {
        throw createHttpError(`Seat ${sid} does not belong to train ${train.trainNumber}`, 400);
      }
    }

    const segments: number[] = [];
    for (let seg = originStop.stopSequence; seg < destStop.stopSequence; seg++) {
      segments.push(seg);
    }

    const lockExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const lockToken = crypto.randomUUID();

    let trainRunId = 0;
    try {
      await withMongoTransaction(async (session) => {
        const now = new Date();
        const run = await ensureTrainRunMongo(params.scheduleId, params.travelDate, runMode, session);
        trainRunId = run.id;

        // Explicitly reclaim expired locks before checking/inserting
        await SeatAllocationModel.deleteMany(
          {
            trainRunId,
            seatId: { $in: uniqueSeatIds },
            segmentIndex: { $in: segments },
            kind: 'LOCKED',
            expiresAt: { $lte: now },
          },
          { session }
        );

        // Atomic same-user lock replacement (rolled back if new insert fails)
        await SeatAllocationModel.deleteMany(
          {
            trainRunId,
            userId,
            kind: 'LOCKED',
            seatId: { $in: uniqueSeatIds },
            segmentIndex: { $in: segments },
          },
          { session }
        );

        const docs = [];
        for (const seatId of uniqueSeatIds) {
          for (const segmentIndex of segments) {
            docs.push({
              trainRunId,
              scheduleId: params.scheduleId,
              travelDate: params.travelDate,
              seatId,
              segmentIndex,
              kind: 'LOCKED' as const,
              userId,
              lockToken,
              expiresAt: lockExpiresAt,
            });
          }
        }

        await SeatAllocationModel.insertMany(docs, { session });
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        throw createHttpError(
          'One or more selected seats are already booked or locked by another passenger',
          409,
          'CONFLICT'
        );
      }
      throw err;
    }

    return {
      lockExpiresAt: lockExpiresAt.toISOString(),
      expiresInSeconds: 300,
      lockedSeatIds: uniqueSeatIds,
      trainRunId,
      runMode,
      segmentRange: {
        fromStopSequence: originStop.stopSequence,
        toStopSequence: destStop.stopSequence,
      },
    };
  }

  async createBooking(
    userId: string,
    params: {
      scheduleId: number;
      originCode: string;
      destinationCode: string;
      travelDate: string;
      coachClass: CoachClass;
      idempotencyKey?: string;
      runMode?: RunMode;
      passengers: Array<{
        fullName: string;
        age: number;
        gender: 'MALE' | 'FEMALE' | 'OTHER';
        idType: 'AADHAAR' | 'PASSPORT' | 'PAN' | 'DRIVING_LICENSE';
        idLast4: string;
        seatId: number;
        accessibilityNeed: boolean;
      }>;
    }
  ) {
    const runMode: RunMode = params.runMode === 'SANDBOX' ? 'SANDBOX' : 'LIVE';
    if (!params.passengers || params.passengers.length < 1 || params.passengers.length > 6) {
      throw createHttpError('A booking must contain between 1 and 6 passengers', 400);
    }

    const seatIds = params.passengers.map((p) => p.seatId);
    if (new Set(seatIds).size !== seatIds.length) {
      throw createHttpError('Duplicate seat IDs in passenger list', 400);
    }

    const requestHash = computeBookingRequestHash({ ...params, runMode });

    if (params.idempotencyKey) {
      const existing = await BookingModel.findOne({
        userId,
        idempotencyKey: params.idempotencyKey,
      }).lean<IBooking>();
      if (existing) {
        if (existing.idempotencyPayloadHash && existing.idempotencyPayloadHash !== requestHash) {
          throw createHttpError(
            'Idempotency-Key already used with a different booking payload',
            409,
            'CONFLICT'
          );
        }
        return hydrateMongoBooking(existing);
      }
    }

    const sched = await ScheduleModel.findOne({ scheduleId: params.scheduleId }).lean<ISchedule>();
    if (!sched) throw createHttpError('Schedule not found', 404);

    const train = await TrainModel.findOne({ trainId: sched.trainId }).lean<ITrain>();
    if (!train) throw createHttpError('Train not found', 404);

    const origStop = sched.stops.find((s) => s.stationCode === params.originCode.toUpperCase());
    const destStop = sched.stops.find((s) => s.stationCode === params.destinationCode.toUpperCase());
    if (!origStop || !destStop || origStop.stopSequence >= destStop.stopSequence) {
      throw createHttpError('Invalid origin and destination for this schedule', 400);
    }

    const seatLookup = new Map<
      number,
      { coachCode: string; coachClass: CoachClass; coachPosition: number; seatNumber: string }
    >();
    for (const c of train.coaches) {
      for (const s of c.seats) {
        seatLookup.set(s.seatId, {
          coachCode: c.coachCode,
          coachClass: c.coachClass,
          coachPosition: c.positionIndex,
          seatNumber: s.seatNumber,
        });
      }
    }

    for (const p of params.passengers) {
      const info = seatLookup.get(p.seatId);
      if (!info) {
        throw createHttpError(`Seat ${p.seatId} does not belong to train ${train.trainNumber}`, 400);
      }
      if (info.coachClass !== params.coachClass) {
        throw createHttpError(
          `Seat ${info.coachCode}-${info.seatNumber} is in ${info.coachClass}, not ${params.coachClass}`,
          400
        );
      }
    }

    const segmentKm = computeSegmentKm(origStop.distanceKm, destStop.distanceKm);
    const distanceRatio = computeDistanceRatio(segmentKm);
    const baseFare =
      params.coachClass === 'BUSINESS'
        ? sched.baseFareBusiness
        : params.coachClass === 'EXECUTIVE'
          ? sched.baseFareExecutive
          : sched.baseFareStandard;
    const perSeatFare = computeCoachClassFareInr(baseFare, distanceRatio);
    const seatFares = params.passengers.map(() => perSeatFare);
    const fareBreakdown = computeBookingFareBreakdown(seatFares);

    const segments: number[] = [];
    for (let seg = origStop.stopSequence; seg < destStop.stopSequence; seg++) {
      segments.push(seg);
    }

    let createdBooking: IBooking | null = null;

    try {
      await withMongoTransaction(async (session) => {
        const now = new Date();

        if (params.idempotencyKey) {
          const existingInTx = await BookingModel.findOne(
            { userId, idempotencyKey: params.idempotencyKey },
            undefined,
            { session }
          ).lean<IBooking>();
          if (existingInTx) {
            if (
              existingInTx.idempotencyPayloadHash &&
              existingInTx.idempotencyPayloadHash !== requestHash
            ) {
              throw createHttpError(
                'Idempotency-Key already used with a different booking payload',
                409,
                'CONFLICT'
              );
            }
            createdBooking = existingInTx;
            return;
          }
        }

        const run = await ensureTrainRunMongo(params.scheduleId, params.travelDate, runMode, session);
        const trainRunId = run.id;

        // Explicitly reclaim expired locks
        await SeatAllocationModel.deleteMany(
          {
            trainRunId,
            seatId: { $in: seatIds },
            segmentIndex: { $in: segments },
            kind: 'LOCKED',
            expiresAt: { $lte: now },
          },
          { session }
        );

        const bookingId = crypto.randomUUID();
        const bookingRef = generateBookingRef();
        const ticketId = crypto.randomUUID();
        const ticketCode = `TKT${bookingRef}`;
        const issuedAt = new Date();

        // Check & transition LOCKED -> BOOKED (or insert BOOKED if unallocated)
        const existingAllocs = await SeatAllocationModel.find(
          {
            trainRunId,
            seatId: { $in: seatIds },
            segmentIndex: { $in: segments },
          },
          undefined,
          { session }
        ).lean();

        const allocMap = new Map(
          existingAllocs.map((a) => [`${a.seatId}:${a.segmentIndex}`, a])
        );

        const toInsert: Array<Record<string, unknown>> = [];
        for (const seatId of seatIds) {
          for (const seg of segments) {
            const existingAlloc = allocMap.get(`${seatId}:${seg}`);
            if (!existingAlloc) {
              toInsert.push({
                trainRunId,
                scheduleId: params.scheduleId,
                travelDate: params.travelDate,
                seatId,
                segmentIndex: seg,
                kind: 'BOOKED',
                userId,
                bookingId,
              });
            } else if (existingAlloc.kind === 'BOOKED') {
              throw createHttpError(
                'One or more selected seats are already booked for this segment',
                409,
                'CONFLICT'
              );
            } else if (existingAlloc.userId !== userId) {
              throw createHttpError(
                'One or more selected seats are currently locked by another passenger',
                409,
                'CONFLICT'
              );
            } else {
              // Conditionally transition LOCKED -> BOOKED, explicitly unsetting expiresAt & lockToken
              const upd = await SeatAllocationModel.updateOne(
                {
                  _id: existingAlloc._id,
                  kind: 'LOCKED',
                  userId,
                  expiresAt: { $gt: now },
                },
                {
                  $set: { kind: 'BOOKED', bookingId },
                  $unset: { expiresAt: 1, lockToken: 1 },
                },
                { session }
              );
              if (upd.matchedCount !== 1 || upd.modifiedCount !== 1) {
                throw createHttpError(
                  'Seat lock expired or changed during confirmation',
                  409,
                  'CONFLICT'
                );
              }
            }
          }
        }

        if (toInsert.length > 0) {
          await SeatAllocationModel.insertMany(toInsert, { session });
        }

        const seatLabels = params.passengers.map((p) => {
          const info = seatLookup.get(p.seatId)!;
          return `${info.coachCode}-${info.seatNumber}`;
        });

        const { qrPayload, qrSignature } = createSignedQrTicket({
          v: 1,
          ticketCode,
          bookingRef,
          trainNumber: train.trainNumber,
          originCode: origStop.stationCode,
          destinationCode: destStop.stationCode,
          travelDate: params.travelDate,
          seats: seatLabels,
          issuedAt: issuedAt.toISOString(),
        });

        const [doc] = await BookingModel.create(
          [
            {
              _id: bookingId,
              bookingRef,
              userId,
              scheduleId: params.scheduleId,
              trainId: train.trainId,
              trainRunId,
              runMode,
              originStationId: origStop.stationId,
              destinationStationId: destStop.stationId,
              originCode: origStop.stationCode,
              destinationCode: destStop.stationCode,
              originStopSequence: origStop.stopSequence,
              destinationStopSequence: destStop.stopSequence,
              travelDate: params.travelDate,
              coachClass: params.coachClass,
              journeyState: 'BOOKED',
              totalFareInr: fareBreakdown.totalFareInr,
              fareBreakdown,
              assignedPlatform: origStop.defaultPlatform,
              boardingGate: origStop.defaultGate,
              boardingStatus: 'NOT_STARTED',
              paymentStatus: 'CONFIRMED',
              assistanceRequested: params.passengers.some((p) => p.accessibilityNeed),
              assistanceNote: null,
              ...(params.idempotencyKey
                ? {
                    idempotencyKey: params.idempotencyKey,
                    idempotencyPayloadHash: requestHash,
                  }
                : {}),
              currentCheckpoint: 'NONE',
              passengers: params.passengers.map((p, idx) => {
                const info = seatLookup.get(p.seatId)!;
                return {
                  passengerId: crypto.randomUUID(),
                  fullName: p.fullName.trim(),
                  age: p.age,
                  gender: p.gender,
                  idType: p.idType,
                  idLast4: p.idLast4,
                  seatId: p.seatId,
                  coachCode: info.coachCode,
                  coachPosition: info.coachPosition,
                  seatNumber: info.seatNumber,
                  passengerFareInr: seatFares[idx] ?? perSeatFare,
                  accessibilityNeed: Boolean(p.accessibilityNeed),
                };
              }),
              ticket: {
                ticketId,
                ticketCode,
                qrPayload,
                qrSignature,
                status: 'VALID',
                issuedAt,
                validatedAt: null,
              },
            },
          ],
          { session }
        );

        createdBooking = doc.toObject();

        await recordMongoJourneyHistory(session, {
          bookingId,
          fromState: null,
          toState: 'BOOKED',
          reason: 'Booking confirmed',
          triggeredBy: `USER:${userId}`,
        });

        await createMongoNotificationInTx(session, {
          userId,
          bookingId,
          trainId: train.trainId,
          trainRunId,
          eventType: 'BOOKING_CONFIRMED',
          title: `Booking ${bookingRef} Confirmed`,
          body: `Train ${train.trainNumber} (${origStop.stationCode} → ${destStop.stationCode}) on ${params.travelDate}.`,
          dedupeKey: `booking:confirmed:${bookingId}`,
          priority: 'HIGH',
          metadata: { bookingRef, trainNumber: train.trainNumber },
        });

        await scheduleMongoBookingRemindersInTx(session, {
          userId,
          bookingId,
          trainId: train.trainId,
          trainRunId,
          bookingRef,
          trainNumber: train.trainNumber,
          originCode: origStop.stationCode,
          travelDate: params.travelDate,
          departureTimeIst: origStop.scheduledDeparture,
        });

        await enqueueMongoOutboxEvent(session, {
          aggregateType: 'BOOKING',
          aggregateId: bookingId,
          eventType: 'BOOKING_CREATED',
          targetRooms: [`user:${userId}`, 'operations', `run:${trainRunId}`],
          payload: {
            bookingId,
            bookingRef,
            userId,
            scheduleId: params.scheduleId,
            trainRunId,
            runMode,
          },
        });
      });
    } catch (err: unknown) {
      if (isUnknownCommitResultError(err)) {
        if (params.idempotencyKey) {
          const reconciled = await BookingModel.findOne({
            userId,
            idempotencyKey: params.idempotencyKey,
          }).lean<IBooking>();
          if (reconciled) {
            if (
              reconciled.idempotencyPayloadHash &&
              reconciled.idempotencyPayloadHash !== requestHash
            ) {
              throw createHttpError(
                'Idempotency-Key already used with a different booking payload',
                409,
                'CONFLICT'
              );
            }
            return hydrateMongoBooking(reconciled);
          }
        }
        throw createHttpError(
          'Transaction commit outcome is unknown; verify booking status before retrying',
          503,
          'COMMIT_OUTCOME_UNKNOWN'
        );
      }

      if ((err as { code?: number })?.code === 11000) {
        if (params.idempotencyKey) {
          const raced = await BookingModel.findOne({
            userId,
            idempotencyKey: params.idempotencyKey,
          }).lean<IBooking>();
          if (raced) {
            if (raced.idempotencyPayloadHash && raced.idempotencyPayloadHash !== requestHash) {
              throw createHttpError(
                'Idempotency-Key already used with a different booking payload',
                409,
                'CONFLICT'
              );
            }
            return hydrateMongoBooking(raced);
          }
        }
        throw createHttpError(
          'One or more selected seats are already booked or locked',
          409,
          'CONFLICT'
        );
      }
      throw err;
    }

    return hydrateMongoBooking(createdBooking!);
  }

  async listUserBookings(userId: string) {
    const docs = await BookingModel.find({ userId })
      .sort({ createdAt: -1 })
      .lean<IBooking[]>();
    return Promise.all(docs.map((b) => hydrateMongoBooking(b)));
  }

  async getBookingDetail(bookingId: string, userId: string, isOps = false) {
    const doc = await BookingModel.findOne({
      _id: bookingId,
      ...(!isOps ? { userId } : {}),
    }).lean<IBooking>();
    if (!doc) return null;
    return hydrateMongoBooking(doc);
  }

  async cancelBooking(bookingId: string, userId: string, isOps = false) {
    let updated: IBooking | null = null;
    await withMongoTransaction(async (session) => {
      const existing = await BookingModel.findOne(
        { _id: bookingId, ...(!isOps ? { userId } : {}) },
        undefined,
        { session }
      ).lean<IBooking>();

      if (!existing) {
        throw createHttpError('Booking not found', 404);
      }
      if (existing.journeyState === 'CANCELLED') {
        throw createHttpError('Booking is already cancelled', 400);
      }
      if (!['BOOKED', 'AT_STATION', 'BOARDING'].includes(existing.journeyState)) {
        throw createHttpError(
          `Cannot cancel booking in state ${existing.journeyState}`,
          400
        );
      }

      const prevState: JourneyState = existing.journeyState;
      const doc = await BookingModel.findOneAndUpdate(
        {
          _id: bookingId,
          journeyState: prevState,
        },
        {
          $set: {
            journeyState: 'CANCELLED',
            'ticket.status': 'CANCELLED',
          },
        },
        { session, returnDocument: 'after' }
      ).lean<IBooking>();

      if (!doc) {
        throw createHttpError('Booking state changed concurrently', 409, 'CONFLICT');
      }
      updated = doc;

      // Release ONLY matching BOOKED allocations for this booking
      await SeatAllocationModel.deleteMany(
        { bookingId, kind: 'BOOKED' },
        { session }
      );

      await cancelMongoBookingRemindersInTx(session, bookingId);

      await recordMongoJourneyHistory(session, {
        bookingId,
        fromState: prevState,
        toState: 'CANCELLED',
        reason: 'Cancelled by user',
        triggeredBy: `USER:${userId}`,
      });

      await createMongoNotificationInTx(session, {
        userId: doc.userId,
        bookingId,
        trainId: doc.trainId ?? null,
        trainRunId: doc.trainRunId,
        eventType: 'BOOKING_CANCELLED',
        title: `Booking ${doc.bookingRef} Cancelled`,
        body: `Your booking ${doc.bookingRef} has been cancelled and seats released.`,
        dedupeKey: `booking:cancelled:${bookingId}`,
        priority: 'NORMAL',
      });

      await enqueueMongoOutboxEvent(session, {
        aggregateType: 'BOOKING',
        aggregateId: bookingId,
        eventType: 'BOOKING_CANCELLED',
        targetRooms: [`user:${doc.userId}`, 'operations', `run:${doc.trainRunId}`],
        payload: { bookingId, bookingRef: doc.bookingRef, trainRunId: doc.trainRunId },
      });
    });

    return hydrateMongoBooking(updated!);
  }

  async arriveAtStation(bookingId: string, userId: string) {
    let updated: IBooking | null = null;
    await withMongoTransaction(async (session) => {
      const existing = await BookingModel.findOne(
        { _id: bookingId, userId },
        undefined,
        { session }
      ).lean<IBooking>();
      if (!existing) return;
      if (existing.journeyState !== 'BOOKED') {
        throw createHttpError(
          `Cannot mark arrival from state ${existing.journeyState}`,
          400
        );
      }

      const doc = await BookingModel.findOneAndUpdate(
        { _id: bookingId, userId, journeyState: 'BOOKED' },
        { $set: { journeyState: 'AT_STATION', currentCheckpoint: 'AT_ENTRANCE', checkpointUpdatedAt: new Date() } },
        { session, returnDocument: 'after' }
      ).lean<IBooking>();
      if (!doc) throw createHttpError('Booking state changed concurrently', 409, 'CONFLICT');
      updated = doc;

      await recordMongoJourneyHistory(session, {
        bookingId,
        fromState: 'BOOKED',
        toState: 'AT_STATION',
        reason: 'Passenger arrived at station',
        triggeredBy: `USER:${userId}`,
      });
    });

    return updated ? hydrateMongoBooking(updated) : null;
  }

  async requestAssistance(bookingId: string, userId: string, note?: string) {
    const doc = await BookingModel.findOneAndUpdate(
      { _id: bookingId, userId },
      { $set: { assistanceRequested: true, assistanceNote: note ?? null } },
      { returnDocument: 'after' }
    ).lean<IBooking>();
    if (!doc) throw createHttpError('Booking not found', 404);
    return hydrateMongoBooking(doc);
  }

  async getTicketForBooking(bookingId: string, userId: string) {
    const doc = await BookingModel.findOne({ _id: bookingId, userId })
      .select({ ticket: 1, bookingRef: 1 })
      .lean<IBooking>();
    if (!doc || !doc.ticket) return null;
    return {
      id: doc.ticket.ticketId,
      ticketCode: doc.ticket.ticketCode,
      qrPayload: doc.ticket.qrPayload,
      qrSignature: doc.ticket.qrSignature,
      status: doc.ticket.status,
      issuedAt: doc.ticket.issuedAt,
      validatedAt: doc.ticket.validatedAt ?? null,
    };
  }

  async boardBooking(bookingId: string, operatorUserId: string) {
    const { mongoGateControlService } = await import('../railway-operations/gateControl.mongo.service');
    return mongoGateControlService.boardBooking(bookingId, operatorUserId);
  }

  async verifyTicketReadOnly(qrPayload: string, _userOrSchedule?: unknown) {
    const expectedScheduleId = typeof _userOrSchedule === 'number' ? _userOrSchedule : undefined;
    const check = verifySignedQrTicket(qrPayload);
    if (!check.valid || !check.data) {
      return {
        status: 400,
        body: {
          valid: false,
          code: check.tampered ? 'TAMPERED_TICKET' : 'INVALID_TICKET',
          message: check.reason || 'Invalid QR ticket',
        },
      };
    }

    const booking = await BookingModel.findOne({
      'ticket.ticketCode': check.data.ticketCode,
    }).lean<IBooking>();

    if (!booking || !booking.ticket) {
      return {
        status: 404,
        body: { valid: false, code: 'INVALID_TICKET', message: 'Ticket not found' },
      };
    }
    if (booking.ticket.qrSignature !== check.signature) {
      return {
        status: 400,
        body: { valid: false, code: 'TAMPERED_TICKET', message: 'Signature mismatch' },
      };
    }
    if (booking.journeyState === 'CANCELLED' || booking.ticket.status === 'CANCELLED') {
      return {
        status: 409,
        body: { valid: false, code: 'CANCELLED_BOOKING', message: 'Booking cancelled' },
      };
    }
    if (expectedScheduleId && booking.scheduleId !== expectedScheduleId) {
      return {
        status: 409,
        body: { valid: false, code: 'WRONG_TRAIN', message: 'Ticket belongs to another train' },
      };
    }

    return {
      status: 200,
      body: {
        valid: true,
        code: booking.ticket.status === 'USED' ? 'ALREADY_BOARDED' : 'VALID_TICKET',
        bookingRef: booking.bookingRef,
        ticketCode: booking.ticket.ticketCode,
        journeyState: booking.journeyState,
      },
    };
  }
}

export const mongoReservationService = new MongoReservationService();
