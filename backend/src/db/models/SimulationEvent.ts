import { Schema, model, models } from 'mongoose';

export interface ISimulationEvent {
  eventId: number;
  scheduleId: number;
  trainId: number;
  trainRunId?: number | null;
  eventType: string;
  payload: Record<string, unknown>;
  triggeredBy: string;
  createdAt: Date;
}

const simulationEventSchema = new Schema<ISimulationEvent>(
  {
    eventId: { type: Number, required: true, min: 1 },
    scheduleId: { type: Number, required: true, min: 1 },
    trainId: { type: Number, required: true, min: 1 },
    trainRunId: { type: Number, default: null },
    eventType: { type: String, required: true, trim: true, maxlength: 50 },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
    triggeredBy: { type: String, required: true, default: 'SIMULATOR', maxlength: 60 },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'simulationEvents',
    timestamps: false,
    versionKey: false,
  }
);

simulationEventSchema.index({ eventId: 1 }, { unique: true });
simulationEventSchema.index({ createdAt: -1 });
simulationEventSchema.index({ trainRunId: 1, createdAt: -1 });
simulationEventSchema.index({ scheduleId: 1, createdAt: -1 });

export const SimulationEventModel =
  models.SimulationEvent ||
  model<ISimulationEvent>('SimulationEvent', simulationEventSchema, 'simulationEvents');
