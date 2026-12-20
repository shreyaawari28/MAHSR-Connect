import { RailwayRunSnapshot, RunMode, TelemetrySource, TrainRunStopSnapshot } from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { IRailwayDataProvider, PlatformOverrideCommand } from './railwayDataProvider';

/**
 * Future external rail telemetry feed adapter stub (`IRailwayDataProvider`).
 * Demonstrates pluggable replacement of Virtual Railway Engine without coupling domain logic.
 */
export class LiveFeedProviderStub implements IRailwayDataProvider {
  public readonly sourceId: TelemetrySource = 'EXTERNAL_FEED';

  private notConfigured(): never {
    const err = new Error(
      'External live railway telemetry feed provider is not configured in this environment.'
    ) as Error & { statusCode: number; code: string };
    err.statusCode = 503;
    err.code = 'EXTERNAL_FEED_NOT_CONFIGURED';
    throw err;
  }

  async ensureRunForScheduleDate(
    _scheduleId: number,
    _runDate: string,
    _mode?: RunMode,
    _txClient?: PoolClient
  ): Promise<RailwayRunSnapshot> {
    return this.notConfigured();
  }

  async getRunSnapshot(_trainRunId: number): Promise<RailwayRunSnapshot | null> {
    return this.notConfigured();
  }

  async getRunSnapshotBySchedule(
    _scheduleId: number,
    _runDate?: string,
    _mode?: RunMode
  ): Promise<RailwayRunSnapshot | null> {
    return this.notConfigured();
  }

  async listRunsForDate(_runDate: string, _mode?: RunMode): Promise<RailwayRunSnapshot[]> {
    return this.notConfigured();
  }

  async requestPlatformOverride(
    _input: PlatformOverrideCommand,
    _txClient?: PoolClient
  ): Promise<{ snapshot: RailwayRunSnapshot; stop: TrainRunStopSnapshot }> {
    return this.notConfigured();
  }

  async startIngestion(): Promise<void> {
    // External stream consumer initialization goes here when configured
  }

  async stopIngestion(): Promise<void> {
    // External stream consumer teardown goes here
  }
}

export const liveFeedProviderStub = new LiveFeedProviderStub();
