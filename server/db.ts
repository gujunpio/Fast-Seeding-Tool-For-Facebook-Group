import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_PROMPT_CONTENT } from "../src/core/ai/promptBuilder";
import { DEFAULT_WORD_REPLACEMENTS } from "../src/core/ai/wordReplacements";
import { hashPassword } from "./cryptoVault";

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name?: string;
  }>;
  return rows.some((r) => r.name === column);
}

/**
 * Seeds the 5 default platform-safe word replacements for a specific user account.
 */
export function seedDefaultWordReplacementsForUser(
  db: DatabaseSync,
  userId: string,
): void {
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  );
  for (const rule of DEFAULT_WORD_REPLACEMENTS) {
    insert.run(
      randomUUID(),
      userId,
      rule.originalWord,
      rule.replacementWord,
      now,
    );
  }
  db.prepare(
    "UPDATE users SET word_library_seeded = 1, word_library_v2_seeded = 1 WHERE id = ?",
  ).run(userId);
}

export function openAppDatabase(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, "webapp.db");
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS system_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      provider TEXT NOT NULL DEFAULT 'gemini' CHECK (provider IN ('gemini', 'openrouter')),
      encrypted_key_gemini TEXT NOT NULL DEFAULT '',
      encrypted_key_openrouter TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      variant_count INTEGER NOT NULL DEFAULT 4 CHECK (variant_count BETWEEN 1 AND 5),
      daily_limit INTEGER,
      prompt_content TEXT NOT NULL,
      admin_password_hash TEXT NOT NULL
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
      user_id TEXT NOT NULL DEFAULT '',
      original_word TEXT NOT NULL,
      replacement_word TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      updated_at TEXT NOT NULL
    );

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

    CREATE TABLE IF NOT EXISTS media_files (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases created prior to per-user prompts & word library
  if (!hasColumn(db, "users", "encrypted_password")) {
    db.exec(
      "ALTER TABLE users ADD COLUMN encrypted_password TEXT NOT NULL DEFAULT ''",
    );
  }
  if (!hasColumn(db, "users", "prompt_content")) {
    db.exec("ALTER TABLE users ADD COLUMN prompt_content TEXT NOT NULL DEFAULT ''");
  }
  if (!hasColumn(db, "users", "word_library_seeded")) {
    db.exec(
      "ALTER TABLE users ADD COLUMN word_library_seeded INTEGER NOT NULL DEFAULT 0",
    );
  }
  if (!hasColumn(db, "users", "word_library_v2_seeded")) {
    db.exec(
      "ALTER TABLE users ADD COLUMN word_library_v2_seeded INTEGER NOT NULL DEFAULT 0",
    );
  }
  if (!hasColumn(db, "word_replacements", "user_id")) {
    db.exec(
      "ALTER TABLE word_replacements ADD COLUMN user_id TEXT NOT NULL DEFAULT ''",
    );
  }
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_word_replacements_user ON word_replacements(user_id)",
  );

  const initialPassword = process.env.ADMIN_PASSWORD?.trim() || "admin123";
  const initialHash = hashPassword(initialPassword);

  const existingCfg = db
    .prepare("SELECT id, admin_password_hash FROM system_config WHERE id = 1")
    .get() as { id: number; admin_password_hash: string } | undefined;

  if (!existingCfg) {
    db.prepare(
      `INSERT INTO system_config (
         id, provider, encrypted_key_gemini, encrypted_key_openrouter,
         model, variant_count, daily_limit, prompt_content, admin_password_hash
       )
       VALUES (1, 'gemini', '', '', '', 4, NULL, ?, ?)`,
    ).run(DEFAULT_PROMPT_CONTENT, initialHash);
  }

  // Ensure default Admin user account exists in `users`
  const adminUser = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: string } | undefined;
  let adminId = adminUser?.id;
  if (!adminId) {
    adminId = randomUUID();
    const pwHash = existingCfg?.admin_password_hash || initialHash;
    db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, role, encrypted_api_key, prompt_content, word_library_seeded, active, created_at)
       VALUES (?, 'admin', 'Quản trị viên (Admin)', ?, 'admin', '', ?, 0, 1, ?)`,
    ).run(adminId, pwHash, DEFAULT_PROMPT_CONTENT, new Date().toISOString());
  }

  // Migrate any legacy global word_replacements (user_id = '') to Admin account
  db.prepare(
    "UPDATE word_replacements SET user_id = ? WHERE user_id = ''",
  ).run(adminId);

  // Ensure every user has the default prompt initialized (and upgrade the previous overlapping 3-part default)
  db.prepare(
    `UPDATE users
     SET prompt_content = ?
     WHERE trim(prompt_content) = ''
        OR prompt_content LIKE '%Quy tắc định dạng bắt buộc theo từng phần:%'`,
  ).run(DEFAULT_PROMPT_CONTENT);

  // Seed the 5 default words once for every user whose library has not been seeded yet
  const unseededUsers = db
    .prepare("SELECT id FROM users WHERE word_library_seeded = 0")
    .all() as Array<{ id: string }>;

  for (const row of unseededUsers) {
    const existingWords = db
      .prepare(
        "SELECT lower(original_word) AS w FROM word_replacements WHERE user_id = ?",
      )
      .all(row.id) as Array<{ w: string }>;
    const existingSet = new Set(existingWords.map((r) => r.w));
    const now = new Date().toISOString();
    const insert = db.prepare(
      `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    );
    for (const rule of DEFAULT_WORD_REPLACEMENTS) {
      if (!existingSet.has(rule.originalWord.toLowerCase())) {
        insert.run(
          randomUUID(),
          row.id,
          rule.originalWord,
          rule.replacementWord,
          now,
        );
      }
    }
    db.prepare(
      "UPDATE users SET word_library_seeded = 1, word_library_v2_seeded = 1 WHERE id = ?",
    ).run(row.id);
  }

  // One-time v2 default additions ("Nóng", "Nhất") for already-seeded accounts
  const unseededV2Users = db
    .prepare("SELECT id FROM users WHERE word_library_v2_seeded = 0")
    .all() as Array<{ id: string }>;

  const v2Defaults = DEFAULT_WORD_REPLACEMENTS.filter(
    (r) => r.originalWord === "Nóng" || r.originalWord === "Nhất",
  );

  for (const row of unseededV2Users) {
    const existingWords = db
      .prepare(
        "SELECT lower(original_word) AS w FROM word_replacements WHERE user_id = ?",
      )
      .all(row.id) as Array<{ w: string }>;
    const existingSet = new Set(existingWords.map((r) => r.w));
    const now = new Date().toISOString();
    const insert = db.prepare(
      `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    );
    for (const rule of v2Defaults) {
      if (!existingSet.has(rule.originalWord.toLowerCase())) {
        insert.run(
          randomUUID(),
          row.id,
          rule.originalWord,
          rule.replacementWord,
          now,
        );
      }
    }
    db.prepare("UPDATE users SET word_library_v2_seeded = 1 WHERE id = ?").run(
      row.id,
    );
  }

  return db;
}
