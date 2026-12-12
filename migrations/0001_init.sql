-- Cloudflare D1 initial schema for Fast Seeding For Facebook (fast-seeding-fb)

CREATE TABLE IF NOT EXISTS system_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL DEFAULT 'gemini' CHECK (provider IN ('gemini', 'openrouter')),
  encrypted_key_gemini TEXT NOT NULL DEFAULT '',
  encrypted_key_openrouter TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  variant_count INTEGER NOT NULL DEFAULT 4 CHECK (variant_count BETWEEN 1 AND 5),
  daily_limit INTEGER,
  admin_password_hash TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  encrypted_password TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  encrypted_api_key TEXT NOT NULL DEFAULT '',
  prompt_content TEXT NOT NULL DEFAULT '',
  word_library_seeded INTEGER NOT NULL DEFAULT 0 CHECK (word_library_seeded IN (0, 1)),
  word_library_v2_seeded INTEGER NOT NULL DEFAULT 0 CHECK (word_library_v2_seeded IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS word_replacements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  original_word TEXT NOT NULL,
  replacement_word TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_word_replacements_user
  ON word_replacements(user_id);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  title TEXT NOT NULL,
  hook TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaigns_workspace
  ON campaigns(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  part TEXT NOT NULL CHECK (part IN ('hook', 'body', 'cta')),
  text TEXT NOT NULL,
  is_original INTEGER NOT NULL DEFAULT 0 CHECK (is_original IN (0, 1)),
  approved INTEGER NOT NULL DEFAULT 1 CHECK (approved IN (0, 1)),
  warnings TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_variants_campaign
  ON variants(campaign_id, part);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  url TEXT NOT NULL,
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(workspace_id, url)
);

CREATE INDEX IF NOT EXISTS idx_groups_workspace
  ON groups(workspace_id, created_at ASC);

CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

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
