import type { DatabaseSync } from 'node:sqlite';
import { Type, type Static } from '@sinclair/typebox';

export const strict = { additionalProperties: false };
export const resourceKinds = ['project', 'character', 'entity', 'chapter', 'scene', 'draft', 'decision', 'question', 'fact', 'asset', 'source', 'diary'] as const;
export const resourceKindSchema = Type.Union(resourceKinds.map(value => Type.Literal(value)));
export const actorKindSchema = Type.Union([Type.Literal('human'), Type.Literal('harness'), Type.Literal('legacy')]);
export const reviewStatusSchema = Type.Union((['unseen_ai', 'human_draft', 'discuss', 'reviewed'] as const).map(value => Type.Literal(value)));
export const actionSchema = Type.Union((['created', 'updated', 'adopted', 'confirmed', 'imported', 'reviewed'] as const).map(value => Type.Literal(value)));
export type ResourceKind = typeof resourceKinds[number];
export type ActorKind = Static<typeof actorKindSchema>;
export type ReviewStatus = 'unseen_ai' | 'human_draft' | 'discuss' | 'reviewed';
export type ProvenanceAction = 'created' | 'updated' | 'adopted' | 'confirmed' | 'imported' | 'reviewed';
export type ActorFilter = 'human' | 'harness' | 'co_authored';
const optionalText = Type.Optional(Type.String());
const optionalRevision = Type.Optional(Type.Integer({ minimum: 0 }));
export const provenanceStateSchema = Type.Object({
  resourceKind: resourceKindSchema, resourceId: Type.String(), projectId: optionalText, title: Type.String(),
  createdByKind: actorKindSchema, createdByLabel: Type.String(), createdAt: Type.String(),
  lastEditedByKind: actorKindSchema, lastEditedByLabel: Type.String(), lastEditedAt: Type.String(), lastRevision: optionalRevision,
  hasHumanEdit: Type.Boolean(), hasHarnessEdit: Type.Boolean(), coAuthored: Type.Boolean(), reviewStatus: reviewStatusSchema,
  reviewNote: optionalText, reviewUpdatedAt: optionalText, reviewUpdatedByLabel: optionalText,
}, strict);
export type ProvenanceState = Omit<Static<typeof provenanceStateSchema>, 'reviewStatus'> & { reviewStatus: ReviewStatus };
export const provenanceEventSchema = Type.Object({
  eventId: Type.String(), resourceKind: resourceKindSchema, resourceId: Type.String(), projectId: optionalText,
  revision: optionalRevision, operationId: Type.String(), action: actionSchema,
  actorKind: Type.Union([Type.Literal('human'), Type.Literal('harness')]), actorLabel: Type.String(),
  namespace: Type.String(), summary: Type.String(), createdAt: Type.String(),
}, strict);
export type ProvenanceEvent = Omit<Static<typeof provenanceEventSchema>, 'action'> & { action: ProvenanceAction };

export const provenanceSchemaVersion = 1;
export const provenanceDDL = `
CREATE TABLE IF NOT EXISTS resource_provenance_events (
  event_id TEXT PRIMARY KEY, resource_kind TEXT NOT NULL, resource_id TEXT NOT NULL, project_id TEXT, revision INTEGER,
  operation_id TEXT NOT NULL, action TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'harness')), actor_label TEXT NOT NULL,
  namespace TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS resource_review_states (
  resource_kind TEXT NOT NULL, resource_id TEXT NOT NULL, project_id TEXT, title TEXT NOT NULL,
  created_by_kind TEXT NOT NULL CHECK (created_by_kind IN ('human', 'harness', 'legacy')),
  created_by_label TEXT NOT NULL, created_at TEXT NOT NULL,
  last_edited_by_kind TEXT NOT NULL CHECK (last_edited_by_kind IN ('human', 'harness', 'legacy')),
  last_edited_by_label TEXT NOT NULL, last_edited_at TEXT NOT NULL, last_revision INTEGER,
  has_human_edit INTEGER NOT NULL CHECK (has_human_edit IN (0, 1)),
  has_harness_edit INTEGER NOT NULL CHECK (has_harness_edit IN (0, 1)),
  review_status TEXT NOT NULL CHECK (review_status IN ('unseen_ai', 'human_draft', 'discuss', 'reviewed')),
  review_note TEXT, review_updated_at TEXT, review_updated_by_label TEXT,
  PRIMARY KEY (resource_kind, resource_id)
) STRICT;
CREATE INDEX IF NOT EXISTS provenance_events_by_resource ON resource_provenance_events(resource_kind, resource_id, created_at DESC, event_id);
CREATE INDEX IF NOT EXISTS provenance_events_by_project ON resource_provenance_events(project_id, created_at DESC, event_id);
CREATE INDEX IF NOT EXISTS provenance_states_by_project ON resource_review_states(project_id, last_edited_at DESC, resource_kind, resource_id);
CREATE INDEX IF NOT EXISTS provenance_states_by_status ON resource_review_states(review_status, last_edited_at DESC);
`;

/** Additive format-4 migration. Existing Studio tables and all domain history stay intact. */
export function migrateProvenance(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Provenance migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'provenance_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM provenance_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== provenanceSchemaVersion) throw new Error(`Unsupported provenance schema ${row.version}.`);
  if (row) return;
  // As with entity/fact migrations, the version marker belongs to startup, not the base domain DDL.
  db.exec(`CREATE TABLE IF NOT EXISTS provenance_schema (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT;` + provenanceDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during provenance migration.');
  db.prepare('INSERT INTO provenance_schema (singleton, version) VALUES (1, ?)').run(provenanceSchemaVersion);
}
