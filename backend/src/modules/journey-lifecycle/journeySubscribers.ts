import { JourneyState } from '@pravaha/contracts';
import { domainEventBus, DispatchedDomainEvent } from '../../realtime/domainEventBus';
import { enqueueOutboxEvent } from '../../realtime/outbox';
import { createNotification } from '../communication';
import { transitionBookingState } from './journeyState';

let registered = false;

/**
 * Registers idempotent post-commit DomainEventBus consumers owned by JourneyLifecycle.
 * Keeps `virtual-railway-engine` decoupled from bookings, tickets, and notifications.
 */
export function ensureJourneyLifecycleConsumersRegistered(): void {
  if (registered) return;
  registered = true;

  domainEventBus.registerConsumer(
    'journey-lifecycle-subscriber',
    [
      'RAILWAY_BOARDING_WINDOW_CHANGED',
      'RAILWAY_PLATFORM_REASSIGNED',
      'RAILWAY_RUN_DELAY_UPDATED',
      'RAILWAY_RUN_STOP_APPROACHING',
      'RAILWAY_RUN_STOP_ARRIVED',
    ],
    async (event: DispatchedDomainEvent, client) => {
      const p = event.payload;
      const trainRunId = Number(p.trainRunId);
      const scheduleId = Number(p.scheduleId);
      const trainId = Number(p.trainId);
      const trainNumber = String(p.trainNumber ?? '');
      const trainName = String(p.trainName ?? '');
      const resetEpoch = Number(p.sandboxResetCount ?? 0);

      if (!Number.isFinite(trainRunId) || trainRunId <= 0) return;

      if (event.eventType === 'RAILWAY_BOARDING_WINDOW_CHANGED') {
        const windowStatus = String(p.windowStatus);
        const stopSequence = Number(p.stopSequence ?? 1);
        const platform = Number(p.platform ?? 1);
        const gate = String(p.gate ?? `G-${platform}`);
        const stationCode = String(p.stationCode ?? '');

        if (windowStatus !== 'OPEN' && windowStatus !== 'CLOSING_SOON') return;

        const bookings = await client.query<{
          id: string;
          user_id: string;
          booking_ref: string;
          journey_state: JourneyState;
          assigned_platform: number;
          boarding_gate: string;
        }>(
          `SELECT id, user_id, booking_ref, journey_state, assigned_platform, boarding_gate
           FROM bookings
           WHERE train_run_id = $1
             AND COALESCE(origin_stop_sequence, 1) = $2
             AND journey_state IN ('BOOKED', 'AT_STATION')
           FOR UPDATE`,
          [trainRunId, stopSequence]
        );

        for (const b of bookings.rows) {
          await client.query(
            `UPDATE bookings SET boarding_status = 'OPEN', updated_at = NOW() WHERE id = $1`,
            [b.id]
          );
          await transitionBookingState(
            client,
            b.id,
            'BOARDING',
            `Boarding gates opened at ${stationCode || 'origin'}`,
            String(p.triggeredBy ?? 'RAILWAY_ENGINE')
          );

          await createNotification(
            {
              userId: b.user_id,
              bookingId: b.id,
              trainId,
              trainRunId,
              eventType: windowStatus === 'CLOSING_SOON' ? 'BOARDING_CLOSING_SOON' : 'BOARDING_STARTED',
              priority: windowStatus === 'CLOSING_SOON' ? 'CRITICAL' : 'NORMAL',
              title:
                windowStatus === 'CLOSING_SOON'
                  ? `Boarding Closing Soon • Train ${trainNumber}`
                  : `Boarding Open • Train ${trainNumber}`,
              body:
                windowStatus === 'CLOSING_SOON'
                  ? `Gate ${b.boarding_gate} (Platform ${b.assigned_platform}) closes shortly. Proceed immediately.`
                  : `Platform ${b.assigned_platform} (${b.boarding_gate}) is now open for boarding. Keep your QR ticket ready.`,
              templateKey:
                windowStatus === 'CLOSING_SOON'
                  ? 'notif.boarding_closing_soon'
                  : 'notif.boarding_started',
              action: {
                type: windowStatus === 'CLOSING_SOON' ? 'OPEN_STATION_NAV' : 'OPEN_TICKET_QR',
                labelKey:
                  windowStatus === 'CLOSING_SOON' ? 'action.navigate_to_gate' : 'action.open_qr_ticket',
                params: {
                  bookingId: b.id,
                  stationCode,
                  platform: b.assigned_platform,
                },
              },
              supersedeEventTypes:
                windowStatus === 'CLOSING_SOON'
                  ? ['DEPARTURE_REMINDER', 'BOARDING_STARTED']
                  : ['DEPARTURE_REMINDER'],
              metadata: {
                scheduleId,
                trainRunId,
                bookingRef: b.booking_ref,
                trainNumber,
                stationCode,
                platform: b.assigned_platform,
                gate: b.boarding_gate,
              },
              dedupeKey: `${windowStatus === 'CLOSING_SOON' ? 'BOARDING_CLOSING' : 'BOARDING_STARTED'}:${trainRunId}:${resetEpoch}:${b.id}`,
            },
            client
          );

          await enqueueOutboxEvent(client, {
            aggregateType: 'BOOKING',
            aggregateId: b.id,
            eventType: 'BOOKING_UPDATED',
            targetRooms: [`user:${b.user_id}`],
            payload: {
              bookingId: b.id,
              userId: b.user_id,
              trainRunId,
              scheduleId,
              journeyState: 'BOARDING',
              boardingStatus: 'OPEN',
              platform,
              gate,
            },
          });
        }
        return;
      }

      if (event.eventType === 'RAILWAY_PLATFORM_REASSIGNED') {
        const stopSequence = p.stopSequence !== undefined ? Number(p.stopSequence) : null;
        const stationCode = typeof p.stationCode === 'string' ? p.stationCode.toUpperCase() : null;
        const newPlatform = Number(p.newPlatform);
        const newGate = typeof p.newGate === 'string' ? p.newGate : undefined;

        const bookings = await client.query<{
          id: string;
          user_id: string;
          booking_ref: string;
          gate_prefix: string;
        }>(
          `SELECT b.id, b.user_id, b.booking_ref, st.default_boarding_gate_prefix as gate_prefix
           FROM bookings b
           JOIN stations st ON st.id = b.origin_station_id
           WHERE b.train_run_id = $1
             AND b.journey_state NOT IN ('ONBOARD', 'ARRIVING', 'COMPLETED', 'CANCELLED')
             AND ($2::int IS NULL OR b.origin_stop_sequence = $2)
             AND ($3::text IS NULL OR st.code = $3)
           FOR UPDATE OF b`,
          [trainRunId, stopSequence, stationCode]
        );

        for (const b of bookings.rows) {
          const resolvedGate = newGate || `${b.gate_prefix}-${newPlatform}`;
          await client.query(
            `UPDATE bookings
             SET assigned_platform = $2, boarding_gate = $3, updated_at = NOW()
             WHERE id = $1`,
            [b.id, newPlatform, resolvedGate]
          );

          await createNotification(
            {
              userId: b.user_id,
              bookingId: b.id,
              trainId,
              trainRunId,
              eventType: 'PLATFORM_CHANGED',
              priority: 'HIGH',
              title: `Platform Changed → Platform ${newPlatform}`,
              body: `Train ${trainNumber} now departs from Platform ${newPlatform} (Gate ${resolvedGate}). Station navigation has been updated.`,
              templateKey: 'notif.platform_changed',
              action: {
                type: 'OPEN_STATION_NAV',
                labelKey: 'action.view_updated_route',
                params: {
                  bookingId: b.id,
                  stationCode: stationCode ?? '',
                  platform: newPlatform,
                },
              },
              supersedeEventTypes: ['PLATFORM_CHANGED', 'DEPARTURE_REMINDER'],
              metadata: {
                scheduleId,
                trainRunId,
                bookingRef: b.booking_ref,
                trainNumber,
                stationCode,
                newPlatform,
                newGate: resolvedGate,
              },
              dedupeKey: `PLATFORM_CHANGED:${trainRunId}:${resetEpoch}:${b.id}:PF${newPlatform}:${resolvedGate}`,
            },
            client
          );

          await enqueueOutboxEvent(client, {
            aggregateType: 'BOOKING',
            aggregateId: b.id,
            eventType: 'BOOKING_UPDATED',
            targetRooms: [`user:${b.user_id}`],
            payload: {
              bookingId: b.id,
              userId: b.user_id,
              trainRunId,
              scheduleId,
              assignedPlatform: newPlatform,
              boardingGate: resolvedGate,
            },
          });
        }
        return;
      }

      if (event.eventType === 'RAILWAY_RUN_DELAY_UPDATED') {
        const delayMinutes = Number(p.delayMinutes ?? 0);
        const reason = String(p.reason ?? 'Operational speed restriction');
        const etaDestinationMin = Number(p.etaDestinationMin ?? 0);

        const bookings = await client.query<{
          id: string;
          user_id: string;
          booking_ref: string;
        }>(
          `SELECT id, user_id, booking_ref
           FROM bookings
           WHERE train_run_id = $1 AND journey_state NOT IN ('COMPLETED', 'CANCELLED')`,
          [trainRunId]
        );

        for (const b of bookings.rows) {
          await createNotification(
            {
              userId: b.user_id,
              bookingId: b.id,
              trainId,
              trainRunId,
              eventType: 'TRAIN_DELAYED',
              priority: delayMinutes >= 30 ? 'CRITICAL' : 'HIGH',
              title: `Schedule Update • +${delayMinutes} min Delay`,
              body: `Train ${trainNumber} (${trainName}) is running ${delayMinutes} min behind schedule. Reason: ${reason}.`,
              templateKey: 'notif.train_delayed',
              action: {
                type: delayMinutes >= 20 ? 'OPEN_RECOVERY_OFFER' : 'OPEN_LIVE_JOURNEY',
                labelKey: delayMinutes >= 20 ? 'action.view_recovery' : 'action.view_live_journey',
                params: {
                  bookingId: b.id,
                  delayMinutes,
                },
              },
              metadata: {
                scheduleId,
                trainRunId,
                trainNumber,
                trainName,
                delayMinutes,
                reason,
                etaDestinationMin,
              },
              dedupeKey: `TRAIN_DELAYED:${trainRunId}:${resetEpoch}:${b.id}:${delayMinutes}`,
            },
            client
          );
        }
        return;
      }

      if (event.eventType === 'RAILWAY_RUN_STOP_APPROACHING') {
        const stopSequence = Number(p.stopSequence);
        const stationCode = String(p.stationCode ?? '');
        const stationName = String(p.stationName ?? stationCode);
        const etaMin = Number(p.etaMin ?? 5);

        // Passenger-specific destination proximity: only bookings alighting at THIS stopSequence transition to ARRIVING!
        const onboardBookings = await client.query<{
          id: string;
          user_id: string;
        }>(
          `SELECT id, user_id
           FROM bookings
           WHERE train_run_id = $1
             AND destination_stop_sequence = $2
             AND journey_state = 'ONBOARD'
           FOR UPDATE`,
          [trainRunId, stopSequence]
        );

        for (const b of onboardBookings.rows) {
          await transitionBookingState(
            client,
            b.id,
            'ARRIVING',
            `Approaching destination ${stationName}`,
            'JOURNEY_LIFECYCLE'
          );

          await createNotification(
            {
              userId: b.user_id,
              bookingId: b.id,
              trainId,
              trainRunId,
              eventType: 'DESTINATION_APPROACHING',
              priority: 'HIGH',
              title: `Approaching ${stationName}`,
              body: `Train ${trainNumber} will arrive at ${stationName} in ~${Math.max(1, Math.round(etaMin))} min. Please prepare your belongings.`,
              templateKey: 'notif.destination_approaching',
              action: {
                type: 'OPEN_STATION_NAV',
                labelKey: 'action.prepare_disembark',
                params: {
                  bookingId: b.id,
                  stationCode,
                },
              },
              supersedeEventTypes: ['BOARDING_STARTED', 'BOARDING_CLOSING_SOON', 'DEPARTURE_REMINDER'],
              metadata: {
                scheduleId,
                trainRunId,
                trainNumber,
                destCode: stationCode,
                destName: stationName,
                stopSequence,
                etaDestinationMin: etaMin,
              },
              dedupeKey: `DESTINATION_APPROACHING:${trainRunId}:${resetEpoch}:${b.id}`,
            },
            client
          );

          await enqueueOutboxEvent(client, {
            aggregateType: 'BOOKING',
            aggregateId: b.id,
            eventType: 'BOOKING_UPDATED',
            targetRooms: [`user:${b.user_id}`],
            payload: {
              bookingId: b.id,
              userId: b.user_id,
              trainRunId,
              scheduleId,
              journeyState: 'ARRIVING',
              stationCode,
            },
          });
        }
        return;
      }

      if (event.eventType === 'RAILWAY_RUN_STOP_ARRIVED') {
        const stopSequence = Number(p.stopSequence);
        const stationCode = String(p.stationCode ?? '');
        const stationName = String(p.stationName ?? stationCode);

        // Passenger-specific completion: only passengers whose destination is THIS stop complete here!
        const activeBookings = await client.query<{
          id: string;
          user_id: string;
        }>(
          `SELECT id, user_id
           FROM bookings
           WHERE train_run_id = $1
             AND destination_stop_sequence = $2
             AND journey_state IN ('ONBOARD', 'ARRIVING')
           FOR UPDATE`,
          [trainRunId, stopSequence]
        );

        for (const b of activeBookings.rows) {
          await transitionBookingState(
            client,
            b.id,
            'COMPLETED',
            `Train arrived at ${stationName}`,
            'JOURNEY_LIFECYCLE'
          );
          await client.query(
            `UPDATE tickets SET status = 'USED' WHERE booking_id = $1 AND status = 'VALID'`,
            [b.id]
          );

          await createNotification(
            {
              userId: b.user_id,
              bookingId: b.id,
              trainId,
              trainRunId,
              eventType: 'JOURNEY_COMPLETED',
              priority: 'NORMAL',
              title: `Arrived at ${stationName}`,
              body: `Thank you for riding PRAVAHA on Train ${trainNumber}. Your journey to ${stationName} is now complete.`,
              templateKey: 'notif.journey_completed',
              action: {
                type: 'OPEN_LIVE_JOURNEY',
                labelKey: 'action.view_summary',
                params: {
                  bookingId: b.id,
                },
              },
              supersedeEventTypes: [
                'DEPARTURE_REMINDER',
                'BOARDING_STARTED',
                'BOARDING_CLOSING_SOON',
                'PLATFORM_CHANGED',
                'NAVIGATION_REROUTED',
                'DESTINATION_APPROACHING',
              ],
              metadata: {
                scheduleId,
                trainRunId,
                trainNumber,
                destCode: stationCode,
                destName: stationName,
                stopSequence,
              },
              dedupeKey: `JOURNEY_COMPLETED:${trainRunId}:${resetEpoch}:${b.id}`,
            },
            client
          );

          await enqueueOutboxEvent(client, {
            aggregateType: 'BOOKING',
            aggregateId: b.id,
            eventType: 'BOOKING_UPDATED',
            targetRooms: [`user:${b.user_id}`],
            payload: {
              bookingId: b.id,
              userId: b.user_id,
              trainRunId,
              scheduleId,
              journeyState: 'COMPLETED',
              stationCode,
            },
          });
        }
      }
    }
  );
}
