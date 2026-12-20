import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeOfflineStationRoute } from '../services/offlineStationRouter';
import {
  evaluateDataFreshness,
  OfflineStore,
  OfflineUnsafeOperationError,
  StorageBackend,
} from '../services/offlineStore';

class MemoryStorage implements StorageBackend {
  public store = new Map<string, string>();
  async getItem(k: string) {
    return this.store.get(k) ?? null;
  }
  async setItem(k: string, v: string) {
    this.store.set(k, v);
  }
  async removeItem(k: string) {
    this.store.delete(k);
  }
  async getAllKeys() {
    return Array.from(this.store.keys());
  }
  async multiRemove(keys: readonly string[]) {
    for (const k of keys) this.store.delete(k);
  }
}

describe('Checkpoint 3E — Offline-First Passenger Store & Isolation', () => {
  it('isolates passenger-scoped caches across logout and account switches', async () => {
    const mem = new MemoryStorage();
    const secureMem = new MemoryStorage();
    const offline = new OfflineStore(mem, secureMem);

    await offline.saveBookings('user-A', [
      {
        id: 'bk-a',
        bookingRef: 'REF-A',
        ticket: {
          id: 'tk-a',
          bookingId: 'bk-a',
          qrPayload: 'MAHSR1.secret-payload-user-A',
          qrSignature: 'hmac-sig-user-A',
          status: 'VALID',
          issuedAt: '2026-12-08T10:00:00Z',
          validatedAt: null,
        },
      } as never,
    ]);
    await offline.saveNotifications('user-A', [{ id: 'n-a', title: 'A Alert' } as never], 1);
    await offline.saveBookings('user-B', [
      { id: 'bk-b', bookingRef: 'REF-B' } as never,
    ]);

    // Check #8: QR secrets stored in SecureStore adapter and redacted in AsyncStorage
    const rawAsyncJson = await mem.getItem('pravaha_offline_v1:user:user-A:bookings');
    assert.ok(rawAsyncJson);
    assert.equal(rawAsyncJson.includes('MAHSR1.secret-payload-user-A'), false);
    assert.equal(rawAsyncJson.includes('hmac-sig-user-A'), false);
    assert.equal(rawAsyncJson.includes('[SECURED_OFFLINE]'), true);
    assert.ok(await secureMem.getItem('pravaha_qr_user-A_bk-a'));

    const loadedA = await offline.loadBookings('user-A');
    assert.equal(loadedA[0]?.ticket?.qrPayload, 'MAHSR1.secret-payload-user-A');
    assert.equal(loadedA[0]?.ticket?.qrSignature, 'hmac-sig-user-A');

    // Switching / clearing user-A removes only user-A data across both AsyncStorage and SecureStore
    await offline.clearUserCache('user-A');
    assert.deepEqual(await offline.loadBookings('user-A'), []);
    assert.equal(await secureMem.getItem('pravaha_qr_user-A_bk-a'), null);
    assert.equal((await offline.loadBookings('user-B')).length, 1);

    await offline.clearOtherUserCaches('user-A');
    assert.deepEqual(await offline.loadBookings('user-B'), []);
  });

  it('flags offline snapshots and stale timestamps explicitly without pretending cached data is live', () => {
    const now = Date.parse('2026-12-08T10:10:00Z');
    const recentSync = '2026-12-08T10:09:30Z';
    const oldSync = '2026-12-08T10:00:00Z';

    const offlineRecent = evaluateDataFreshness(recentSync, false, now);
    assert.equal(offlineRecent.isOffline, true);
    assert.equal(offlineRecent.isStale, true);
    assert.match(offlineRecent.statusLabel, /Offline/);

    const onlineFresh = evaluateDataFreshness(recentSync, true, now);
    assert.equal(onlineFresh.isOffline, false);
    assert.equal(onlineFresh.isStale, false);

    const onlineStale = evaluateDataFreshness(oldSync, true, now, 120_000);
    assert.equal(onlineStale.isOffline, false);
    assert.equal(onlineStale.isStale, true);
    assert.match(onlineStale.statusLabel, /Delayed sync/);
  });

  it('queues only safe idempotent offline actions, blocks bookings/gate-validation, and flushes FIFO', async () => {
    const mem = new MemoryStorage();
    const offline = new OfflineStore(mem);

    // Unsafe authoritative mutations must reject immediately offline
    for (const unsafe of [
      'CONFIRM_BOOKING',
      'PAYMENT',
      'AUTHORITATIVE_GATE_VALIDATION',
      'LOCK_SEATS',
    ]) {
      await assert.rejects(
        () => offline.enqueueSafeMutation('user-A', unsafe, { test: true }),
        OfflineUnsafeOperationError
      );
    }

    // Safe mutations enqueue cleanly with unique idempotency keys & deduplication
    await offline.enqueueSafeMutation('user-A', 'MARK_NOTIFICATION_READ', { notificationId: 'n1' });
    await offline.enqueueSafeMutation('user-A', 'MARK_NOTIFICATION_READ', { notificationId: 'n1' }); // deduped
    await offline.enqueueSafeMutation('user-A', 'UPDATE_CHECKPOINT', {
      bookingId: 'bk1',
      checkpoint: 'AT_ENTRANCE',
    });
    await offline.enqueueSafeMutation('user-A', 'ACKNOWLEDGE_RECOMMENDATION', {
      recommendationId: 'rec1',
    });

    await offline.enqueueSafeMutation('user-A', 'UPDATE_PREFERENCES', {
      preferredLanguage: 'hi',
    });
    await offline.enqueueSafeMutation('user-A', 'REQUEST_ASSISTANCE', {
      bookingId: 'bk1',
      note: 'Ramp assistance needed',
    });

    const queue = await offline.loadMutationQueue('user-A');
    assert.equal(queue.length, 5);
    assert.equal(queue[0].type, 'MARK_NOTIFICATION_READ');
    assert.equal(queue[1].type, 'UPDATE_CHECKPOINT');
    assert.equal(queue[2].type, 'ACKNOWLEDGE_RECOMMENDATION');
    assert.equal(queue[3].type, 'UPDATE_PREFERENCES');
    assert.equal(queue[4].type, 'REQUEST_ASSISTANCE');

    const executedOrder: string[] = [];
    const flushed = await offline.flushMutationQueue('user-A', {
      markNotificationRead: async (id) => {
        executedOrder.push(`read:${id}`);
      },
      markAllNotificationsRead: async () => {},
      updateCheckpoint: async (bId, ck, key, clientUpdatedAt) => {
        assert.ok(key.startsWith('off_'));
        assert.ok(clientUpdatedAt && !Number.isNaN(Date.parse(clientUpdatedAt)));
        executedOrder.push(`ckpt:${bId}:${ck}`);
      },
      acknowledgeRecommendation: async (rId, key) => {
        assert.ok(key.startsWith('off_'));
        executedOrder.push(`ack:${rId}`);
      },
      updatePreferences: async (payload) => {
        assert.ok(payload.clientUpdatedAt && !Number.isNaN(Date.parse(payload.clientUpdatedAt)));
        executedOrder.push(`pref:${payload.preferredLanguage}`);
      },
      requestAssistance: async (bId, note, key) => {
        assert.ok(key.startsWith('off_'));
        executedOrder.push(`assist:${bId}:${note}`);
      },
    });

    assert.equal(flushed.flushedCount, 5);
    assert.equal(flushed.remainingQueue.length, 0);
    assert.deepEqual(executedOrder, [
      'read:n1',
      'ckpt:bk1:AT_ENTRANCE',
      'ack:rec1',
      'pref:hi',
      'assist:bk1:Ramp assistance needed',
    ]);
  });

  it('computes offline accessible & closure-aware station routes from cached graph', () => {
    const graph = {
      stationCode: 'MUM',
      stationName: 'Mumbai BKC',
      isUnderground: true,
      isIllustrativeLayout: true,
      cachedAt: new Date().toISOString(),
      nodes: [
        {
          id: 1,
          nodeCode: 'ACCESSIBLE_ENTRANCE',
          name: 'Ramp Entry',
          nodeType: 'ENTRANCE' as const,
          levelLabel: 'Street',
          x: 0,
          y: 0,
          zLevel: 0,
          platformNumber: null,
          gateCode: null,
          coachCode: null,
          isStepFree: true,
          isAccessibleFacility: true,
          isOperational: true,
          isIllustrative: true,
        },
        {
          id: 2,
          nodeCode: 'ESCALATOR_BANK',
          name: 'Escalator',
          nodeType: 'ESCALATOR' as const,
          levelLabel: 'B1',
          x: 50,
          y: 0,
          zLevel: -1,
          platformNumber: null,
          gateCode: null,
          coachCode: null,
          isStepFree: false,
          isAccessibleFacility: false,
          isOperational: true,
          isIllustrative: true,
        },
        {
          id: 3,
          nodeCode: 'ELEVATOR_BANK',
          name: 'Elevator',
          nodeType: 'ELEVATOR' as const,
          levelLabel: 'B1',
          x: 50,
          y: 50,
          zLevel: -1,
          platformNumber: null,
          gateCode: null,
          coachCode: null,
          isStepFree: true,
          isAccessibleFacility: true,
          isOperational: true,
          isIllustrative: true,
        },
        {
          id: 4,
          nodeCode: 'PLATFORM_1',
          name: 'Platform 1',
          nodeType: 'PLATFORM' as const,
          levelLabel: 'B3',
          x: 100,
          y: 0,
          zLevel: -3,
          platformNumber: 1,
          gateCode: 'G-BKC-1',
          coachCode: null,
          isStepFree: true,
          isAccessibleFacility: false,
          isOperational: true,
          isIllustrative: true,
        },
      ],
      edges: [
        {
          id: 10,
          edgeCode: 'E1',
          fromNodeId: 1,
          toNodeId: 2,
          fromNodeCode: 'ACCESSIBLE_ENTRANCE',
          toNodeCode: 'ESCALATOR_BANK',
          distanceMeters: 20,
          traversalSeconds: 20,
          direction: 'BIDIRECTIONAL' as const,
          transitionType: 'WALKWAY' as const,
          isStepFree: true,
          isWheelchairAccessible: true,
          isTactileGuided: false,
          isOperational: true,
          isTemporarilyClosed: false,
          closureReason: null,
          isIllustrative: true,
        },
        {
          id: 11,
          edgeCode: 'E2',
          fromNodeId: 2,
          toNodeId: 4,
          fromNodeCode: 'ESCALATOR_BANK',
          toNodeCode: 'PLATFORM_1',
          distanceMeters: 25,
          traversalSeconds: 20,
          direction: 'BIDIRECTIONAL' as const,
          transitionType: 'ESCALATOR' as const,
          isStepFree: false,
          isWheelchairAccessible: false,
          isTactileGuided: false,
          isOperational: true,
          isTemporarilyClosed: false,
          closureReason: null,
          isIllustrative: true,
        },
        {
          id: 12,
          edgeCode: 'E3',
          fromNodeId: 1,
          toNodeId: 3,
          fromNodeCode: 'ACCESSIBLE_ENTRANCE',
          toNodeCode: 'ELEVATOR_BANK',
          distanceMeters: 25,
          traversalSeconds: 30,
          direction: 'BIDIRECTIONAL' as const,
          transitionType: 'RAMP' as const,
          isStepFree: true,
          isWheelchairAccessible: true,
          isTactileGuided: true,
          isOperational: true,
          isTemporarilyClosed: false,
          closureReason: null,
          isIllustrative: true,
        },
        {
          id: 13,
          edgeCode: 'E4',
          fromNodeId: 3,
          toNodeId: 4,
          fromNodeCode: 'ELEVATOR_BANK',
          toNodeCode: 'PLATFORM_1',
          distanceMeters: 30,
          traversalSeconds: 40,
          direction: 'BIDIRECTIONAL' as const,
          transitionType: 'ELEVATOR' as const,
          isStepFree: true,
          isWheelchairAccessible: true,
          isTactileGuided: true,
          isOperational: true,
          isTemporarilyClosed: false,
          closureReason: null,
          isIllustrative: true,
        },
      ],
    };

    const route = computeOfflineStationRoute(graph, {
      checkpoint: 'AT_ENTRANCE',
      toPlatform: 1,
      stepFree: true,
      wheelchair: true,
    });
    assert.equal(route.reachable, true);
    assert.equal(route.elevatorTransfers, 1);
    assert.equal(route.totalWalkSeconds, 70);
    assert.equal(route.instructions.some((i) => i.transitionType === 'ESCALATOR'), false);
  });
});
