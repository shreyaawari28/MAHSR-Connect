import { RunMode, TrainPhase } from '@pravaha/contracts';
import { getNextSequence } from '../../db/counters';
import {
  ISimulationClock,
  ITrainRun,
  SimulationClockModel,
  SimulationEventModel,
  TrainRunModel,
} from '../../db/models';
import { ensureTrainRunMongo, listTrainRunsByDateAndModeMongo, mapTrainRunToRecord } from './trainRunStore.mongo';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * MongoDB-backed TrainSimulator facade preserving clock & run controls
 * (`LIVE`/`SANDBOX` isolated, atomic conditional updates, zero PostgreSQL calls).
 */
export class MongoTrainSimulator {
  async getClock(environment: RunMode = 'SANDBOX') {
    const existing = await SimulationClockModel.findById(environment).lean<ISimulationClock>();
    if (existing) {
      return {
        environment: existing._id,
        activeRunDate: existing.activeRunDate,
        simMinutesSinceMidnight: existing.simMinutesSinceMidnight,
        speedMultiplier: existing.speedMultiplier,
        isRunning: existing.isRunning,
        lastWallTickAt: existing.lastWallTickAt,
        version: existing.version,
      };
    }

    const created = await SimulationClockModel.findOneAndUpdate(
      { _id: environment },
      {
        $setOnInsert: {
          _id: environment,
          activeRunDate: todayIsoDate(),
          simMinutesSinceMidnight: 360,
          speedMultiplier: 120,
          isRunning: false,
          lastWallTickAt: new Date(),
          version: 1,
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean<ISimulationClock>();

    return {
      environment: created!._id,
      activeRunDate: created!.activeRunDate,
      simMinutesSinceMidnight: created!.simMinutesSinceMidnight,
      speedMultiplier: created!.speedMultiplier,
      isRunning: created!.isRunning,
      lastWallTickAt: created!.lastWallTickAt,
      version: created!.version,
    };
  }

  async startClock(opts: { environment?: RunMode; speedMultiplier?: number; activeRunDate?: string } = {}) {
    const envMode: RunMode = opts.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
    await this.getClock(envMode);
    const updated = await SimulationClockModel.findByIdAndUpdate(
      envMode,
      {
        $set: {
          isRunning: true,
          lastWallTickAt: new Date(),
          ...(opts.speedMultiplier ? { speedMultiplier: opts.speedMultiplier } : {}),
          ...(opts.activeRunDate ? { activeRunDate: opts.activeRunDate } : {}),
        },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' }
    ).lean<ISimulationClock>();
    return updated!;
  }

  async pauseClock(environment: RunMode = 'SANDBOX') {
    await this.getClock(environment);
    const updated = await SimulationClockModel.findByIdAndUpdate(
      environment,
      { $set: { isRunning: false }, $inc: { version: 1 } },
      { returnDocument: 'after' }
    ).lean<ISimulationClock>();
    return updated!;
  }

  async advanceClock(environment: RunMode = 'SANDBOX', deltaSimMinutes: number) {
    await this.getClock(environment);
    const clock = await SimulationClockModel.findByIdAndUpdate(
      environment,
      {
        $inc: { simMinutesSinceMidnight: deltaSimMinutes, version: 1 },
        $set: { lastWallTickAt: new Date() },
      },
      { returnDocument: 'after' }
    ).lean<ISimulationClock>();

    // Advance active runs in this environment & date
    const runs = await TrainRunModel.find({
      runMode: environment,
      runDate: clock!.activeRunDate,
      phase: { $ne: 'CANCELLED' },
    }).lean<ITrainRun[]>();

    for (const r of runs) {
      const nextElapsed = Math.min(180, r.elapsedSimMinutes + deltaSimMinutes);
      const nextProgress = Math.min(1, Number((nextElapsed / 180).toFixed(4)));
      const nextPhase: TrainPhase =
        nextProgress >= 1 ? 'ARRIVED' : nextProgress > 0 ? 'EN_ROUTE' : r.phase;
      await TrainRunModel.updateOne(
        { trainRunId: r.trainRunId },
        {
          $set: {
            elapsedSimMinutes: nextElapsed,
            progressRatio: nextProgress,
            currentKm: Number((nextProgress * 508.2).toFixed(2)),
            currentSpeedKmh: nextPhase === 'ARRIVED' ? 0 : 280,
            phase: nextPhase,
          },
        }
      );
    }

    return { clock, advancedRuns: runs.length };
  }

  async resetClock(opts: { environment?: RunMode; activeRunDate?: string; simMinutesSinceMidnight?: number } = {}) {
    const envMode: RunMode = opts.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
    const resetDate = opts.activeRunDate || todayIsoDate();
    const updated = await SimulationClockModel.findByIdAndUpdate(
      envMode,
      {
        $set: {
          activeRunDate: resetDate,
          simMinutesSinceMidnight: opts.simMinutesSinceMidnight ?? 360,
          isRunning: false,
          lastWallTickAt: new Date(),
        },
        $inc: { version: 1 },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean<ISimulationClock>();

    await TrainRunModel.updateMany(
      { runMode: envMode, runDate: resetDate },
      {
        $set: {
          isRunning: false,
          elapsedSimMinutes: 0,
          progressRatio: 0,
          currentKm: 0,
          currentSpeedKmh: 0,
          delayMinutes: 0,
          boardingStatus: 'NOT_STARTED',
          phase: 'SCHEDULED',
        },
        $inc: { sandboxResetCount: 1 },
      }
    );

    return updated!;
  }

  async setClockSpeed(environment: RunMode = 'SANDBOX', speedMultiplier: number) {
    await this.getClock(environment);
    const updated = await SimulationClockModel.findByIdAndUpdate(
      environment,
      { $set: { speedMultiplier }, $inc: { version: 1 } },
      { returnDocument: 'after' }
    ).lean<ISimulationClock>();
    return updated!;
  }

  async listRunsForDate(runDate: string, runMode: RunMode = 'LIVE') {
    return listTrainRunsByDateAndModeMongo(runDate, runMode);
  }

  async getState(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    if (scope.trainRunId) {
      const byId = await TrainRunModel.findOne({ trainRunId: scope.trainRunId }).lean<ITrainRun>();
      if (byId) return mapTrainRunToRecord(byId);
    }
    const mode = scope.runMode ?? 'LIVE';
    const date = scope.runDate || todayIsoDate();
    return ensureTrainRunMongo(scheduleId, date, mode);
  }

  async start(scheduleId: number, speedMultiplier = 120, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const mode = scope.runMode ?? 'LIVE';
    const date = scope.runDate || todayIsoDate();
    const run = scope.trainRunId
      ? { id: scope.trainRunId, train_id: 1, phase: 'SCHEDULED' }
      : await ensureTrainRunMongo(scheduleId, date, mode);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      {
        $set: {
          isRunning: true,
          speedMultiplier,
          phase: run.phase === 'SCHEDULED' ? 'EN_ROUTE' : run.phase,
          boardingStatus: 'OPEN',
        },
      },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();

    const eventId = await getNextSequence('simulationEventId');
    await SimulationEventModel.create({
      eventId,
      scheduleId,
      trainId: doc?.trainId ?? run.train_id,
      trainRunId: run.id,
      eventType: 'SIMULATION_STARTED',
      payload: { speedMultiplier, runMode: mode },
      triggeredBy: 'OPERATOR',
      createdAt: new Date(),
    });

    return mapTrainRunToRecord(doc!);
  }

  async pause(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      { $set: { isRunning: false } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async getRunSnapshot(trainRunId: number) {
    const doc = await TrainRunModel.findOne({ trainRunId }).lean<ITrainRun>();
    return doc ? { ...mapTrainRunToRecord(doc), trainRunId: doc.trainRunId, scheduleId: doc.scheduleId } : null;
  }

  async getSnapshot(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    if (scope.trainRunId) {
      return this.getRunSnapshot(scope.trainRunId);
    }
    const rec = await this.getState(scheduleId, scope);
    return { ...rec, trainRunId: rec.id, scheduleId: rec.schedule_id };
  }

  async getRecentEvents(scheduleId: number, limit = 25, trainRunId?: number | { trainRunId?: number }) {
    const runIdFilter = typeof trainRunId === 'number' ? trainRunId : trainRunId?.trainRunId;
    const docs = await SimulationEventModel.find({
      scheduleId,
      ...(runIdFilter ? { trainRunId: runIdFilter } : {}),
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    return docs.map((e) => ({
      id: e.eventId,
      scheduleId: e.scheduleId,
      trainId: e.trainId,
      trainRunId: e.trainRunId ?? null,
      eventType: e.eventType,
      payload: e.payload,
      triggeredBy: e.triggeredBy,
      createdAt: e.createdAt,
    }));
  }

  startSimulation(scheduleId: number, speedMultiplier = 120, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    return this.start(scheduleId, speedMultiplier, scope);
  }

  pauseSimulation(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    return this.pause(scheduleId, scope);
  }

  async resetSimulation(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      {
        $set: {
          isRunning: false,
          elapsedSimMinutes: 0,
          progressRatio: 0,
          currentKm: 0,
          currentSpeedKmh: 0,
          delayMinutes: 0,
          boardingStatus: 'NOT_STARTED',
          phase: 'SCHEDULED',
        },
      },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async setSpeedMultiplier(scheduleId: number, speedMultiplier: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      { $set: { speedMultiplier } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async openBoarding(scheduleOrRunId: number, _arg2?: unknown, _arg3?: unknown) {
    const scope = typeof _arg3 === 'object' && _arg3 !== null ? (_arg3 as { runDate?: string; runMode?: RunMode; trainRunId?: number }) : {};
    const filter = scope.trainRunId
      ? { trainRunId: scope.trainRunId }
      : typeof _arg2 === 'object' && _arg2 !== null && 'trainRunId' in _arg2 && (_arg2 as { trainRunId?: number }).trainRunId
        ? { trainRunId: (_arg2 as { trainRunId: number }).trainRunId }
        : { scheduleId: scheduleOrRunId, runDate: scope.runDate || todayIsoDate(), runMode: scope.runMode ?? 'LIVE' };
    const doc = await TrainRunModel.findOneAndUpdate(
      filter,
      { $set: { boardingStatus: 'OPEN', phase: 'BOARDING' } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return doc ? mapTrainRunToRecord(doc) : null;
  }

  async triggerDelay(scheduleId: number, delayMinutes: number, _reason?: string, _triggeredBy?: string, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      { $set: { delayMinutes } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async triggerPlatformChange(scheduleId: number, stationCodeOrPlatform: string | number | undefined, newPlatformOrCode: number | string | undefined, _newGate?: string, _triggeredBy?: string, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const stationCode = typeof stationCodeOrPlatform === 'string' ? stationCodeOrPlatform : String(newPlatformOrCode ?? 'MUM');
    const newPlatform = typeof stationCodeOrPlatform === 'number' ? stationCodeOrPlatform : Number(newPlatformOrCode ?? 1);
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id, 'stops.stationCode': stationCode.toUpperCase() },
      { $set: { 'stops.$.assignedPlatform': newPlatform, ...(_newGate ? { 'stops.$.assignedGate': _newGate } : {}) } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return doc ? mapTrainRunToRecord(doc) : run;
  }

  async advanceSimulation(scheduleId: number, deltaMinutes: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const nextElapsed = Math.min(180, Number(run.elapsed_sim_minutes) + deltaMinutes);
    const nextProgress = Math.min(1, Number((nextElapsed / 180).toFixed(4)));
    const nextPhase: TrainPhase = nextProgress >= 1 ? 'ARRIVED' : nextProgress > 0 ? 'EN_ROUTE' : run.phase;
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      {
        $set: {
          elapsedSimMinutes: nextElapsed,
          progressRatio: nextProgress,
          currentKm: Number((nextProgress * 508.2).toFixed(2)),
          currentSpeedKmh: nextPhase === 'ARRIVED' ? 0 : 280,
          phase: nextPhase,
        },
      },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async cancelRun(scheduleId: number, _reason?: string, _triggeredBy?: string, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      { $set: { isRunning: false, phase: 'CANCELLED' } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }

  async triggerApproach(scheduleId: number, scope: { runDate?: string; runMode?: RunMode; trainRunId?: number } = {}) {
    const run = await this.getState(scheduleId, scope);
    const doc = await TrainRunModel.findOneAndUpdate(
      { trainRunId: run.id },
      { $set: { phase: 'APPROACHING' } },
      { returnDocument: 'after' }
    ).lean<ITrainRun>();
    return mapTrainRunToRecord(doc!);
  }
}

export const mongoTrainSimulator = new MongoTrainSimulator();
