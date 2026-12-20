import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { SimulationClockDto } from '@pravaha/contracts';
import {
  formatClockIst,
  normalizeRunId,
  reconcileClockSnapshot,
  reconcileRunSimulation,
} from '../services/clockSync';
import { RealtimeClientCore } from '../services/realtimeCore';
import type { SimulationStateSnapshot } from '../types/models';

function makeClock(overrides?: Partial<SimulationClockDto>): SimulationClockDto {
  return {
    environment: 'LIVE',
    activeRunDate: '2026-12-09',
    simMinutesSinceMidnight: 390,
    speedMultiplier: 60,
    isRunning: true,
    version: 10,
    updatedAt: '2026-12-09T06:30:00.000Z',
    ...overrides,
  };
}

function makeSim(overrides?: Partial<SimulationStateSnapshot>): SimulationStateSnapshot {
  return {
    trainRunId: 1248,
    runDate: '2026-12-09',
    runMode: 'LIVE',
    scheduleId: 1,
    trainId: 1,
    trainNumber: '89101',
    trainName: 'Vande Bullet Rapid',
    isRunning: true,
    speedMultiplier: 60,
    elapsedSimMinutes: 25,
    progressRatio: 0.2,
    currentKm: 95.4,
    currentSpeedKmh: 300,
    currentStationCode: 'THN',
    nextStationCode: 'SRT',
    etaNextStationMin: 35,
    etaDestinationMin: 102,
    delayMinutes: 0,
    activePlatform: 1,
    boardingStatus: 'OPEN',
    phase: 'EN_ROUTE',
    updatedAt: '2026-12-09T06:40:00.000Z',
    ...overrides,
  };
}

describe('Mobile Critical Bug Fixes — Render Loop Guards, Clock Monotonicity & Out-of-Order Rejection', () => {
  it('enforces clock monotonicity and rejects stale or out-of-order clock snapshots', () => {
    const c10 = makeClock({ version: 10, simMinutesSinceMidnight: 390, speedMultiplier: 60 });
    const c11 = makeClock({
      version: 11,
      simMinutesSinceMidnight: 395,
      speedMultiplier: 30,
      updatedAt: '2026-12-09T06:30:10.000Z',
    });
    const staleLowerVer = makeClock({ version: 9, simMinutesSinceMidnight: 360, speedMultiplier: 120 });
    const staleOlderTs = makeClock({
      version: 11,
      simMinutesSinceMidnight: 380,
      updatedAt: '2026-12-09T06:29:59.000Z',
    });

    let current = reconcileClockSnapshot(null, c10);
    current = reconcileClockSnapshot(current, c11);
    assert.equal(current.version, 11);
    assert.equal(current.speedMultiplier, 30);

    // Out-of-order HTTP/WS frames must NEVER roll clock back to version 9 or 120x
    current = reconcileClockSnapshot(current, staleLowerVer);
    assert.equal(current.version, 11);
    assert.equal(current.speedMultiplier, 30);

    current = reconcileClockSnapshot(current, staleOlderTs);
    assert.equal(current.simMinutesSinceMidnight, 395);
    assert.equal(formatClockIst(395), '06:35 IST');
  });

  it('rejects wrong trainRunId telemetry, stale timestamps, and backward train movement jumps', () => {
    const curRun = makeSim({ trainRunId: 1248, elapsedSimMinutes: 25, currentKm: 95.4 });
    const wrongDateRun = makeSim({ trainRunId: 4, elapsedSimMinutes: 90, currentKm: 410 });
    const staleTsRun = makeSim({
      trainRunId: 1248,
      elapsedSimMinutes: 40,
      updatedAt: '2026-12-09T06:35:00.000Z',
    });
    const backwardRun = makeSim({
      trainRunId: 1248,
      elapsedSimMinutes: 10,
      currentKm: 40,
      updatedAt: '2026-12-09T06:41:00.000Z',
    });
    const nextRun = makeSim({
      trainRunId: 1248,
      elapsedSimMinutes: 28,
      currentKm: 112.1,
      updatedAt: '2026-12-09T06:41:05.000Z',
    });

    // Different trainRunId on same scheduleId is ignored when passenger booking pins trainRunId=1248
    assert.equal(reconcileRunSimulation(curRun, wrongDateRun, 1248), curRun);
    assert.equal(reconcileRunSimulation(curRun, staleTsRun, 1248), curRun);
    assert.equal(reconcileRunSimulation(curRun, backwardRun, 1248), curRun);
    assert.equal(reconcileRunSimulation(curRun, nextRun, 1248), nextRun);
  });

  it('cleans up listeners cleanly across repeated mount/unmount cycles without duplicate subscriptions', () => {
    const client = new RealtimeClientCore(() => 'http://127.0.0.1:4000');
    const internal = client as unknown as {
      listeners: Set<unknown>;
      connectionListeners: Set<unknown>;
      subscribedSchedules: Set<number>;
      subscribedRuns: Set<number>;
    };

    const baseEvtCount = internal.listeners.size;
    const baseConnCount = internal.connectionListeners.size;

    for (let i = 0; i < 20; i += 1) {
      const u1 = client.addEventListener(() => {});
      const u2 = client.addConnectionListener(() => {});
      client.subscribeSchedule(1);
      client.subscribeRun(1248);
      u1();
      u2();
    }

    assert.equal(internal.listeners.size, baseEvtCount);
    assert.equal(internal.connectionListeners.size, baseConnCount);
    assert.equal(internal.subscribedSchedules.has(1), true);
    assert.equal(internal.subscribedRuns.has(1248), true);
  });

  it('guarantees AppContext callbacks have no self-referential state loops and memoizes Provider value', () => {
    const appCtxSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AppContext.tsx'),
      'utf-8'
    );
    // Regression guard against Maximum update depth exceeded: callbacks must not depend on state they mutate
    assert.equal(
      appCtxSrc.includes('[orchestrationByBooking]'),
      false,
      'refreshOrchestration/updateCheckpoint must use orchestrationRef instead of depending on orchestrationByBooking'
    );
    assert.equal(
      appCtxSrc.includes('[recoveryByBooking]'),
      false,
      'refreshRecovery must use recoveryRef instead of depending on recoveryByBooking'
    );
    assert.equal(
      appCtxSrc.includes('useMemo<AppContextValue>'),
      true,
      'AppContext.Provider value must be memoized'
    );
    assert.equal(
      appCtxSrc.includes('unreadCount,\n  ]);'),
      false,
      'Realtime listener registration useEffect must not re-subscribe on unreadCount changes'
    );

    const liveSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/screens/LiveJourneyScreen.tsx'),
      'utf-8'
    );
    const platSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/screens/PlatformBoardingScreen.tsx'),
      'utf-8'
    );
    const qrSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/screens/QrTicketScreen.tsx'),
      'utf-8'
    );
    assert.equal(liveSrc.includes('refreshClock()'), true);
    assert.equal(liveSrc.includes('simulationByRun'), true);
    assert.equal(platSrc.includes('[bookingId, loadBooking, setSelectedBookingId]'), true);
    assert.equal(platSrc.includes('simulationByRun'), true);
    assert.equal(qrSrc.includes('[bookingId, listShareLinks]'), true);
    assert.equal(appCtxSrc.includes("'TRAIN_DELAYED'"), true);
  });

  it('normalizes string vs numeric trainRunId and isolates multi-date runs on the same schedule', () => {
    assert.equal(normalizeRunId('4'), 4);
    assert.equal(normalizeRunId(4), 4);
    assert.equal(normalizeRunId('invalid'), null);

    // Regression guard: PostgreSQL BIGINT bookings return trainRunId="4" while telemetry uses 4
    const initialRun4 = makeSim({
      trainRunId: 4,
      runDate: '2026-12-08',
      elapsedSimMinutes: 12,
      currentKm: 60.5,
      updatedAt: '2026-12-08T06:20:00.000Z',
    });
    const nextRun4 = makeSim({
      trainRunId: 4,
      runDate: '2026-12-08',
      elapsedSimMinutes: 14,
      currentKm: 72.1,
      updatedAt: '2026-12-08T06:21:00.000Z',
    });
    const wrongDateRun1248 = makeSim({
      trainRunId: 1248,
      runDate: '2026-12-09',
      elapsedSimMinutes: 0,
      currentKm: 0,
      phase: 'SCHEDULED',
      speedMultiplier: 120,
      updatedAt: '2026-12-09T06:30:00.000Z',
    });

    const acceptedFromStrPin = reconcileRunSimulation(initialRun4, nextRun4, '4');
    assert.equal(acceptedFromStrPin, nextRun4);
    assert.equal(typeof acceptedFromStrPin?.trainRunId, 'number');

    // A booking pinned to string "4" must ignore telemetry from run 1248 / run 3 on the same scheduleId=1
    assert.equal(reconcileRunSimulation(nextRun4, wrongDateRun1248, '4'), nextRun4);

    // Distinct runs coexist in run-scoped lookup map without colliding
    const byRun: Record<number, SimulationStateSnapshot> = {
      4: nextRun4,
      1248: wrongDateRun1248,
    };
    assert.equal(byRun[Number('4')]?.currentKm, 72.1);
    assert.equal(byRun[1248]?.currentKm, 0);
  });
});
