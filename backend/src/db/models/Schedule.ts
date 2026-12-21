import { Direction } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IScheduleStop {
  stationId: number;
  stationCode: string;
  stopSequence: number;
  arrivalOffsetMin: number;
  departureOffsetMin: number;
  scheduledArrival: string;
  scheduledDeparture: string;
  defaultPlatform: number;
  defaultGate: string;
  haltMinutes: number;
  distanceKm: number;
}

export interface ISchedule {
  scheduleId: number;
  trainId: number;
  trainNumber: string;
  direction: Direction;
  departureTimeIst: string;
  arrivalTimeIst: string;
  durationMinutes: number;
  baseFareStandard: number;
  baseFareExecutive: number;
  baseFareBusiness: number;
  runsOnDays: string;
  isIllustrative: boolean;
  stops: IScheduleStop[];
  createdAt?: Date;
  updatedAt?: Date;
}

const scheduleStopSchema = new Schema<IScheduleStop>(
  {
    stationId: { type: Number, required: true, min: 1 },
    stationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    stopSequence: { type: Number, required: true, min: 1 },
    arrivalOffsetMin: { type: Number, required: true, min: 0 },
    departureOffsetMin: { type: Number, required: true, min: 0 },
    scheduledArrival: { type: String, required: true, trim: true, maxlength: 5 },
    scheduledDeparture: { type: String, required: true, trim: true, maxlength: 5 },
    defaultPlatform: { type: Number, required: true, min: 1 },
    defaultGate: { type: String, required: true, trim: true, maxlength: 20 },
    haltMinutes: { type: Number, required: true, min: 0, default: 2 },
    distanceKm: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const scheduleSchema = new Schema<ISchedule>(
  {
    scheduleId: { type: Number, required: true, min: 1 },
    trainId: { type: Number, required: true, min: 1 },
    trainNumber: { type: String, required: true, trim: true, maxlength: 20 },
    direction: {
      type: String,
      required: true,
      enum: ['NORTHBOUND', 'SOUTHBOUND'],
    },
    departureTimeIst: { type: String, required: true, trim: true, maxlength: 5 },
    arrivalTimeIst: { type: String, required: true, trim: true, maxlength: 5 },
    durationMinutes: { type: Number, required: true, min: 1 },
    baseFareStandard: { type: Number, required: true, min: 0 },
    baseFareExecutive: { type: Number, required: true, min: 0 },
    baseFareBusiness: { type: Number, required: true, min: 0 },
    runsOnDays: { type: String, required: true, default: 'DAILY', maxlength: 40 },
    isIllustrative: { type: Boolean, required: true, default: true },
    stops: {
      type: [scheduleStopSchema],
      required: true,
      validate: {
        validator: (stops: IScheduleStop[]) => Array.isArray(stops) && stops.length >= 2,
        message: 'A schedule must define at least 2 ordered stops',
      },
    },
  },
  {
    collection: 'schedules',
    timestamps: true,
    versionKey: false,
  }
);

scheduleSchema.index({ scheduleId: 1 }, { unique: true });
scheduleSchema.index({ trainId: 1 });
scheduleSchema.index({ trainNumber: 1 });
scheduleSchema.index({ direction: 1, 'stops.stationCode': 1 });

export const ScheduleModel =
  models.Schedule || model<ISchedule>('Schedule', scheduleSchema, 'schedules');
