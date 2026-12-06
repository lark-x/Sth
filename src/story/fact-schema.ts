import type { DatabaseSync } from 'node:sqlite';

export const storyFactsSchemaVersion = 1;
export const storyFactsDDL = `
CREATE TABLE IF NOT EXISTS story_facts (
  fact_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  branch_key TEXT NOT NULL,
  branch_id TEXT REFERENCES story_scenes(scene_id),
  key TEXT NOT NULL CHECK (length(key) BETWEEN 1 AND 64 AND key GLOB '[a-z]*' AND key NOT GLOB '*[^a-z0-9_.-]*'),
  CHECK (branch_key = COALESCE(branch_id, '')),
  UNIQUE (project_id, branch_key, key),
  FOREIGN KEY (project_id, branch_key) REFERENCES story_context_scopes(project_id, branch_key)
) STRICT;

CREATE TABLE IF NOT EXISTS story_fact_revisions (
  fact_id TEXT NOT NULL REFERENCES story_facts(fact_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  status TEXT NOT NULL CHECK (status IN ('active', 'deleted')),
  scope TEXT NOT NULL CHECK (scope IN ('world', 'character', 'entity', 'branch')),
  value_type TEXT NOT NULL CHECK (value_type IN ('boolean', 'integer', 'string')),
  value_json TEXT NOT NULL CHECK (json_valid(value_json) AND (
    (value_type = 'boolean' AND json_type(value_json) IN ('true', 'false')) OR
    (value_type = 'integer' AND json_type(value_json) = 'integer' AND json_extract(value_json, '$') BETWEEN -9007199254740991 AND 9007199254740991) OR
    (value_type = 'string' AND json_type(value_json) = 'text' AND length(json_extract(value_json, '$')) <= 4000))),
  character_id TEXT REFERENCES library_characters(character_id),
  entity_id TEXT REFERENCES entities(entity_id),
  scene_id TEXT,
  scene_revision INTEGER,
  note TEXT CHECK (length(note) <= 4000),
  basis_json TEXT CHECK (basis_json IS NULL OR (json_valid(basis_json) AND json_type(basis_json) = 'object')),
  created_at TEXT NOT NULL,
  CHECK ((scene_id IS NULL) = (scene_revision IS NULL)),
  CHECK (scope <> 'character' OR character_id IS NOT NULL),
  CHECK (scope <> 'entity' OR entity_id IS NOT NULL),
  PRIMARY KEY (fact_id, revision),
  FOREIGN KEY (scene_id, scene_revision) REFERENCES story_scene_revisions(scene_id, revision)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS story_facts_by_branch ON story_facts(branch_id);
CREATE INDEX IF NOT EXISTS story_facts_by_scene ON story_fact_revisions(scene_id, fact_id);

CREATE TRIGGER IF NOT EXISTS story_fact_revision_sequence BEFORE INSERT ON story_fact_revisions
WHEN NEW.revision <> COALESCE((SELECT MAX(revision) FROM story_fact_revisions WHERE fact_id = NEW.fact_id), 0) + 1
BEGIN SELECT RAISE(ABORT, 'Story fact revisions must be consecutive'); END;

CREATE TRIGGER IF NOT EXISTS story_fact_branch_required BEFORE INSERT ON story_fact_revisions
WHEN NEW.scope = 'branch' AND (SELECT branch_id FROM story_facts WHERE fact_id = NEW.fact_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'Branch facts require a branch'); END;

CREATE TRIGGER IF NOT EXISTS story_fact_basis_requires_confirmation BEFORE INSERT ON story_fact_revisions
WHEN json_type(NEW.basis_json, '$.decision') IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM story_decision_revisions r JOIN story_decisions d USING (decision_id)
    JOIN story_facts f ON f.fact_id = NEW.fact_id
  WHERE r.decision_id = json_extract(NEW.basis_json, '$.decision.decisionId')
    AND r.revision = json_extract(NEW.basis_json, '$.decision.revision') AND r.status = 'confirmed'
    AND d.project_id = f.project_id AND d.branch_key = f.branch_key
)
BEGIN SELECT RAISE(ABORT, 'Fact basis must pin a confirmed decision in the same scope'); END;
` + ['story_facts', 'story_fact_revisions'].flatMap(table => ['UPDATE', 'DELETE'].map(action => `
CREATE TRIGGER IF NOT EXISTS ${table}_no_${action.toLowerCase()} BEFORE ${action} ON ${table}
BEGIN SELECT RAISE(ABORT, 'Story fact history is append-only'); END;
`)).join('');

/** Additive, idempotent migration within workspace format 4. */
export function migrateStoryFacts(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Story fact migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'story_facts_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM story_facts_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== storyFactsSchemaVersion) throw new Error(`Unsupported story facts schema ${row.version}.`);
  if (row) return;
  db.exec(`CREATE TABLE IF NOT EXISTS story_facts_schema (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT;` + storyFactsDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during story facts migration.');
  db.prepare('INSERT INTO story_facts_schema (singleton, version) VALUES (1, ?)').run(storyFactsSchemaVersion);
}
