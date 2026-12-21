import crypto from 'node:crypto';
import { OutboxStatus } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IDomainOutboxEvent {
  eventId: string;
  dispatchSeq?: number | null;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  targetRooms: string[];
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  nextAttemptAt: Date;
  createdAt: Date;
  dispatchedAt?: Date | null;
}

const domainOutboxEventSchema = new Schema<IDomainOutboxEvent>(
  {
    eventId: { type: String, required: true, default: () => crypto.randomUUID() },
    dispatchSeq: { type: Number, default: null },
    aggregateType: { type: String, required: true, trim: true, maxlength: 40 },
    aggregateId: { type: String, required: true, trim: true, maxlength: 80 },
    eventType: { type: String, required: true, trim: true, maxlength: 60 },
    targetRooms: { type: [String], required: true, default: [] },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
    status: {
      type: String,
      required: true,
      enum: ['PENDING', 'DISPATCHED', 'FAILED', 'DEAD_LETTER'],
      default: 'PENDING',
    },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    maxAttempts: { type: Number, required: true, default: 5, min: 1 },
    lastError: { type: String, default: null },
    nextAttemptAt: { type: Date, required: true, default: () => new Date() },
    createdAt: { type: Date, required: true, default: () => new Date() },
    dispatchedAt: { type: Date, default: null },
  },
  {
    collection: 'domainOutboxEvents',
    timestamps: false,
    versionKey: false,
  }
);

domainOutboxEventSchema.index({ eventId: 1 }, { unique: true });
domainOutboxEventSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });
domainOutboxEventSchema.index(
  { status: 1, nextAttemptAt: 1, _id: 1 },
  { partialFilterExpression: { status: { $in: ['PENDING', 'FAILED'] } } }
);
domainOutboxEventSchema.index(
  { dispatchSeq: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: 'DISPATCHED',
      dispatchSeq: { $type: 'number' },
    },
  }
);

export const DomainOutboxEventModel =
  models.DomainOutboxEvent ||
  model<IDomainOutboxEvent>(
    'DomainOutboxEvent',
    domainOutboxEventSchema,
    'domainOutboxEvents'
  );
