import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SimulationClockDto } from '@pravaha/contracts';
import { opsApi } from '../services/apiClient';
import { opsRealtime } from '../services/realtimeClient';

function reconcileOpsClock(
  prev: { clock: SimulationClockDto } | undefined,
  incoming: SimulationClockDto
): { clock: SimulationClockDto } {
  if (prev?.clock && incoming.version < prev.clock.version) {
    return prev;
  }
  return { clock: incoming };
}

describe('Web Operations Control — Clock Sync, Dynamic Speed Endpoints & Realtime Cleanup', () => {
  it('exposes centralized clock & train-scoped speed API methods cleanly', () => {
    assert.equal(typeof opsApi.getSimulatorClock, 'function');
    assert.equal(typeof opsApi.startSimulatorClock, 'function');
    assert.equal(typeof opsApi.pauseSimulatorClock, 'function');
    assert.equal(typeof opsApi.resetSimulatorClock, 'function');
    assert.equal(typeof opsApi.setSimulatorClockSpeed, 'function');
    assert.equal(typeof opsApi.advanceSimulatorClock, 'function');
    assert.equal(typeof opsApi.setSimulatorSpeed, 'function');
  });

  it('rejects out-of-order SIMULATION_CLOCK_UPDATED frames with older version', () => {
    const newer: SimulationClockDto = {
      environment: 'LIVE',
      activeRunDate: '2026-12-09',
      simMinutesSinceMidnight: 400,
      speedMultiplier: 30,
      isRunning: true,
      version: 14,
      updatedAt: '2026-12-09T06:40:00.000Z',
    };
    const stale: SimulationClockDto = {
      environment: 'LIVE',
      activeRunDate: '2026-12-09',
      simMinutesSinceMidnight: 360,
      speedMultiplier: 120,
      isRunning: false,
      version: 12,
      updatedAt: '2026-12-09T06:00:00.000Z',
    };

    const reconciled = reconcileOpsClock({ clock: newer }, stale);
    assert.equal(reconciled.clock.version, 14);
    assert.equal(reconciled.clock.speedMultiplier, 30);
    assert.equal(reconciled.clock.isRunning, true);
  });

  it('cleans up WebSocket status and event handlers on unmount/disconnect without duplicate leaks', () => {
    const internal = opsRealtime as unknown as {
      eventHandlers: Set<unknown>;
      statusHandlers: Set<unknown>;
      activeToken: string | null;
    };
    const e0 = internal.eventHandlers.size;
    const s0 = internal.statusHandlers.size;

    for (let i = 0; i < 10; i += 1) {
      const u1 = opsRealtime.onEvent(() => {});
      const u2 = opsRealtime.onStatusChange(() => {});
      u1();
      u2();
    }

    assert.equal(internal.eventHandlers.size, e0);
    assert.equal(internal.statusHandlers.size, s0);
    opsRealtime.disconnect();
    assert.equal(internal.activeToken, null);
  });
});
