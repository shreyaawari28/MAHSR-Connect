import crypto from 'node:crypto';
import {
  CoachClass,
  computeBookingFareBreakdown,
  computeCoachClassFareInr,
  computeDistanceRatio,
  computeSegmentKm,
  JourneyState,
} from '@pravaha/contracts';
import { withMongoTransaction } from '../../db/connection';
import {
  BookingModel,
  IBooking,
  IJourneyRecoveryOffer,
  ISchedule,
  ITrain,
  ITrainRun,
  JourneyRecoveryOfferModel,
  ScheduleModel,
  SeatAllocationModel,
  TrainModel,
  TrainRunModel,
} from '../../db/models';
import {
  cancelMongoBookingRemindersInTx,
  createMongoNotificationInTx,
  enqueueMongoOutboxEvent,
  recordMongoJourneyHistory,
} from '../../db/outbox.mongo';
import { createSignedQrTicket } from '../reservation-ticketing/qrTicket';
import { hydrateMongoBooking } from '../reservation-ticketing/reservation.mongo.service';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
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

export class MongoRecoveryService {
  async executeRecoverySwap(offerId: string, userId: string) {
    let replacementBooking: IBooking | null = null;
    let alreadyAccepted = false;

    await withMongoTransaction(async (session) => {
      const now = new Date();
      const offer = await JourneyRecoveryOfferModel.findOne(
        { _id: offerId, userId },
        undefined,
        { session }
      ).lean<IJourneyRecoveryOffer>();

      if (!offer) {
        throw createHttpError('Recovery offer not found', 404);
      }

      // Idempotent repeated acceptance
      if (offer.status === 'ACCEPTED' && offer.confirmedBookingId) {
        const existingReplacement = await BookingModel.findById(
          offer.confirmedBookingId,
          undefined,
          { session }
        ).lean<IBooking>();
        if (existingReplacement) {
          replacementBooking = existingReplacement;
          alreadyAccepted = true;
          return;
        }
      }

      if (offer.status !== 'OFFERED') {
        throw createHttpError(`Recovery offer is in state ${offer.status}`, 400);
      }
      if (offer.expiresAt <= now) {
        throw createHttpError('Recovery offer has expired', 400);
      }
      if (!offer.candidateTrainRunId || !offer.candidateScheduleId) {
        throw createHttpError('Recovery offer does not have a candidate train run', 400);
      }

      const origBooking = await BookingModel.findOne(
        { _id: offer.bookingId, userId },
        undefined,
        { session }
      ).lean<IBooking>();

      if (!origBooking) {
        throw createHttpError('Original booking not found', 404);
      }
      if (!['BOOKED', 'AT_STATION', 'BOARDING'].includes(origBooking.journeyState)) {
        throw createHttpError(
          `Cannot swap booking in state ${origBooking.journeyState}`,
          400
        );
      }

      const [candRun, candSched] = await Promise.all([
        TrainRunModel.findOne({ trainRunId: offer.candidateTrainRunId }, undefined, { session }).lean<ITrainRun>(),
        ScheduleModel.findOne({ scheduleId: offer.candidateScheduleId }, undefined, { session }).lean<ISchedule>(),
      ]);

      if (!candRun || !candSched) {
        throw createHttpError('Candidate train run or schedule not found', 404);
      }

      const candTrain = await TrainModel.findOne(
        { trainId: candSched.trainId },
        undefined,
        { session }
      ).lean<ITrain>();
      if (!candTrain) {
        throw createHttpError('Candidate train not found', 404);
      }

      const origStop = candSched.stops.find((s) => s.stationCode === origBooking.originCode);
      const destStop = candSched.stops.find((s) => s.stationCode === origBooking.destinationCode);
      if (!origStop || !destStop || origStop.stopSequence >= destStop.stopSequence) {
        throw createHttpError('Candidate train does not serve the original route', 400);
      }

      const targetClass: CoachClass = offer.recommendedClass ?? origBooking.coachClass;
      const segments: number[] = [];
      for (let seg = origStop.stopSequence; seg < destStop.stopSequence; seg++) {
        segments.push(seg);
      }

      // Explicitly reclaim expired locks on candidate run
      await SeatAllocationModel.deleteMany(
        {
          trainRunId: candRun.trainRunId,
          segmentIndex: { $in: segments },
          kind: 'LOCKED',
          expiresAt: { $lte: now },
        },
        { session }
      );

      const occupied = await SeatAllocationModel.find(
        {
          trainRunId: candRun.trainRunId,
          segmentIndex: { $in: segments },
        },
        { seatId: 1 },
        { session }
      ).lean<Array<{ seatId: number }>>();
      const occupiedSet = new Set(occupied.map((o) => o.seatId));

      const availableSeats: Array<{
        seatId: number;
        coachCode: string;
        coachPosition: number;
        seatNumber: string;
      }> = [];
      for (const c of candTrain.coaches) {
        if (c.coachClass !== targetClass) continue;
        for (const s of c.seats) {
          if (!occupiedSet.has(s.seatId)) {
            availableSeats.push({
              seatId: s.seatId,
              coachCode: c.coachCode,
              coachPosition: c.positionIndex,
              seatNumber: s.seatNumber,
            });
          }
          if (availableSeats.length >= origBooking.passengers.length) break;
        }
        if (availableSeats.length >= origBooking.passengers.length) break;
      }

      if (availableSeats.length < origBooking.passengers.length) {
        throw createHttpError('Insufficient available seats on candidate train for recovery swap', 409);
      }

      const newBookingId = crypto.randomUUID();
      const newBookingRef = generateBookingRef();
      const newTicketId = crypto.randomUUID();
      const newTicketCode = `TKT${newBookingRef}`;
      const issuedAt = now;

      const allocDocs = [];
      for (const st of availableSeats) {
        for (const seg of segments) {
          allocDocs.push({
            trainRunId: candRun.trainRunId,
            scheduleId: candSched.scheduleId,
            travelDate: candRun.runDate,
            seatId: st.seatId,
            segmentIndex: seg,
            kind: 'BOOKED' as const,
            userId,
            bookingId: newBookingId,
          });
        }
      }
      await SeatAllocationModel.insertMany(allocDocs, { session });

      const segmentKm = computeSegmentKm(origStop.distanceKm, destStop.distanceKm);
      const distanceRatio = computeDistanceRatio(segmentKm);
      const baseFare =
        targetClass === 'BUSINESS'
          ? candSched.baseFareBusiness
          : targetClass === 'EXECUTIVE'
            ? candSched.baseFareExecutive
            : candSched.baseFareStandard;
      const perSeatFare = computeCoachClassFareInr(baseFare, distanceRatio);
      const seatFares = origBooking.passengers.map(() => perSeatFare);
      const fareBreakdown = computeBookingFareBreakdown(seatFares);

      const { qrPayload, qrSignature } = createSignedQrTicket({
        v: 1,
        ticketCode: newTicketCode,
        bookingRef: newBookingRef,
        trainNumber: candTrain.trainNumber,
        originCode: origStop.stationCode,
        destinationCode: destStop.stationCode,
        travelDate: candRun.runDate,
        seats: availableSeats.map((s) => `${s.coachCode}-${s.seatNumber}`),
        issuedAt: issuedAt.toISOString(),
      });

      const [newDoc] = await BookingModel.create(
        [
          {
            _id: newBookingId,
            bookingRef: newBookingRef,
            userId,
            scheduleId: candSched.scheduleId,
            trainId: candTrain.trainId,
            trainRunId: candRun.trainRunId,
            runMode: candRun.runMode,
            originStationId: origStop.stationId,
            destinationStationId: destStop.stationId,
            originCode: origStop.stationCode,
            destinationCode: destStop.stationCode,
            originStopSequence: origStop.stopSequence,
            destinationStopSequence: destStop.stopSequence,
            travelDate: candRun.runDate,
            coachClass: targetClass,
            journeyState: 'BOOKED',
            totalFareInr: fareBreakdown.totalFareInr,
            fareBreakdown,
            assignedPlatform: origStop.defaultPlatform,
            boardingGate: origStop.defaultGate,
            boardingStatus: 'NOT_STARTED',
            paymentStatus: 'CONFIRMED',
            assistanceRequested: origBooking.assistanceRequested,
            assistanceNote: origBooking.assistanceNote ?? null,
            currentCheckpoint: 'NONE',
            passengers: origBooking.passengers.map((p, idx) => ({
              passengerId: crypto.randomUUID(),
              fullName: p.fullName,
              age: p.age,
              gender: p.gender,
              idType: p.idType,
              idLast4: p.idLast4,
              seatId: availableSeats[idx].seatId,
              coachCode: availableSeats[idx].coachCode,
              coachPosition: availableSeats[idx].coachPosition,
              seatNumber: availableSeats[idx].seatNumber,
              passengerFareInr: seatFares[idx] ?? perSeatFare,
              accessibilityNeed: p.accessibilityNeed,
            })),
            ticket: {
              ticketId: newTicketId,
              ticketCode: newTicketCode,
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
      replacementBooking = newDoc.toObject();

      // Cancel original booking & release its BOOKED allocations
      const prevState: JourneyState = origBooking.journeyState;
      await BookingModel.updateOne(
        { _id: origBooking._id, journeyState: prevState },
        { $set: { journeyState: 'CANCELLED', 'ticket.status': 'CANCELLED' } },
        { session }
      );
      await SeatAllocationModel.deleteMany(
        { bookingId: origBooking._id, kind: 'BOOKED' },
        { session }
      );
      await cancelMongoBookingRemindersInTx(session, origBooking._id);

      await JourneyRecoveryOfferModel.updateOne(
        { _id: offer._id, status: 'OFFERED' },
        { $set: { status: 'ACCEPTED', confirmedBookingId: newBookingId } },
        { session }
      );

      await recordMongoJourneyHistory(session, {
        bookingId: origBooking._id,
        fromState: prevState,
        toState: 'CANCELLED',
        reason: `Swapped via recovery offer ${offer._id} to ${newBookingRef}`,
        triggeredBy: `USER:${userId}`,
      });
      await recordMongoJourneyHistory(session, {
        bookingId: newBookingId,
        fromState: null,
        toState: 'BOOKED',
        reason: `Created via recovery swap from ${origBooking.bookingRef}`,
        triggeredBy: `USER:${userId}`,
      });

      await createMongoNotificationInTx(session, {
        userId,
        bookingId: newBookingId,
        trainId: candTrain.trainId,
        trainRunId: candRun.trainRunId,
        eventType: 'RECOVERY_SWAP_COMPLETED',
        title: `Recovery Rebooking ${newBookingRef} Confirmed`,
        body: `Swapped from ${origBooking.bookingRef} to Train ${candTrain.trainNumber}.`,
        dedupeKey: `recovery:swap:${offer._id}`,
        priority: 'HIGH',
      });

      await enqueueMongoOutboxEvent(session, {
        aggregateType: 'BOOKING',
        aggregateId: newBookingId,
        eventType: 'RECOVERY_SWAP_COMPLETED',
        targetRooms: [`user:${userId}`, 'operations', `run:${candRun.trainRunId}`],
        payload: {
          offerId: offer._id,
          originalBookingId: origBooking._id,
          replacementBookingId: newBookingId,
          replacementBookingRef: newBookingRef,
        },
      });
    });

    return {
      alreadyAccepted,
      booking: await hydrateMongoBooking(replacementBooking!),
    };
  }
}

export const mongoRecoveryService = new MongoRecoveryService();
