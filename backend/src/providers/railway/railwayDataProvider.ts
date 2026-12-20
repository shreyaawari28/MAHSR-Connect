import { RailwayRunSnapshot, RunMode, TelemetrySource, TrainRunStopSnapshot } from '@pravaha/contracts';
import { PoolClient } from 'pg';

export interface PlatformOverrideCommand {
  trainRunId: number;
  stationCode: string;
  newPlatform: number;
  newGate?: string;
  triggeredBy: string;
}

export interface IRailwayDataProvider {
  readonly sourceId: TelemetrySource;

  ensureRunForScheduleDate(
    scheduleId: number,
    runDate: string,
    mode?: RunMode,
    txClient?: PoolClient
  ): Promise<RailwayRunSnapshot>;

  getRunSnapshot(trainRunId: number): Promise<RailwayRunSnapshot | null>;

  getRunSnapshotBySchedule(
    scheduleId: number,
    runDate?: string,
    mode?: RunMode
  ): Promise<RailwayRunSnapshot | null>;

  listRunsForDate(runDate: string, mode?: RunMode): Promise<RailwayRunSnapshot[]>;

  requestPlatformOverride(
    input: PlatformOverrideCommand,
    txClient?: PoolClient
  ): Promise<{ snapshot: RailwayRunSnapshot; stop: TrainRunStopSnapshot }>;

  startIngestion(): Promise<void>;
  stopIngestion(): Promise<void>;
}
