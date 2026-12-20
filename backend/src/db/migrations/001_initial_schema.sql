-- MAHSR Connect Initial PostgreSQL Schema
-- Covers Passenger Mobile App + Future Operations Dashboard shared domain

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
  id SERIAL PRIMARY KEY,
  filename VARCHAR(255) UNIQUE NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Users & Passenger Profiles
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE,
  phone VARCHAR(30),
  password_hash TEXT,
  full_name VARCHAR(120) NOT NULL,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  role VARCHAR(30) NOT NULL DEFAULT 'PASSENGER', -- PASSENGER | OPERATIONS_ADMIN
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
  notification_prefs JSONB NOT NULL DEFAULT '{"departureReminder":true,"boardingAlerts":true,"platformChanges":true,"delayAlerts":true,"arrivalAlerts":true}'::jsonb,
  accessibility_prefs JSONB NOT NULL DEFAULT '{"wheelchairAssistance":false,"stepFreeRouteOnly":false,"visualHighContrast":false,"audioGuidance":false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Stations (12 Official MAHSR Corridor Stations)
CREATE TABLE IF NOT EXISTS stations (
  id SERIAL PRIMARY KEY,
  code VARCHAR(10) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  short_name VARCHAR(60) NOT NULL,
  city VARCHAR(80) NOT NULL,
  state VARCHAR(60) NOT NULL,
  sequence_order INT UNIQUE NOT NULL,
  km_from_mumbai NUMERIC(6,1) NOT NULL,
  is_underground BOOLEAN NOT NULL DEFAULT FALSE,
  latitude NUMERIC(9,6) NOT NULL,
  longitude NUMERIC(9,6) NOT NULL,
  platform_count INT NOT NULL DEFAULT 4,
  default_boarding_gate_prefix VARCHAR(20) NOT NULL,
  tagline VARCHAR(200) NOT NULL,
  parking_info JSONB NOT NULL,
  taxi_info JSONB NOT NULL,
  facilities JSONB NOT NULL,
  accessibility_notes TEXT NOT NULL
);

-- 3. Routes
CREATE TABLE IF NOT EXISTS routes (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  direction VARCHAR(20) NOT NULL CHECK (direction IN ('NORTHBOUND', 'SOUTHBOUND')),
  origin_station_code VARCHAR(10) NOT NULL REFERENCES stations(code),
  destination_station_code VARCHAR(10) NOT NULL REFERENCES stations(code),
  total_distance_km NUMERIC(6,1) NOT NULL
);

-- 4. Trains
CREATE TABLE IF NOT EXISTS trains (
  id SERIAL PRIMARY KEY,
  train_number VARCHAR(20) UNIQUE NOT NULL,
  train_name VARCHAR(120) NOT NULL,
  service_type VARCHAR(30) NOT NULL CHECK (service_type IN ('LIMITED_STOP', 'ALL_STOP', 'EXPRESS_SHUTTLE')),
  direction VARCHAR(20) NOT NULL CHECK (direction IN ('NORTHBOUND', 'SOUTHBOUND')),
  route_id INT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  total_coaches INT NOT NULL DEFAULT 10,
  max_speed_kmh INT NOT NULL DEFAULT 320,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE'
);

-- 5. Schedules (Illustrative Operating Templates / Daily Runs)
CREATE TABLE IF NOT EXISTS schedules (
  id SERIAL PRIMARY KEY,
  train_id INT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  departure_time_ist VARCHAR(5) NOT NULL, -- HH:MM
  arrival_time_ist VARCHAR(5) NOT NULL,   -- HH:MM
  duration_minutes INT NOT NULL,
  base_fare_standard INT NOT NULL,
  base_fare_executive INT NOT NULL,
  base_fare_business INT NOT NULL,
  runs_on_days VARCHAR(40) NOT NULL DEFAULT 'DAILY',
  is_illustrative BOOLEAN NOT NULL DEFAULT TRUE
);

-- 6. Train Stops
CREATE TABLE IF NOT EXISTS train_stops (
  id SERIAL PRIMARY KEY,
  schedule_id INT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  station_id INT NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  stop_sequence INT NOT NULL,
  arrival_offset_min INT NOT NULL,
  departure_offset_min INT NOT NULL,
  scheduled_arrival VARCHAR(5) NOT NULL,
  scheduled_departure VARCHAR(5) NOT NULL,
  default_platform INT NOT NULL,
  default_gate VARCHAR(20) NOT NULL,
  halt_minutes INT NOT NULL DEFAULT 2,
  distance_km NUMERIC(6,1) NOT NULL,
  UNIQUE(schedule_id, stop_sequence),
  UNIQUE(schedule_id, station_id)
);

-- 7. Coaches
CREATE TABLE IF NOT EXISTS coaches (
  id SERIAL PRIMARY KEY,
  train_id INT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  coach_code VARCHAR(10) NOT NULL, -- e.g. B1, E1, C1..C8
  coach_class VARCHAR(20) NOT NULL CHECK (coach_class IN ('BUSINESS', 'EXECUTIVE', 'STANDARD')),
  seat_count INT NOT NULL,
  layout_type VARCHAR(10) NOT NULL CHECK (layout_type IN ('2+1', '2+2', '3+2')),
  position_index INT NOT NULL,
  UNIQUE(train_id, coach_code)
);

-- 8. Seats
CREATE TABLE IF NOT EXISTS seats (
  id SERIAL PRIMARY KEY,
  coach_id INT NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
  seat_number VARCHAR(10) NOT NULL,
  row_num INT NOT NULL,
  col_letter VARCHAR(4) NOT NULL,
  seat_type VARCHAR(20) NOT NULL CHECK (seat_type IN ('WINDOW', 'AISLE', 'MIDDLE')),
  is_accessible BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(coach_id, seat_number)
);

-- 9. Platforms
CREATE TABLE IF NOT EXISTS platforms (
  id SERIAL PRIMARY KEY,
  station_id INT NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  platform_number INT NOT NULL,
  boarding_gate VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (status IN ('NORMAL', 'CHANGED', 'CLOSED')),
  UNIQUE(station_id, platform_number)
);

-- 10. Bookings & Centralized Journey State
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref VARCHAR(16) UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  schedule_id INT NOT NULL REFERENCES schedules(id),
  origin_station_id INT NOT NULL REFERENCES stations(id),
  destination_station_id INT NOT NULL REFERENCES stations(id),
  travel_date DATE NOT NULL,
  coach_class VARCHAR(20) NOT NULL,
  journey_state VARCHAR(20) NOT NULL DEFAULT 'BOOKED'
    CHECK (journey_state IN ('BOOKED', 'AT_STATION', 'BOARDING', 'ONBOARD', 'ARRIVING', 'COMPLETED', 'CANCELLED')),
  total_fare_inr INT NOT NULL,
  fare_breakdown JSONB NOT NULL,
  assigned_platform INT NOT NULL,
  boarding_gate VARCHAR(20) NOT NULL,
  boarding_status VARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (boarding_status IN ('NOT_STARTED', 'OPEN', 'COMPLETED')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED',
  assistance_requested BOOLEAN NOT NULL DEFAULT FALSE,
  assistance_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_schedule_date ON bookings(schedule_id, travel_date);

-- 11. Passengers (per booked seat)
CREATE TABLE IF NOT EXISTS passengers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  full_name VARCHAR(120) NOT NULL,
  age INT NOT NULL CHECK (age >= 1 AND age <= 120),
  gender VARCHAR(20) NOT NULL,
  id_type VARCHAR(30) NOT NULL DEFAULT 'AADHAAR',
  id_last4 VARCHAR(4) NOT NULL DEFAULT '0000',
  seat_id INT NOT NULL REFERENCES seats(id),
  coach_code VARCHAR(10) NOT NULL,
  seat_number VARCHAR(10) NOT NULL,
  passenger_fare_inr INT NOT NULL,
  accessibility_need BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_passengers_booking_id ON passengers(booking_id);
CREATE INDEX IF NOT EXISTS idx_passengers_seat_id ON passengers(seat_id);

-- 12. Temporary Seat Locks (Concurrency / Duplicate-Booking Protection)
CREATE TABLE IF NOT EXISTS seat_locks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id INT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  travel_date DATE NOT NULL,
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  locked_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(schedule_id, travel_date, seat_id)
);

-- 13. Tickets (Signed QR Payload)
CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  ticket_code VARCHAR(32) UNIQUE NOT NULL,
  qr_payload TEXT NOT NULL,
  qr_signature VARCHAR(128) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'USED', 'CANCELLED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  validated_at TIMESTAMPTZ
);

-- 14. Boarding Records
CREATE TABLE IF NOT EXISTS boarding_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  boarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gate_scanned VARCHAR(20) NOT NULL,
  platform_used INT NOT NULL,
  verified_by VARCHAR(60) NOT NULL DEFAULT 'PASSENGER_SELF_SCAN'
);

-- 15. Journey State Transition Audit History
CREATE TABLE IF NOT EXISTS journey_state_history (
  id SERIAL PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  from_state VARCHAR(20),
  to_state VARCHAR(20) NOT NULL,
  reason TEXT,
  triggered_by VARCHAR(60) NOT NULL DEFAULT 'SYSTEM',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Notifications (with deduplication key)
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  train_id INT REFERENCES trains(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  dedupe_key VARCHAR(180) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);

-- 17. Train Simulation State (Single Source of Truth)
CREATE TABLE IF NOT EXISTS simulation_states (
  schedule_id INT PRIMARY KEY REFERENCES schedules(id) ON DELETE CASCADE,
  train_id INT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  is_running BOOLEAN NOT NULL DEFAULT FALSE,
  speed_multiplier INT NOT NULL DEFAULT 120,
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
  boarding_status VARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED',
  phase VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED', -- SCHEDULED | BOARDING | EN_ROUTE | APPROACHING | ARRIVED
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Simulation Events Log
CREATE TABLE IF NOT EXISTS simulation_events (
  id SERIAL PRIMARY KEY,
  schedule_id INT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  train_id INT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  triggered_by VARCHAR(60) NOT NULL DEFAULT 'SIMULATOR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
