/**
 * SQLite connection + migrations for the content schedule.
 *
 * Single-file DB at `data/schedule.db`. The schema covers two tables:
 *
 *   topics           — topic pool (pending ideas sourced from CLI, AI, or retro)
 *   schedule_entries — concrete time-slotted rows (one row = one scheduled post)
 *
 * Migrations run at import-time via `getDb()`. We keep them idempotent so the
 * module can be loaded multiple times in tests without side effects.
 */
import Database, {type Database as Db} from "better-sqlite3";
import {mkdirSync, existsSync} from "node:fs";
import path from "node:path";

const DEFAULT_DB_PATH = "data/schedule.db";

let instance: Db | null = null;
let instanceDbPath: string | null = null;

export const getDbPath = (): string =>
  process.env.SCHEDULE_DB_PATH ?? DEFAULT_DB_PATH;

export const getDb = (dbPath?: string): Db => {
  const resolvedPath = dbPath ?? getDbPath();

  // If the path changed, close the old instance and rebuild.
  if (instance && instanceDbPath !== resolvedPath) {
    instance.close();
    instance = null;
    instanceDbPath = null;
  }

  if (instance) return instance;

  const dir = path.dirname(resolvedPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, {recursive: true});
  }

  instance = new Database(resolvedPath);
  instance.pragma("journal_mode = WAL");
  instance.pragma("foreign_keys = ON");
  instance.pragma("synchronous = NORMAL");
  instanceDbPath = resolvedPath;

  runMigrations(instance);
  return instance;
};

export const closeDb = (): void => {
  if (instance) {
    instance.close();
    instance = null;
    instanceDbPath = null;
  }
};

const MIGRATIONS: Array<{version: number; sql: string}> = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        idea TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('manual', 'ai-suggested', 'redo-from-data')),
        tier TEXT CHECK (tier IN ('S', 'A', 'B', 'C')),
        priority INTEGER NOT NULL DEFAULT 0,
        metadata TEXT,
        consumed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS schedule_entries (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        idea TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        timeslot TEXT CHECK (timeslot IN ('morning', 'noon', 'evening', 'custom')),
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'generating', 'ready', 'publishing',
          'published', 'failed'
        )),
        run_id TEXT,
        bundle_dir TEXT,
        feed_id TEXT,
        wechat_title TEXT,
        published_at TEXT,
        failure_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sched_status ON schedule_entries(status);
      CREATE INDEX IF NOT EXISTS idx_sched_scheduled ON schedule_entries(scheduled_at);
      CREATE INDEX IF NOT EXISTS idx_topics_consumed ON topics(consumed_at);

      CREATE TABLE IF NOT EXISTS schedule_state_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_id TEXT NOT NULL REFERENCES schedule_entries(id),
        from_status TEXT,
        to_status TEXT NOT NULL,
        reason TEXT,
        at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_state_log_entry ON schedule_state_log(entry_id);
    `,
  },
  {
    // A2 + D-ind fix: add 'scheduled' to the status CHECK (previously missing
    // even though types.ts + state-machine already accepted it) and add two
    // retry columns. SQLite cannot ALTER a CHECK in place, so we do the
    // standard table-rebuild dance.
    version: 2,
    sql: `
      CREATE TABLE schedule_entries_v2 (
        id TEXT PRIMARY KEY,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        idea TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        timeslot TEXT CHECK (timeslot IN ('morning', 'noon', 'evening', 'custom')),
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'generating', 'ready', 'scheduled', 'publishing',
          'published', 'failed'
        )),
        run_id TEXT,
        bundle_dir TEXT,
        feed_id TEXT,
        wechat_title TEXT,
        published_at TEXT,
        failure_reason TEXT,
        retry_count INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT INTO schedule_entries_v2 (
        id, topic_id, idea, scheduled_at, timeslot, status,
        run_id, bundle_dir, feed_id, wechat_title, published_at, failure_reason,
        retry_count, next_retry_at, created_at, updated_at
      )
      SELECT
        id, topic_id, idea, scheduled_at, timeslot, status,
        run_id, bundle_dir, feed_id, wechat_title, published_at, failure_reason,
        0, NULL, created_at, updated_at
      FROM schedule_entries;

      DROP TABLE schedule_entries;
      ALTER TABLE schedule_entries_v2 RENAME TO schedule_entries;

      CREATE INDEX idx_sched_status ON schedule_entries(status);
      CREATE INDEX idx_sched_scheduled ON schedule_entries(scheduled_at);
      CREATE INDEX idx_sched_next_retry ON schedule_entries(next_retry_at) WHERE next_retry_at IS NOT NULL;
    `,
  },
];

const runMigrations = (db: Db): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare("SELECT version FROM schema_migrations").all().map((r: unknown) => (r as {version: number}).version)
  );

  // SQLite forbids PRAGMA foreign_keys inside a transaction. Table-rebuild
  // migrations (e.g. v2) need FKs disabled so DROP TABLE doesn't fail on
  // references from state_log. Disable for the whole batch, re-enable at end.
  db.pragma("foreign_keys = OFF");
  try {
    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue;
      db.transaction(() => {
        db.exec(m.sql);
        db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
          m.version,
          new Date().toISOString()
        );
      })();
    }
  } finally {
    db.pragma("foreign_keys = ON");
  }
};
