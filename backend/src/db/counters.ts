import { ClientSession } from 'mongoose';
import { CounterModel } from './models/Counter';

export type SequenceName =
  | 'stationId'
  | 'trainId'
  | 'scheduleId'
  | 'coachId'
  | 'seatId'
  | 'trainRunId'
  | 'journeyHistoryId'
  | 'simulationEventId'
  | 'domainOutboxDispatchSeq';

/** Atomically increments and returns the next numeric identifier for a named sequence. */
export async function getNextSequence(
  name: SequenceName | string,
  session?: ClientSession
): Promise<number> {
  const doc = await CounterModel.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
      ...(session ? { session } : {}),
    }
  ).lean<{ _id: string; seq: number }>();

  if (!doc || typeof doc.seq !== 'number') {
    throw new Error(`[Counter] Failed to allocate sequence value for '${name}'`);
  }
  return doc.seq;
}

/**
 * Ensures the named counter is at least `minValue` so future auto-generated IDs
 * never collide with deterministic seeded numeric IDs.
 */
export async function ensureCounterAtLeast(
  name: SequenceName | string,
  minValue: number,
  session?: ClientSession
): Promise<number> {
  if (!Number.isInteger(minValue) || minValue < 0) {
    throw new Error(`[Counter] Invalid floor value ${minValue} for '${name}'`);
  }

  const doc = await CounterModel.findOneAndUpdate(
    { _id: name },
    { $max: { seq: minValue } },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
      ...(session ? { session } : {}),
    }
  ).lean<{ _id: string; seq: number }>();

  return doc?.seq ?? minValue;
}
