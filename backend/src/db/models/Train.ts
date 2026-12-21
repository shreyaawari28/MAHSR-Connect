import { CoachClass, Direction, ServiceType } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export type SeatType = 'WINDOW' | 'AISLE' | 'MIDDLE';
export type CoachLayoutType = '2+1' | '2+2' | '3+2';
export type TrainStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';

export interface ISeatInventory {
  seatId: number;
  seatNumber: string;
  rowNum: number;
  colLetter: string;
  seatType: SeatType;
  isAccessible: boolean;
}

export interface ICoachInventory {
  coachId: number;
  coachCode: string;
  coachClass: CoachClass;
  seatCount: number;
  layoutType: CoachLayoutType;
  positionIndex: number;
  seats: ISeatInventory[];
}

export interface ITrain {
  trainId: number;
  trainNumber: string;
  trainName: string;
  serviceType: ServiceType;
  direction: Direction;
  routeCode: string;
  routeName: string;
  originStationCode: string;
  destinationStationCode: string;
  totalDistanceKm: number;
  totalCoaches: number;
  maxSpeedKmh: number;
  status: TrainStatus;
  coaches: ICoachInventory[];
  createdAt?: Date;
  updatedAt?: Date;
}

const seatInventorySchema = new Schema<ISeatInventory>(
  {
    seatId: { type: Number, required: true, min: 1 },
    seatNumber: { type: String, required: true, trim: true, maxlength: 10 },
    rowNum: { type: Number, required: true, min: 1 },
    colLetter: { type: String, required: true, trim: true, maxlength: 4 },
    seatType: { type: String, required: true, enum: ['WINDOW', 'AISLE', 'MIDDLE'] },
    isAccessible: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const coachInventorySchema = new Schema<ICoachInventory>(
  {
    coachId: { type: Number, required: true, min: 1 },
    coachCode: { type: String, required: true, trim: true, maxlength: 10 },
    coachClass: {
      type: String,
      required: true,
      enum: ['BUSINESS', 'EXECUTIVE', 'STANDARD'],
    },
    seatCount: { type: Number, required: true, min: 1 },
    layoutType: { type: String, required: true, enum: ['2+1', '2+2', '3+2'] },
    positionIndex: { type: Number, required: true, min: 1 },
    seats: { type: [seatInventorySchema], required: true, default: [] },
  },
  { _id: false }
);

const trainSchema = new Schema<ITrain>(
  {
    trainId: { type: Number, required: true, min: 1 },
    trainNumber: { type: String, required: true, trim: true, maxlength: 20 },
    trainName: { type: String, required: true, trim: true, maxlength: 120 },
    serviceType: {
      type: String,
      required: true,
      enum: ['LIMITED_STOP', 'ALL_STOP', 'EXPRESS_SHUTTLE'],
    },
    direction: {
      type: String,
      required: true,
      enum: ['NORTHBOUND', 'SOUTHBOUND'],
    },
    routeCode: { type: String, required: true, trim: true, maxlength: 40 },
    routeName: { type: String, required: true, trim: true, maxlength: 160 },
    originStationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    destinationStationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    totalDistanceKm: { type: Number, required: true, min: 0 },
    totalCoaches: { type: Number, required: true, min: 1, default: 6 },
    maxSpeedKmh: { type: Number, required: true, min: 1, default: 320 },
    status: {
      type: String,
      required: true,
      enum: ['ACTIVE', 'MAINTENANCE', 'RETIRED'],
      default: 'ACTIVE',
    },
    coaches: { type: [coachInventorySchema], required: true, default: [] },
  },
  {
    collection: 'trains',
    timestamps: true,
    versionKey: false,
  }
);

trainSchema.index({ trainId: 1 }, { unique: true });
trainSchema.index({ trainNumber: 1 }, { unique: true });
trainSchema.index({ direction: 1, status: 1 });
trainSchema.index({ 'coaches.seats.seatId': 1 });

export const TrainModel =
  models.Train || model<ITrain>('Train', trainSchema, 'trains');
