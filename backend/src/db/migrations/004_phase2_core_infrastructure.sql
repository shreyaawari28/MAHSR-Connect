-- Phase 2 Migration: Date-Specific Train Runs, Centralized Clock, Segment Concurrency & Transactional Outbox
-- Additive & Backfill-Safe: preserves 100% of existing users, bookings, passengers, tickets, notifications, and events.
--
-- Non-Destructive Rollback Plan (if reverting Phase 2 before dropping columns):
--   1. DROP TABLE IF EXISTS processed_domain_events, domain_outbox_events, seat_lock_segments, booking_seat_segments, train_run_stops, train_runs, simulation_clock CASCADE;
--   2. ALTER TABLE operational_announcements DROP COLUMN IF EXISTS train_run_id;
--   3. ALTER TABLE simulation_events DROP COLUMN IF EXISTS train_run_id;
--   4. ALTER TABLE seat_locks DROP COLUMN IF EXISTS lock_token, DROP COLUMN IF EXISTS destination_stop_sequence, DROP COLUMN IF EXISTS origin_stop_sequence, DROP COLUMN IF EXISTS train_run_id;
--   5. ALTER TABLE bookings DROP COLUMN IF EXISTS idempotency_key, DROP COLUMN IF EXISTS destination_stop_sequence, DROP COLUMN IF EXISTS origin_stop_sequence, DROP COLUMN IF EXISTS train_run_id;

-- 1. Centralized Authoritative Simulation Clock (one row per environment)
CREATE TABLE IF NOT EXISTS simulation_clock (
  environment VARCHAR(20) PRIMARY KEY CHECK (environment IN ('LIVE', 'SANDBOX')),
  active_run_date DATE NOT NULL DEFAULT CURRENT_DATE,
  sim_minutes_since_midnight NUMERIC(10,3) NOT NULL DEFAULT 360,
  speed_multiplier INT NOT NULL DEFAULT 120 CHECK (speed_multiplier BETWEEN 1 AND 600),
  is_running BOOLEAN NOT NULL DEFAULT FALSE,
  last_wall_tick_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO simulation_clock (environment, active_run_date, sim_minutes_since_midnight, speed_multiplier, is_running)
VALUES
  ('LIVE', CURRENT_DATE, 360, 120, FALSE),
  ('SANDBOX', CURRENT_DATE, 360, 120, FALSE)
ON CONFLICT (environment) DO NOTHING;

-- 2. Date-Specific Operational & Sandbox Train Runs
CREATE TABLE IF NOT EXISTS train_runs (
  id BIGSERIAL PRIMARY KEY,
  schedule_id INT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  train_id INT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  run_date DATE NOT NULL,
  run_mode VARCHAR(20) NOT NULL DEFAULT 'LIVE' CHECK (run_mode IN ('LIVE', 'SANDBOX')),
  sandbox_reset_count INT NOT NULL DEFAULT 0,
  is_running BOOLEAN NOT NULL DEFAULT FALSE,
  speed_multiplier INT NOT NULL DEFAULT 120 CHECK (speed_multiplier BETWEEN 1 AND 600),
  elapsed_sim_minutes NUMERIC(10,3) NOT NULL DEFAULT 0,
  progress_ratio NUMERIC(6,4) NOT NULL DEFAULT 0,
  current_km NUMERIC(7,2) NOT NULL DEFAULT 0,
  current_speed_kmh INT NOT NULL DEFAULT 0,
  current_station_code VARCHAR(10),
  next_station_code VARCHAR(10),
  eta_next_station_min NUMERIC(6,1) NOT NULL DEFAULT 0,
  eta_destination_min NUMERIC(6,1) NOT NULL DEFAULT 0,
  delay_minutes INT NOT NULL DEFAULT 0,
  active_platform INT NOT NULL DEFAULT 1,
  boarding_status VARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (boarding_status IN ('NOT_STARTED', 'OPEN', 'COMPLETED')),
  phase VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (phase IN ('SCHEDULED', 'BOARDING', 'EN_ROUTE', 'DWELLING', 'APPROACHING', 'ARRIVED', 'CANCELLED')),
  telemetry_source VARCHAR(30) NOT NULL DEFAULT 'VIRTUAL_ENGINE'
    CHECK (telemetry_source IN ('VIRTUAL_ENGINE', 'EXTERNAL_FEED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, run_date, run_mode)
);

CREATE INDEX IF NOT EXISTS idx_train_runs_date_mode ON train_runs(run_date, run_mode);
CREATE INDEX IF NOT EXISTS idx_train_runs_running ON train_runs(is_running, run_mode);

-- 3. Date & Run Specific Station Stops (Per-Stop Boarding Windows, Platforms, Actuals & Delay Propagation)
CREATE TABLE IF NOT EXISTS train_run_stops (
  id BIGSERIAL PRIMARY KEY,
  train_run_id BIGINT NOT NULL REFERENCES train_runs(id) ON DELETE CASCADE,
  station_id INT NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  stop_sequence INT NOT NULL,
  scheduled_arrival_min INT NOT NULL,
  scheduled_departure_min INT NOT NULL,
  estimated_arrival_min INT NOT NULL,
  estimated_departure_min INT NOT NULL,
  actual_arrival_min NUMERIC(10,3),
  actual_departure_min NUMERIC(10,3),
  assigned_platform INT NOT NULL,
  assigned_gate VARCHAR(20) NOT NULL,
  boarding_window_status VARCHAR(20) NOT NULL DEFAULT 'NOT_OPEN'
    CHECK (boarding_window_status IN ('NOT_OPEN', 'OPEN', 'CLOSING_SOON', 'CLOSED')),
  stop_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (stop_status IN ('PENDING', 'APPROACHING', 'DWELLING', 'DEPARTED', 'SKIPPED')),
  distance_km NUMERIC(6,1) NOT NULL,
  UNIQUE (train_run_id, stop_sequence),
  UNIQUE (train_run_id, station_id)
);

CREATE INDEX IF NOT EXISTS idx_train_run_stops_station ON train_run_stops(station_id, assigned_platform);

-- 4. Backfill LIVE Train Runs from Existing Bookings, Locks, and Simulation States
INSERT INTO train_runs (
  schedule_id, train_id, run_date, run_mode, is_running, speed_multiplier,
  elapsed_sim_minutes, progress_ratio, current_km, current_speed_kmh,
  current_station_code, next_station_code, eta_next_station_min, eta_destination_min,
  delay_minutes, active_platform, boarding_status, phase
)
SELECT DISTINCT ON (s.id, src.run_date)
  s.id,
  s.train_id,
  src.run_date,
  'LIVE',
  COALESCE(ss.is_running, FALSE) AND src.run_date = CURRENT_DATE,
  COALESCE(ss.speed_multiplier, 120),
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.elapsed_sim_minutes, 0) ELSE 0 END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.progress_ratio, 0) ELSE 0 END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.current_km, 0) ELSE 0 END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.current_speed_kmh, 0) ELSE 0 END,
  CASE WHEN src.run_date = CURRENT_DATE THEN ss.current_station_code ELSE st_orig.code END,
  CASE WHEN src.run_date = CURRENT_DATE THEN ss.next_station_code ELSE COALESCE(st_nxt.code, st_orig.code) END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.eta_next_station_min, 15) ELSE COALESCE(ts_nxt.arrival_offset_min, 15) END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.eta_destination_min, s.duration_minutes) ELSE s.duration_minutes END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.delay_minutes, 0) ELSE 0 END,
  COALESCE(ss.active_platform, ts_orig.default_platform, 1),
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.boarding_status, 'NOT_STARTED') ELSE 'NOT_STARTED' END,
  CASE WHEN src.run_date = CURRENT_DATE THEN COALESCE(ss.phase, 'SCHEDULED') ELSE 'SCHEDULED' END
FROM (
  SELECT schedule_id, travel_date AS run_date FROM bookings
  UNION
  SELECT schedule_id, travel_date AS run_date FROM seat_locks
  UNION
  SELECT id AS schedule_id, CURRENT_DATE AS run_date FROM schedules
) src
JOIN schedules s ON s.id = src.schedule_id
LEFT JOIN simulation_states ss ON ss.schedule_id = s.id
LEFT JOIN train_stops ts_orig ON ts_orig.schedule_id = s.id AND ts_orig.stop_sequence = 1
LEFT JOIN stations st_orig ON st_orig.id = ts_orig.station_id
LEFT JOIN train_stops ts_nxt ON ts_nxt.schedule_id = s.id AND ts_nxt.stop_sequence = 2
LEFT JOIN stations st_nxt ON st_nxt.id = ts_nxt.station_id
ON CONFLICT (schedule_id, run_date, run_mode) DO NOTHING;

-- Seed baseline SANDBOX train runs for CURRENT_DATE cleanly separated from LIVE runs
INSERT INTO train_runs (
  schedule_id, train_id, run_date, run_mode, is_running, speed_multiplier,
  elapsed_sim_minutes, progress_ratio, current_km, current_speed_kmh,
  current_station_code, next_station_code, eta_next_station_min, eta_destination_min,
  delay_minutes, active_platform, boarding_status, phase
)
SELECT
  s.id, s.train_id, CURRENT_DATE, 'SANDBOX', FALSE, 120,
  0, 0, 0, 0,
  st_orig.code, COALESCE(st_nxt.code, st_orig.code), COALESCE(ts_nxt.arrival_offset_min, 15), s.duration_minutes,
  0, COALESCE(ts_orig.default_platform, 1), 'NOT_STARTED', 'SCHEDULED'
FROM schedules s
LEFT JOIN train_stops ts_orig ON ts_orig.schedule_id = s.id AND ts_orig.stop_sequence = 1
LEFT JOIN stations st_orig ON st_orig.id = ts_orig.station_id
LEFT JOIN train_stops ts_nxt ON ts_nxt.schedule_id = s.id AND ts_nxt.stop_sequence = 2
LEFT JOIN stations st_nxt ON st_nxt.id = ts_nxt.station_id
ON CONFLICT (schedule_id, run_date, run_mode) DO NOTHING;

-- Backfill train_run_stops for every train_run created above
INSERT INTO train_run_stops (
  train_run_id, station_id, stop_sequence,
  scheduled_arrival_min, scheduled_departure_min,
  estimated_arrival_min, estimated_departure_min,
  assigned_platform, assigned_gate,
  boarding_window_status, stop_status, distance_km
)
SELECT
  tr.id,
  ts.station_id,
  ts.stop_sequence,
  (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.arrival_offset_min,
  (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.departure_offset_min,
  (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.arrival_offset_min + tr.delay_minutes,
  (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.departure_offset_min + tr.delay_minutes,
  ts.default_platform,
  ts.default_gate,
  CASE
    WHEN tr.phase = 'ARRIVED' THEN 'CLOSED'
    WHEN tr.boarding_status = 'OPEN' AND ts.stop_sequence = 1 THEN 'OPEN'
    ELSE 'NOT_OPEN'
  END,
  CASE
    WHEN tr.phase = 'ARRIVED' THEN 'DEPARTED'
    ELSE 'PENDING'
  END,
  ts.distance_km
FROM train_runs tr
JOIN schedules s ON s.id = tr.schedule_id
JOIN train_stops ts ON ts.schedule_id = tr.schedule_id
ON CONFLICT (train_run_id, stop_sequence) DO NOTHING;

-- 5. Extend Bookings, Seat Locks, Simulation Events, and Announcements with Run References
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS train_run_id BIGINT REFERENCES train_runs(id),
  ADD COLUMN IF NOT EXISTS origin_stop_sequence INT,
  ADD COLUMN IF NOT EXISTS destination_stop_sequence INT,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120),
  ADD COLUMN IF NOT EXISTS idempotency_payload_hash VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_bookings_train_run ON bookings(train_run_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_user_idempotency
  ON bookings(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE seat_locks
  ADD COLUMN IF NOT EXISTS train_run_id BIGINT REFERENCES train_runs(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS origin_stop_sequence INT,
  ADD COLUMN IF NOT EXISTS destination_stop_sequence INT,
  ADD COLUMN IF NOT EXISTS lock_token UUID DEFAULT gen_random_uuid();

-- Drop the old whole-train unique constraint on seat_locks so non-overlapping segments can lock the same seat concurrently
ALTER TABLE seat_locks DROP CONSTRAINT IF EXISTS seat_locks_schedule_id_travel_date_seat_id_key;

ALTER TABLE simulation_events
  ADD COLUMN IF NOT EXISTS train_run_id BIGINT REFERENCES train_runs(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_sim_events_train_run ON simulation_events(train_run_id, created_at DESC);

ALTER TABLE operational_announcements
  ADD COLUMN IF NOT EXISTS train_run_id BIGINT REFERENCES train_runs(id) ON DELETE SET NULL;

-- 6. Segment-Aware Concurrency & Uniqueness Tables
CREATE TABLE IF NOT EXISTS booking_seat_segments (
  train_run_id BIGINT NOT NULL REFERENCES train_runs(id) ON DELETE CASCADE,
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  segment_index INT NOT NULL,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (train_run_id, seat_id, segment_index)
);

CREATE INDEX IF NOT EXISTS idx_booking_seat_segments_booking ON booking_seat_segments(booking_id);

CREATE TABLE IF NOT EXISTS seat_lock_segments (
  train_run_id BIGINT NOT NULL REFERENCES train_runs(id) ON DELETE CASCADE,
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  segment_index INT NOT NULL,
  lock_id UUID NOT NULL REFERENCES seat_locks(id) ON DELETE CASCADE,
  locked_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (train_run_id, seat_id, segment_index)
);

CREATE INDEX IF NOT EXISTS idx_seat_lock_segments_lock ON seat_lock_segments(lock_id);
CREATE INDEX IF NOT EXISTS idx_seat_lock_segments_expires ON seat_lock_segments(expires_at);

-- 7. Backfill Bookings & Seat Segments Without Deleting Existing Records
UPDATE bookings b
SET train_run_id = tr.id,
    origin_stop_sequence = ts_orig.stop_sequence,
    destination_stop_sequence = ts_dest.stop_sequence
FROM train_runs tr, train_stops ts_orig, train_stops ts_dest
WHERE tr.schedule_id = b.schedule_id
  AND tr.run_date = b.travel_date
  AND tr.run_mode = 'LIVE'
  AND ts_orig.schedule_id = b.schedule_id
  AND ts_orig.station_id = b.origin_station_id
  AND ts_dest.schedule_id = b.schedule_id
  AND ts_dest.station_id = b.destination_station_id
  AND b.train_run_id IS NULL;

INSERT INTO booking_seat_segments (train_run_id, seat_id, segment_index, booking_id)
SELECT b.train_run_id, p.seat_id, gs.seg_idx, b.id
FROM bookings b
JOIN passengers p ON p.booking_id = b.id
CROSS JOIN LATERAL generate_series(b.origin_stop_sequence, b.destination_stop_sequence - 1) AS gs(seg_idx)
WHERE b.journey_state != 'CANCELLED'
  AND b.train_run_id IS NOT NULL
  AND b.origin_stop_sequence IS NOT NULL
  AND b.destination_stop_sequence IS NOT NULL
  AND b.origin_stop_sequence < b.destination_stop_sequence
ON CONFLICT (train_run_id, seat_id, segment_index) DO NOTHING;

-- Clean expired temporary seat locks and backfill any active ones
DELETE FROM seat_locks WHERE expires_at <= NOW();

UPDATE seat_locks sl
SET train_run_id = tr.id,
    origin_stop_sequence = COALESCE(sl.origin_stop_sequence, 1),
    destination_stop_sequence = COALESCE(
      sl.destination_stop_sequence,
      (SELECT MAX(ts.stop_sequence) FROM train_stops ts WHERE ts.schedule_id = sl.schedule_id)
    )
FROM train_runs tr
WHERE tr.schedule_id = sl.schedule_id
  AND tr.run_date = sl.travel_date
  AND tr.run_mode = 'LIVE'
  AND sl.train_run_id IS NULL;

INSERT INTO seat_lock_segments (train_run_id, seat_id, segment_index, lock_id, locked_by_user_id, expires_at)
SELECT sl.train_run_id, sl.seat_id, gs.seg_idx, sl.id, sl.locked_by_user_id, sl.expires_at
FROM seat_locks sl
CROSS JOIN LATERAL generate_series(sl.origin_stop_sequence, sl.destination_stop_sequence - 1) AS gs(seg_idx)
WHERE sl.train_run_id IS NOT NULL
  AND sl.origin_stop_sequence IS NOT NULL
  AND sl.destination_stop_sequence IS NOT NULL
  AND sl.origin_stop_sequence < sl.destination_stop_sequence
ON CONFLICT (train_run_id, seat_id, segment_index) DO NOTHING;

UPDATE simulation_events se
SET train_run_id = tr.id
FROM train_runs tr
WHERE tr.schedule_id = se.schedule_id
  AND tr.run_date = CURRENT_DATE
  AND tr.run_mode = 'LIVE'
  AND se.train_run_id IS NULL;

-- 8. Transactional Outbox & Idempotent Domain Event Consumers
CREATE SEQUENCE IF NOT EXISTS domain_outbox_dispatch_seq;

CREATE TABLE IF NOT EXISTS domain_outbox_events (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  dispatch_seq BIGINT,
  aggregate_type VARCHAR(40) NOT NULL,
  aggregate_id VARCHAR(80) NOT NULL,
  event_type VARCHAR(60) NOT NULL,
  target_rooms JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'DISPATCHED', 'FAILED', 'DEAD_LETTER')),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ
);

ALTER TABLE domain_outbox_events
  ADD COLUMN IF NOT EXISTS dispatch_seq BIGINT;

CREATE INDEX IF NOT EXISTS idx_outbox_dispatch
  ON domain_outbox_events(status, next_attempt_at, id);

CREATE INDEX IF NOT EXISTS idx_outbox_dispatch_seq
  ON domain_outbox_events(dispatch_seq ASC)
  WHERE status = 'DISPATCHED';

UPDATE domain_outbox_events
SET dispatch_seq = nextval('domain_outbox_dispatch_seq')
WHERE status = 'DISPATCHED' AND dispatch_seq IS NULL;

CREATE TABLE IF NOT EXISTS processed_domain_events (
  consumer_name VARCHAR(80) NOT NULL,
  event_id UUID NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (consumer_name, event_id)
);
