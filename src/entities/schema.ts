import type { DatabaseSync } from 'node:sqlite';

export const entitiesSchemaVersion = 1;
// The startup migration stamps its singleton only after checking foreign keys.
export const entitiesDDL = `
CREATE TABLE IF NOT EXISTS entities (
  entity_id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES library_projects(project_id),
  kind TEXT NOT NULL CHECK (kind IN ('world', 'location', 'item', 'faction', 'concept', 'creature')),
  slug TEXT,
  parent_entity_id TEXT REFERENCES entities(entity_id),
  CHECK (entity_id <> parent_entity_id)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS entities_project_slug ON entities(project_id, slug) WHERE project_id IS NOT NULL AND slug IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entities_personal_slug ON entities(slug) WHERE project_id IS NULL AND slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS entities_by_parent ON entities(parent_entity_id);
CREATE TABLE IF NOT EXISTS entity_revisions (
  entity_id TEXT NOT NULL REFERENCES entities(entity_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  summary TEXT NOT NULL,
  attributes_json TEXT CHECK (attributes_json IS NULL OR (json_valid(attributes_json) AND json_type(attributes_json) = 'object')),
  kind TEXT NOT NULL CHECK (kind IN ('world', 'location', 'item', 'faction', 'concept', 'creature')),
  slug TEXT,
  parent_entity_id TEXT REFERENCES entities(entity_id),
  CHECK (entity_id <> parent_entity_id),
  PRIMARY KEY (entity_id, revision)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entity_revisions_by_name ON entity_revisions(name_key, entity_id);
CREATE TABLE IF NOT EXISTS entity_entries (
  entity_id TEXT NOT NULL,
  entity_revision INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  entry_id TEXT NOT NULL,
  label TEXT NOT NULL,
  role TEXT CHECK (role IN ('note', 'appearance_spec', 'visual_ref', 'voice_ref', 'dialogue_hook', 'behavior_routine', 'canon_rule', 'wip')),
  export_policy TEXT CHECK (export_policy IN ('include', 'exclude')),
  PRIMARY KEY (entity_id, entity_revision, position),
  UNIQUE (entity_id, entity_revision, entry_id),
  FOREIGN KEY (entity_id, entity_revision) REFERENCES entity_revisions(entity_id, revision)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS entity_entry_blocks (
  entity_id TEXT NOT NULL,
  entity_revision INTEGER NOT NULL,
  entry_position INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  block_json TEXT NOT NULL CHECK (json_valid(block_json) AND json_type(block_json) = 'object'),
  resource_kind TEXT GENERATED ALWAYS AS (json_extract(block_json, '$.kind')) VIRTUAL,
  resource_id TEXT GENERATED ALWAYS AS (json_extract(block_json, '$.id')) VIRTUAL,
  resource_revision INTEGER GENERATED ALWAYS AS (json_extract(block_json, '$.revision')) VIRTUAL,
  PRIMARY KEY (entity_id, entity_revision, entry_position, position),
  FOREIGN KEY (entity_id, entity_revision, entry_position) REFERENCES entity_entries(entity_id, entity_revision, position)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entity_blocks_by_resource
  ON entity_entry_blocks(resource_kind, resource_id, resource_revision) WHERE resource_kind IS NOT NULL;
CREATE TABLE IF NOT EXISTS entity_relations (
  relation_id TEXT PRIMARY KEY,
  from_entity_id TEXT NOT NULL REFERENCES entities(entity_id),
  to_entity_id TEXT NOT NULL REFERENCES entities(entity_id),
  relation TEXT NOT NULL CHECK (relation IN ('located_in', 'adjacent_to', 'belongs_to', 'uses', 'produces', 'opposes', 'related_to')),
  note TEXT,
  created_at TEXT NOT NULL,
  CHECK (from_entity_id <> to_entity_id),
  UNIQUE (from_entity_id, to_entity_id, relation)
) STRICT;
CREATE INDEX IF NOT EXISTS entity_relations_by_target ON entity_relations(to_entity_id, from_entity_id);
`;

export function migrateEntities(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Entity migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'entities_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM entities_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== entitiesSchemaVersion) throw new Error(`Unsupported entities schema ${row.version}.`);
  if (row) return;
  db.exec(`CREATE TABLE IF NOT EXISTS entities_schema (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT;` + entitiesDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during entity migration.');
  db.prepare('INSERT INTO entities_schema (singleton, version) VALUES (1, ?)').run(entitiesSchemaVersion);
}
