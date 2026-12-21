import crypto from 'node:crypto';
import {
  NotificationPriority,
  SmartNotificationActionType,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface INotification {
  _id: string;
  userId: string;
  bookingId?: string | null;
  trainId?: number | null;
  trainRunId?: number | null;
  eventType: string;
  priority: NotificationPriority;
  title: string;
  body: string;
  templateKey?: string | null;
  metadata: Record<string, unknown>;
  actionType?: SmartNotificationActionType | null;
  actionLabelKey?: string | null;
  actionParams?: Record<string, unknown> | null;
  isRead: boolean;
  isStale: boolean;
  expiresAt?: Date | null;
  supersededById?: string | null;
  dedupeKey: string;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    userId: { type: String, required: true },
    bookingId: { type: String, default: null },
    trainId: { type: Number, default: null },
    trainRunId: { type: Number, default: null },
    eventType: { type: String, required: true, trim: true, maxlength: 40 },
    priority: {
      type: String,
      required: true,
      enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'],
      default: 'NORMAL',
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, required: true },
    templateKey: { type: String, default: null, maxlength: 80 },
    metadata: { type: Schema.Types.Mixed, required: true, default: {} },
    actionType: { type: String, default: null, maxlength: 40 },
    actionLabelKey: { type: String, default: null, maxlength: 80 },
    actionParams: { type: Schema.Types.Mixed, default: null },
    isRead: { type: Boolean, required: true, default: false },
    isStale: { type: Boolean, required: true, default: false },
    expiresAt: { type: Date, default: null },
    supersededById: { type: String, default: null },
    dedupeKey: { type: String, required: true, trim: true, maxlength: 180 },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'notifications',
    timestamps: false,
    versionKey: false,
  }
);

notificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isStale: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

export const NotificationModel =
  models.Notification ||
  model<INotification>('Notification', notificationSchema, 'notifications');
