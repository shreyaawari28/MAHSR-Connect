import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export interface IBoardingRecord {
  _id: string;
  bookingId: string;
  ticketId: string;
  trainRunId?: number | null;
  boardedAt: Date;
  gateScanned: string;
  platformUsed: number;
  verifiedBy: string;
}

const boardingRecordSchema = new Schema<IBoardingRecord>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    bookingId: { type: String, required: true },
    ticketId: { type: String, required: true },
    trainRunId: { type: Number, default: null },
    boardedAt: { type: Date, required: true, default: () => new Date() },
    gateScanned: { type: String, required: true, trim: true, maxlength: 20 },
    platformUsed: { type: Number, required: true, min: 1 },
    verifiedBy: { type: String, required: true, default: 'PASSENGER_SELF_SCAN', maxlength: 60 },
  },
  {
    collection: 'boardingRecords',
    timestamps: false,
    versionKey: false,
  }
);

// Enforces single boarding per booking and ticket (idempotent gate verification)
boardingRecordSchema.index({ bookingId: 1 }, { unique: true });
boardingRecordSchema.index({ ticketId: 1 }, { unique: true });
boardingRecordSchema.index({ trainRunId: 1, boardedAt: -1 });

export const BoardingRecordModel =
  models.BoardingRecord ||
  model<IBoardingRecord>('BoardingRecord', boardingRecordSchema, 'boardingRecords');
