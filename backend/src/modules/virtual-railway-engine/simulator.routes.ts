import {
  simulationClockAdvanceSchema,
  simulationClockResetSchema,
  simulationClockSpeedSchema,
  simulationClockStartSchema,
  simulatorAdvanceSchema,
  simulatorCancelRunSchema,
  simulatorDelaySchema,
  simulatorPlatformChangeSchema,
  simulatorRunScopeSchema,
  simulatorSpeedSchema,
  simulatorStartSchema,
} from '@pravaha/contracts/schemas';
import { RunMode } from '@pravaha/contracts';
import { Router } from 'express';
import { requireAuth, requireOperations } from '../../middleware/auth';
import { requireIntParam } from '../../middleware/validateParams';
import { mongoTrainSimulator as trainSimulator } from './trainSimulator.mongo';
import { RunScopeOptions } from './trainSimulator';

const router = Router();

function scopeFromQuery(q: Record<string, unknown>): RunScopeOptions {
  const scope: RunScopeOptions = {};
  if (typeof q.runDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.runDate)) {
    scope.runDate = q.runDate;
  }
  if (q.runMode === 'LIVE' || q.runMode === 'SANDBOX') {
    scope.runMode = q.runMode;
  }
  if (typeof q.trainRunId === 'string' && /^[1-9]\d*$/.test(q.trainRunId)) {
    scope.trainRunId = parseInt(q.trainRunId, 10);
  }
  return scope;
}

// ---------- Centralized Clock & Run Endpoints ----------

router.get('/clock', async (req, res, next) => {
  try {
    const envMode: RunMode = req.query.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
    const clock = await trainSimulator.getClock(envMode);
    res.json({ clock });
  } catch (err) {
    next(err);
  }
});

router.post('/clock/start', requireAuth, requireOperations, async (req, res, next) => {
  try {
    const body = simulationClockStartSchema.parse(req.body ?? {});
    const clock = await trainSimulator.startClock(body);
    res.json({ clock });
  } catch (err) {
    next(err);
  }
});

router.post('/clock/pause', requireAuth, requireOperations, async (req, res, next) => {
  try {
    const envMode: RunMode = req.body?.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
    const clock = await trainSimulator.pauseClock(envMode);
    res.json({ clock });
  } catch (err) {
    next(err);
  }
});

router.post('/clock/advance', requireAuth, requireOperations, async (req, res, next) => {
  try {
    const body = simulationClockAdvanceSchema.parse(req.body);
    const result = await trainSimulator.advanceClock(body.environment, body.deltaSimMinutes);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/clock/reset', requireAuth, requireOperations, async (req, res, next) => {
  try {
    const body = simulationClockResetSchema.parse(req.body ?? {});
    const clock = await trainSimulator.resetClock(body);
    res.json({ clock });
  } catch (err) {
    next(err);
  }
});

router.post('/clock/speed', requireAuth, requireOperations, async (req, res, next) => {
  try {
    const body = simulationClockSpeedSchema.parse(req.body);
    const clock = await trainSimulator.setClockSpeed(body.environment, body.speedMultiplier);
    res.json({ clock });
  } catch (err) {
    next(err);
  }
});

router.get('/runs', async (req, res, next) => {
  try {
    const runMode: RunMode = req.query.runMode === 'SANDBOX' ? 'SANDBOX' : 'LIVE';
    const runDate =
      typeof req.query.runDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.runDate)
        ? req.query.runDate
        : (await trainSimulator.getClock(runMode)).activeRunDate;
    const runs = await trainSimulator.listRunsForDate(runDate, runMode);
    res.json({ runDate, runMode, telemetrySource: 'VIRTUAL_ENGINE', isSimulated: true, runs });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/runs/:trainRunId/stops/:stationCode/open-boarding',
  requireAuth,
  requireOperations,
  requireIntParam('trainRunId'),
  async (req, res, next) => {
    try {
      const trainRunId = parseInt(String(req.params.trainRunId), 10);
      const snap = await trainSimulator.getRunSnapshot(trainRunId);
      if (!snap) {
        res.status(404).json({ error: 'Train run not found' });
        return;
      }
      const simulation = await trainSimulator.openBoarding(snap.scheduleId, `OPERATOR:${req.user!.userId}`, {
        trainRunId,
        stationCode: String(req.params.stationCode).toUpperCase(),
      });
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Schedule-Scoped Simulator Endpoints (Run-Aware + Legacy Compatible) ----------

router.get('/status/:scheduleId', requireIntParam('scheduleId'), async (req, res, next) => {
  try {
    const scheduleId = parseInt(String(req.params.scheduleId), 10);
    const scope = scopeFromQuery(req.query as Record<string, unknown>);
    const snap = await trainSimulator.getSnapshot(scheduleId, scope);
    if (!snap) {
      res.status(404).json({ error: 'Simulation not found for schedule' });
      return;
    }

    const recentEvents = await trainSimulator.getRecentEvents(scheduleId, 20, {
      trainRunId: snap.trainRunId,
    });

    res.json({
      simulation: snap,
      recentEvents,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:scheduleId/start',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorStartSchema.parse(req.body);
      const simulation = await trainSimulator.startSimulation(scheduleId, body.speedMultiplier, {
        runDate: body.runDate,
        runMode: body.runMode,
        trainRunId: body.trainRunId,
      });
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/pause',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const scope = simulatorRunScopeSchema.parse(req.body ?? {});
      const simulation = await trainSimulator.pauseSimulation(scheduleId, scope);
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/reset',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const scope = simulatorRunScopeSchema.parse(req.body ?? {});
      const simulation = await trainSimulator.resetSimulation(scheduleId, scope);
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/speed',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorSpeedSchema.parse(req.body);
      const simulation = await trainSimulator.setSpeedMultiplier(scheduleId, body.speedMultiplier, {
        runDate: body.runDate,
        runMode: body.runMode,
        trainRunId: body.trainRunId,
      });
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/open-boarding',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const scope = simulatorRunScopeSchema.parse(req.body ?? {});
      const stationCode =
        typeof req.body?.stationCode === 'string' ? req.body.stationCode.trim().toUpperCase() : undefined;
      const simulation = await trainSimulator.openBoarding(scheduleId, `OPERATOR:${req.user!.userId}`, {
        ...scope,
        stationCode,
      });
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/delay',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorDelaySchema.parse(req.body);
      const simulation = await trainSimulator.triggerDelay(
        scheduleId,
        body.delayMinutes,
        body.reason,
        `OPERATOR:${req.user!.userId}`,
        {
          runDate: body.runDate,
          runMode: body.runMode,
          trainRunId: body.trainRunId,
        }
      );
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/platform-change',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorPlatformChangeSchema.parse(req.body);
      const simulation = await trainSimulator.triggerPlatformChange(
        scheduleId,
        body.newPlatform,
        body.newGate,
        `OPERATOR:${req.user!.userId}`,
        body.stationCode,
        {
          runDate: body.runDate,
          runMode: body.runMode,
          trainRunId: body.trainRunId,
        }
      );
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/advance',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorAdvanceSchema.parse(req.body);
      const simulation = await trainSimulator.advanceSimulation(scheduleId, body.deltaSimMinutes, {
        runDate: body.runDate,
        runMode: body.runMode,
        trainRunId: body.trainRunId,
      });
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:scheduleId/cancel',
  requireAuth,
  requireOperations,
  requireIntParam('scheduleId'),
  async (req, res, next) => {
    try {
      const scheduleId = parseInt(String(req.params.scheduleId), 10);
      const body = simulatorCancelRunSchema.parse(req.body ?? {});
      const simulation = await trainSimulator.cancelRun(
        scheduleId,
        body.reason,
        `OPERATOR:${req.user!.userId}`,
        {
          runDate: body.runDate,
          runMode: body.runMode,
          trainRunId: body.trainRunId,
        }
      );
      res.json({ simulation });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
