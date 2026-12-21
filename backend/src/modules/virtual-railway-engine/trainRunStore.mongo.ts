import { RunMode } from '@pravaha/contracts';
import { ClientSession } from 'mongoose';
import { getNextSequence } from '../../db/counters';
import {
  ISchedule,
  ISimulationClock,
  IStation,
  ITrainRun,
  ITrainRunStopSnapshot,
  ScheduleModel,
  SimulationClockModel,
  StationModel,
  TrainRunModel,
} from '../../db/models';
import type { TrainRunRecord, TrainRunStopRecord } from './trainRunStore';

function parseHHMMMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

export function mapTrainRunToRecord(doc: ITrainRun): TrainRunRecord {
  return {
    id: doc.trainRunId,
    schedule_id: doc.scheduleId,
    train_id: doc.trainId,
    run_date: doc.runDate,
    run_mode: doc.runMode,
    sandbox_reset_count: doc.sandboxResetCount,
    is_running: doc.isRunning,
    speed_multiplier: doc.speedMultiplier,
    elapsed_sim_minutes: String(doc.elapsedSimMinutes),
    progress_ratio: String(doc.progressRatio),
    current_km: String(doc.currentKm),
    current_speed_kmh: doc.currentSpeedKmh,
    current_station_code: doc.currentStationCode ?? null,
    next_station_code: doc.nextStationCode ?? null,
    eta_next_station_min: String(doc.etaNextStationMin),
    eta_destination_min: String(doc.etaDestinationMin),
    delay_minutes: doc.delayMinutes,
    active_platform: doc.activePlatform,
    boarding_status: doc.boardingStatus,
    phase: doc.phase,
    telemetry_source: doc.telemetrySource,
    updated_at: doc.updatedAt ?? new Date(),
  };
}

export function mapTrainRunStopsToRecords(
  trainRunId: number,
  stops: ITrainRunStopSnapshot[],
  stationNameById: Map<number, string>
): TrainRunStopRecord[] {
  return [...stops]
    .sort((a, b) => a.stopSequence - b.stopSequence)
    .map((s) => ({
      id: s.stopSequence,
      train_run_id: trainRunId,
      station_id: s.stationId,
      station_code: s.stationCode,
      station_name: stationNameById.get(s.stationId) ?? s.stationCode,
      stop_sequence: s.stopSequence,
      scheduled_arrival_min: s.scheduledArrivalMin,
      scheduled_departure_min: s.scheduledDepartureMin,
      estimated_arrival_min: s.estimatedArrivalMin,
      estimated_departure_min: s.estimatedDepartureMin,
      actual_arrival_min: s.actualArrivalMin != null ? String(s.actualArrivalMin) : null,
      actual_departure_min: s.actualDepartureMin != null ? String(s.actualDepartureMin) : null,
      assigned_platform: s.assignedPlatform,
      assigned_gate: s.assignedGate,
      boarding_window_status: s.boardingWindowStatus,
      stop_status: s.stopStatus,
      distance_km: String(s.distanceKm),
    }));
}

/**
 * Concurrency-safe MongoDB find-or-create for date-and-mode-specific `trainRuns`
 * using the unique `{ scheduleId, runDate, runMode }` index and atomic `trainRunId` counter.
 */
export async function ensureTrainRunMongo(
  scheduleId: number,
  runDate: string,
  runMode: RunMode = 'LIVE',
  session?: ClientSession
): Promise<TrainRunRecord> {
  const existing = await TrainRunModel.findOne(
    { scheduleId, runDate, runMode },
    undefined,
    session ? { session } : undefined
  ).lean<ITrainRun>();

  if (existing) {
    return mapTrainRunToRecord(existing);
  }

  const sched = await ScheduleModel.findOne(
    { scheduleId },
    undefined,
    session ? { session } : undefined
  ).lean<ISchedule>();

  if (!sched) {
    const err = new Error('Schedule not found') as Error & { statusCode: number };
    err.statusCode = 404;
    throw err;
  }

  const clock = await SimulationClockModel.findById(
    runMode,
    { speedMultiplier: 1 },
    session ? { session } : undefined
  ).lean<ISimulationClock>();
  const clockSpeed = clock?.speedMultiplier ?? 120;

  const sortedStops = [...sched.stops].sort((a, b) => a.stopSequence - b.stopSequence);
  const first = sortedStops[0];
  const second = sortedStops[1] ?? first;
  const baseDepMin = parseHHMMMinutes(sched.departureTimeIst);

  const runStops: ITrainRunStopSnapshot[] = sortedStops.map((ts) => ({
    stationId: ts.stationId,
    stationCode: ts.stationCode,
    stopSequence: ts.stopSequence,
    scheduledArrivalMin: baseDepMin + ts.arrivalOffsetMin,
    scheduledDepartureMin: baseDepMin + ts.departureOffsetMin,
    estimatedArrivalMin: baseDepMin + ts.arrivalOffsetMin,
    estimatedDepartureMin: baseDepMin + ts.departureOffsetMin,
    actualArrivalMin: null,
    actualDepartureMin: null,
    assignedPlatform: ts.defaultPlatform,
    assignedGate: ts.defaultGate,
    boardingWindowStatus: 'NOT_OPEN',
    stopStatus: 'PENDING',
    distanceKm: ts.distanceKm,
  }));

  const allocatedRunId = await getNextSequence('trainRunId', session);

  try {
    const doc = await TrainRunModel.findOneAndUpdate(
      { scheduleId, runDate, runMode },
      {
        $setOnInsert: {
          trainRunId: allocatedRunId,
          scheduleId,
          trainId: sched.trainId,
          runDate,
          runMode,
          sandboxResetCount: 0,
          isRunning: false,
          speedMultiplier: clockSpeed,
          elapsedSimMinutes: 0,
          progressRatio: 0,
          currentKm: 0,
          currentSpeedKmh: 0,
          currentStationCode: first?.stationCode ?? null,
          nextStationCode: second?.stationCode ?? null,
          etaNextStationMin: second?.arrivalOffsetMin ?? 15,
          etaDestinationMin: sched.durationMinutes,
          delayMinutes: 0,
          activePlatform: first?.defaultPlatform ?? 1,
          boardingStatus: 'NOT_STARTED',
          phase: 'SCHEDULED',
          telemetrySource: 'VIRTUAL_ENGINE',
          stops: runStops,
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
        ...(session ? { session } : {}),
      }
    ).lean<ITrainRun>();

    if (!doc) {
      throw new Error('Failed to initialize train run');
    }
    return mapTrainRunToRecord(doc);
  } catch (err: unknown) {
    // Handle concurrent upsert race on unique { scheduleId, runDate, runMode }
    if ((err as { code?: number })?.code === 11000) {
      const raced = await TrainRunModel.findOne(
        { scheduleId, runDate, runMode },
        undefined,
        session ? { session } : undefined
      ).lean<ITrainRun>();
      if (raced) {
        return mapTrainRunToRecord(raced);
      }
    }
    throw err;
  }
}

export async function findTrainRunByIdMongo(trainRunId: number): Promise<TrainRunRecord | null> {
  const doc = await TrainRunModel.findOne({ trainRunId }).lean<ITrainRun>();
  return doc ? mapTrainRunToRecord(doc) : null;
}

export async function findTrainRunByKeyMongo(
  scheduleId: number,
  runDate: string,
  runMode: RunMode = 'LIVE'
): Promise<TrainRunRecord | null> {
  const doc = await TrainRunModel.findOne({ scheduleId, runDate, runMode }).lean<ITrainRun>();
  return doc ? mapTrainRunToRecord(doc) : null;
}

export async function listTrainRunsByDateAndModeMongo(
  runDate: string,
  runMode: RunMode = 'LIVE'
): Promise<TrainRunRecord[]> {
  const docs = await TrainRunModel.find({ runDate, runMode })
    .sort({ scheduleId: 1 })
    .lean<ITrainRun[]>();
  return docs.map(mapTrainRunToRecord);
}

export async function findTrainRunStopsMongo(
  trainRunId: number
): Promise<TrainRunStopRecord[]> {
  const doc = await TrainRunModel.findOne({ trainRunId })
    .select({ stops: 1 })
    .lean<ITrainRun>();
  if (!doc) return [];

  const stationIds = [...new Set(doc.stops.map((s) => s.stationId))];
  const stations = await StationModel.find({ stationId: { $in: stationIds } })
    .select({ stationId: 1, name: 1 })
    .lean<IStation[]>();
  const nameById = new Map(stations.map((s) => [s.stationId, s.name]));

  return mapTrainRunStopsToRecords(trainRunId, doc.stops, nameById);
}
