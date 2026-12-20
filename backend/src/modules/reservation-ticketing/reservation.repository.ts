import { CoachClass, RunMode } from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query } from '../../db/pool';

export interface HydratedBookingRow {
  id: string;
  booking_ref: string;
  user_id: string;
  schedule_id: number;
  train_run_id: number | null;
  origin_station_id: number;
  destination_station_id: number;
  origin_stop_sequence: number | null;
  destination_stop_sequence: number | null;
  travel_date: string | Date;
  coach_class: CoachClass;
  journey_state: string;
  total_fare_inr: number;
  fare_breakdown: unknown;
  assigned_platform: number;
  boarding_gate: string;
  boarding_status: string;
  payment_status: string;
  assistance_requested: boolean;
  assistance_note: string | null;
  created_at: Date;
  updated_at: Date;
  train_id: number;
  train_number: string;
  train_name: string;
  service_type: string;
  direction: string;
  run_mode: RunMode | null;
  origin_code: string;
  origin_name: string;
  origin_city: string;
  destination_code: string;
  destination_name: string;
  destination_city: string;
  departure_time: string;
  from_dep_offset: number;
  arrival_time: string;
  to_arr_offset: number;
  ticket_id: string | null;
  ticket_code: string | null;
  qr_payload: string | null;
  qr_signature: string | null;
  ticket_status: string | null;
  issued_at: Date | null;
  passengers: Array<Record<string, unknown>> | null;
  journey_history: Array<Record<string, unknown>> | null;
}

export interface LockedSeatInfo {
  seat_id: number;
  coach_code: string;
  coach_class: CoachClass;
  seat_number: string;
}

const BOOKING_AGGREGATE_SQL = `
  SELECT
    b.*,
    t.id as train_id, t.train_number, t.train_name, t.service_type, t.direction,
    tr.run_mode,
    orig.code as origin_code, orig.name as origin_name, orig.city as origin_city,
    dest.code as destination_code, dest.name as destination_name, dest.city as destination_city,
    ts_from.scheduled_departure as departure_time,
    ts_from.departure_offset_min as from_dep_offset,
    ts_to.scheduled_arrival as arrival_time,
    ts_to.arrival_offset_min as to_arr_offset,
    tk.id as ticket_id, tk.ticket_code, tk.qr_payload, tk.qr_signature, tk.status as ticket_status, tk.issued_at,
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'id', p.id,
          'fullName', p.full_name,
          'age', p.age,
          'gender', p.gender,
          'idType', p.id_type,
          'idLast4', p.id_last4,
          'seatId', p.seat_id,
          'coachCode', p.coach_code,
          'coachPosition', c.position_index,
          'seatNumber', p.seat_number,
          'passengerFareInr', p.passenger_fare_inr,
          'accessibilityNeed', p.accessibility_need
        )
        ORDER BY p.coach_code ASC, p.seat_number ASC
      )
      FROM passengers p
      JOIN seats se ON se.id = p.seat_id
      JOIN coaches c ON c.id = se.coach_id
      WHERE p.booking_id = b.id
    ), '[]'::json) as passengers,
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'fromState', jsh.from_state,
          'toState', jsh.to_state,
          'reason', jsh.reason,
          'triggeredBy', jsh.triggered_by,
          'createdAt', jsh.created_at
        )
        ORDER BY jsh.created_at ASC
      )
      FROM journey_state_history jsh
      WHERE jsh.booking_id = b.id
    ), '[]'::json) as journey_history
  FROM bookings b
  JOIN schedules s ON s.id = b.schedule_id
  JOIN trains t ON t.id = s.train_id
  LEFT JOIN train_runs tr ON tr.id = b.train_run_id
  JOIN stations orig ON orig.id = b.origin_station_id
  JOIN stations dest ON dest.id = b.destination_station_id
  JOIN train_stops ts_from ON ts_from.schedule_id = b.schedule_id AND ts_from.station_id = b.origin_station_id
  JOIN train_stops ts_to ON ts_to.schedule_id = b.schedule_id AND ts_to.station_id = b.destination_station_id
  LEFT JOIN tickets tk ON tk.booking_id = b.id
`;

export class ReservationRepository {
  async findHydratedBookingsByUser(userId: string): Promise<HydratedBookingRow[]> {
    const res = await query<HydratedBookingRow>(
      `${BOOKING_AGGREGATE_SQL}
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [userId]
    );
    return res.rows;
  }

  async findHydratedBookingById(bookingId: string, userId?: string): Promise<HydratedBookingRow | null> {
    const res = await query<HydratedBookingRow>(
      `${BOOKING_AGGREGATE_SQL}
       WHERE b.id = $1 ${userId ? 'AND b.user_id = $2' : ''}`,
      userId ? [bookingId, userId] : [bookingId]
    );
    return res.rowCount ? res.rows[0] : null;
  }

  async findExistingBookingByIdempotency(
    client: PoolClient,
    userId: string,
    idempotencyKey: string
  ): Promise<{ id: string; idempotency_payload_hash: string | null } | null> {
    const res = await client.query<{ id: string; idempotency_payload_hash: string | null }>(
      `SELECT id, idempotency_payload_hash FROM bookings WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [userId, idempotencyKey]
    );
    return res.rows[0] ?? null;
  }

  async resolveRunSegmentBounds(
    client: PoolClient,
    trainRunId: number,
    originCode?: string,
    destinationCode?: string
  ): Promise<{
    fromSeq: number;
    toSeq: number;
    fromStationId: number;
    toStationId: number;
    assignedPlatform: number;
    assignedGate: string;
    boardingWindowStatus: string;
    fromDistanceKm: number;
    toDistanceKm: number;
  }> {
    if (originCode && destinationCode) {
      const res = await client.query<{
        station_id: number;
        code: string;
        stop_sequence: number;
        assigned_platform: number;
        assigned_gate: string;
        boarding_window_status: string;
        distance_km: string;
      }>(
        `SELECT trs.station_id, st.code, trs.stop_sequence, trs.assigned_platform, trs.assigned_gate,
                trs.boarding_window_status, trs.distance_km
         FROM train_run_stops trs
         JOIN stations st ON st.id = trs.station_id
         WHERE trs.train_run_id = $1 AND st.code IN ($2, $3)`,
        [trainRunId, originCode.toUpperCase(), destinationCode.toUpperCase()]
      );
      const fromStop = res.rows.find((r) => r.code === originCode.toUpperCase());
      const toStop = res.rows.find((r) => r.code === destinationCode.toUpperCase());
      if (!fromStop || !toStop || fromStop.stop_sequence >= toStop.stop_sequence) {
        const err = new Error(
          'Selected train does not operate between these stations in this direction'
        ) as Error & { statusCode: number };
        err.statusCode = 400;
        throw err;
      }
      return {
        fromSeq: fromStop.stop_sequence,
        toSeq: toStop.stop_sequence,
        fromStationId: fromStop.station_id,
        toStationId: toStop.station_id,
        assignedPlatform: fromStop.assigned_platform,
        assignedGate: fromStop.assigned_gate,
        boardingWindowStatus: fromStop.boarding_window_status,
        fromDistanceKm: Number(fromStop.distance_km),
        toDistanceKm: Number(toStop.distance_km),
      };
    }

    const boundsRes = await client.query<{
      station_id: number;
      stop_sequence: number;
      assigned_platform: number;
      assigned_gate: string;
      boarding_window_status: string;
      distance_km: string;
    }>(
      `SELECT station_id, stop_sequence, assigned_platform, assigned_gate, boarding_window_status, distance_km
       FROM train_run_stops
       WHERE train_run_id = $1
       ORDER BY stop_sequence ASC`,
      [trainRunId]
    );
    const first = boundsRes.rows[0];
    const last = boundsRes.rows[boundsRes.rows.length - 1];
    if (!first || !last || first.stop_sequence >= last.stop_sequence) {
      const err = new Error('Train run stops are invalid or incomplete') as Error & { statusCode: number };
      err.statusCode = 400;
      throw err;
    }
    return {
      fromSeq: first.stop_sequence,
      toSeq: last.stop_sequence,
      fromStationId: first.station_id,
      toStationId: last.station_id,
      assignedPlatform: first.assigned_platform,
      assignedGate: first.assigned_gate,
      boardingWindowStatus: first.boarding_window_status,
      fromDistanceKm: Number(first.distance_km),
      toDistanceKm: Number(last.distance_km),
    };
  }

  async purgeExpiredLocks(client: PoolClient): Promise<void> {
    await client.query('DELETE FROM seat_locks WHERE expires_at <= NOW()');
    await client.query('DELETE FROM seat_lock_segments WHERE expires_at <= NOW()');
  }

  /**
   * Acquires deterministic ascending row locks on requested seats (`FOR UPDATE OF se`),
   * ensuring a shared deadlock-free locking order across seat locks and booking creation.
   */
  async lockOrderedTrainSeats(
    client: PoolClient,
    trainId: number,
    seatIds: number[]
  ): Promise<Map<number, LockedSeatInfo>> {
    const sortedUnique = Array.from(new Set(seatIds)).sort((a, b) => a - b);
    const res = await client.query<LockedSeatInfo>(
      `SELECT se.id as seat_id, c.coach_code, c.coach_class, se.seat_number
       FROM seats se
       JOIN coaches c ON c.id = se.coach_id
       WHERE c.train_id = $1 AND se.id = ANY($2::int[])
       ORDER BY se.id ASC
       FOR UPDATE OF se`,
      [trainId, sortedUnique]
    );
    if (res.rowCount !== sortedUnique.length) {
      const err = new Error('One or more selected seats do not belong to this train') as Error & {
        statusCode: number;
      };
      err.statusCode = 400;
      throw err;
    }
    return new Map(res.rows.map((r) => [r.seat_id, r]));
  }

  /** Checks segment-level conflicts across both confirmed `booking_seat_segments` and active `seat_lock_segments`. */
  async findConflictingSegmentSeats(
    client: PoolClient,
    trainRunId: number,
    seatIds: number[],
    fromSeq: number,
    toSeq: number,
    callerUserId: string
  ): Promise<{ bookedSeatLabels: string[]; lockedSeatIds: number[] }> {
    const bookedRes = await client.query<{ seat_number: string; coach_code: string }>(
      `SELECT DISTINCT c.coach_code, se.seat_number
       FROM booking_seat_segments bss
       JOIN seats se ON se.id = bss.seat_id
       JOIN coaches c ON c.id = se.coach_id
       WHERE bss.train_run_id = $1
         AND bss.seat_id = ANY($2::int[])
         AND bss.segment_index >= $3
         AND bss.segment_index < $4`,
      [trainRunId, seatIds, fromSeq, toSeq]
    );

    const lockedRes = await client.query<{ seat_id: number }>(
      `SELECT DISTINCT seat_id
       FROM seat_lock_segments
       WHERE train_run_id = $1
         AND seat_id = ANY($2::int[])
         AND segment_index >= $3
         AND segment_index < $4
         AND locked_by_user_id != $5
         AND expires_at > NOW()`,
      [trainRunId, seatIds, fromSeq, toSeq, callerUserId]
    );

    return {
      bookedSeatLabels: bookedRes.rows.map((r) => `${r.coach_code}-${r.seat_number}`),
      lockedSeatIds: lockedRes.rows.map((r) => r.seat_id),
    };
  }

  async replaceUserSegmentSeatLocks(
    client: PoolClient,
    params: {
      trainRunId: number;
      scheduleId: number;
      travelDate: string;
      seatIds: number[];
      fromSeq: number;
      toSeq: number;
      userId: string;
      ttlMinutes: number;
    }
  ): Promise<void> {
    await client.query(
      `DELETE FROM seat_locks
       WHERE train_run_id = $1 AND locked_by_user_id = $2`,
      [params.trainRunId, params.userId]
    );

    const expiresRes = await client.query<{ expires_at: Date }>(
      `SELECT (NOW() + ($1 || ' minutes')::interval) as expires_at`,
      [String(params.ttlMinutes)]
    );
    const expiresAt = expiresRes.rows[0].expires_at;

    for (const seatId of Array.from(new Set(params.seatIds)).sort((a, b) => a - b)) {
      const lockRes = await client.query<{ id: string }>(
        `INSERT INTO seat_locks (
          schedule_id, travel_date, train_run_id, origin_stop_sequence, destination_stop_sequence,
          seat_id, locked_by_user_id, expires_at
         ) VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          params.scheduleId,
          params.travelDate,
          params.trainRunId,
          params.fromSeq,
          params.toSeq,
          seatId,
          params.userId,
          expiresAt,
        ]
      );
      const lockId = lockRes.rows[0].id;

      await client.query(
        `INSERT INTO seat_lock_segments (train_run_id, seat_id, segment_index, lock_id, locked_by_user_id, expires_at)
         SELECT $1, $2, gs.seg_idx, $3, $4, $5
         FROM generate_series($6::int, $7::int) AS gs(seg_idx)`,
        [params.trainRunId, seatId, lockId, params.userId, expiresAt, params.fromSeq, params.toSeq - 1]
      );
    }
  }

  async insertBookingSeatSegments(
    client: PoolClient,
    params: { trainRunId: number; bookingId: string; seatIds: number[]; fromSeq: number; toSeq: number }
  ): Promise<void> {
    for (const seatId of Array.from(new Set(params.seatIds)).sort((a, b) => a - b)) {
      await client.query(
        `INSERT INTO booking_seat_segments (train_run_id, seat_id, segment_index, booking_id)
         SELECT $1, $2, gs.seg_idx, $3
         FROM generate_series($4::int, $5::int) AS gs(seg_idx)`,
        [params.trainRunId, seatId, params.bookingId, params.fromSeq, params.toSeq - 1]
      );
    }
  }

  async consumeOverlappingUserSeatLocks(
    client: PoolClient,
    params: { trainRunId: number; seatIds: number[]; fromSeq: number; toSeq: number; userId: string }
  ): Promise<void> {
    await client.query(
      `DELETE FROM seat_lock_segments
       WHERE train_run_id = $1
         AND seat_id = ANY($2::int[])
         AND segment_index >= $3
         AND segment_index < $4
         AND locked_by_user_id = $5`,
      [params.trainRunId, params.seatIds, params.fromSeq, params.toSeq, params.userId]
    );
    await client.query(
      `DELETE FROM seat_locks sl
       WHERE sl.train_run_id = $1
         AND sl.locked_by_user_id = $2
         AND NOT EXISTS (SELECT 1 FROM seat_lock_segments sls WHERE sls.lock_id = sl.id)`,
      [params.trainRunId, params.userId]
    );
  }

  async releaseBookingSeatSegments(client: PoolClient, bookingId: string): Promise<void> {
    await client.query('DELETE FROM booking_seat_segments WHERE booking_id = $1', [bookingId]);
  }

  async findTicketWithBookingByBookingId(bookingId: string, userId: string) {
    const resDb = await query(
      `SELECT
         tk.*,
         b.booking_ref, b.journey_state, b.assigned_platform, b.boarding_gate, b.boarding_status, b.travel_date,
         t.train_number, t.train_name,
         orig.code as origin_code, orig.name as origin_name, ts_from.scheduled_departure as departure_time,
         dest.code as destination_code, dest.name as destination_name, ts_to.scheduled_arrival as arrival_time
       FROM tickets tk
       JOIN bookings b ON b.id = tk.booking_id
       JOIN schedules s ON s.id = b.schedule_id
       JOIN trains t ON t.id = s.train_id
       JOIN stations orig ON orig.id = b.origin_station_id
       JOIN stations dest ON dest.id = b.destination_station_id
       JOIN train_stops ts_from ON ts_from.schedule_id = b.schedule_id AND ts_from.station_id = b.origin_station_id
       JOIN train_stops ts_to ON ts_to.schedule_id = b.schedule_id AND ts_to.station_id = b.destination_station_id
       WHERE tk.booking_id = $1 AND b.user_id = $2`,
      [bookingId, userId]
    );
    if (resDb.rowCount === 0) return null;

    const pax = await query(
      `SELECT full_name, coach_code, seat_number, age, gender FROM passengers WHERE booking_id = $1`,
      [bookingId]
    );
    return { row: resDb.rows[0], passengers: pax.rows };
  }

  async findTicketByCodeForVerification(ticketCode: string) {
    const dbRes = await query(
      `SELECT tk.id, tk.ticket_code, tk.status, tk.qr_signature,
              b.id as booking_id, b.user_id, b.booking_ref, b.journey_state, b.assigned_platform, b.boarding_gate,
              t.train_number, t.train_name
       FROM tickets tk
       JOIN bookings b ON b.id = tk.booking_id
       JOIN schedules s ON s.id = b.schedule_id
       JOIN trains t ON t.id = s.train_id
       WHERE tk.ticket_code = $1`,
      [ticketCode]
    );
    return dbRes.rowCount ? dbRes.rows[0] : null;
  }
}

export const reservationRepository = new ReservationRepository();
