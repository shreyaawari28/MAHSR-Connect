import { Schema, model, models } from 'mongoose';

export interface IStationFacility {
  id: string;
  name: string;
  zone: 'ENTRY' | 'SECURITY' | 'CONCOURSE' | 'PLATFORM';
  level: string;
  accessible: boolean;
}

export interface IStationPlatform {
  platformNumber: number;
  boardingGate: string;
  status: 'NORMAL' | 'CHANGED' | 'CLOSED';
}

export interface IStation {
  stationId: number;
  code: string;
  name: string;
  shortName: string;
  city: string;
  state: 'Maharashtra' | 'Gujarat';
  sequenceOrder: number;
  kmFromMumbai: number;
  isUnderground: boolean;
  latitude: number;
  longitude: number;
  platformCount: number;
  defaultBoardingGatePrefix: string;
  tagline: string;
  parkingInfo: {
    levels: string;
    evChargingBays: number;
    accessibleSpaces: number;
    pickupZone: string;
  };
  taxiInfo: {
    bayLocation: string;
    appCabPickup: string;
    metroLink: string;
  };
  facilities: IStationFacility[];
  platforms: IStationPlatform[];
  accessibilityNotes: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const stationFacilitySchema = new Schema<IStationFacility>(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    zone: {
      type: String,
      required: true,
      enum: ['ENTRY', 'SECURITY', 'CONCOURSE', 'PLATFORM'],
    },
    level: { type: String, required: true, trim: true },
    accessible: { type: Boolean, required: true, default: true },
  },
  { _id: false }
);

const stationPlatformSchema = new Schema<IStationPlatform>(
  {
    platformNumber: { type: Number, required: true, min: 1 },
    boardingGate: { type: String, required: true, trim: true, maxlength: 20 },
    status: {
      type: String,
      required: true,
      enum: ['NORMAL', 'CHANGED', 'CLOSED'],
      default: 'NORMAL',
    },
  },
  { _id: false }
);

const stationSchema = new Schema<IStation>(
  {
    stationId: { type: Number, required: true, min: 1 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    shortName: { type: String, required: true, trim: true, maxlength: 60 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, enum: ['Maharashtra', 'Gujarat'] },
    sequenceOrder: { type: Number, required: true, min: 1 },
    kmFromMumbai: { type: Number, required: true, min: 0 },
    isUnderground: { type: Boolean, required: true, default: false },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    platformCount: { type: Number, required: true, min: 1 },
    defaultBoardingGatePrefix: { type: String, required: true, trim: true, maxlength: 20 },
    tagline: { type: String, required: true, trim: true, maxlength: 200 },
    parkingInfo: {
      type: new Schema(
        {
          levels: { type: String, required: true },
          evChargingBays: { type: Number, required: true, min: 0 },
          accessibleSpaces: { type: Number, required: true, min: 0 },
          pickupZone: { type: String, required: true },
        },
        { _id: false }
      ),
      required: true,
    },
    taxiInfo: {
      type: new Schema(
        {
          bayLocation: { type: String, required: true },
          appCabPickup: { type: String, required: true },
          metroLink: { type: String, required: true },
        },
        { _id: false }
      ),
      required: true,
    },
    facilities: { type: [stationFacilitySchema], required: true, default: [] },
    platforms: { type: [stationPlatformSchema], required: true, default: [] },
    accessibilityNotes: { type: String, required: true },
  },
  {
    collection: 'stations',
    timestamps: true,
    versionKey: false,
  }
);

stationSchema.index({ stationId: 1 }, { unique: true });
stationSchema.index({ code: 1 }, { unique: true });
stationSchema.index({ sequenceOrder: 1 }, { unique: true });

export const StationModel =
  models.Station || model<IStation>('Station', stationSchema, 'stations');
