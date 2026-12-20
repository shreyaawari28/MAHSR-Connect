import {
  CoachClass,
  computeBookingFareBreakdown,
  computeCoachClassFareInr,
  computeDistanceRatio,
  computeSegmentKm,
  JourneyRecoveryOfferDto,
  JourneyState,
  RecoveryDisruptionType,
  StopBoardingWindow,
  StopStatus,
  TrainPhase,
} from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../../db/pool';
import { enqueueOutboxEvent } from '../../realtime/outbox';
import { createNotification } from '../communication';
import { reservationService } from '../reservation-ticketing';
import { stationNavigationService } from '../station-navigation';
import { ensureTrainRunInTx } from '../virtual-railway-engine';
import { scoreCandidateRecoveryRun } from './recoveryRanker';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

interface DisruptedBookingRow {
  booking_id: string;
  booking_ref: string;
  user_id: string;
  schedule_id: number;
  train_run_id: number;
  train_number: string;
  origin_station_id: number;
  origin_code: string;
  destination_station_id: number;
  dest_code: string;
  travel_date: string;
  coach_class: CoachClass;
  total_fare_inr: number;
  journey_state: JourneyState;
  assigned_platform: number;
  boarding_gate: string;
  passenger_count: number;
  step_free: boolean | null;
  wheelchair: boolean | null;
  run_mode: 'LIVE' | 'SANDBOX';
  run_phase: TrainPhase;
  delay_minutes: number;
  origin_est_dep_min: number;
  origin_default_platform: number;
  origin_boarding_window: StopBoardingWindow;
  origin_stop_status: StopStatus;
  dest_est_arr_min: number;
  clock_sim_min: string;
  clock_run_date: string;
}

interface RecoveryOfferDbRow {
  id: string;
  booking_id: string;
  user_id: string;
  disrupted_train_run_id: number;
  disruption_type: RecoveryDisruptionType;
  option_type: JourneyRecoveryOfferDto['optionType'];
  title: string;
  description: string;
  rank_score: string;
  candidate_train_run_id: number | null;
  candidate_schedule_id: number | null;
  candidate_train_number: string | null;
  candidate_departure_ist: string | null;
  candidate_arrival_ist: string | null;
  recommended_class: CoachClass | null;
  available_seats_count: number | null;
  fare_delta_inr: number;
  requires_operator_assistance: boolean;
  is_self_service_confirmable: boolean;
  ranking_factors: JourneyRecoveryOfferDto['rankingFactors'];
  route_summary: JourneyRecoveryOfferDto['routeSummary'];
  status: JourneyRecoveryOfferDto['status'];
  dedupe_key: string;
  expires_at: string;
  confirmed_booking_id: string | null;
  created_at: string;
}

function mapOfferRow(r: RecoveryOfferDbRow): JourneyRecoveryOfferDto {
  return {
    id: r.id,
    bookingId: r.booking_id,
    disruptedTrainRunId: r.disrupted_train_run_id,
    disruptionType: r.disruption_type,
    optionType: r.option_type,
    title: r.title,
    description: r.description,
    rankScore: Number(r.rank_score),
    candidateTrainRunId: r.candidate_train_run_id,
    candidateScheduleId: r.candidate_schedule_id,
    candidateTrainNumber: r.candidate_train_number,
    candidateDepartureIst: r.candidate_departure_ist,
    candidateArrivalIst: r.candidate_arrival_ist,
    recommendedClass: r.recommended_class,
    availableSeatsCount: r.available_seats_count,
    fareDeltaInr: r.fare_delta_inr,
    requiresOperatorAssistance: r.requires_operator_assistance,
    isSelfServiceConfirmable: r.is_self_service_confirmable,
    rankingFactors: r.ranking_factors,
    routeSummary: r.route_summary,
    status: r.status,
    expiresAt: r.expires_at,
    confirmedBookingId: r.confirmed_booking_id,
    createdAt: r.created_at,
  };
}

function formatMinToIst(totalMin: number): string {
  const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export class JourneyRecoveryService {
  async evaluateDisruptionsForBooking(
    bookingId: string,
    options?: {
      requesterUserId?: string;
      requesterRole?: string;
      emitOutbox?: boolean;
      client?: PoolClient;
    }
  ): Promise<{ disruptionsDetected: RecoveryDisruptionType[]; offers: JourneyRecoveryOfferDto[] }> {
    const runWork = async (tx: PoolClient) => {
      const res = await tx.query<DisruptedBookingRow>(
        `SELECT b.id AS booking_id, b.booking_ref, b.user_id, b.schedule_id, b.train_run_id,
                t.train_number, b.origin_station_id, os.code AS origin_code,
                b.destination_station_id, ds.code AS dest_code,
                TO_CHAR(b.travel_date, 'YYYY-MM-DD') AS travel_date,
                b.coach_class, b.total_fare_inr, b.journey_state, b.assigned_platform, b.boarding_gate,
                (SELECT COUNT(*)::int FROM passengers p WHERE p.booking_id = b.id) AS passenger_count,
                (u.accessibility_prefs->>'stepFreeRouteOnly')::boolean AS step_free,
                (u.accessibility_prefs->>'wheelchairAssistance')::boolean AS wheelchair,
                tr.run_mode, tr.phase AS run_phase, tr.delay_minutes,
                ots.estimated_departure_min AS origin_est_dep_min,
                COALESCE(ts.default_platform, ots.assigned_platform) AS origin_default_platform,
                ots.boarding_window_status AS origin_boarding_window,
                ots.stop_status AS origin_stop_status,
                dts.estimated_arrival_min AS dest_est_arr_min,
                sc.sim_minutes_since_midnight AS clock_sim_min,
                TO_CHAR(sc.active_run_date, 'YYYY-MM-DD') AS clock_run_date
         FROM bookings b
         JOIN users u ON u.id = b.user_id
         JOIN stations os ON os.id = b.origin_station_id
         JOIN stations ds ON ds.id = b.destination_station_id
         JOIN train_runs tr ON tr.id = b.train_run_id
         JOIN trains t ON t.id = tr.train_id
         JOIN train_run_stops ots ON ots.train_run_id = tr.id AND ots.station_id = b.origin_station_id
         JOIN train_run_stops dts ON dts.train_run_id = tr.id AND dts.station_id = b.destination_station_id
         LEFT JOIN train_stops ts ON ts.schedule_id = tr.schedule_id AND ts.station_id = b.origin_station_id
         JOIN simulation_clock sc ON sc.environment = tr.run_mode
         WHERE b.id = $1`,
        [bookingId]
      );
      if (res.rowCount === 0) {
        throw createHttpError('Booking not found for recovery analysis', 404);
      }
      const b = res.rows[0];
      if (
        options?.requesterUserId &&
        options.requesterRole !== 'OPERATIONS_ADMIN' &&
        b.user_id !== options.requesterUserId
      ) {
        throw createHttpError('Not authorized to access recovery options for this booking', 403);
      }

      const preBoarding = ['BOOKED', 'AT_STATION', 'BOARDING'].includes(b.journey_state);
      if (!preBoarding) {
        // Supersede unaccepted pre-boarding offers once passenger is ONBOARD / ARRIVING / COMPLETED / CANCELLED
        await tx.query(
          `UPDATE journey_recovery_offers
           SET status = 'SUPERSEDED', updated_at = NOW()
           WHERE booking_id = $1 AND status = 'OFFERED'`,
          [bookingId]
        );
        return { disruptionsDetected: [], offers: [] };
      }

      const stepFree = Boolean(b.step_free || b.wheelchair);
      const wheelchair = Boolean(b.wheelchair);
      const nav = await stationNavigationService.calculateNavigationRoute({
        stationCode: b.origin_code,
        bookingId: b.booking_id,
        toPlatform: b.assigned_platform,
        stepFree,
        wheelchair,
        trainRunId: b.train_run_id,
        requesterUserId: b.user_id,
      });

      const closedGateEdges = nav.closedEdgesEncountered.some((code) => code.includes('GATE_'));

      const disruptions: RecoveryDisruptionType[] = [];
      if (b.run_phase === 'CANCELLED') disruptions.push('TRAIN_CANCELLED');
      if (b.delay_minutes >= 20) disruptions.push('TRAIN_DELAY');
      if (b.assigned_platform !== b.origin_default_platform) {
        disruptions.push('PLATFORM_CHANGE');
      }
      if (!nav.reachable) {
        disruptions.push(closedGateEdges ? 'GATE_CLOSURE' : 'PATH_UNAVAILABLE');
      } else if (nav.reroutedDueToClosure) {
        disruptions.push(closedGateEdges ? 'GATE_CLOSURE' : 'PATH_UNAVAILABLE');
      }
      if (
        preBoarding &&
        (b.origin_boarding_window === 'CLOSED' || b.origin_stop_status === 'DEPARTED')
      ) {
        disruptions.push('MISSED_BOARDING_WINDOW');
      }

      const simCloseDelta = Math.round(b.origin_est_dep_min - 2 - Number(b.clock_sim_min));
      if (
        preBoarding &&
        b.travel_date === b.clock_run_date &&
        simCloseDelta < nav.totalWalkMinutes + 4
      ) {
        disruptions.push('INSUFFICIENT_TIME');
      }

      if (disruptions.length === 0) {
        // Supersede outdated unaccepted offers if disruption resolved cleanly
        await tx.query(
          `UPDATE journey_recovery_offers
           SET status = 'SUPERSEDED', updated_at = NOW()
           WHERE booking_id = $1 AND status = 'OFFERED'`,
          [bookingId]
        );
        return { disruptionsDetected: [], offers: [] };
      }

      let newlyInserted = false;
      const primaryDisruption = disruptions[0];
      const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

      const insertOfferIfMissing = async (spec: {
        disruptionType: RecoveryDisruptionType;
        optionType: JourneyRecoveryOfferDto['optionType'];
        title: string;
        description: string;
        rankScore: number;
        candidateTrainRunId?: number | null;
        candidateScheduleId?: number | null;
        candidateTrainNumber?: string | null;
        candidateDepartureIst?: string | null;
        candidateArrivalIst?: string | null;
        recommendedClass?: CoachClass | null;
        availableSeatsCount?: number | null;
        fareDeltaInr?: number;
        requiresOperatorAssistance: boolean;
        isSelfServiceConfirmable: boolean;
        rankingFactors: JourneyRecoveryOfferDto['rankingFactors'];
        routeSummary?: JourneyRecoveryOfferDto['routeSummary'];
        dedupeKey: string;
      }) => {
        const ins = await tx.query(
          `INSERT INTO journey_recovery_offers (
             booking_id, user_id, disrupted_train_run_id, disruption_type, option_type,
             title, description, rank_score, candidate_train_run_id, candidate_schedule_id,
             candidate_train_number, candidate_departure_ist, candidate_arrival_ist,
             recommended_class, available_seats_count, fare_delta_inr,
             requires_operator_assistance, is_self_service_confirmable,
             ranking_factors, route_summary, status, dedupe_key, expires_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9, $10,
             $11, $12, $13,
             $14, $15, $16,
             $17, $18,
             $19::jsonb, $20::jsonb, 'OFFERED', $21, $22::timestamptz
           )
           ON CONFLICT (booking_id, dedupe_key) DO NOTHING
           RETURNING id`,
          [
            b.booking_id,
            b.user_id,
            b.train_run_id,
            spec.disruptionType,
            spec.optionType,
            spec.title,
            spec.description,
            spec.rankScore,
            spec.candidateTrainRunId ?? null,
            spec.candidateScheduleId ?? null,
            spec.candidateTrainNumber ?? null,
            spec.candidateDepartureIst ?? null,
            spec.candidateArrivalIst ?? null,
            spec.recommendedClass ?? null,
            spec.availableSeatsCount ?? null,
            spec.fareDeltaInr ?? 0,
            spec.requiresOperatorAssistance,
            spec.isSelfServiceConfirmable,
            JSON.stringify(spec.rankingFactors),
            spec.routeSummary ? JSON.stringify(spec.routeSummary) : null,
            spec.dedupeKey,
            expiresAt,
          ]
        );
        if ((ins.rowCount ?? 0) > 0) newlyInserted = true;
      };

      // Option A: Updated Station Route (when path rerouted / platform changed and destination still reachable)
      if (preBoarding && nav.reachable && (disruptions.includes('PLATFORM_CHANGE') || nav.reroutedDueToClosure)) {
        await insertOfferIfMissing({
          disruptionType: disruptions.includes('PLATFORM_CHANGE') ? 'PLATFORM_CHANGE' : primaryDisruption,
          optionType: 'UPDATED_ROUTE',
          title: `Updated Wayfinding to Platform ${b.assigned_platform} (${b.boarding_gate})`,
          description: `Use recalculated ${stepFree ? 'step-free ' : ''}station route (~${nav.totalWalkMinutes} min, ${Math.round(nav.totalDistanceMeters)} m).`,
          rankScore: 95,
          requiresOperatorAssistance: false,
          isSelfServiceConfirmable: false,
          rankingFactors: {
            seatAvailabilityScore: 35,
            departureProximityScore: 30,
            arrivalImpactScore: 20,
            accessibilityMatchScore: stepFree ? 15 : 10,
          },
          routeSummary: {
            totalWalkMinutes: nav.totalWalkMinutes,
            stepFreeApplied: nav.stepFreeApplied,
            resolvedPlatform: nav.resolvedPlatform,
            resolvedGate: nav.resolvedGate,
          },
          dedupeKey: `ROUTE:${b.train_run_id}:PF${b.assigned_platform}:${nav.closedEdgesEncountered.sort().join(',')}`,
        });
      }

      // Option B: Revised ETA summary for moderate/severe delay when train is still running
      if (disruptions.includes('TRAIN_DELAY') && b.run_phase !== 'CANCELLED') {
        await insertOfferIfMissing({
          disruptionType: 'TRAIN_DELAY',
          optionType: 'REVISED_ETA',
          title: `Revised Arrival Estimate (+${b.delay_minutes} min)`,
          description: `Train ${b.train_number} estimated arrival at ${b.dest_code} is now ${formatMinToIst(b.dest_est_arr_min)} IST.`,
          rankScore: 70,
          requiresOperatorAssistance: false,
          isSelfServiceConfirmable: false,
          rankingFactors: {
            seatAvailabilityScore: 20,
            departureProximityScore: 20,
            arrivalImpactScore: Math.max(2, 20 - b.delay_minutes / 5),
            accessibilityMatchScore: 10,
          },
          dedupeKey: `REV_ETA:${b.train_run_id}:D${b.delay_minutes}`,
        });
      }

      // Option C: Station Assistance escalation when path blocked, missed window, or wheelchair escort required
      if (
        disruptions.includes('GATE_CLOSURE') ||
        disruptions.includes('PATH_UNAVAILABLE') ||
        disruptions.includes('MISSED_BOARDING_WINDOW') ||
        disruptions.includes('INSUFFICIENT_TIME')
      ) {
        await insertOfferIfMissing({
          disruptionType: primaryDisruption,
          optionType: 'ASSISTANCE_REQUEST',
          title: 'Request Station Operations Assistance',
          description: nav.reachable
            ? `Tight boarding margin or gate change at ${b.origin_code}. Notify NHSRCL concourse staff for fast-track escort.`
            : `Assigned path to Platform ${b.assigned_platform} is closed (${nav.closedEdgesEncountered.join(', ') || 'blocked'}). Operations staff will unlock alternate access or assist rebooking.`,
          rankScore: nav.reachable ? 76 : 98,
          requiresOperatorAssistance: true,
          isSelfServiceConfirmable: false,
          rankingFactors: {
            seatAvailabilityScore: 20,
            departureProximityScore: 25,
            arrivalImpactScore: 15,
            accessibilityMatchScore: 15,
          },
          dedupeKey: `ASSIST:${b.train_run_id}:${primaryDisruption}:${b.assigned_platform}`,
        });
      }

      // Option D: Alternative Train Runs (when cancelled, severe delay >= 20m, missed window, or blocked path)
      const needsAlternateTrain =
        preBoarding &&
        (disruptions.includes('TRAIN_CANCELLED') ||
          disruptions.includes('TRAIN_DELAY') ||
          disruptions.includes('MISSED_BOARDING_WINDOW') ||
          !nav.reachable);

      if (needsAlternateTrain) {
        // Materialize downstream schedules serving origin -> destination on travel_date cleanly
        const matchingSchedsRes = await tx.query<{ schedule_id: number }>(
          `SELECT s.id AS schedule_id
           FROM schedules s
           JOIN train_stops ots ON ots.schedule_id = s.id AND ots.station_id = $1
           JOIN train_stops dts ON dts.schedule_id = s.id AND dts.station_id = $2
           WHERE s.id != $3
             AND ots.stop_sequence < dts.stop_sequence
           ORDER BY s.departure_time_ist ASC
           LIMIT 8`,
          [b.origin_station_id, b.destination_station_id, b.schedule_id]
        );
        for (const ms of matchingSchedsRes.rows) {
          await ensureTrainRunInTx(tx, ms.schedule_id, b.travel_date, b.run_mode);
        }

        const candidatesRes = await tx.query<{
          train_run_id: number;
          schedule_id: number;
          train_id: number;
          train_number: string;
          train_name: string;
          base_fare_standard: number;
          base_fare_executive: number;
          base_fare_business: number;
          from_seq: number;
          to_seq: number;
          from_dist: string;
          to_dist: string;
          dep_min: number;
          arr_min: number;
          delay_minutes: number;
          cand_platform: number;
          cand_gate: string;
        }>(
          `SELECT tr.id AS train_run_id, tr.schedule_id, tr.train_id, t.train_number, t.train_name,
                  s.base_fare_standard, s.base_fare_executive, s.base_fare_business,
                  ots.stop_sequence AS from_seq, dts.stop_sequence AS to_seq,
                  ots.distance_km AS from_dist, dts.distance_km AS to_dist,
                  ots.estimated_departure_min AS dep_min, dts.estimated_arrival_min AS arr_min,
                  tr.delay_minutes, ots.assigned_platform AS cand_platform, ots.assigned_gate AS cand_gate
           FROM train_runs tr
           JOIN trains t ON t.id = tr.train_id
           JOIN schedules s ON s.id = tr.schedule_id
           JOIN train_run_stops ots ON ots.train_run_id = tr.id AND ots.station_id = $1
           JOIN train_run_stops dts ON dts.train_run_id = tr.id AND dts.station_id = $2
           WHERE tr.run_date = $3::date
             AND tr.run_mode = $4
             AND tr.id != $5
             AND tr.phase NOT IN ('ARRIVED', 'CANCELLED')
             AND ots.stop_sequence < dts.stop_sequence
             AND ots.boarding_window_status != 'CLOSED'
             AND ots.stop_status != 'DEPARTED'
             AND ots.scheduled_departure_min >= ($6 - 60)
           ORDER BY ots.estimated_departure_min ASC
           LIMIT 6`,
          [
            b.origin_station_id,
            b.destination_station_id,
            b.travel_date,
            b.run_mode,
            b.train_run_id,
            b.origin_est_dep_min,
          ]
        );

        for (const cand of candidatesRes.rows) {
          const seatCountsRes = await tx.query<{ coach_class: CoachClass; free_count: string }>(
            `SELECT c.coach_class, COUNT(st.id)::text AS free_count
             FROM seats st
             JOIN coaches c ON c.id = st.coach_id
             WHERE c.train_id = $1
               AND NOT EXISTS (
                 SELECT 1 FROM booking_seat_segments bss
                 WHERE bss.train_run_id = $2 AND bss.seat_id = st.id
                   AND bss.segment_index >= $3 AND bss.segment_index < $4
               )
               AND NOT EXISTS (
                 SELECT 1 FROM seat_lock_segments sls
                 WHERE sls.train_run_id = $2 AND sls.seat_id = st.id
                   AND sls.segment_index >= $3 AND sls.segment_index < $4
                   AND sls.expires_at > NOW()
               )
             GROUP BY c.coach_class`,
            [cand.train_id, cand.train_run_id, cand.from_seq, cand.to_seq]
          );

          const availableByClass: Record<CoachClass, number> = {
            STANDARD: 0,
            EXECUTIVE: 0,
            BUSINESS: 0,
          };
          for (const row of seatCountsRes.rows) {
            availableByClass[row.coach_class] = parseInt(row.free_count, 10) || 0;
          }

          const candNav = await stationNavigationService.estimateWalkMinutesForBooking({
            stationCode: b.origin_code,
            checkpoint: 'AT_ENTRANCE',
            platformNumber: cand.cand_platform,
            stepFreeOnly: stepFree,
            wheelchairRequired: wheelchair,
            trainRunId: cand.train_run_id,
          });

          const scored = scoreCandidateRecoveryRun({
            trainRunId: cand.train_run_id,
            scheduleId: cand.schedule_id,
            trainNumber: cand.train_number,
            departureMin: cand.dep_min,
            arrivalMin: cand.arr_min,
            originalDepartureMin: b.origin_est_dep_min,
            originalArrivalMin: b.dest_est_arr_min,
            delayMinutes: cand.delay_minutes,
            requiredSeats: b.passenger_count,
            preferredClass: b.coach_class,
            availableByClass,
            stepFreeRouteAvailable: candNav.reachable,
            accessibilityRequired: stepFree || wheelchair,
          });

          const segKm = computeSegmentKm(Number(cand.from_dist), Number(cand.to_dist));
          const ratio = computeDistanceRatio(segKm);
          const baseMap: Record<CoachClass, number> = {
            STANDARD: cand.base_fare_standard,
            EXECUTIVE: cand.base_fare_executive,
            BUSINESS: cand.base_fare_business,
          };
          const paxFare = computeCoachClassFareInr(baseMap[scored.recommendedClass], ratio);
          const candTotal = computeBookingFareBreakdown(
            Array.from({ length: b.passenger_count }, () => paxFare)
          ).totalFareInr;
          const fareDelta = candTotal - b.total_fare_inr;

          await insertOfferIfMissing({
            disruptionType: primaryDisruption,
            optionType: scored.isSelfServiceConfirmable ? 'ALTERNATIVE_TRAIN' : 'REBOOKING_SUGGESTION',
            title: scored.isSelfServiceConfirmable
              ? `Switch to Train ${cand.train_number} (${formatMinToIst(cand.dep_min)} IST)`
              : `Request Transfer to Train ${cand.train_number} (Operator Assist)`,
            description: scored.isSelfServiceConfirmable
              ? `${cand.train_name} • ${scored.availableSeatsCount} ${scored.recommendedClass} seats open • Platform ${cand.cand_platform} (${cand.cand_gate}). Confirms only if you accept.`
              : `No self-service seats remaining in preferred class (${b.coach_class}); operator assistance needed for manual override/waitlist on ${cand.train_number}.`,
            rankScore: scored.rankScore,
            candidateTrainRunId: cand.train_run_id,
            candidateScheduleId: cand.schedule_id,
            candidateTrainNumber: cand.train_number,
            candidateDepartureIst: formatMinToIst(cand.dep_min),
            candidateArrivalIst: formatMinToIst(cand.arr_min),
            recommendedClass: scored.recommendedClass,
            availableSeatsCount: scored.availableSeatsCount,
            fareDeltaInr: fareDelta,
            requiresOperatorAssistance: scored.requiresOperatorAssistance,
            isSelfServiceConfirmable: scored.isSelfServiceConfirmable,
            rankingFactors: scored.rankingFactors,
            routeSummary: {
              totalWalkMinutes: candNav.walkMinutes,
              stepFreeApplied: stepFree,
              resolvedPlatform: cand.cand_platform,
              resolvedGate: cand.cand_gate,
            },
            dedupeKey: `ALT:${b.train_run_id}:${cand.train_run_id}:${scored.recommendedClass}`,
          });
        }
      }

      if (newlyInserted && options?.emitOutbox) {
        const isCancelled = disruptions.includes('TRAIN_CANCELLED');
        await createNotification(
          {
            userId: b.user_id,
            bookingId: b.booking_id,
            trainRunId: b.train_run_id,
            eventType: isCancelled ? 'TRAIN_CANCELLED' : 'RECOVERY_OFFERED',
            priority: isCancelled ? 'CRITICAL' : 'HIGH',
            title: isCancelled
              ? `Train ${b.train_number} Cancelled • Recovery Ready`
              : `Journey Recovery Options • Train ${b.train_number}`,
            body: isCancelled
              ? `Train ${b.train_number} run has been cancelled. Review alternate trains or request assistance — your existing record stays safe until you confirm.`
              : `Disruption detected (${disruptions.join(', ')}). Open recovery options to reroute or switch trains safely.`,
            templateKey: isCancelled ? 'notif.train_cancelled' : 'notif.recovery_offered',
            action: {
              type: 'OPEN_RECOVERY_OFFER',
              labelKey: 'action.view_recovery',
              params: {
                bookingId: b.booking_id,
                trainRunId: b.train_run_id,
              },
            },
            supersedeEventTypes: ['BOARDING_STARTED', 'DEPARTURE_REMINDER'],
            metadata: {
              bookingId: b.booking_id,
              bookingRef: b.booking_ref,
              trainRunId: b.train_run_id,
              trainNumber: b.train_number,
            },
            dedupeKey: `RECOVERY_ALERT:${b.train_run_id}:${disruptions.sort().join(',')}:${b.booking_id}`,
          },
          tx
        );

        await enqueueOutboxEvent(tx, {
          aggregateType: 'RECOVERY',
          aggregateId: b.booking_id,
          eventType: 'RECOVERY_UPDATED',
          targetRooms: [`user:${b.user_id}`],
          payload: {
            userId: b.user_id,
            bookingId: b.booking_id,
            trainRunId: b.train_run_id,
            disruptions,
          },
        });
      }

      const offersRes = await tx.query<RecoveryOfferDbRow>(
        `SELECT * FROM journey_recovery_offers
         WHERE booking_id = $1 AND status IN ('OFFERED', 'ASSISTANCE_REQUESTED', 'ACCEPTED')
         ORDER BY rank_score DESC, created_at DESC`,
        [bookingId]
      );

      return {
        disruptionsDetected: disruptions,
        offers: offersRes.rows.map(mapOfferRow),
      };
    };

    if (options?.client) {
      return runWork(options.client);
    }
    return withTransaction(runWork);
  }

  async acceptRecoveryOffer(offerId: string, userId: string) {
    const offerRes = await query<RecoveryOfferDbRow>(
      `SELECT * FROM journey_recovery_offers WHERE id = $1`,
      [offerId]
    );
    if (offerRes.rowCount === 0) {
      throw createHttpError('Recovery offer not found', 404);
    }
    const offer = offerRes.rows[0];
    if (offer.user_id !== userId) {
      throw createHttpError('Not authorized to accept this recovery offer', 403);
    }
    if (offer.status !== 'OFFERED') {
      throw createHttpError(`Recovery offer cannot be accepted in status ${offer.status}`, 409);
    }
    if (new Date(offer.expires_at).getTime() <= Date.now()) {
      await query(`UPDATE journey_recovery_offers SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1`, [
        offerId,
      ]);
      throw createHttpError('Recovery offer has expired; refresh recovery options', 409);
    }
    if (!offer.is_self_service_confirmable || offer.requires_operator_assistance) {
      throw createHttpError(
        'This recovery suggestion requires operator assistance and cannot be self-confirmed directly',
        400
      );
    }
    if (!offer.candidate_schedule_id || !offer.candidate_train_run_id || !offer.recommended_class) {
      throw createHttpError('Recovery offer has no target train run to rebook onto', 400);
    }

    const replacementBooking = await reservationService.executeRecoverySwap({
      originalBookingId: offer.booking_id,
      userId,
      targetScheduleId: offer.candidate_schedule_id,
      targetTrainRunId: offer.candidate_train_run_id,
      coachClass: offer.recommended_class,
      recoveryOfferId: offer.id,
    });

    const updatedOffer = await query<RecoveryOfferDbRow>(
      `SELECT * FROM journey_recovery_offers WHERE id = $1`,
      [offerId]
    );
    return {
      offer: mapOfferRow(updatedOffer.rows[0]),
      replacementBooking,
    };
  }

  async requestAssistanceForOffer(offerId: string, userId: string, note?: string) {
    return withTransaction(async (tx) => {
      const offerRes = await tx.query<RecoveryOfferDbRow>(
        `SELECT * FROM journey_recovery_offers WHERE id = $1 FOR UPDATE`,
        [offerId]
      );
      if (offerRes.rowCount === 0) {
        throw createHttpError('Recovery offer not found', 404);
      }
      const offer = offerRes.rows[0];
      if (offer.user_id !== userId) {
        throw createHttpError('Not authorized to escalate this recovery offer', 403);
      }

      const assistNote = note?.trim() || `Recovery assistance requested: ${offer.title}`;
      await tx.query(
        `UPDATE journey_recovery_offers
         SET status = 'ASSISTANCE_REQUESTED', updated_at = NOW()
         WHERE id = $1`,
        [offerId]
      );
      await tx.query(
        `UPDATE bookings
         SET assistance_requested = TRUE, assistance_note = $2, updated_at = NOW()
         WHERE id = $1`,
        [offer.booking_id, assistNote]
      );

      await enqueueOutboxEvent(tx, {
        aggregateType: 'RECOVERY',
        aggregateId: offer.id,
        eventType: 'RECOVERY_UPDATED',
        targetRooms: ['operations', `user:${userId}`],
        payload: {
          userId,
          bookingId: offer.booking_id,
          trainRunId: offer.disrupted_train_run_id,
          offerId: offer.id,
          status: 'ASSISTANCE_REQUESTED',
          note: assistNote,
        },
      });

      const refreshed = await tx.query<RecoveryOfferDbRow>(
        `SELECT * FROM journey_recovery_offers WHERE id = $1`,
        [offerId]
      );
      return mapOfferRow(refreshed.rows[0]);
    });
  }

  async dismissOffer(offerId: string, userId: string) {
    const updated = await query<RecoveryOfferDbRow>(
      `UPDATE journey_recovery_offers
       SET status = 'DISMISSED', updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [offerId, userId]
    );
    if (updated.rowCount === 0) {
      throw createHttpError('Recovery offer not found or unauthorized', 404);
    }
    return mapOfferRow(updated.rows[0]);
  }

  async evaluateAffectedRunBookings(trainRunId: number, client: PoolClient): Promise<void> {
    const bookingsRes = await client.query<{ id: string }>(
      `SELECT id FROM bookings
       WHERE train_run_id = $1 AND journey_state IN ('BOOKED', 'AT_STATION', 'BOARDING')`,
      [trainRunId]
    );
    for (const row of bookingsRes.rows) {
      await this.evaluateDisruptionsForBooking(row.id, { emitOutbox: true, client });
    }
  }

  async evaluateAffectedStationBookings(stationId: number, client: PoolClient): Promise<void> {
    const bookingsRes = await client.query<{ id: string }>(
      `SELECT id FROM bookings
       WHERE origin_station_id = $1 AND journey_state IN ('BOOKED', 'AT_STATION', 'BOARDING')`,
      [stationId]
    );
    for (const row of bookingsRes.rows) {
      await this.evaluateDisruptionsForBooking(row.id, { emitOutbox: true, client });
    }
  }

  async evaluateAffectedClockBookings(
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
    for (const row of bookingsRes.rows) {
      await this.evaluateDisruptionsForBooking(row.id, { emitOutbox: true, client });
    }
  }
}

export const journeyRecoveryService = new JourneyRecoveryService();
