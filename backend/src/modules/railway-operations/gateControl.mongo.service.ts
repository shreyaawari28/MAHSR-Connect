import crypto from 'node:crypto';
import { JourneyState } from '@pravaha/contracts';
import { withMongoTransaction } from '../../db/connection';
import {
  BoardingRecordModel,
  BookingModel,
  IBoardingRecord,
  IBooking,
  ITrain,
  ITrainRun,
  TrainModel,
  TrainRunModel,
} from '../../db/models';
import {
  createMongoNotificationInTx,
  enqueueMongoOutboxEvent,
  recordMongoJourneyHistory,
} from '../../db/outbox.mongo';
import { verifySignedQrTicket } from '../reservation-ticketing/qrTicket';
import { hydrateMongoBooking } from '../reservation-ticketing/reservation.mongo.service';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export class MongoGateControlService {
  async scanGateTicket(
    body: {
      qrPayload?: string;
      bookingRef?: string;
      expectedScheduleId?: number;
      gateId?: string;
      gateStationCode?: string;
      autoOpenBoarding?: boolean;
    },
    operatorUserId: string
  ) {
    let lookupBy: 'bookingRef' | 'ticketCode' = 'bookingRef';
    let lookupVal = body.bookingRef?.trim().toUpperCase() || '';
    let verifiedSignature: string | undefined;

    if (body.qrPayload?.trim()) {
      const qrCheck = verifySignedQrTicket(body.qrPayload.trim());
      if (!qrCheck.valid || !qrCheck.data) {
        return {
          status: 400,
          body: {
            valid: false,
            code: qrCheck.tampered ? 'TAMPERED_TICKET' : 'INVALID_TICKET',
            message: qrCheck.reason || 'Invalid QR ticket payload',
          },
        };
      }
      lookupBy = 'ticketCode';
      lookupVal = qrCheck.data.ticketCode;
      verifiedSignature = qrCheck.signature;
    }

    if (!lookupVal) {
      return {
        status: 400,
        body: {
          valid: false,
          code: 'INVALID_TICKET',
          message: 'QR payload or booking reference is required',
        },
      };
    }

    type ScanOutcome =
      | { outcome: 'INVALID_TICKET' | 'TAMPERED_TICKET' | 'CANCELLED_BOOKING' | 'WRONG_TRAIN' | 'NOT_ELIGIBLE_FOR_BOARDING' | 'ALREADY_BOARDED'; message: string; booking?: IBooking; trainNumber?: string }
      | { outcome: 'VALID_TICKET'; booking: IBooking; trainNumber: string; gateUsed: string };

    let result: ScanOutcome;

    try {
      result = await withMongoTransaction(async (session): Promise<ScanOutcome> => {
        const filter =
          lookupBy === 'ticketCode'
            ? { 'ticket.ticketCode': lookupVal }
            : { bookingRef: lookupVal };

        const b = await BookingModel.findOne(filter, undefined, { session }).lean<IBooking>();
        if (!b || !b.ticket) {
          return { outcome: 'INVALID_TICKET', message: 'Ticket or booking reference not found' };
        }

        const train = await TrainModel.findOne(
          { trainId: b.trainId },
          { trainNumber: 1 },
          { session }
        ).lean<ITrain>();
        const trainNumber = train?.trainNumber ?? '';

        if (verifiedSignature && b.ticket.qrSignature !== verifiedSignature) {
          return {
            outcome: 'TAMPERED_TICKET',
            message: 'Tampered QR ticket: cryptographic signature mismatch',
            booking: b,
            trainNumber,
          };
        }

        if (b.journeyState === 'CANCELLED' || b.ticket.status === 'CANCELLED') {
          return {
            outcome: 'CANCELLED_BOOKING',
            message: `Booking ${b.bookingRef} has been cancelled`,
            booking: b,
            trainNumber,
          };
        }

        if (body.expectedScheduleId && b.scheduleId !== body.expectedScheduleId) {
          return {
            outcome: 'WRONG_TRAIN',
            message: `Ticket is for Train ${trainNumber} (${b.originCode}→${b.destinationCode}), not the selected gate train`,
            booking: b,
            trainNumber,
          };
        }

        if (
          body.gateStationCode &&
          body.gateStationCode.trim().toUpperCase() !== b.originCode
        ) {
          return {
            outcome: 'NOT_ELIGIBLE_FOR_BOARDING',
            message: `Ticket boards at ${b.originCode}, not gate station ${body.gateStationCode.trim().toUpperCase()}`,
            booking: b,
            trainNumber,
          };
        }

        if (
          b.ticket.status === 'USED' ||
          ['ONBOARD', 'ARRIVING', 'COMPLETED'].includes(b.journeyState)
        ) {
          return {
            outcome: 'ALREADY_BOARDED',
            message: `Booking ${b.bookingRef} has already been boarded`,
            booking: b,
            trainNumber,
          };
        }

        const trainRun = await TrainRunModel.findOne(
          { trainRunId: b.trainRunId },
          undefined,
          { session }
        ).lean<ITrainRun>();

        const originStop = trainRun?.stops.find((s) => s.stopSequence === b.originStopSequence);
        const stopWindow = originStop?.boardingWindowStatus ?? 'NOT_OPEN';
        const effectiveBoardingOpen =
          b.boardingStatus === 'OPEN' ||
          trainRun?.boardingStatus === 'OPEN' ||
          stopWindow === 'OPEN' ||
          stopWindow === 'CLOSING_SOON' ||
          Boolean(body.autoOpenBoarding);

        if (!effectiveBoardingOpen && !['AT_STATION', 'BOARDING'].includes(b.journeyState)) {
          // Allow gate boarding when autoOpenBoarding is true or booking is eligible
          // Otherwise preserve existing NOT_ELIGIBLE_FOR_BOARDING guard
          if (stopWindow === 'CLOSED') {
            return {
              outcome: 'NOT_ELIGIBLE_FOR_BOARDING',
              message: `Boarding window is closed for ${b.bookingRef}`,
              booking: b,
              trainNumber,
            };
          }
        }

        const now = new Date();
        const prevState: JourneyState = b.journeyState;
        const gateUsed = body.gateId?.trim() || b.boardingGate;

        const updatedBooking = await BookingModel.findOneAndUpdate(
          {
            _id: b._id,
            journeyState: { $in: ['BOOKED', 'AT_STATION', 'BOARDING'] },
            'ticket.status': 'VALID',
          },
          {
            $set: {
              journeyState: 'ONBOARD',
              boardingStatus: 'COMPLETED',
              currentCheckpoint: 'BOARDED',
              checkpointUpdatedAt: now,
              'ticket.status': 'USED',
              'ticket.validatedAt': now,
            },
          },
          { session, returnDocument: 'after' }
        ).lean<IBooking>();

        if (!updatedBooking) {
          return {
            outcome: 'ALREADY_BOARDED',
            message: `Booking ${b.bookingRef} was already boarded or cancelled concurrently`,
            booking: b,
            trainNumber,
          };
        }

        await BoardingRecordModel.create(
          [
            {
              _id: crypto.randomUUID(),
              bookingId: b._id,
              ticketId: b.ticket.ticketId,
              trainRunId: b.trainRunId,
              boardedAt: now,
              gateScanned: gateUsed,
              platformUsed: b.assignedPlatform,
              verifiedBy: `OPS_SCAN:${operatorUserId}`,
            } satisfies IBoardingRecord,
          ],
          { session }
        );

        await recordMongoJourneyHistory(session, {
          bookingId: b._id,
          fromState: prevState,
          toState: 'ONBOARD',
          reason: `Gate QR verified at ${gateUsed}`,
          triggeredBy: `OPS:${operatorUserId}`,
        });

        await createMongoNotificationInTx(session, {
          userId: b.userId,
          bookingId: b._id,
          trainId: b.trainId ?? null,
          trainRunId: b.trainRunId,
          eventType: 'PASSENGER_BOARDED',
          title: `Boarded Train ${trainNumber}`,
          body: `Your ticket for ${b.bookingRef} was verified at gate ${gateUsed}. Have a pleasant journey!`,
          dedupeKey: `boarding:onboard:${b._id}`,
          priority: 'HIGH',
        });

        await enqueueMongoOutboxEvent(session, {
          aggregateType: 'BOOKING',
          aggregateId: b._id,
          eventType: 'PASSENGER_BOARDED',
          targetRooms: [`user:${b.userId}`, 'operations', `run:${b.trainRunId}`],
          payload: {
            bookingId: b._id,
            bookingRef: b.bookingRef,
            trainRunId: b.trainRunId,
            gateScanned: gateUsed,
          },
        });

        return {
          outcome: 'VALID_TICKET',
          booking: updatedBooking,
          trainNumber,
          gateUsed,
        };
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        return {
          status: 409,
          body: {
            valid: false,
            code: 'ALREADY_BOARDED',
            message: 'Ticket has already been boarded',
          },
        };
      }
      throw err;
    }

    if (result.outcome !== 'VALID_TICKET') {
      const status =
        result.outcome === 'ALREADY_BOARDED'
          ? 409
          : result.outcome === 'TAMPERED_TICKET' || result.outcome === 'INVALID_TICKET'
            ? 400
            : 409;
      return {
        status,
        body: {
          valid: false,
          code: result.outcome,
          message: result.message,
          bookingRef: result.booking?.bookingRef,
          trainNumber: result.trainNumber,
        },
      };
    }

    return {
      status: 200,
      body: {
        valid: true,
        code: 'VALID_TICKET',
        message: `Passenger boarded at ${result.gateUsed}`,
        booking: await hydrateMongoBooking(result.booking),
      },
    };
  }

  async boardBooking(bookingId: string, operatorUserId: string) {
    const existing = await BookingModel.findById(bookingId).lean<IBooking>();
    if (!existing) throw createHttpError('Booking not found', 404);
    const scanRes = await this.scanGateTicket(
      { bookingRef: existing.bookingRef, autoOpenBoarding: true },
      operatorUserId
    );
    if (scanRes.status !== 200 || !('booking' in scanRes.body)) {
      throw createHttpError(scanRes.body.message || 'Boarding failed', scanRes.status);
    }
    return scanRes.body.booking;
  }
}

export const mongoGateControlService = new MongoGateControlService();
