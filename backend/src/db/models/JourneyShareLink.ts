import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export interface IJourneyShareLink {
  _id: string;
  bookingId: string;
  createdByUserId: string;
  tokenHash: string;
  label?: string | null;
  expiresAt: Date;
  revokedAt?: Date | null;
  lastAccessedAt?: Date | null;
  accessCount: number;
  createdAt: Date;
}

const journeyShareLinkSchema = new Schema<IJourneyShareLink>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    bookingId: { type: String, required: true },
    createdByUserId: { type: String, required: true },
    tokenHash: { type: String, required: true, trim: true, minlength: 64, maxlength: 64 },
    label: { type: String, default: null, maxlength: 80 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    lastAccessedAt: { type: Date, default: null },
    accessCount: { type: Number, required: true, default: 0, min: 0 },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'journeyShareLinks',
    timestamps: false,
    versionKey: false,
  }
);

journeyShareLinkSchema.index({ tokenHash: 1 }, { unique: true });
journeyShareLinkSchema.index({ bookingId: 1, createdAt: -1 });
// Cleanup after 24h past expiresAt so revoked/expired checks remain informative short-term before eviction
journeyShareLinkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });

export const JourneyShareLinkModel =
  models.JourneyShareLink ||
  model<IJourneyShareLink>('JourneyShareLink', journeyShareLinkSchema, 'journeyShareLinks');
