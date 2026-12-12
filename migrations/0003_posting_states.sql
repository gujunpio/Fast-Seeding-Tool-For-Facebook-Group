-- Persist per-user, per-campaign posting progress across reloads and devices
CREATE TABLE IF NOT EXISTS posting_states (
  user_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  current_group_id TEXT NOT NULL DEFAULT '',
  current_index INTEGER NOT NULL DEFAULT 0,
  limit_count INTEGER,
  step_statuses_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, campaign_id)
);

CREATE INDEX IF NOT EXISTS idx_posting_states_user_updated
  ON posting_states(user_id, updated_at DESC);
