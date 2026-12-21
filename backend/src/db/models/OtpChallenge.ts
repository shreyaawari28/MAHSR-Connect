import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export type OtpChannel = 'phone' | 'email';

export interface IOtpChallenge {
  _id: string;
  channel: OtpChannel;
  identifier: string;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt?: Date | null;
  createdAt: Date;
}

const otpChallengeSchema = new Schema<IOtpChallenge>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    channel: { type: String, required: true, enum: ['phone', 'email'] },
    identifier: { type: String, required: true, trim: true, maxlength: 255 },
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    maxAttempts: { type: Number, required: true, default: 5, min: 1 },
    consumedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'otpChallenges',
    timestamps: false,
    versionKey: false,
  }
);

otpChallengeSchema.index({ channel: 1, identifier: 1, createdAt: -1 });
// TTL cleanup 1 hour past expiresAt; verification logic still rejects expiresAt <= now immediately
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

export const OtpChallengeModel =
  models.OtpChallenge ||
  model<IOtpChallenge>('OtpChallenge', otpChallengeSchema, 'otpChallenges');
