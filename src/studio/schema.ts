import type { DatabaseSync } from 'node:sqlite';

// Studio has its own additive version, inside workspace format 4.
export const studioSchemaVersion = 1;
export const studioDDL = `
CREATE TABLE IF NOT EXISTS studio_schema (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  version INTEGER NOT NULL CHECK (version >= 1)
) STRICT;
CREATE TABLE IF NOT EXISTS studio_threads (
  thread_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES library_projects(project_id),
  title TEXT NOT NULL,
  model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS studio_messages (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES studio_threads(thread_id),
  position INTEGER NOT NULL CHECK (position >= 1),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  attachments_json TEXT NOT NULL CHECK (json_valid(attachments_json)),
  tool_events_json TEXT NOT NULL CHECK (json_valid(tool_events_json)),
  model TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (thread_id, position)
) STRICT;
CREATE INDEX IF NOT EXISTS studio_threads_by_project ON studio_threads(project_id, updated_at DESC, thread_id);
CREATE INDEX IF NOT EXISTS studio_messages_by_thread ON studio_messages(thread_id, position);
`;

/** Must run inside openDatabase's BEGIN IMMEDIATE, including for existing v4 backups. */
export function migrateStudio(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Studio migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'studio_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM studio_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== studioSchemaVersion) throw new Error(`Unsupported Studio schema ${row.version}.`);
  if (row) return;
  db.exec(studioDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during Studio migration.');
  db.prepare('INSERT INTO studio_schema (singleton, version) VALUES (1, ?)').run(studioSchemaVersion);
}
