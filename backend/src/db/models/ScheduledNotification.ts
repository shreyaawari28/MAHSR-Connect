import crypto from 'node:crypto';
import { NotificationPriority } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export type ScheduledNotificationStatus = 'PENDING' | 'DISPATCHED' | 'CANCELLED' | 'FAILED';

export interface IScheduledNotification {
  _id: string;
  userId: string;
  bookingId: string;
  trainId?: number | null;
  trainRunId?: number | null;
  eventType: string;
  scheduledFor: Date;
  status: ScheduledNotificationStatus;
  dedupeKey: string;
  title: string;
  body: string;
  priority: NotificationPriority;
  templateKey?: string | null;
  metadata: Record<string, unknown>;
  actionType?: string | null;
  actionLabelKey?: string | null;
  actionParams?: Record<string, unknown> | null;
  attempts: number;
  lastError?: string | null;
  dispatchedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const scheduledNotificationSchema = new Schema<IScheduledNotification>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    userId: { type: String, required: true },
    bookingId: { type: String, required: true },
    trainId: { type: Number, default: null },
    trainRunId: { type: Number, default: null },
    eventType: { type: String, required: true, trim: true, maxlength: 60 },
    scheduledFor: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: ['PENDING', 'DISPATCHED', 'CANCELLED', 'FAILED'],
      default: 'PENDING',
    },
    dedupeKey: { type: String, required: true, trim: true, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    body: { type: String, required: true },
    priority: {
      type: String,
      required: true,
      enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'],
      default: 'HIGH',
    },
    templateKey: { type: String, default: null, maxlength: 80 },
    metadata: { type: Schema.Types.Mixed, required: true, default: {} },
    actionType: { type: String, default: null, maxlength: 40 },
    actionLabelKey: { type: String, default: null, maxlength: 80 },
    actionParams: { type: Schema.Types.Mixed, default: null },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    lastError: { type: String, default: null },
    dispatchedAt: { type: Date, default: null },
  },
  {
    collection: 'scheduledNotifications',
    timestamps: true,
    versionKey: false,
  }
);

scheduledNotificationSchema.index({ dedupeKey: 1 }, { unique: true });
scheduledNotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
scheduledNotificationSchema.index(
  { status: 1, scheduledFor: 1 },
  { partialFilterExpression: { status: 'PENDING' } }
);
scheduledNotificationSchema.index({ bookingId: 1 });

export const ScheduledNotificationModel =
  models.ScheduledNotification ||
  model<IScheduledNotification>(
    'ScheduledNotification',
    scheduledNotificationSchema,
    'scheduledNotifications'
  );
