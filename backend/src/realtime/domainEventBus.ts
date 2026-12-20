import { DomainEventType, RealtimeEventEnvelope } from '@pravaha/contracts';
import { PoolClient } from 'pg';

export interface DispatchedDomainEvent {
  eventId: string;
  eventSeq: number;
  aggregateType: string;
  aggregateId: string;
  eventType: DomainEventType | string;
  targetRooms: string[];
  payload: Record<string, unknown>;
  createdAt: string;
}

export type DomainEventConsumer = (
  event: DispatchedDomainEvent,
  client: PoolClient
) => Promise<void>;

interface RegisteredConsumer {
  consumerName: string;
  eventTypes: '*' | Set<string>;
  handler: DomainEventConsumer;
}

/**
 * In-process typed domain event bus whose consumers execute post-commit through the
 * transactional outbox and are protected against duplicate delivery via `processed_domain_events`.
 */
export class DomainEventBus {
  private consumers: RegisteredConsumer[] = [];

  registerConsumer(
    consumerName: string,
    eventTypes: '*' | string[],
    handler: DomainEventConsumer
  ): () => void {
    const entry: RegisteredConsumer = {
      consumerName,
      eventTypes: eventTypes === '*' ? '*' : new Set(eventTypes),
      handler,
    };
    this.consumers.push(entry);
    return () => {
      this.consumers = this.consumers.filter((c) => c !== entry);
    };
  }

  getSubscribersForEvent(eventType: string): RegisteredConsumer[] {
    return this.consumers.filter(
      (c) => c.eventTypes === '*' || c.eventTypes.has(eventType)
    );
  }

  async dispatchToConsumersIdempotently(
    event: DispatchedDomainEvent,
    client: PoolClient
  ): Promise<number> {
    let executed = 0;
    const matching = this.getSubscribersForEvent(event.eventType);

    for (const sub of matching) {
      await client.query('SAVEPOINT domain_consumer_sp');
      try {
        const claimRes = await client.query<{ event_id: string }>(
          `INSERT INTO processed_domain_events (consumer_name, event_id)
           VALUES ($1, $2::uuid)
           ON CONFLICT (consumer_name, event_id) DO NOTHING
           RETURNING event_id`,
          [sub.consumerName, event.eventId]
        );
        if (!claimRes.rowCount || claimRes.rowCount === 0) {
          await client.query('RELEASE SAVEPOINT domain_consumer_sp');
          continue; // Already processed idempotently by this consumer
        }

        await sub.handler(event, client);
        await client.query('RELEASE SAVEPOINT domain_consumer_sp');
        executed += 1;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT domain_consumer_sp');
        await client.query('RELEASE SAVEPOINT domain_consumer_sp');
        throw err;
      }
    }

    return executed;
  }

  toRealtimeEnvelope(event: DispatchedDomainEvent): RealtimeEventEnvelope {
    return {
      eventId: event.eventId,
      eventSeq: event.eventSeq,
      eventType: event.eventType,
      ...(typeof event.payload.scheduleId === 'number'
        ? { scheduleId: event.payload.scheduleId }
        : {}),
      ...(typeof event.payload.trainRunId === 'number'
        ? { trainRunId: event.payload.trainRunId }
        : {}),
      ...(typeof event.payload.runDate === 'string'
        ? { runDate: event.payload.runDate }
        : {}),
      ...(event.payload.runMode === 'LIVE' || event.payload.runMode === 'SANDBOX'
        ? { runMode: event.payload.runMode }
        : {}),
      ...(event.payload.telemetrySource === 'VIRTUAL_ENGINE' ||
      event.payload.telemetrySource === 'EXTERNAL_FEED'
        ? { telemetrySource: event.payload.telemetrySource }
        : {}),
      ...(typeof event.payload.userId === 'string'
        ? { userId: event.payload.userId }
        : {}),
      timestamp: event.createdAt,
      payload: event.payload,
    };
  }
}

export const domainEventBus = new DomainEventBus();
