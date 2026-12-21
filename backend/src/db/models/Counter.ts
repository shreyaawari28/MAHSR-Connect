import { Schema, model, models } from 'mongoose';

export interface ICounter {
  _id: string;
  seq: number;
  updatedAt?: Date;
}

const counterSchema = new Schema<ICounter>(
  {
    _id: { type: String, required: true, trim: true },
    seq: { type: Number, required: true, default: 0, min: 0 },
  },
  {
    collection: 'counters',
    timestamps: { createdAt: false, updatedAt: true },
    versionKey: false,
  }
);

export const CounterModel =
  models.Counter || model<ICounter>('Counter', counterSchema, 'counters');
