-- Operational Announcements & Gate Audit Extensions for Operations Control Center

CREATE TABLE IF NOT EXISTS operational_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  announcement_type VARCHAR(40) NOT NULL,
  schedule_id INT REFERENCES schedules(id) ON DELETE SET NULL,
  station_code VARCHAR(10) REFERENCES stations(code) ON DELETE SET NULL,
  target_audience VARCHAR(40) NOT NULL,
  priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH', 'CRITICAL')),
  delivered_count INT NOT NULL DEFAULT 0,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_announcements_created
  ON operational_announcements(created_at DESC);
