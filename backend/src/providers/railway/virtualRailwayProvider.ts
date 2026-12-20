import { RailwayRunSnapshot, RunMode, TelemetrySource, TrainRunStopSnapshot } from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { trainSimulator } from '../../modules/virtual-railway-engine';
import { IRailwayDataProvider, PlatformOverrideCommand } from './railwayDataProvider';

/** Default `IRailwayDataProvider` implementation backed by PRAVAHA's Virtual Railway Engine v2. */
export class VirtualRailwayProvider implements IRailwayDataProvider {
  public readonly sourceId: TelemetrySource = 'VIRTUAL_ENGINE';

  async ensureRunForScheduleDate(
    scheduleId: number,
    runDate: string,
    mode: RunMode = 'LIVE',
    txClient?: PoolClient
  ): Promise<RailwayRunSnapshot> {
    return trainSimulator.ensureRunForScheduleDate(scheduleId, runDate, mode, txClient);
  }

  async getRunSnapshot(trainRunId: number): Promise<RailwayRunSnapshot | null> {
    return trainSimulator.getRunSnapshot(trainRunId);
  }

  async getRunSnapshotBySchedule(
    scheduleId: number,
    runDate?: string,
    mode: RunMode = 'LIVE'
  ): Promise<RailwayRunSnapshot | null> {
    const resolvedId = await trainSimulator.resolveTargetRunId(scheduleId, {
      ...(runDate ? { runDate } : {}),
      runMode: mode,
    });
    return trainSimulator.getRunSnapshot(resolvedId);
  }

  async listRunsForDate(runDate: string, mode: RunMode = 'LIVE'): Promise<RailwayRunSnapshot[]> {
    return trainSimulator.listRunsForDate(runDate, mode);
  }

  async requestPlatformOverride(
    input: PlatformOverrideCommand,
    txClient?: PoolClient
  ): Promise<{ snapshot: RailwayRunSnapshot; stop: TrainRunStopSnapshot }> {
    const existing = await this.getRunSnapshot(input.trainRunId);
    if (!existing) {
      const err = new Error(`Train run #${input.trainRunId} not found`) as Error & { statusCode: number };
      err.statusCode = 404;
      throw err;
    }

    const updated = (await trainSimulator.triggerPlatformChange(
      existing.scheduleId,
      input.newPlatform,
      input.newGate,
      input.triggeredBy,
      input.stationCode,
      { trainRunId: input.trainRunId },
      txClient
    )) as RailwayRunSnapshot;

    const updatedStop =
      updated.stops?.find((s) => s.stationCode === input.stationCode.toUpperCase()) ?? updated.stops?.[0];
    if (!updatedStop) {
      throw new Error(`Stop ${input.stationCode} missing from updated run snapshot`);
    }

    return { snapshot: updated, stop: updatedStop };
  }

  async startIngestion(): Promise<void> {
    trainSimulator.startLoop();
  }

  async stopIngestion(): Promise<void> {
    trainSimulator.stopLoop();
  }
}

export const virtualRailwayProvider = new VirtualRailwayProvider();
