import { RunMode, StopBoardingWindow, StopStatus, TelemetrySource, TrainPhase } from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query } from '../../db/pool';

export interface TrainRunRecord {
  id: number;
  schedule_id: number;
  train_id: number;
  run_date: string | Date;
  run_mode: RunMode;
  sandbox_reset_count: number;
  is_running: boolean;
  speed_multiplier: number;
  elapsed_sim_minutes: string;
  progress_ratio: string;
  current_km: string;
  current_speed_kmh: number;
  current_station_code: string | null;
  next_station_code: string | null;
  eta_next_station_min: string;
  eta_destination_min: string;
  delay_minutes: number;
  active_platform: number;
  boarding_status: string;
  phase: TrainPhase;
  telemetry_source: TelemetrySource;
  updated_at: Date;
}

export interface TrainRunStopRecord {
  id: number;
  train_run_id: number;
  station_id: number;
  station_code: string;
  station_name: string;
  stop_sequence: number;
  scheduled_arrival_min: number;
  scheduled_departure_min: number;
  estimated_arrival_min: number;
  estimated_departure_min: number;
  actual_arrival_min: string | null;
  actual_departure_min: string | null;
  assigned_platform: number;
  assigned_gate: string;
  boarding_window_status: StopBoardingWindow;
  stop_status: StopStatus;
  distance_km: string;
}

function parseHHMMMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

/**
 * Ensures a date-and-mode-specific `train_runs` row and its `train_run_stops` exist inside a transaction,
 * acquiring a pessimistic row lock (`FOR UPDATE`) on `train_runs` when requested.
 */
export async function ensureTrainRunInTx(
  client: PoolClient,
  scheduleId: number,
  runDate: string,
  runMode: RunMode = 'LIVE',
  lockForUpdate = true
): Promise<TrainRunRecord> {
  const schedRes = await client.query<{
    id: number;
    train_id: number;
    departure_time_ist: string;
    duration_minutes: number;
  }>(
    `SELECT id, train_id, departure_time_ist, duration_minutes
     FROM schedules WHERE id = $1`,
    [scheduleId]
  );
  if (schedRes.rowCount === 0) {
    const err = new Error('Schedule not found') as Error & { statusCode: number };
    err.statusCode = 404;
    throw err;
  }
  const sched = schedRes.rows[0];

  const stopPreview = await client.query<{
    stop_sequence: number;
    station_code: string;
    default_platform: number;
    arrival_offset_min: number;
  }>(
    `SELECT ts.stop_sequence, st.code as station_code, ts.default_platform, ts.arrival_offset_min
     FROM train_stops ts
     JOIN stations st ON st.id = ts.station_id
     WHERE ts.schedule_id = $1
     ORDER BY ts.stop_sequence ASC
     LIMIT 2`,
    [scheduleId]
  );
  const first = stopPreview.rows[0];
  const second = stopPreview.rows[1] ?? first;

  const clockSpeedRes = await client.query<{ speed_multiplier: number }>(
    `SELECT speed_multiplier FROM simulation_clock WHERE environment = $1`,
    [runMode]
  );
  const clockSpeed = clockSpeedRes.rows[0]?.speed_multiplier ?? 120;

  const upsert = await client.query<{ id: number }>(
    `INSERT INTO train_runs (
      schedule_id, train_id, run_date, run_mode, is_running, speed_multiplier,
      elapsed_sim_minutes, progress_ratio, current_km, current_speed_kmh,
      current_station_code, next_station_code, eta_next_station_min, eta_destination_min,
      delay_minutes, active_platform, boarding_status, phase
    ) VALUES (
      $1, $2, $3::date, $4, FALSE, $10, 0, 0, 0, 0,
      $5, $6, $7, $8, 0, $9, 'NOT_STARTED', 'SCHEDULED'
    )
    ON CONFLICT (schedule_id, run_date, run_mode)
    DO UPDATE SET updated_at = train_runs.updated_at
    RETURNING id`,
    [
      scheduleId,
      sched.train_id,
      runDate,
      runMode,
      first?.station_code ?? 'MUM',
      second?.station_code ?? 'THN',
      second?.arrival_offset_min ?? 15,
      sched.duration_minutes,
      first?.default_platform ?? 1,
      clockSpeed,
    ]
  );
  const runId = upsert.rows[0].id;

  const baseDepMin = parseHHMMMinutes(sched.departure_time_ist);
  await client.query(
    `INSERT INTO train_run_stops (
      train_run_id, station_id, stop_sequence,
      scheduled_arrival_min, scheduled_departure_min,
      estimated_arrival_min, estimated_departure_min,
      assigned_platform, assigned_gate, boarding_window_status, stop_status, distance_km
    )
    SELECT $1, ts.station_id, ts.stop_sequence,
           $3 + ts.arrival_offset_min, $3 + ts.departure_offset_min,
           $3 + ts.arrival_offset_min, $3 + ts.departure_offset_min,
           ts.default_platform, ts.default_gate, 'NOT_OPEN', 'PENDING', ts.distance_km
    FROM train_stops ts
    WHERE ts.schedule_id = $2
    ON CONFLICT (train_run_id, stop_sequence) DO NOTHING`,
    [runId, scheduleId, baseDepMin]
  );

  const runRes = await client.query<TrainRunRecord>(
    `SELECT * FROM train_runs WHERE id = $1 ${lockForUpdate ? 'FOR UPDATE' : ''}`,
    [runId]
  );
  return runRes.rows[0];
}

/** Formats a PostgreSQL DATE value (returned by pg at local midnight) without UTC shift. */
export function formatDateOnly(val: string | Date): string {
  if (typeof val === 'string') return val.slice(0, 10);
  const y = val.getFullYear();
  const m = String(val.getMonth() + 1).padStart(2, '0');
  const d = String(val.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns the active clock run date for an environment ('LIVE' or 'SANDBOX'). */
export async function getEnvironmentActiveDate(environment: RunMode = 'LIVE'): Promise<string> {
  const res = await query<{ active_run_date: string }>(
    'SELECT active_run_date::text as active_run_date FROM simulation_clock WHERE environment = $1',
    [environment]
  );
  const raw = res.rows[0]?.active_run_date;
  if (!raw) return formatDateOnly(new Date());
  return raw.slice(0, 10);
}
