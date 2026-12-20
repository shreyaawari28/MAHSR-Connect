-- Phase 3: Journey Intelligence & Passenger Experience
-- Additive, non-destructive schema extensions for:
--   3A. Station Navigation Graph (station_navigation_nodes, station_navigation_edges)
--   3B. Journey Orchestration & Checkpoints (bookings.current_checkpoint, journey_recommendations)
--   3C. Intelligent Journey Recovery (journey_recovery_offers)
--   3D. Actionable Smart Notifications (notifications extensions)
--   3F. Secure Journey Sharing (journey_share_links)

-- =====================================================================
-- 1. Checkpoint 3A: Station Navigation Graph (Explicitly Illustrative Layouts)
-- =====================================================================
CREATE TABLE IF NOT EXISTS station_navigation_nodes (
  id SERIAL PRIMARY KEY,
  station_id INT NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  node_code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  node_type VARCHAR(32) NOT NULL CHECK (
    node_type IN (
      'ENTRANCE',
      'SECURITY',
      'TICKET_VERIFICATION',
      'BOARDING_GATE',
      'PLATFORM',
      'COACH_BOARDING',
      'ELEVATOR',
      'ESCALATOR',
      'STAIRS',
      'WAITING_AREA',
      'ACCESSIBLE_FACILITY'
    )
  ),
  level_label VARCHAR(40) NOT NULL,
  x_coord NUMERIC(6,2) NOT NULL,
  y_coord NUMERIC(6,2) NOT NULL,
  z_level INT NOT NULL DEFAULT 0,
  platform_number INT,
  gate_code VARCHAR(24),
  coach_code VARCHAR(10),
  is_step_free BOOLEAN NOT NULL DEFAULT TRUE,
  is_accessible_facility BOOLEAN NOT NULL DEFAULT FALSE,
  is_operational BOOLEAN NOT NULL DEFAULT TRUE,
  is_illustrative BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(station_id, node_code)
);

CREATE INDEX IF NOT EXISTS idx_nav_nodes_station ON station_navigation_nodes(station_id);
CREATE INDEX IF NOT EXISTS idx_nav_nodes_platform ON station_navigation_nodes(station_id, platform_number);

CREATE TABLE IF NOT EXISTS station_navigation_edges (
  id SERIAL PRIMARY KEY,
  station_id INT NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  edge_code VARCHAR(80) NOT NULL,
  from_node_id INT NOT NULL REFERENCES station_navigation_nodes(id) ON DELETE CASCADE,
  to_node_id INT NOT NULL REFERENCES station_navigation_nodes(id) ON DELETE CASCADE,
  distance_meters NUMERIC(6,1) NOT NULL CHECK (distance_meters >= 0),
  traversal_seconds INT NOT NULL CHECK (traversal_seconds >= 0),
  direction VARCHAR(20) NOT NULL DEFAULT 'BIDIRECTIONAL'
    CHECK (direction IN ('BIDIRECTIONAL', 'FORWARD_ONLY')),
  transition_type VARCHAR(30) NOT NULL DEFAULT 'WALKWAY'
    CHECK (
      transition_type IN (
        'WALKWAY',
        'ELEVATOR',
        'ESCALATOR',
        'STAIRS',
        'RAMP',
        'SECURITY_LANE',
        'GATE_CHANNEL',
        'PLATFORM_WALK'
      )
    ),
  is_step_free BOOLEAN NOT NULL DEFAULT TRUE,
  is_wheelchair_accessible BOOLEAN NOT NULL DEFAULT TRUE,
  is_tactile_guided BOOLEAN NOT NULL DEFAULT TRUE,
  is_operational BOOLEAN NOT NULL DEFAULT TRUE,
  is_temporarily_closed BOOLEAN NOT NULL DEFAULT FALSE,
  closure_reason TEXT,
  is_illustrative BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(station_id, edge_code)
);

CREATE INDEX IF NOT EXISTS idx_nav_edges_station ON station_navigation_edges(station_id);
CREATE INDEX IF NOT EXISTS idx_nav_edges_nodes ON station_navigation_edges(from_node_id, to_node_id);

-- =====================================================================
-- 2. Checkpoint 3B: Passenger Checkpoints & Journey Orchestration
-- =====================================================================
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS current_checkpoint VARCHAR(40) NOT NULL DEFAULT 'NONE'
    CHECK (
      current_checkpoint IN (
        'NONE',
        'AT_ENTRANCE',
        'PASSED_SECURITY',
        'TICKET_VERIFIED',
        'AT_WAITING_AREA',
        'AT_BOARDING_GATE',
        'ON_PLATFORM',
        'AT_COACH',
        'BOARDED'
      )
    );

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS checkpoint_updated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS journey_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  train_run_id INT REFERENCES train_runs(id) ON DELETE CASCADE,
  action_id VARCHAR(64) NOT NULL,
  rule_code VARCHAR(64) NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(20) NOT NULL CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'CRITICAL')),
  priority_score INT NOT NULL DEFAULT 0,
  readiness_category VARCHAR(24) NOT NULL
    CHECK (readiness_category IN ('ON_TRACK', 'ATTENTION_REQUIRED', 'AT_RISK', 'CRITICAL')),
  readiness_buffer_min NUMERIC(10,1),
  reason TEXT NOT NULL,
  recommended_destination JSONB NOT NULL DEFAULT '{}'::jsonb,
  relevant_deadline TIMESTAMPTZ,
  available_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  context_version BIGINT NOT NULL DEFAULT 1,
  validity_conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  context_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'ACKNOWLEDGED', 'SUPERSEDED', 'EXPIRED', 'INVALIDATED')),
  dedupe_key VARCHAR(180) NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ,
  UNIQUE(booking_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_recommendations_booking_status
  ON journey_recommendations(booking_id, status, priority_score DESC);
CREATE INDEX IF NOT EXISTS idx_recommendations_user_active
  ON journey_recommendations(user_id, generated_at DESC)
  WHERE status = 'ACTIVE';

-- Ensure existing development databases created before decimal precision refinement upgrade cleanly
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'journey_recommendations'
      AND column_name = 'readiness_buffer_min'
      AND (
        data_type <> 'numeric'
        OR COALESCE(numeric_precision, 0) <> 10
        OR COALESCE(numeric_scale, 0) <> 1
      )
  ) THEN
    ALTER TABLE journey_recommendations
      ALTER COLUMN readiness_buffer_min TYPE NUMERIC(10,1)
      USING readiness_buffer_min::NUMERIC(10,1);
  END IF;
END $$;

-- =====================================================================
-- 3. Checkpoint 3C: Intelligent Journey Recovery
-- =====================================================================
CREATE TABLE IF NOT EXISTS journey_recovery_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  disrupted_train_run_id INT NOT NULL REFERENCES train_runs(id) ON DELETE CASCADE,
  disruption_type VARCHAR(40) NOT NULL CHECK (
    disruption_type IN (
      'TRAIN_DELAY',
      'TRAIN_CANCELLED',
      'PLATFORM_CHANGE',
      'GATE_CLOSURE',
      'MISSED_BOARDING_WINDOW',
      'PATH_UNAVAILABLE',
      'INSUFFICIENT_TIME'
    )
  ),
  option_type VARCHAR(40) NOT NULL CHECK (
    option_type IN (
      'UPDATED_ROUTE',
      'ALTERNATIVE_BOARDING',
      'REVISED_ETA',
      'ALTERNATIVE_TRAIN',
      'ASSISTANCE_REQUEST',
      'REBOOKING_SUGGESTION'
    )
  ),
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  rank_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  candidate_train_run_id INT REFERENCES train_runs(id) ON DELETE CASCADE,
  candidate_schedule_id INT REFERENCES schedules(id) ON DELETE CASCADE,
  candidate_train_number VARCHAR(20),
  candidate_departure_ist VARCHAR(10),
  candidate_arrival_ist VARCHAR(10),
  recommended_class VARCHAR(20),
  available_seats_count INT,
  fare_delta_inr INT NOT NULL DEFAULT 0,
  requires_operator_assistance BOOLEAN NOT NULL DEFAULT FALSE,
  is_self_service_confirmable BOOLEAN NOT NULL DEFAULT FALSE,
  ranking_factors JSONB NOT NULL DEFAULT '{}'::jsonb,
  route_summary JSONB,
  status VARCHAR(24) NOT NULL DEFAULT 'OFFERED'
    CHECK (status IN ('OFFERED', 'ACCEPTED', 'ASSISTANCE_REQUESTED', 'DISMISSED', 'EXPIRED', 'SUPERSEDED')),
  dedupe_key VARCHAR(180) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  confirmed_booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(booking_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_recovery_offers_booking
  ON journey_recovery_offers(booking_id, status, rank_score DESC);

-- =====================================================================
-- 4. Checkpoint 3D: Actionable Smart Notifications
-- =====================================================================
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL'
    CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'CRITICAL'));

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS template_key VARCHAR(80);

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS train_run_id INT REFERENCES train_runs(id) ON DELETE CASCADE;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS action_type VARCHAR(40);

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS action_label_key VARCHAR(80);

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS action_params JSONB;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS is_stale BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS superseded_by_id UUID;

CREATE INDEX IF NOT EXISTS idx_notifications_user_active
  ON notifications(user_id, is_stale, created_at DESC);

-- =====================================================================
-- 5. Checkpoint 3F: Secure Journey Sharing
-- =====================================================================
CREATE TABLE IF NOT EXISTS journey_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) UNIQUE NOT NULL,
  label VARCHAR(80),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_accessed_at TIMESTAMPTZ,
  access_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_share_links_booking ON journey_share_links(booking_id, created_at DESC);
