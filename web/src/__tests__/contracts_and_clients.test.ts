import {
  CORRIDOR_CONSTANTS,
  OPERATIONS_REALTIME_EVENTS,
  REALTIME_EVENT_CHANNEL,
  SIMULATOR_BOUNDS,
  SIMULATOR_SPEED_PRESETS,
  TRAIN_PHASES,
} from '@pravaha/contracts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StatusPill, toneFromJourneyState, toneFromSim } from '../components/StatusPill';
import { PREF_TOAST_ALERTS_KEY } from '../context/OperationsContext';
import { ApiError, OperationsApiClient } from '../services/apiClient';

describe('Web Operations Console — Contracts & Client Regression', () => {
  it('resolves @pravaha/contracts constants and realtime channel cleanly in ESM', () => {
    assert.equal(CORRIDOR_CONSTANTS.totalDistanceKm, 508.2);
    assert.equal(CORRIDOR_CONSTANTS.qrTicketPrefix, 'MAHSR1.');
    assert.equal(REALTIME_EVENT_CHANNEL, 'mahsr:event');
    assert.ok(OPERATIONS_REALTIME_EVENTS.includes('TRAIN_POSITION_UPDATED'));
    assert.ok(SIMULATOR_SPEED_PRESETS.includes(SIMULATOR_BOUNDS.minSpeedMultiplier));
    assert.ok(SIMULATOR_SPEED_PRESETS.includes(SIMULATOR_BOUNDS.maxSpeedMultiplier));
    assert.equal(TRAIN_PHASES.length, 5);
    assert.equal(typeof StatusPill, 'function');
    assert.equal(PREF_TOAST_ALERTS_KEY, 'mahsr_ops_pref_toast_alerts');
  });

  it('maps simulator phases and journey states to deterministic status pill tones', () => {
    assert.equal(toneFromSim('EN_ROUTE', 0, 'NOT_STARTED'), 'ontime');
    assert.equal(toneFromSim('EN_ROUTE', 12, 'NOT_STARTED'), 'delayed');
    assert.equal(toneFromSim('BOARDING', 0, 'OPEN'), 'boarding');
    assert.equal(toneFromSim('APPROACHING', 0, 'COMPLETED'), 'delayed');
    assert.equal(toneFromSim('ARRIVED', 0, 'COMPLETED'), 'completed');

    assert.equal(toneFromJourneyState('CANCELLED'), 'cancelled');
    assert.equal(toneFromJourneyState('COMPLETED'), 'completed');
    assert.equal(toneFromJourneyState('BOARDING'), 'boarding');
    assert.equal(toneFromJourneyState('ARRIVING'), 'delayed');
    assert.equal(toneFromJourneyState('ONBOARD'), 'ontime');
  });

  it('attaches Authorization header, throws typed ApiError, and triggers 401 handler cleanly', async () => {
    const client = new OperationsApiClient();
    client.setToken('ops-jwt-test');

    let unauthorizedCount = 0;
    client.setUnauthorizedHandler(() => {
      unauthorizedCount += 1;
    });

    const originalFetch = globalThis.fetch;
    let capturedAuthHeader = '';

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuthHeader = headers.Authorization ?? '';
      return new Response(JSON.stringify({ error: 'Token expired', code: 'UNAUTHORIZED' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      await assert.rejects(
        () => client.getMe(),
        (err: unknown) => {
          if (!(err instanceof ApiError)) {
            assert.fail('Expected ApiError instance');
          }
          assert.equal(err.status, 401);
          assert.equal(err.code, 'UNAUTHORIZED');
          assert.equal(err.message, 'Token expired');
          return true;
        }
      );
      assert.equal(capturedAuthHeader, 'Bearer ops-jwt-test');
      assert.equal(unauthorizedCount, 1);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            latestSeq: 42,
            events: [{ eventId: 'evt-1', eventSeq: 42, eventType: 'PLATFORM_CHANGED', timestamp: '2026-12-08T00:00:00Z', payload: {} }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;

      const replay = await client.getReplayEvents(10);
      assert.equal(replay.latestSeq, 42);
      assert.equal(replay.events.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
