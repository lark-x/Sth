import type { DatabaseSync } from 'node:sqlite';

export const characterEntryMetaSchemaVersion = 1;
export const characterEntryMetaDDL = `
CREATE TABLE IF NOT EXISTS library_character_entry_meta (
  character_id TEXT NOT NULL,
  character_revision INTEGER NOT NULL,
  entry_id TEXT NOT NULL,
  role TEXT CHECK (role IN ('note', 'appearance_spec', 'visual_ref', 'voice_ref', 'dialogue_hook', 'behavior_routine', 'canon_rule', 'wip')),
  export_policy TEXT CHECK (export_policy IN ('include', 'exclude')),
  PRIMARY KEY (character_id, character_revision, entry_id),
  FOREIGN KEY (character_id, character_revision, entry_id)
    REFERENCES library_character_entries(character_id, character_revision, entry_id)
) STRICT, WITHOUT ROWID;
`;

export function migrateCharacterEntryMeta(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Character entry metadata migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'library_character_entry_meta_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM library_character_entry_meta_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== characterEntryMetaSchemaVersion) throw new Error(`Unsupported character entry metadata schema ${row.version}.`);
  if (row) return;
  db.exec(`CREATE TABLE IF NOT EXISTS library_character_entry_meta_schema (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT;` + characterEntryMetaDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during character entry metadata migration.');
  db.prepare('INSERT INTO library_character_entry_meta_schema (singleton, version) VALUES (1, ?)').run(characterEntryMetaSchemaVersion);
}
