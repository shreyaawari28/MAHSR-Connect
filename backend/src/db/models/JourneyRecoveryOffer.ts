import crypto from 'node:crypto';
import {
  CoachClass,
  RecoveryDisruptionType,
  RecoveryOfferStatus,
  RecoveryOptionType,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IJourneyRecoveryOffer {
  _id: string;
  bookingId: string;
  userId: string;
  disruptedTrainRunId: number;
  disruptionType: RecoveryDisruptionType;
  optionType: RecoveryOptionType;
  title: string;
  description: string;
  rankScore: number;
  candidateTrainRunId?: number | null;
  candidateScheduleId?: number | null;
  candidateTrainNumber?: string | null;
  candidateDepartureIst?: string | null;
  candidateArrivalIst?: string | null;
  recommendedClass?: CoachClass | null;
  availableSeatsCount?: number | null;
  fareDeltaInr: number;
  requiresOperatorAssistance: boolean;
  isSelfServiceConfirmable: boolean;
  rankingFactors: Record<string, unknown>;
  routeSummary?: Record<string, unknown> | null;
  status: RecoveryOfferStatus;
  dedupeKey: string;
  expiresAt: Date;
  confirmedBookingId?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const journeyRecoveryOfferSchema = new Schema<IJourneyRecoveryOffer>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    bookingId: { type: String, required: true },
    userId: { type: String, required: true },
    disruptedTrainRunId: { type: Number, required: true, min: 1 },
    disruptionType: {
      type: String,
      required: true,
      enum: [
        'TRAIN_DELAY',
        'TRAIN_CANCELLED',
        'PLATFORM_CHANGE',
        'GATE_CLOSURE',
        'MISSED_BOARDING_WINDOW',
        'PATH_UNAVAILABLE',
        'INSUFFICIENT_TIME',
      ],
    },
    optionType: {
      type: String,
      required: true,
      enum: [
        'UPDATED_ROUTE',
        'ALTERNATIVE_BOARDING',
        'REVISED_ETA',
        'ALTERNATIVE_TRAIN',
        'ASSISTANCE_REQUEST',
        'REBOOKING_SUGGESTION',
      ],
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true },
    rankScore: { type: Number, required: true, default: 0 },
    candidateTrainRunId: { type: Number, default: null },
    candidateScheduleId: { type: Number, default: null },
    candidateTrainNumber: { type: String, default: null, maxlength: 20 },
    candidateDepartureIst: { type: String, default: null, maxlength: 10 },
    candidateArrivalIst: { type: String, default: null, maxlength: 10 },
    recommendedClass: {
      type: String,
      enum: ['BUSINESS', 'EXECUTIVE', 'STANDARD', null],
      default: null,
    },
    availableSeatsCount: { type: Number, default: null },
    fareDeltaInr: { type: Number, required: true, default: 0 },
    requiresOperatorAssistance: { type: Boolean, required: true, default: false },
    isSelfServiceConfirmable: { type: Boolean, required: true, default: false },
    rankingFactors: { type: Schema.Types.Mixed, required: true, default: {} },
    routeSummary: { type: Schema.Types.Mixed, default: null },
    status: {
      type: String,
      required: true,
      enum: ['OFFERED', 'ACCEPTED', 'ASSISTANCE_REQUESTED', 'DISMISSED', 'EXPIRED', 'SUPERSEDED'],
      default: 'OFFERED',
    },
    dedupeKey: { type: String, required: true, trim: true, maxlength: 180 },
    expiresAt: { type: Date, required: true },
    confirmedBookingId: { type: String, default: null },
  },
  {
    collection: 'journeyRecoveryOffers',
    timestamps: true,
    versionKey: false,
  }
);

journeyRecoveryOfferSchema.index({ bookingId: 1, dedupeKey: 1 }, { unique: true });
journeyRecoveryOfferSchema.index({ bookingId: 1, status: 1, rankScore: -1 });

export const JourneyRecoveryOfferModel =
  models.JourneyRecoveryOffer ||
  model<IJourneyRecoveryOffer>(
    'JourneyRecoveryOffer',
    journeyRecoveryOfferSchema,
    'journeyRecoveryOffers'
  );
