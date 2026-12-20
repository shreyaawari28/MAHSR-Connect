import { PoolClient } from 'pg';
import { DispatchedDomainEvent, domainEventBus } from '../../realtime/domainEventBus';
import { journeyOrchestrationService } from './orchestration.service';

let registered = false;

export function ensureJourneyOrchestrationConsumersRegistered(): void {
  if (registered) return;
  registered = true;

  const RUN_EVENTS = [
    'RAILWAY_RUN_STARTED',
    'RAILWAY_RUN_STOP_APPROACHING',
    'RAILWAY_RUN_STOP_ARRIVED',
    'RAILWAY_RUN_STOP_DEPARTED',
    'RAILWAY_BOARDING_WINDOW_CHANGED',
    'RAILWAY_RUN_DELAY_UPDATED',
    'RAILWAY_PLATFORM_REASSIGNED',
    'RAILWAY_RUN_CANCELLED',
    'RAILWAY_RUN_TIME_PROGRESSED',
  ];

  domainEventBus.registerConsumer(
    'journey-orchestration-run-evaluator',
    RUN_EVENTS,
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const trainRunId =
        typeof event.payload.trainRunId === 'number' ? event.payload.trainRunId : undefined;
      if (!trainRunId) return;
      await journeyOrchestrationService.reevaluateRunBookings(trainRunId, client);
    }
  );

  domainEventBus.registerConsumer(
    'journey-orchestration-clock-evaluator',
    ['RAILWAY_SIM_TIME_ADVANCED'],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const envMode = event.payload.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
      const activeRunDate =
        typeof event.payload.activeRunDate === 'string' ? event.payload.activeRunDate : undefined;
      if (!activeRunDate) return;
      await journeyOrchestrationService.reevaluateClockEnvironmentBookings(
        envMode,
        activeRunDate,
        client
      );
    }
  );

  domainEventBus.registerConsumer(
    'journey-orchestration-booking-evaluator',
    ['BOOKING_CREATED', 'BOOKING_STATE_CHANGED'],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const bookingId =
        typeof event.payload.bookingId === 'string'
          ? event.payload.bookingId
          : event.aggregateId;
      if (!bookingId || !/^[0-9a-f-]{36}$/i.test(bookingId)) return;
      await journeyOrchestrationService.evaluateBooking(bookingId, {
        emitOutboxOnChange: false,
        client,
      });
    }
  );

  domainEventBus.registerConsumer(
    'journey-orchestration-edge-evaluator',
    ['STATION_EDGE_UPDATED'],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const stationId =
        typeof event.payload.stationId === 'number' ? event.payload.stationId : undefined;
      if (!stationId) return;
      await journeyOrchestrationService.reevaluateStationBookings(stationId, client);
    }
  );
}
