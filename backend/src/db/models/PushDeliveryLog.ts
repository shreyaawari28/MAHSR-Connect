import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export type PushDeliveryStatus =
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_UNCONFIGURED'
  | 'SKIPPED_NO_TOKENS'
  | 'INVALID_TOKEN'
  | 'SKIPPED_DUPLICATE';

export interface IPushDeliveryLog {
  _id: string;
  notificationId?: string | null;
  userId: string;
  deviceTokenId?: string | null;
  tokenSuffix?: string | null;
  channelId: string;
  provider: string;
  status: PushDeliveryStatus;
  providerMessageId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: Date;
}

const pushDeliveryLogSchema = new Schema<IPushDeliveryLog>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    notificationId: { type: String, default: null },
    userId: { type: String, required: true },
    deviceTokenId: { type: String, default: null },
    tokenSuffix: { type: String, default: null, maxlength: 16 },
    channelId: { type: String, required: true, default: 'journey_alerts', maxlength: 40 },
    provider: { type: String, required: true, default: 'FCM', maxlength: 40 },
    status: {
      type: String,
      required: true,
      enum: [
        'SENT',
        'FAILED',
        'SKIPPED_UNCONFIGURED',
        'SKIPPED_NO_TOKENS',
        'INVALID_TOKEN',
        'SKIPPED_DUPLICATE',
      ],
    },
    providerMessageId: { type: String, default: null, maxlength: 180 },
    errorCode: { type: String, default: null, maxlength: 80 },
    errorMessage: { type: String, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'pushDeliveryLogs',
    timestamps: false,
    versionKey: false,
  }
);

pushDeliveryLogSchema.index(
  { notificationId: 1, deviceTokenId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      notificationId: { $type: 'string' },
      deviceTokenId: { $type: 'string' },
    },
  }
);
pushDeliveryLogSchema.index(
  { notificationId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: {
      notificationId: { $type: 'string' },
      deviceTokenId: null,
    },
  }
);
pushDeliveryLogSchema.index({ userId: 1, createdAt: -1 });

export const PushDeliveryLogModel =
  models.PushDeliveryLog ||
  model<IPushDeliveryLog>('PushDeliveryLog', pushDeliveryLogSchema, 'pushDeliveryLogs');
