import { PoolClient } from 'pg';
import { DispatchedDomainEvent, domainEventBus } from '../../realtime/domainEventBus';
import { journeyRecoveryService } from './recovery.service';

let registered = false;

export function ensureJourneyRecoveryConsumersRegistered(): void {
  if (registered) return;
  registered = true;

  domainEventBus.registerConsumer(
    'journey-recovery-run-disruption',
    [
      'RAILWAY_RUN_DELAY_UPDATED',
      'RAILWAY_RUN_CANCELLED',
      'RAILWAY_PLATFORM_REASSIGNED',
      'RAILWAY_BOARDING_WINDOW_CHANGED',
      'RAILWAY_RUN_TIME_PROGRESSED',
    ],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const trainRunId =
        typeof event.payload.trainRunId === 'number' ? event.payload.trainRunId : undefined;
      if (!trainRunId) return;
      await journeyRecoveryService.evaluateAffectedRunBookings(trainRunId, client);
    }
  );

  domainEventBus.registerConsumer(
    'journey-recovery-station-edge',
    ['STATION_EDGE_UPDATED'],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const stationId =
        typeof event.payload.stationId === 'number' ? event.payload.stationId : undefined;
      if (!stationId) return;
      await journeyRecoveryService.evaluateAffectedStationBookings(stationId, client);
    }
  );

  domainEventBus.registerConsumer(
    'journey-recovery-clock-advance',
    ['RAILWAY_SIM_TIME_ADVANCED'],
    async (event: DispatchedDomainEvent, client: PoolClient) => {
      const envMode = event.payload.environment === 'LIVE' ? 'LIVE' : 'SANDBOX';
      const activeRunDate =
        typeof event.payload.activeRunDate === 'string' ? event.payload.activeRunDate : undefined;
      if (!activeRunDate) return;
      await journeyRecoveryService.evaluateAffectedClockBookings(envMode, activeRunDate, client);
    }
  );
}
