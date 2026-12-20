import {
  JourneyOrchestrationSnapshot,
  JourneyRecommendationDto,
  JourneyState,
  PassengerCheckpoint,
  StopBoardingWindow,
  StopStatus,
  TrainPhase,
} from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../../db/pool';
import { enqueueOutboxEvent } from '../../realtime/outbox';
import { createNotification } from '../communication';
import { transitionBookingState } from '../journey-lifecycle';
import { stationNavigationService } from '../station-navigation';
import { calculateBoardingReadiness } from './readinessCalculator';
import { evaluateOrchestrationRules, EvaluatedRecommendationSpec } from './ruleEngine';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

const CHECKPOINT_RANK: Record<PassengerCheckpoint, number> = {
  NONE: 0,
  AT_ENTRANCE: 1,
  PASSED_SECURITY: 2,
  TICKET_VERIFIED: 3,
  AT_WAITING_AREA: 4,
  AT_BOARDING_GATE: 5,
  ON_PLATFORM: 6,
  AT_COACH: 7,
  BOARDED: 8,
};

interface BookingOrchestrationRow {
  booking_id: string;
  booking_ref: string;
  user_id: string;
  train_run_id: number;
  train_number: string;
  journey_state: JourneyState;
  current_checkpoint: PassengerCheckpoint;
  checkpoint_updated_at: string | null;
  travel_date: string;
  assigned_platform: number;
  boarding_gate: string;
  origin_station_id: number;
  origin_code: string;
  origin_name: string;
  destination_station_id: number;
  dest_code: string;
  dest_name: string;
  coach_code: string | null;
  step_free: boolean | null;
  wheelchair: boolean | null;
  run_phase: TrainPhase;
  delay_minutes: number;
  run_mode: 'LIVE' | 'SANDBOX';
  eta_destination_min: string;
  origin_est_dep_min: number;
  origin_default_platform: number;
  origin_boarding_window: StopBoardingWindow;
  origin_stop_status: StopStatus;
  dest_platform: number | null;
  clock_sim_min: string;
  clock_run_date: string;
}

interface RecommendationDbRow {
  id: string;
  booking_id: string;
  train_run_id: number | null;
  action_id: string;
  rule_code: string;
  title: string;
  description: string;
  priority: JourneyRecommendationDto['priority'];
  priority_score: number;
  readiness_category: JourneyRecommendationDto['readinessCategory'];
  readiness_buffer_min: string | null;
  reason: string;
  recommended_destination: JourneyRecommendationDto['recommendedDestination'];
  relevant_deadline: string | null;
  available_actions: JourneyRecommendationDto['availableActions'];
  context_version: string;
  validity_conditions: JourneyRecommendationDto['validityConditions'];
  status: JourneyRecommendationDto['status'];
  dedupe_key: string;
  generated_at: string;
  acknowledged_at: string | null;
}

function mapRecommendationRow(r: RecommendationDbRow): JourneyRecommendationDto {
  return {
    id: r.id,
    bookingId: r.booking_id,
    trainRunId: r.train_run_id,
    actionId: r.action_id,
    ruleCode: r.rule_code,
    title: r.title,
    description: r.description,
    priority: r.priority,
    priorityScore: r.priority_score,
    readinessCategory: r.readiness_category,
    readinessBufferMin: r.readiness_buffer_min !== null ? Number(r.readiness_buffer_min) : null,
    reason: r.reason,
    recommendedDestination: r.recommended_destination,
    relevantDeadline: r.relevant_deadline,
    availableActions: r.available_actions,
    contextVersion: Number(r.context_version),
    validityConditions: r.validity_conditions,
    status: r.status,
    generatedAt: r.generated_at,
    acknowledgedAt: r.acknowledged_at,
  };
}

function isStoredRecommendationStillValid(
  rec: RecommendationDbRow,
  specMap: Map<string, EvaluatedRecommendationSpec>,
  bookingState: JourneyState,
  assignedPlatform: number,
  boardingGate: string
): boolean {
  const cond = rec.validity_conditions;
  if (cond?.validForJourneyStates && !cond.validForJourneyStates.includes(bookingState)) {
    return false;
  }
  if (cond?.platformNumber !== undefined && cond.platformNumber !== assignedPlatform) {
    return false;
  }
  if (cond?.gateCode !== undefined && cond.gateCode !== null && cond.gateCode !== boardingGate) {
    return false;
  }
  if (!specMap.has(rec.dedupe_key)) {
    return false;
  }
  return true;
}

export class JourneyOrchestrationService {
  private async loadBookingContextRow(
    bookingId: string,
    client?: PoolClient
  ): Promise<BookingOrchestrationRow | null> {
    const exec = client ? client.query.bind(client) : query;
    const res = await exec<BookingOrchestrationRow>(
      `SELECT b.id AS booking_id, b.booking_ref, b.user_id, b.train_run_id,
              t.train_number, b.journey_state, b.current_checkpoint, b.checkpoint_updated_at,
              TO_CHAR(b.travel_date, 'YYYY-MM-DD') AS travel_date,
              b.assigned_platform, b.boarding_gate,
              b.origin_station_id, os.code AS origin_code, os.name AS origin_name,
              b.destination_station_id, ds.code AS dest_code, ds.name AS dest_name,
              (SELECT p.coach_code FROM passengers p WHERE p.booking_id = b.id ORDER BY p.id ASC LIMIT 1) AS coach_code,
              (u.accessibility_prefs->>'stepFreeRouteOnly')::boolean AS step_free,
              (u.accessibility_prefs->>'wheelchairAssistance')::boolean AS wheelchair,
              tr.phase AS run_phase, tr.delay_minutes, tr.run_mode, tr.eta_destination_min,
              ots.estimated_departure_min AS origin_est_dep_min,
              COALESCE(ts.default_platform, ots.assigned_platform) AS origin_default_platform,
              ots.boarding_window_status AS origin_boarding_window,
              ots.stop_status AS origin_stop_status,
              dts.assigned_platform AS dest_platform,
              sc.sim_minutes_since_midnight AS clock_sim_min,
              TO_CHAR(sc.active_run_date, 'YYYY-MM-DD') AS clock_run_date
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       JOIN stations os ON os.id = b.origin_station_id
       JOIN stations ds ON ds.id = b.destination_station_id
       JOIN train_runs tr ON tr.id = b.train_run_id
       JOIN trains t ON t.id = tr.train_id
       JOIN train_run_stops ots ON ots.train_run_id = tr.id AND ots.station_id = b.origin_station_id
       LEFT JOIN train_stops ts ON ts.schedule_id = tr.schedule_id AND ts.station_id = b.origin_station_id
       LEFT JOIN train_run_stops dts ON dts.train_run_id = tr.id AND dts.station_id = b.destination_station_id
       JOIN simulation_clock sc ON sc.environment = tr.run_mode
       WHERE b.id = $1`,
      [bookingId]
    );
    return res.rows[0] ?? null;
  }

  async evaluateBooking(
    bookingId: string,
    options?: {
      requesterUserId?: string;
      requesterRole?: string;
      emitOutboxOnChange?: boolean;
      client?: PoolClient;
    }
  ): Promise<JourneyOrchestrationSnapshot> {
    const runWork = async (tx: PoolClient): Promise<JourneyOrchestrationSnapshot> => {
      const row = await this.loadBookingContextRow(bookingId, tx);
      if (!row) {
        throw createHttpError('Booking not found for orchestration', 404);
      }

      if (
        options?.requesterUserId &&
        options.requesterRole !== 'OPERATIONS_ADMIN' &&
        row.user_id !== options.requesterUserId
      ) {
        throw createHttpError('Not authorized to access orchestration for this booking', 403);
      }

      const stepFreeOnly = Boolean(row.step_free || row.wheelchair);
      const wheelchairReq = Boolean(row.wheelchair);

      const navEstimate = await stationNavigationService.estimateWalkMinutesForBooking({
        stationCode: row.origin_code,
        checkpoint: row.current_checkpoint,
        platformNumber: row.assigned_platform,
        coachCode: row.coach_code,
        stepFreeOnly,
        wheelchairRequired: wheelchairReq,
        trainRunId: row.train_run_id,
      });

      const currentSimMin = Number(row.clock_sim_min ?? 0);
      const readiness = calculateBoardingReadiness({
        journeyState: row.journey_state,
        checkpoint: row.current_checkpoint,
        runPhase: row.run_phase,
        boardingWindowStatus: row.origin_boarding_window,
        estimatedDepartureMin: row.origin_est_dep_min,
        currentSimMinutesSinceMidnight: currentSimMin,
        runDate: row.travel_date,
        clockActiveRunDate: row.clock_run_date,
        estimatedWalkMin: navEstimate.walkMinutes,
        navigationReachable: navEstimate.reachable,
        stepFreeOnly,
        wheelchairRequired: wheelchairReq,
      });

      const specs = evaluateOrchestrationRules({
        bookingId: row.booking_id,
        bookingRef: row.booking_ref,
        userId: row.user_id,
        trainRunId: row.train_run_id,
        trainNumber: row.train_number,
        journeyState: row.journey_state,
        currentCheckpoint: row.current_checkpoint,
        stationCode: row.origin_code,
        stationName: row.origin_name,
        destinationCode: row.dest_code,
        destinationName: row.dest_name,
        assignedPlatform: row.assigned_platform,
        defaultPlatform: row.origin_default_platform,
        boardingGate: row.boarding_gate,
        coachCode: row.coach_code,
        delayMinutes: row.delay_minutes,
        runPhase: row.run_phase,
        boardingWindowStatus: row.origin_boarding_window,
        originStopStatus: row.origin_stop_status,
        destinationPlatform: row.dest_platform,
        etaToDestinationMin: Number(row.eta_destination_min ?? 0),
        currentSimMinutes: currentSimMin,
        estimatedDepartureMin: row.origin_est_dep_min,
        estimatedWalkMin: navEstimate.walkMinutes,
        navigationReachable: navEstimate.reachable,
        reroutedDueToClosure: navEstimate.reroutedDueToClosure,
        closedEdgesEncountered: navEstimate.closedEdgesEncountered,
        targetNodeCode: navEstimate.toNodeCode,
        stepFreeRouteOnly: stepFreeOnly,
        wheelchairAssistance: wheelchairReq,
        readiness,
        contextVersion: Date.now(),
      });

      const specMap = new Map<string, EvaluatedRecommendationSpec>();
      for (const s of specs) {
        specMap.set(s.dedupeKey, s);
      }

      const existingRes = await tx.query<RecommendationDbRow>(
        `SELECT * FROM journey_recommendations
         WHERE booking_id = $1
         ORDER BY priority_score DESC, generated_at DESC
         FOR UPDATE`,
        [bookingId]
      );

      let changed = false;
      const existingByDedupe = new Map<string, RecommendationDbRow>();

      for (const existing of existingRes.rows) {
        existingByDedupe.set(existing.dedupe_key, existing);
        if (existing.status === 'ACTIVE') {
          const valid = isStoredRecommendationStillValid(
            existing,
            specMap,
            row.journey_state,
            row.assigned_platform,
            row.boarding_gate
          );
          if (!valid) {
            await tx.query(
              `UPDATE journey_recommendations
               SET status = 'INVALIDATED', invalidated_at = NOW()
               WHERE id = $1`,
              [existing.id]
            );
            changed = true;
          }
        }
      }

      const contextVersion = Math.floor(Date.now() / 1000);

      for (const spec of specs) {
        const existing = existingByDedupe.get(spec.dedupeKey);
        if (existing) {
          if (existing.status === 'ACKNOWLEDGED') {
            // Respect user acknowledgement for the exact context rule
            continue;
          }
          if (existing.status === 'ACTIVE') {
            // Keep existing active record without duplicating, refresh description/buffer if needed
            await tx.query(
              `UPDATE journey_recommendations
               SET readiness_category = $1,
                   readiness_buffer_min = $2,
                   description = $3,
                   priority = $4,
                   priority_score = $5,
                   reason = $6,
                   context_version = $7
               WHERE id = $8`,
              [
                readiness.category,
                readiness.netBufferMin,
                spec.description,
                spec.priority,
                spec.priorityScore,
                spec.reason,
                contextVersion,
                existing.id,
              ]
            );
            continue;
          }
          // Re-activate if previously invalidated and condition returned cleanly
          await tx.query(
            `UPDATE journey_recommendations
             SET status = 'ACTIVE',
                 invalidated_at = NULL,
                 readiness_category = $1,
                 readiness_buffer_min = $2,
                 description = $3,
                 priority = $4,
                 priority_score = $5,
                 reason = $6,
                 context_version = $7,
                 generated_at = NOW()
             WHERE id = $8`,
            [
              readiness.category,
              readiness.netBufferMin,
              spec.description,
              spec.priority,
              spec.priorityScore,
              spec.reason,
              contextVersion,
              existing.id,
            ]
          );
          changed = true;
        } else {
          await tx.query(
            `INSERT INTO journey_recommendations (
               booking_id, user_id, train_run_id, action_id, rule_code, title, description,
               priority, priority_score, readiness_category, readiness_buffer_min, reason,
               recommended_destination, available_actions, context_version, validity_conditions,
               context_snapshot, status, dedupe_key
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12,
               $13::jsonb, $14::jsonb, $15, $16::jsonb,
               $17::jsonb, 'ACTIVE', $18
             )`,
            [
              row.booking_id,
              row.user_id,
              row.train_run_id,
              spec.actionId,
              spec.ruleCode,
              spec.title,
              spec.description,
              spec.priority,
              spec.priorityScore,
              readiness.category,
              readiness.netBufferMin,
              spec.reason,
              JSON.stringify(spec.recommendedDestination),
              JSON.stringify(spec.availableActions),
              contextVersion,
              JSON.stringify(spec.validityConditions),
              JSON.stringify({
                checkpoint: row.current_checkpoint,
                walkMin: navEstimate.walkMinutes,
                delayMinutes: row.delay_minutes,
                simMin: currentSimMin,
              }),
              spec.dedupeKey,
            ]
          );
          changed = true;
        }
      }

      const activeRes = await tx.query<RecommendationDbRow>(
        `SELECT * FROM journey_recommendations
         WHERE booking_id = $1 AND status = 'ACTIVE'
         ORDER BY priority_score DESC, generated_at DESC`,
        [bookingId]
      );

      const activeRecommendations = activeRes.rows.map(mapRecommendationRow);
      const primaryRecommendation = activeRecommendations[0] ?? null;

      if (changed && options?.emitOutboxOnChange) {
        if (primaryRecommendation?.actionId === 'FOLLOW_UPDATED_ROUTE' && navEstimate.reroutedDueToClosure) {
          await createNotification(
            {
              userId: row.user_id,
              bookingId: row.booking_id,
              trainRunId: row.train_run_id,
              eventType: 'NAVIGATION_REROUTED',
              priority: 'HIGH',
              title: `Navigation Rerouted • Platform ${row.assigned_platform}`,
              body: primaryRecommendation.description,
              templateKey: 'notif.navigation_rerouted',
              action: {
                type: 'OPEN_STATION_NAV',
                labelKey: 'action.view_updated_route',
                params: {
                  bookingId: row.booking_id,
                  stationCode: row.origin_code,
                  platform: row.assigned_platform,
                },
              },
              supersedeEventTypes: ['NAVIGATION_REROUTED'],
              metadata: {
                bookingId: row.booking_id,
                trainRunId: row.train_run_id,
                stationCode: row.origin_code,
                platform: row.assigned_platform,
              },
              dedupeKey: `NAV_REROUTED:${row.train_run_id}:${navEstimate.closedEdgesEncountered.sort().join(',')}`,
            },
            tx
          );
        }

        await enqueueOutboxEvent(tx, {
          aggregateType: 'ORCHESTRATION',
          aggregateId: row.booking_id,
          eventType: 'RECOMMENDATION_UPDATED',
          targetRooms: [`user:${row.user_id}`],
          payload: {
            userId: row.user_id,
            bookingId: row.booking_id,
            trainRunId: row.train_run_id,
            runMode: row.run_mode,
            telemetrySource: 'VIRTUAL_ENGINE',
            readiness,
            primaryRecommendation,
          },
        });
      }

      return {
        bookingId: row.booking_id,
        bookingRef: row.booking_ref,
        journeyState: row.journey_state,
        currentCheckpoint: row.current_checkpoint,
        checkpointUpdatedAt: row.checkpoint_updated_at,
        stationCode: row.origin_code,
        assignedPlatform: row.assigned_platform,
        boardingGate: row.boarding_gate,
        coachCode: row.coach_code,
        readiness,
        primaryRecommendation,
        activeRecommendations,
        evaluatedAt: new Date().toISOString(),
        simTimeMinutes: currentSimMin,
        isSimulated: true,
      };
    };

    if (options?.client) {
      return runWork(options.client);
    }
    return withTransaction(runWork);
  }

  async updatePassengerCheckpoint(
    bookingId: string,
    userId: string,
    checkpoint: PassengerCheckpoint,
    clientUpdatedAt?: string
  ): Promise<JourneyOrchestrationSnapshot> {
    return withTransaction(async (client) => {
      const bRes = await client.query<{
        id: string;
        user_id: string;
        journey_state: JourneyState;
        train_run_id: number;
        current_checkpoint: PassengerCheckpoint;
        checkpoint_updated_at: string | null;
      }>(
        `SELECT id, user_id, journey_state, train_run_id, current_checkpoint, checkpoint_updated_at
         FROM bookings WHERE id = $1 FOR UPDATE`,
        [bookingId]
      );
      if (bRes.rowCount === 0) {
        throw createHttpError('Booking not found', 404);
      }
      const booking = bRes.rows[0];
      if (booking.user_id !== userId) {
        throw createHttpError('Not authorized to update checkpoint for this booking', 403);
      }
      if (
        booking.journey_state === 'CANCELLED' ||
        booking.journey_state === 'COMPLETED'
      ) {
        throw createHttpError(`Cannot update station checkpoint for ${booking.journey_state} booking`, 400);
      }
      // Once ONBOARD or ARRIVING, do not regress station checkpoint on stale offline queue replay
      if (booking.journey_state === 'ONBOARD' || booking.journey_state === 'ARRIVING') {
        return this.evaluateBooking(bookingId, {
          requesterUserId: userId,
          emitOutboxOnChange: false,
          client,
        });
      }

      // Guard against stale offline timestamps & accidental regression from newer authoritative state
      if (clientUpdatedAt && booking.checkpoint_updated_at) {
        const clientMs = new Date(clientUpdatedAt).getTime();
        const serverMs = new Date(booking.checkpoint_updated_at).getTime();
        if (Number.isFinite(clientMs) && Number.isFinite(serverMs) && serverMs > clientMs) {
          return this.evaluateBooking(bookingId, {
            requesterUserId: userId,
            emitOutboxOnChange: false,
            client,
          });
        }
        if (CHECKPOINT_RANK[checkpoint] < CHECKPOINT_RANK[booking.current_checkpoint]) {
          return this.evaluateBooking(bookingId, {
            requesterUserId: userId,
            emitOutboxOnChange: false,
            client,
          });
        }
      }

      await client.query(
        `UPDATE bookings
         SET current_checkpoint = $1,
             checkpoint_updated_at = NOW(),
             updated_at = NOW()
         WHERE id = $2`,
        [checkpoint, bookingId]
      );

      // If passenger explicitly confirms arriving at station/security/gate while BOOKED, promote cleanly
      if (booking.journey_state === 'BOOKED' && checkpoint !== 'BOARDED') {
        await transitionBookingState(
          client,
          bookingId,
          'AT_STATION',
          `Passenger checkpoint updated: ${checkpoint}`,
          `PASSENGER:${userId}`
        );
      }

      await enqueueOutboxEvent(client, {
        aggregateType: 'BOOKING',
        aggregateId: bookingId,
        eventType: 'PASSENGER_CHECKPOINT_UPDATED',
        targetRooms: [`user:${userId}`],
        payload: {
          userId,
          bookingId,
          trainRunId: booking.train_run_id,
          checkpoint,
        },
      });

      return this.evaluateBooking(bookingId, {
        requesterUserId: userId,
        emitOutboxOnChange: true,
        client,
      });
    });
  }

  async acknowledgeRecommendation(
    recommendationId: string,
    userId: string
  ): Promise<JourneyRecommendationDto> {
    return withTransaction(async (client) => {
      const res = await client.query<RecommendationDbRow>(
        `UPDATE journey_recommendations
         SET status = CASE WHEN status = 'ACTIVE' THEN 'ACKNOWLEDGED' ELSE status END,
             acknowledged_at = COALESCE(acknowledged_at, NOW())
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [recommendationId, userId]
      );
      if (res.rowCount === 0) {
        const exists = await client.query(`SELECT id FROM journey_recommendations WHERE id = $1`, [
          recommendationId,
        ]);
        if ((exists.rowCount ?? 0) > 0) {
          throw createHttpError('Not authorized to acknowledge this recommendation', 403);
        }
        throw createHttpError('Recommendation not found', 404);
      }
      return mapRecommendationRow(res.rows[0]);
    });
  }

  async reevaluateRunBookings(trainRunId: number, client: PoolClient): Promise<void> {
    const bookingsRes = await client.query<{ id: string }>(
      `SELECT id FROM bookings
       WHERE train_run_id = $1
         AND journey_state NOT IN ('COMPLETED', 'CANCELLED')`,
      [trainRunId]
    );
    for (const b of bookingsRes.rows) {
      await this.evaluateBooking(b.id, {
        emitOutboxOnChange: true,
        client,
      });
    }
  }

  async reevaluateStationBookings(stationId: number, client: PoolClient): Promise<void> {
    const bookingsRes = await client.query<{ id: string }>(
      `SELECT id FROM bookings
       WHERE origin_station_id = $1
         AND journey_state IN ('BOOKED', 'AT_STATION', 'BOARDING')`,
      [stationId]
    );
    for (const b of bookingsRes.rows) {
      await this.evaluateBooking(b.id, {
        emitOutboxOnChange: true,
        client,
      });
    }
  }

  async reevaluateClockEnvironmentBookings(
    environment: 'LIVE' | 'SANDBOX',
    activeRunDate: string,
    client: PoolClient
  ): Promise<void> {
    const bookingsRes = await client.query<{ id: string }>(
      `SELECT b.id
       FROM bookings b
       JOIN train_runs tr ON tr.id = b.train_run_id
       WHERE tr.run_mode = $1
         AND tr.run_date = $2::date
         AND b.journey_state IN ('BOOKED', 'AT_STATION', 'BOARDING')`,
      [environment, activeRunDate]
    );
    for (const b of bookingsRes.rows) {
      await this.evaluateBooking(b.id, {
        emitOutboxOnChange: true,
        client,
      });
    }
  }
}

export const journeyOrchestrationService = new JourneyOrchestrationService();
