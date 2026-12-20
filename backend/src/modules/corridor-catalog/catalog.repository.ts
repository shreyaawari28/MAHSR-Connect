import { CoachClass } from '@pravaha/contracts';
import { query } from '../../db/pool';

export class CatalogRepository {
  async findAllStations() {
    const res = await query(
      `SELECT id, code, name, short_name, city, state, sequence_order, km_from_mumbai,
              is_underground, latitude, longitude, platform_count, default_boarding_gate_prefix,
              tagline, parking_info, taxi_info, facilities, accessibility_notes
       FROM stations
       ORDER BY sequence_order ASC`
    );
    return res.rows;
  }

  async findStationByCode(code: string) {
    const result = await query(
      `SELECT id, code, name, short_name, city, state, sequence_order, km_from_mumbai,
              is_underground, latitude, longitude, platform_count, default_boarding_gate_prefix,
              tagline, parking_info, taxi_info, facilities, accessibility_notes
       FROM stations WHERE code = $1`,
      [code]
    );
    if (result.rowCount === 0) return null;
    const station = result.rows[0];
    const platformsRes = await query(
      `SELECT platform_number, boarding_gate, status
       FROM platforms WHERE station_id = $1 ORDER BY platform_number ASC`,
      [station.id]
    );
    return { station, platforms: platformsRes.rows };
  }

  async findStationSequencesByCodes(fromCode: string, toCode: string) {
    const res = await query<{ id: number; code: string; name: string; sequence_order: number }>(
      `SELECT id, code, name, sequence_order FROM stations WHERE code IN ($1, $2)`,
      [fromCode, toCode]
    );
    return res.rows;
  }

  async searchDirectionalSchedules(
    fromStationId: number,
    toStationId: number,
    direction: 'NORTHBOUND' | 'SOUTHBOUND',
    serviceType: string
  ) {
    const res = await query(
      `SELECT
         s.id as schedule_id, t.id as train_id, t.train_number, t.train_name,
         t.service_type, t.direction, t.max_speed_kmh,
         s.base_fare_standard, s.base_fare_executive, s.base_fare_business, s.is_illustrative,
         ts_from.stop_sequence as from_seq, ts_from.scheduled_departure as origin_departure,
         ts_from.departure_offset_min as from_dep_offset, ts_from.default_platform as origin_platform,
         ts_from.default_gate as origin_gate, ts_from.distance_km as from_km,
         ts_to.stop_sequence as to_seq, ts_to.scheduled_arrival as dest_arrival,
         ts_to.arrival_offset_min as to_arr_offset, ts_to.distance_km as to_km
       FROM schedules s
       JOIN trains t ON t.id = s.train_id
       JOIN train_stops ts_from ON ts_from.schedule_id = s.id AND ts_from.station_id = $1
       JOIN train_stops ts_to ON ts_to.schedule_id = s.id AND ts_to.station_id = $2
       WHERE t.direction = $3
         AND ts_from.stop_sequence < ts_to.stop_sequence
         AND ($4::text = 'ALL' OR t.service_type = $4)
       ORDER BY ts_from.scheduled_departure ASC`,
      [fromStationId, toStationId, direction, serviceType]
    );
    return res.rows;
  }

  async findSegmentStops(scheduleId: number, fromSeq: number, toSeq: number) {
    const res = await query(
      `SELECT ts.stop_sequence, st.code, st.name, st.short_name,
              ts.scheduled_arrival, ts.scheduled_departure, ts.halt_minutes, ts.default_platform
       FROM train_stops ts
       JOIN stations st ON st.id = ts.station_id
       WHERE ts.schedule_id = $1
         AND ts.stop_sequence >= $2
         AND ts.stop_sequence <= $3
       ORDER BY ts.stop_sequence ASC`,
      [scheduleId, fromSeq, toSeq]
    );
    return res.rows;
  }

  async findClassAvailability(
    scheduleId: number,
    travelDate: string,
    trainId: number,
    fromSeq: number,
    toSeq: number,
    runMode = 'LIVE'
  ) {
    await query('DELETE FROM seat_locks WHERE expires_at <= NOW()');

    const res = await query<{
      coach_class: CoachClass;
      total_seats: string;
      booked_seats: string;
    }>(
      `SELECT
         c.coach_class,
         COUNT(se.id) as total_seats,
         COUNT(se.id) FILTER (
           WHERE EXISTS (
             SELECT 1 FROM booking_seat_segments bss
             JOIN train_runs tr ON tr.id = bss.train_run_id
             WHERE tr.schedule_id = $1
               AND tr.run_date = $2::date
               AND tr.run_mode = $6
               AND bss.seat_id = se.id
               AND bss.segment_index >= $4
               AND bss.segment_index < $5
           )
         ) as booked_seats
       FROM coaches c
       JOIN seats se ON se.coach_id = c.id
       WHERE c.train_id = $3
       GROUP BY c.coach_class`,
      [scheduleId, travelDate, trainId, fromSeq, toSeq, runMode]
    );
    return res.rows;
  }

  async findScheduleDetail(scheduleId: number) {
    const schedRes = await query(
      `SELECT s.*, t.train_number, t.train_name, t.service_type, t.direction, t.max_speed_kmh, t.total_coaches,
              r.name as route_name, r.total_distance_km
       FROM schedules s
       JOIN trains t ON t.id = s.train_id
       JOIN routes r ON r.id = t.route_id
       WHERE s.id = $1`,
      [scheduleId]
    );
    if (schedRes.rowCount === 0) return null;
    const s = schedRes.rows[0];

    const [stopsRes, coachesRes] = await Promise.all([
      query(
        `SELECT ts.stop_sequence, st.id as station_id, st.code, st.name, st.short_name, st.city,
                st.is_underground, ts.scheduled_arrival, ts.scheduled_departure,
                ts.arrival_offset_min, ts.departure_offset_min, ts.default_platform, ts.default_gate,
                ts.halt_minutes, ts.distance_km
         FROM train_stops ts
         JOIN stations st ON st.id = ts.station_id
         WHERE ts.schedule_id = $1
         ORDER BY ts.stop_sequence ASC`,
        [scheduleId]
      ),
      query(
        `SELECT id, coach_code, coach_class, seat_count, layout_type, position_index
         FROM coaches WHERE train_id = $1 ORDER BY position_index ASC`,
        [s.train_id]
      ),
    ]);

    return { schedule: s, stops: stopsRes.rows, coaches: coachesRes.rows };
  }

  async findSeatsForSchedule(
    scheduleId: number,
    travelDate: string,
    fromCode?: string,
    toCode?: string,
    runMode = 'LIVE'
  ) {
    const schedRes = await query<{ train_id: number }>('SELECT train_id FROM schedules WHERE id = $1', [scheduleId]);
    if (schedRes.rowCount === 0) return null;
    const trainId = schedRes.rows[0].train_id;

    await query('DELETE FROM seat_locks WHERE expires_at <= NOW()');

    let fromSeq = 1;
    let toSeq = 2;

    if (fromCode && toCode) {
      const stopRes = await query<{ code: string; stop_sequence: number }>(
        `SELECT st.code, ts.stop_sequence
         FROM train_stops ts
         JOIN stations st ON st.id = ts.station_id
         WHERE ts.schedule_id = $1 AND st.code IN ($2, $3)`,
        [scheduleId, fromCode.toUpperCase(), toCode.toUpperCase()]
      );
      const fromStop = stopRes.rows.find((r) => r.code === fromCode.toUpperCase());
      const toStop = stopRes.rows.find((r) => r.code === toCode.toUpperCase());
      if (fromStop && toStop && fromStop.stop_sequence < toStop.stop_sequence) {
        fromSeq = fromStop.stop_sequence;
        toSeq = toStop.stop_sequence;
      } else {
        const boundsRes = await query<{ min_seq: number; max_seq: number }>(
          'SELECT MIN(stop_sequence) as min_seq, MAX(stop_sequence) as max_seq FROM train_stops WHERE schedule_id = $1',
          [scheduleId]
        );
        fromSeq = boundsRes.rows[0]?.min_seq ?? 1;
        toSeq = boundsRes.rows[0]?.max_seq ?? 2;
      }
    } else {
      const boundsRes = await query<{ min_seq: number; max_seq: number }>(
        'SELECT MIN(stop_sequence) as min_seq, MAX(stop_sequence) as max_seq FROM train_stops WHERE schedule_id = $1',
        [scheduleId]
      );
      fromSeq = boundsRes.rows[0]?.min_seq ?? 1;
      toSeq = boundsRes.rows[0]?.max_seq ?? 2;
    }

    const [coachesRes, seatsRes] = await Promise.all([
      query(
        `SELECT id, coach_code, coach_class, seat_count, layout_type, position_index
         FROM coaches WHERE train_id = $1 ORDER BY position_index ASC`,
        [trainId]
      ),
      query(
        `SELECT
           se.id, se.coach_id, se.seat_number, se.row_num, se.col_letter, se.seat_type, se.is_accessible,
           EXISTS (
             SELECT 1 FROM booking_seat_segments bss
             JOIN train_runs tr ON tr.id = bss.train_run_id
             WHERE tr.schedule_id = $1
               AND tr.run_date = $2::date
               AND tr.run_mode = $6
               AND bss.seat_id = se.id
               AND bss.segment_index >= $4
               AND bss.segment_index < $5
           ) as is_booked,
           (
             SELECT sls.locked_by_user_id
             FROM seat_lock_segments sls
             JOIN train_runs tr ON tr.id = sls.train_run_id
             WHERE tr.schedule_id = $1
               AND tr.run_date = $2::date
               AND tr.run_mode = $6
               AND sls.seat_id = se.id
               AND sls.segment_index >= $4
               AND sls.segment_index < $5
               AND sls.expires_at > NOW()
             LIMIT 1
           ) as locked_by_user_id
         FROM seats se
         JOIN coaches c ON c.id = se.coach_id
         WHERE c.train_id = $3
         ORDER BY c.position_index ASC, se.row_num ASC, se.col_letter ASC`,
        [scheduleId, travelDate, trainId, fromSeq, toSeq, runMode]
      ),
    ]);

    return { coaches: coachesRes.rows, seats: seatsRes.rows, fromSeq, toSeq };
  }
}

export const catalogRepository = new CatalogRepository();
