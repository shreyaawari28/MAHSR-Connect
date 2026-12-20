import { REALTIME_EVENT_CHANNEL, type RealtimeEventEnvelope } from '@pravaha/contracts';
import { io, Socket } from 'socket.io-client';
import { ENV } from '../config/env';

export type { RealtimeEventEnvelope };

type EventHandler = (envelope: RealtimeEventEnvelope) => void;
type StatusHandler = (connected: boolean) => void;

class OperationsRealtimeClient {
  private socket: Socket | null = null;
  private eventHandlers = new Set<EventHandler>();
  private statusHandlers = new Set<StatusHandler>();
  private recentEventKeys = new Set<string>();
  private connected = false;
  private activeToken: string | null = null;
  private lastEventSeq = 0;

  connect(token: string) {
    if (!token) return;
    if (this.socket && this.activeToken === token) return;
    if (this.socket) {
      this.disconnect();
    }
    this.activeToken = token;

    this.socket = io(ENV.wsUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1200,
      reconnectionDelayMax: 6000,
      auth: {
        token,
      },
    });

    this.socket.on('connect', () => {
      this.connected = true;
      this.statusHandlers.forEach((h) => h(true));
    });

    this.socket.on('connect_error', () => {
      this.connected = false;
      this.statusHandlers.forEach((h) => h(false));
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
      this.statusHandlers.forEach((h) => h(false));
    });

    this.socket.on(REALTIME_EVENT_CHANNEL, (envelope: RealtimeEventEnvelope) => {
      if (!envelope || !envelope.eventType) return;
      if (typeof envelope.eventSeq === 'number' && envelope.eventSeq > this.lastEventSeq) {
        this.lastEventSeq = envelope.eventSeq;
      }
      // Duplicate event guard using canonical eventId when present
      const clkVer = (envelope.payload?.clock as { version?: number } | undefined)?.version;
      const dedupeId =
        envelope.eventId ||
        `${envelope.eventType}:${envelope.trainRunId ?? envelope.scheduleId ?? clkVer ?? ''}:${envelope.timestamp}`;
      if (this.recentEventKeys.has(dedupeId)) return;
      this.recentEventKeys.add(dedupeId);
      if (this.recentEventKeys.size > 200) {
        const first = this.recentEventKeys.values().next().value;
        if (first) this.recentEventKeys.delete(first);
      }

      this.eventHandlers.forEach((h) => h(envelope));
    });
  }

  disconnect() {
    this.activeToken = null;
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.connected = false;
    this.statusHandlers.forEach((h) => h(false));
  }

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => {
      this.eventHandlers.delete(handler);
    };
  }

  getLastEventSeq(): number {
    return this.lastEventSeq;
  }

  advanceEventSeq(seq: number) {
    if (seq > this.lastEventSeq) {
      this.lastEventSeq = seq;
    }
  }

  onStatusChange(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.connected);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  isConnected() {
    return this.connected;
  }
}

export const opsRealtime = new OperationsRealtimeClient();
