import { Type, type Static } from '@sinclair/typebox';
import { recordId as id, recordRevision as revision, strict } from '../library/record-studio-contracts.ts';

// An annotation belongs to exactly one diary. Only changed entries are written for a revision.
export const annotationDDL = `
CREATE TABLE IF NOT EXISTS library_annotation_versions (
  note_id TEXT NOT NULL,
  annotation_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  position INTEGER NOT NULL,
  deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
  data_json TEXT NOT NULL,
  search_text TEXT NOT NULL,
  PRIMARY KEY (note_id, annotation_id, revision),
  FOREIGN KEY (note_id, revision) REFERENCES library_diary_revisions(note_id, revision)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS annotation_queries (
  job_id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  note_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  selection_json TEXT,
  amount INTEGER NOT NULL,
  model_id TEXT NOT NULL,
  model_version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','failed','succeeded')),
  created_at INTEGER NOT NULL,
  lease_until INTEGER,
  lease_token TEXT,
  result_json TEXT,
  message TEXT,
  FOREIGN KEY (note_id, revision) REFERENCES library_diary_revisions(note_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS annotation_prompt_snapshots (
  job_id TEXT PRIMARY KEY REFERENCES annotation_queries(job_id) ON DELETE CASCADE,
  prompts_json TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS annotation_queries_queue ON annotation_queries(status, created_at);
CREATE INDEX IF NOT EXISTS annotation_queries_note ON annotation_queries(namespace, note_id, created_at DESC);
CREATE TABLE IF NOT EXISTS text_model_settings (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision INTEGER NOT NULL,
  default_id TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS text_model_connections (
  model_id TEXT PRIMARY KEY,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  version INTEGER NOT NULL,
  secret TEXT,
  UNIQUE(base_url, model)
) STRICT;
`;

const text = (maxLength: number) => Type.String({ minLength: 1, maxLength, pattern: '\\S' });
export const rangeSchema = Type.Object({
  start: Type.Integer({ minimum: 0, maximum: 200_000 }),
  end: Type.Integer({ minimum: 1, maximum: 200_000 }),
}, strict);
const anchor = Type.Union([rangeSchema, Type.Null()]);
export const countSchema = Type.Integer({ minimum: 1, maximum: 10, default: 2 });
const contentFields = {
  title: text(160), quote: Type.Union([text(2000), Type.Null()]), note: text(4000),
  source: text(500), url: Type.String({ maxLength: 2048 }),
};
export const contentSchema = Type.Object(contentFields, strict);
export const candidateSchema = Type.Object({
  ...contentFields, range: anchor, capturedAt: Type.String(),
}, strict);
export const annotationSchema = Type.Object({
  ...candidateSchema.properties, annotationId: id, original: contentSchema, deleted: Type.Boolean(),
}, strict);
export const annotationsPage = Type.Object({
  noteId: id, revision, items: Type.Array(annotationSchema, { maxItems: 50 }),
  nextOffset: Type.Optional(Type.Integer({ minimum: 1 })),
}, strict);

export const jobSchema = Type.Object({
  jobId: id, noteId: id, revision, count: countSchema,
  selection: anchor,
  status: Type.Union([Type.Literal('queued'), Type.Literal('running'), Type.Literal('failed'), Type.Literal('succeeded')]),
  items: Type.Array(candidateSchema, { maxItems: 10 }), message: Type.Optional(Type.String()),
}, strict);

export const changeSchema = Type.Object({
  noteId: id, expectedRevision: revision,
  change: Type.Union([
    Type.Object({ action: Type.Literal('add'), jobId: id, indexes: Type.Array(Type.Integer({ minimum: 0, maximum: 9 }),
      { uniqueItems: true, minItems: 1, maxItems: 10 }) }, strict),
    Type.Object({ action: Type.Literal('edit'), annotationId: id, content: contentSchema }, strict),
    Type.Object({ action: Type.Literal('move'), annotationId: id, range: anchor }, strict),
    Type.Object({ action: Type.Union([Type.Literal('delete'), Type.Literal('restore'), Type.Literal('reset')]), annotationId: id }, strict),
  ]),
}, strict);

export type Annotation = Static<typeof annotationSchema>;
export type Candidate = Static<typeof candidateSchema>;
export type AnnotationContent = Static<typeof contentSchema>;
export type QueryJob = Static<typeof jobSchema>;
