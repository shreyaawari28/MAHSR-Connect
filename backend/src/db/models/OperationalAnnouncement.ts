import crypto from 'node:crypto';
import { Schema, model, models } from 'mongoose';

export interface IOperationalAnnouncement {
  _id: string;
  title: string;
  message: string;
  announcementType: string;
  scheduleId?: number | null;
  trainRunId?: number | null;
  stationCode?: string | null;
  targetAudience: string;
  priority: 'NORMAL' | 'HIGH' | 'CRITICAL';
  deliveredCount: number;
  createdByUserId?: string | null;
  createdAt: Date;
}

const operationalAnnouncementSchema = new Schema<IOperationalAnnouncement>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true },
    announcementType: { type: String, required: true, trim: true, maxlength: 40 },
    scheduleId: { type: Number, default: null },
    trainRunId: { type: Number, default: null },
    stationCode: { type: String, trim: true, uppercase: true, maxlength: 10, default: null },
    targetAudience: { type: String, required: true, trim: true, maxlength: 40 },
    priority: {
      type: String,
      required: true,
      enum: ['NORMAL', 'HIGH', 'CRITICAL'],
      default: 'NORMAL',
    },
    deliveredCount: { type: Number, required: true, default: 0, min: 0 },
    createdByUserId: { type: String, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'operationalAnnouncements',
    timestamps: false,
    versionKey: false,
  }
);

operationalAnnouncementSchema.index({ createdAt: -1 });
operationalAnnouncementSchema.index({ scheduleId: 1, createdAt: -1 });

export const OperationalAnnouncementModel =
  models.OperationalAnnouncement ||
  model<IOperationalAnnouncement>(
    'OperationalAnnouncement',
    operationalAnnouncementSchema,
    'operationalAnnouncements'
  );
