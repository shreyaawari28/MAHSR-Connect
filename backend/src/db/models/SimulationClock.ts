import { RunMode } from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface ISimulationClock {
  _id: RunMode;
  activeRunDate: string;
  simMinutesSinceMidnight: number;
  speedMultiplier: number;
  isRunning: boolean;
  lastWallTickAt: Date;
  version: number;
  updatedAt?: Date;
}

const simulationClockSchema = new Schema<ISimulationClock>(
  {
    _id: { type: String, required: true, enum: ['LIVE', 'SANDBOX'] },
    activeRunDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    simMinutesSinceMidnight: { type: Number, required: true, default: 360, min: 0 },
    speedMultiplier: { type: Number, required: true, default: 120, min: 1, max: 600 },
    isRunning: { type: Boolean, required: true, default: false },
    lastWallTickAt: { type: Date, required: true, default: () => new Date() },
    version: { type: Number, required: true, default: 1, min: 1 },
  },
  {
    collection: 'simulationClocks',
    timestamps: { createdAt: false, updatedAt: true },
    versionKey: false,
  }
);

export const SimulationClockModel =
  models.SimulationClock ||
  model<ISimulationClock>('SimulationClock', simulationClockSchema, 'simulationClocks');
