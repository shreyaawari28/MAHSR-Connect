import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export type DevicePlatform = 'android' | 'ios' | 'web';

export interface IDevicePushToken {
  _id: string;
  userId: string;
  fcmToken: string;
  platform: DevicePlatform;
  deviceModel?: string | null;
  osVersion?: string | null;
  appVersion?: string | null;
  notificationsPermissionGranted: boolean;
  isActive: boolean;
  lastSeenAt: Date;
  invalidatedAt?: Date | null;
  invalidationReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const devicePushTokenSchema = new Schema<IDevicePushToken>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    userId: { type: String, required: true },
    fcmToken: { type: String, required: true, trim: true },
    platform: {
      type: String,
      required: true,
      enum: ['android', 'ios', 'web'],
      default: 'android',
    },
    deviceModel: { type: String, default: null, maxlength: 120 },
    osVersion: { type: String, default: null, maxlength: 40 },
    appVersion: { type: String, default: null, maxlength: 40 },
    notificationsPermissionGranted: { type: Boolean, required: true, default: true },
    isActive: { type: Boolean, required: true, default: true },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
    invalidatedAt: { type: Date, default: null },
    invalidationReason: { type: String, default: null, maxlength: 120 },
  },
  {
    collection: 'devicePushTokens',
    timestamps: true,
    versionKey: false,
  }
);

devicePushTokenSchema.index({ fcmToken: 1 }, { unique: true });
devicePushTokenSchema.index(
  { userId: 1, isActive: 1 },
  { partialFilterExpression: { isActive: true } }
);

export const DevicePushTokenModel =
  models.DevicePushToken ||
  model<IDevicePushToken>(
    'DevicePushToken',
    devicePushTokenSchema,
    'devicePushTokens'
  );
