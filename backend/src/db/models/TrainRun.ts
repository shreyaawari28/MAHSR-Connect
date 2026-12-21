import {
  BoardingStatus,
  RunMode,
  StopBoardingWindow,
  StopStatus,
  TelemetrySource,
  TrainPhase,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface ITrainRunStopSnapshot {
  stationId: number;
  stationCode: string;
  stopSequence: number;
  scheduledArrivalMin: number;
  scheduledDepartureMin: number;
  estimatedArrivalMin: number;
  estimatedDepartureMin: number;
  actualArrivalMin?: number | null;
  actualDepartureMin?: number | null;
  assignedPlatform: number;
  assignedGate: string;
  boardingWindowStatus: StopBoardingWindow;
  stopStatus: StopStatus;
  distanceKm: number;
}

export interface ITrainRun {
  trainRunId: number;
  scheduleId: number;
  trainId: number;
  runDate: string;
  runMode: RunMode;
  sandboxResetCount: number;
  isRunning: boolean;
  speedMultiplier: number;
  elapsedSimMinutes: number;
  progressRatio: number;
  currentKm: number;
  currentSpeedKmh: number;
  currentStationCode?: string | null;
  nextStationCode?: string | null;
  etaNextStationMin: number;
  etaDestinationMin: number;
  delayMinutes: number;
  activePlatform: number;
  boardingStatus: BoardingStatus;
  phase: TrainPhase;
  telemetrySource: TelemetrySource;
  stops: ITrainRunStopSnapshot[];
  createdAt?: Date;
  updatedAt?: Date;
}

const trainRunStopSchema = new Schema<ITrainRunStopSnapshot>(
  {
    stationId: { type: Number, required: true, min: 1 },
    stationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    stopSequence: { type: Number, required: true, min: 1 },
    scheduledArrivalMin: { type: Number, required: true },
    scheduledDepartureMin: { type: Number, required: true },
    estimatedArrivalMin: { type: Number, required: true },
    estimatedDepartureMin: { type: Number, required: true },
    actualArrivalMin: { type: Number, default: null },
    actualDepartureMin: { type: Number, default: null },
    assignedPlatform: { type: Number, required: true, min: 1 },
    assignedGate: { type: String, required: true, trim: true, maxlength: 20 },
    boardingWindowStatus: {
      type: String,
      required: true,
      enum: ['NOT_OPEN', 'OPEN', 'CLOSING_SOON', 'CLOSED'],
      default: 'NOT_OPEN',
    },
    stopStatus: {
      type: String,
      required: true,
      enum: ['PENDING', 'APPROACHING', 'DWELLING', 'DEPARTED', 'SKIPPED'],
      default: 'PENDING',
    },
    distanceKm: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const trainRunSchema = new Schema<ITrainRun>(
  {
    trainRunId: { type: Number, required: true, min: 1 },
    scheduleId: { type: Number, required: true, min: 1 },
    trainId: { type: Number, required: true, min: 1 },
    runDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    runMode: {
      type: String,
      required: true,
      enum: ['LIVE', 'SANDBOX'],
      default: 'LIVE',
    },
    sandboxResetCount: { type: Number, required: true, default: 0, min: 0 },
    isRunning: { type: Boolean, required: true, default: false },
    speedMultiplier: { type: Number, required: true, default: 120, min: 1, max: 600 },
    elapsedSimMinutes: { type: Number, required: true, default: 0, min: 0 },
    progressRatio: { type: Number, required: true, default: 0, min: 0, max: 1 },
    currentKm: { type: Number, required: true, default: 0, min: 0 },
    currentSpeedKmh: { type: Number, required: true, default: 0, min: 0 },
    currentStationCode: { type: String, trim: true, uppercase: true, maxlength: 10, default: null },
    nextStationCode: { type: String, trim: true, uppercase: true, maxlength: 10, default: null },
    etaNextStationMin: { type: Number, required: true, default: 0, min: 0 },
    etaDestinationMin: { type: Number, required: true, default: 0, min: 0 },
    delayMinutes: { type: Number, required: true, default: 0, min: 0 },
    activePlatform: { type: Number, required: true, default: 1, min: 1 },
    boardingStatus: {
      type: String,
      required: true,
      enum: ['NOT_STARTED', 'OPEN', 'COMPLETED'],
      default: 'NOT_STARTED',
    },
    phase: {
      type: String,
      required: true,
      enum: ['SCHEDULED', 'BOARDING', 'EN_ROUTE', 'DWELLING', 'APPROACHING', 'ARRIVED', 'CANCELLED'],
      default: 'SCHEDULED',
    },
    telemetrySource: {
      type: String,
      required: true,
      enum: ['VIRTUAL_ENGINE', 'EXTERNAL_FEED'],
      default: 'VIRTUAL_ENGINE',
    },
    stops: { type: [trainRunStopSchema], required: true, default: [] },
  },
  {
    collection: 'trainRuns',
    timestamps: true,
    versionKey: false,
  }
);

trainRunSchema.index({ trainRunId: 1 }, { unique: true });
trainRunSchema.index({ scheduleId: 1, runDate: 1, runMode: 1 }, { unique: true });
trainRunSchema.index({ runDate: 1, runMode: 1 });
trainRunSchema.index({ runMode: 1, isRunning: 1, phase: 1, runDate: 1 });
trainRunSchema.index({ 'stops.stationId': 1, 'stops.assignedPlatform': 1 });

export const TrainRunModel =
  models.TrainRun || model<ITrainRun>('TrainRun', trainRunSchema, 'trainRuns');
