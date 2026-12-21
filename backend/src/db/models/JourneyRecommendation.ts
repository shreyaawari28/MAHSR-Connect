import crypto from 'node:crypto';
import {
  NotificationPriority,
  ReadinessCategory,
  RecommendationStatus,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IJourneyRecommendation {
  _id: string;
  bookingId: string;
  userId: string;
  trainRunId?: number | null;
  actionId: string;
  ruleCode: string;
  title: string;
  description: string;
  priority: NotificationPriority;
  priorityScore: number;
  readinessCategory: ReadinessCategory;
  readinessBufferMin?: number | null;
  reason: string;
  recommendedDestination: Record<string, unknown>;
  relevantDeadline?: Date | null;
  availableActions: Array<Record<string, unknown>>;
  contextVersion: number;
  validityConditions: Record<string, unknown>;
  contextSnapshot: Record<string, unknown>;
  status: RecommendationStatus;
  dedupeKey: string;
  generatedAt: Date;
  acknowledgedAt?: Date | null;
  invalidatedAt?: Date | null;
}

const journeyRecommendationSchema = new Schema<IJourneyRecommendation>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    bookingId: { type: String, required: true },
    userId: { type: String, required: true },
    trainRunId: { type: Number, default: null },
    actionId: { type: String, required: true, trim: true, maxlength: 64 },
    ruleCode: { type: String, required: true, trim: true, maxlength: 64 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true },
    priority: {
      type: String,
      required: true,
      enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'],
    },
    priorityScore: { type: Number, required: true, default: 0 },
    readinessCategory: {
      type: String,
      required: true,
      enum: ['ON_TRACK', 'ATTENTION_REQUIRED', 'AT_RISK', 'CRITICAL'],
    },
    readinessBufferMin: { type: Number, default: null },
    reason: { type: String, required: true },
    recommendedDestination: { type: Schema.Types.Mixed, required: true, default: {} },
    relevantDeadline: { type: Date, default: null },
    availableActions: { type: Schema.Types.Mixed, required: true, default: () => [] },
    contextVersion: { type: Number, required: true, default: 1, min: 1 },
    validityConditions: { type: Schema.Types.Mixed, required: true, default: {} },
    contextSnapshot: { type: Schema.Types.Mixed, required: true, default: {} },
    status: {
      type: String,
      required: true,
      enum: ['ACTIVE', 'ACKNOWLEDGED', 'SUPERSEDED', 'EXPIRED', 'INVALIDATED'],
      default: 'ACTIVE',
    },
    dedupeKey: { type: String, required: true, trim: true, maxlength: 180 },
    generatedAt: { type: Date, required: true, default: () => new Date() },
    acknowledgedAt: { type: Date, default: null },
    invalidatedAt: { type: Date, default: null },
  },
  {
    collection: 'journeyRecommendations',
    timestamps: false,
    versionKey: false,
  }
);

journeyRecommendationSchema.index({ bookingId: 1, dedupeKey: 1 }, { unique: true });
journeyRecommendationSchema.index({ bookingId: 1, status: 1, priorityScore: -1 });
journeyRecommendationSchema.index(
  { userId: 1, generatedAt: -1 },
  { partialFilterExpression: { status: 'ACTIVE' } }
);

export const JourneyRecommendationModel =
  models.JourneyRecommendation ||
  model<IJourneyRecommendation>(
    'JourneyRecommendation',
    journeyRecommendationSchema,
    'journeyRecommendations'
  );
