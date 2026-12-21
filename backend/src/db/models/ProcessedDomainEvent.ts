import { Schema, model, models } from 'mongoose';

export interface IProcessedDomainEvent {
  consumerName: string;
  eventId: string;
  processedAt: Date;
}

const processedDomainEventSchema = new Schema<IProcessedDomainEvent>(
  {
    consumerName: { type: String, required: true, trim: true, maxlength: 80 },
    eventId: { type: String, required: true, trim: true },
    processedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'processedDomainEvents',
    timestamps: false,
    versionKey: false,
  }
);

processedDomainEventSchema.index({ consumerName: 1, eventId: 1 }, { unique: true });

export const ProcessedDomainEventModel =
  models.ProcessedDomainEvent ||
  model<IProcessedDomainEvent>(
    'ProcessedDomainEvent',
    processedDomainEventSchema,
    'processedDomainEvents'
  );
