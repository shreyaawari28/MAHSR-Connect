import { JourneyState } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IJourneyStateHistory {
  historyId: number;
  bookingId: string;
  fromState?: JourneyState | null;
  toState: JourneyState;
  reason?: string | null;
  triggeredBy: string;
  createdAt: Date;
}

const journeyStateHistorySchema = new Schema<IJourneyStateHistory>(
  {
    historyId: { type: Number, required: true, min: 1 },
    bookingId: { type: String, required: true },
    fromState: {
      type: String,
      enum: ['BOOKED', 'AT_STATION', 'BOARDING', 'ONBOARD', 'ARRIVING', 'COMPLETED', 'CANCELLED'],
      default: null,
    },
    toState: {
      type: String,
      required: true,
      enum: ['BOOKED', 'AT_STATION', 'BOARDING', 'ONBOARD', 'ARRIVING', 'COMPLETED', 'CANCELLED'],
    },
    reason: { type: String, default: null },
    triggeredBy: { type: String, required: true, default: 'SYSTEM', maxlength: 60 },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'journeyStateHistory',
    timestamps: false,
    versionKey: false,
  }
);

journeyStateHistorySchema.index({ historyId: 1 }, { unique: true });
journeyStateHistorySchema.index({ bookingId: 1, createdAt: 1 });

export const JourneyStateHistoryModel =
  models.JourneyStateHistory ||
  model<IJourneyStateHistory>(
    'JourneyStateHistory',
    journeyStateHistorySchema,
    'journeyStateHistory'
  );
