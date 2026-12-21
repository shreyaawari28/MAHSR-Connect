import crypto from 'node:crypto';
import {
  BookingModel,
  IBooking,
  IJourneyShareLink,
  ITrainRun,
  JourneyShareLinkModel,
  TrainModel,
  TrainRunModel,
} from '../../db/models';

export class MongoJourneySharingService {
  async createShareLink(
    bookingId: string,
    userId: string,
    payload: { label?: string; expiresInHours?: number },
    publicOrigin: string
  ) {
    const booking = await BookingModel.findOne({ _id: bookingId, userId }).lean<IBooking>();
    if (!booking) {
      const err = new Error('Booking not found') as Error & { statusCode: number };
      err.statusCode = 404;
      throw err;
    }

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const hours = Math.min(72, Math.max(1, payload.expiresInHours ?? 12));
    const expiresAt = new Date(Date.now() + hours * 3600_000);

    const doc = await JourneyShareLinkModel.create({
      _id: crypto.randomUUID(),
      bookingId,
      createdByUserId: userId,
      tokenHash,
      label: payload.label ?? 'Live Journey Share',
      expiresAt,
      createdAt: new Date(),
    });

    return {
      shareLink: {
        id: doc._id,
        bookingId,
        label: doc.label,
        expiresAt: doc.expiresAt,
        shareUrl: `${publicOrigin}/track/${rawToken}`,
      },
    };
  }

  async listShareLinks(bookingId: string, userId: string) {
    const docs = await JourneyShareLinkModel.find({
      bookingId,
      createdByUserId: userId,
    })
      .sort({ createdAt: -1 })
      .lean<IJourneyShareLink[]>();

    return {
      shareLinks: docs.map((d) => ({
        id: d._id,
        bookingId: d.bookingId,
        label: d.label,
        expiresAt: d.expiresAt,
        revokedAt: d.revokedAt,
        accessCount: d.accessCount,
        createdAt: d.createdAt,
      })),
    };
  }

  async resolvePublicShare(rawToken: string) {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const link = await JourneyShareLinkModel.findOne({ tokenHash }).lean<IJourneyShareLink>();
    if (!link || link.revokedAt || link.expiresAt <= new Date()) {
      return null;
    }

    await JourneyShareLinkModel.updateOne(
      { _id: link._id },
      { $inc: { accessCount: 1 }, $set: { lastAccessedAt: new Date() } }
    );

    const booking = await BookingModel.findById(link.bookingId).lean<IBooking>();
    if (!booking) return null;

    const [train, run] = await Promise.all([
      TrainModel.findOne({ trainId: booking.trainId }).lean(),
      TrainRunModel.findOne({ trainRunId: booking.trainRunId }).lean<ITrainRun>(),
    ]);

    return {
      bookingRef: booking.bookingRef,
      trainNumber: train?.trainNumber ?? '',
      trainName: train?.trainName ?? '',
      originCode: booking.originCode,
      destinationCode: booking.destinationCode,
      travelDate: booking.travelDate,
      journeyState: booking.journeyState,
      assignedPlatform: booking.assignedPlatform,
      boardingGate: booking.boardingGate,
      simulation: run
        ? {
            trainRunId: run.trainRunId,
            phase: run.phase,
            progressRatio: run.progressRatio,
            currentKm: run.currentKm,
            currentSpeedKmh: run.currentSpeedKmh,
            currentStationCode: run.currentStationCode ?? null,
            nextStationCode: run.nextStationCode ?? null,
            etaNextStationMin: run.etaNextStationMin,
            etaDestinationMin: run.etaDestinationMin,
            delayMinutes: run.delayMinutes,
          }
        : null,
    };
  }
}

export const mongoJourneySharingService = new MongoJourneySharingService();
