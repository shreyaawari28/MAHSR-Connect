import type { OperationsEventType } from './enums.js';

export type DomainEventType =
  | OperationsEventType
  | 'RAILWAY_RUN_STARTED'
  | 'RAILWAY_RUN_STOP_APPROACHING'
  | 'RAILWAY_RUN_STOP_ARRIVED'
  | 'RAILWAY_RUN_STOP_DEPARTED'
  | 'RAILWAY_BOARDING_WINDOW_CHANGED'
  | 'RAILWAY_RUN_DELAY_UPDATED'
  | 'RAILWAY_PLATFORM_REASSIGNED'
  | 'RAILWAY_RUN_COMPLETED'
  | 'RAILWAY_RUN_CANCELLED'
  | 'RAILWAY_RUN_RESET'
  | 'RAILWAY_SIM_TIME_ADVANCED'
  | 'RAILWAY_RUN_TIME_PROGRESSED'
  | 'STATION_EDGE_UPDATED'
  | 'BOOKING_CREATED'
  | 'BOOKING_CANCELLED'
  | 'BOOKING_STATE_CHANGED'
  | 'PASSENGER_CHECKPOINT_UPDATED'
  | 'ORCHESTRATION_UPDATED'
  | 'RECOVERY_OFFERS_UPDATED';

export type SocketInboundEventType =
  | OperationsEventType
  | DomainEventType
  | 'SIMULATION_CLOCK_UPDATED'
  | 'NOTIFICATION_CREATED'
  | 'BOOKING_UPDATED'
  | 'RECOMMENDATION_UPDATED'
  | 'RECOVERY_UPDATED';

export interface RealtimeEventEnvelope<T extends string = SocketInboundEventType | string> {
  eventId?: string;
  eventSeq?: number;
  eventType: T;
  scheduleId?: number;
  trainRunId?: number;
  runDate?: string;
  runMode?: 'LIVE' | 'SANDBOX';
  telemetrySource?: 'VIRTUAL_ENGINE' | 'EXTERNAL_FEED';
  userId?: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export const REALTIME_EVENT_CHANNEL = 'mahsr:event' as const;

export const OPERATIONS_REALTIME_EVENTS: readonly OperationsEventType[] = [
  'TRAIN_POSITION_UPDATED',
  'TRAIN_DELAYED',
  'PLATFORM_CHANGED',
  'BOARDING_STARTED',
  'PASSENGER_BOARDED',
  'DESTINATION_APPROACHING',
  'JOURNEY_COMPLETED',
  'OPERATIONAL_ANNOUNCEMENT',
] as const;

export interface ServerToClientEvents {
  'mahsr:event': (envelope: RealtimeEventEnvelope) => void;
  TRAIN_POSITION_UPDATED: (envelope: RealtimeEventEnvelope<'TRAIN_POSITION_UPDATED'>) => void;
  TRAIN_DELAYED: (envelope: RealtimeEventEnvelope<'TRAIN_DELAYED'>) => void;
  PLATFORM_CHANGED: (envelope: RealtimeEventEnvelope<'PLATFORM_CHANGED'>) => void;
  BOARDING_STARTED: (envelope: RealtimeEventEnvelope<'BOARDING_STARTED'>) => void;
  PASSENGER_BOARDED: (envelope: RealtimeEventEnvelope<'PASSENGER_BOARDED'>) => void;
  DESTINATION_APPROACHING: (envelope: RealtimeEventEnvelope<'DESTINATION_APPROACHING'>) => void;
  JOURNEY_COMPLETED: (envelope: RealtimeEventEnvelope<'JOURNEY_COMPLETED'>) => void;
  SIMULATION_CLOCK_UPDATED: (envelope: RealtimeEventEnvelope<'SIMULATION_CLOCK_UPDATED'>) => void;
  NOTIFICATION_CREATED: (envelope: RealtimeEventEnvelope<'NOTIFICATION_CREATED'>) => void;
  BOOKING_UPDATED: (envelope: RealtimeEventEnvelope<'BOOKING_UPDATED'>) => void;
  RECOMMENDATION_UPDATED: (envelope: RealtimeEventEnvelope<'RECOMMENDATION_UPDATED'>) => void;
  RECOVERY_UPDATED: (envelope: RealtimeEventEnvelope<'RECOVERY_UPDATED'>) => void;
}

export interface ClientToServerEvents {
  'subscribe:schedule': (scheduleId: number | string) => void;
  'unsubscribe:schedule': (scheduleId: number | string) => void;
}
