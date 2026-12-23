import type { DatabaseSync } from 'node:sqlite';
import { Type, type Static } from '@sinclair/typebox';
import { OperationError } from '../core/index.ts';
import { diaryTitleSql } from '../library/storage.ts';

export const strict = { additionalProperties: false };
export const id = Type.String({ minLength: 1, maxLength: 128 });
export const revision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
export const title = Type.String({ minLength: 1, maxLength: 300, pattern: '\\S' });
export const text = Type.String({ maxLength: 100_000 });
export const optionalText = Type.Optional(text);
export const aliases = Type.Array(Type.String({ minLength: 1, maxLength: 120, pattern: '\\S' }), { maxItems: 30 });
export const pagination = {
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 20 })),
  offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0 })),
};

const sourceStatus = Type.Union([Type.Literal('checked'), Type.Literal('pending')]);
const sourceInput = Type.Object({
  title,
  pending: Type.Optional(Type.Boolean({ description: 'Keep a retelling or unconfirmed attribution out of discovery even if an excerpt and location are present.' })),
  provider: Type.Optional(Type.String({ maxLength: 300 })),
  location: Type.Optional(Type.String({ maxLength: 5000 })),
  href: Type.Optional(Type.String({ maxLength: 4000 })),
  version: Type.Optional(Type.String({ maxLength: 300 })),
  readAt: Type.Optional(Type.String({ maxLength: 100 })),
  excerpt: optionalText,
}, strict);
export const sourceInputs = Type.Array(sourceInput, { maxItems: 50 });
export type SourceInput = Static<typeof sourceInput>;

const source = Type.Object({
  sourceId: id,
  status: sourceStatus,
  title,
  provider: Type.Optional(Type.String({ maxLength: 300 })),
  location: Type.Optional(Type.String({ maxLength: 5000 })),
  href: Type.Optional(Type.String({ maxLength: 4000 })),
  version: Type.Optional(Type.String({ maxLength: 300 })),
  readAt: Type.Optional(Type.String({ maxLength: 100 })),
  excerpt: optionalText,
  archivedSourceId: Type.Optional(id),
  archivedRevision: Type.Optional(revision),
}, strict);

export const telling = Type.Object({
  storyId: id,
  tellingId: id,
  title,
  revision,
  body: text,
  sources: Type.Array(source),
}, strict);

export const noteLink = Type.Object({
  noteId: id,
  title,
  preview: Type.String({ maxLength: 120 }),
  revision,
  href: Type.String(),
  targetKind: Type.Union([Type.Literal('story'), Type.Literal('question')]),
  targetId: id,
  targetTitle: title,
  storyRevision: Type.Optional(revision),
  tellingId: Type.Optional(id),
  tellingTitle: Type.Optional(title),
  tellingRevision: Type.Optional(revision),
  sourceId: Type.Optional(id),
  sourceVersion: Type.Optional(Type.String({ maxLength: 300 })),
  excerpt: optionalText,
}, strict);

export const storyListItem = Type.Object({
  storyId: id,
  revision,
  title,
  summary: text,
  aliases,
  origin: optionalText,
  excerpt: optionalText,
  sourceHref: Type.Optional(Type.String({ maxLength: 2000 })),
  href: Type.String(),
  noteCount: Type.Integer({ minimum: 0 }),
  questionCount: Type.Integer({ minimum: 0 }),
  tellingCount: Type.Integer({ minimum: 0 }),
}, strict);

export const story = Type.Object({
  ...storyListItem.properties,
  body: text,
  tellings: Type.Array(telling),
  notes: Type.Array(noteLink),
  relatedQuestions: Type.Array(Type.Object({
    questionId: id,
    revision,
    title,
    href: Type.String(),
  }, strict)),
}, strict);

const questionStory = Type.Object({
  storyId: id,
  revision,
  title,
  summary: text,
  href: Type.String(),
}, strict);

export const question = Type.Object({
  questionId: id,
  revision,
  title,
  href: Type.String(),
  stories: Type.Array(questionStory),
  notes: Type.Array(noteLink),
}, strict);

const storyHref = (storyId: string) => `/research/stories/${encodeURIComponent(storyId)}`;
export const questionHref = (questionId: string) => `/research/questions/${encodeURIComponent(questionId)}`;
const noteHref = (noteId: string) => `/diaries/${encodeURIComponent(noteId)}`;

export type StoryRow = {
  story_id: string;
  revision: number;
  title: string;
  summary: string;
  body: string;
  aliases: string;
  origin: string | null;
  excerpt: string | null;
  source_href: string | null;
  note_count: number;
  question_count: number;
  telling_count: number;
};

type TellingRow = {
  telling_id: string;
  story_id: string;
  title: string;
  current_revision: number;
};

type SourceRow = {
  source_id: string;
  story_id: string;
  telling_id: string;
  status: 'checked' | 'pending';
  title: string;
  provider: string | null;
  location: string | null;
  href: string | null;
  version: string | null;
  read_at: string | null;
  excerpt: string | null;
  archived_source_id: string | null;
  archived_revision: number | null;
};

type NoteLinkRow = {
  note_id: string;
  title: string;
  preview: string;
  note_revision: number;
  target_kind: 'story' | 'question';
  target_id: string;
  target_title: string;
  story_revision: number | null;
  telling_id: string | null;
  telling_title: string | null;
  telling_revision: number | null;
  source_id: string | null;
  source_version: string | null;
  excerpt: string | null;
};

const storyCountColumns = `
    (SELECT COUNT(*) FROM research_note_links n WHERE n.target_kind = 'story' AND n.target_id = s.story_id) AS note_count,
    (SELECT COUNT(*) FROM research_question_stories qs WHERE qs.story_id = s.story_id) AS question_count,
    (SELECT COUNT(*) FROM research_tellings t WHERE t.story_id = s.story_id) AS telling_count`;

export const storyBaseSelect = `
  SELECT s.story_id, s.current_revision AS revision, r.title, r.summary, r.body, r.aliases, r.origin, r.excerpt, r.source_href,${storyCountColumns}
  FROM research_stories s
  JOIN research_story_revisions r ON r.story_id = s.story_id AND r.revision = s.current_revision
`;

export const storySearchMatchSql = `(
  instr(lower(r.title), lower(:query)) OR instr(lower(r.summary), lower(:query))
  OR EXISTS (SELECT 1 FROM json_each(r.aliases) WHERE instr(lower(value), lower(:query)))
  OR EXISTS (SELECT 1 FROM research_tellings t
    JOIN research_telling_revisions tr ON tr.telling_id = t.telling_id AND tr.revision = t.current_revision
    LEFT JOIN research_telling_sources ts ON ts.telling_id = tr.telling_id AND ts.revision = tr.revision
    LEFT JOIN research_sources src ON src.source_id = ts.source_id
    WHERE t.story_id = s.story_id
      AND (instr(lower(tr.title), lower(:query)) OR instr(lower(tr.body), lower(:query))
        OR instr(lower(src.title), lower(:query)) OR instr(lower(src.excerpt), lower(:query))))
  OR EXISTS (SELECT 1 FROM research_note_links n
    JOIN library_diary_revisions v ON v.note_id = n.note_id
      AND v.revision = (SELECT MAX(revision) FROM library_diary_revisions WHERE note_id = n.note_id)
    WHERE n.target_kind = 'story' AND n.target_id = s.story_id
      AND (instr(lower(${diaryTitleSql('v')}), lower(:query)) OR instr(lower(v.body), lower(:query))))
)`;

export const decodeAliases = (raw: string) => JSON.parse(raw) as string[];

export const storyListValue = (row: StoryRow) => ({
  storyId: row.story_id,
  revision: Number(row.revision),
  title: row.title,
  summary: row.summary,
  aliases: decodeAliases(row.aliases),
  ...(row.origin === null ? {} : { origin: row.origin }),
  ...(row.excerpt === null ? {} : { excerpt: row.excerpt }),
  ...(row.source_href === null ? {} : { sourceHref: row.source_href }),
  href: storyHref(row.story_id),
  noteCount: Number(row.note_count),
  questionCount: Number(row.question_count),
  tellingCount: Number(row.telling_count ?? 0),
});

export function requireStory(db: DatabaseSync, storyId: string) {
  const row = db.prepare(`${storyBaseSelect} WHERE s.story_id = ?`).get(storyId) as StoryRow | undefined;
  if (!row) throw new OperationError(404, 'research_story_not_found', `Story ${storyId} was not found.`);
  return row;
}

export function requireTellingRow(db: DatabaseSync, tellingId: string) {
  const row = db.prepare(`SELECT telling_id, story_id, title, current_revision
    FROM research_tellings WHERE telling_id = ?`).get(tellingId) as TellingRow | undefined;
  if (!row) throw new OperationError(404, 'research_telling_not_found', `Telling ${tellingId} was not found.`);
  return row;
}

function toSource(row: SourceRow) {
  return {
    sourceId: row.source_id,
    status: row.status,
    title: row.title,
    ...(row.provider === null ? {} : { provider: row.provider }),
    ...(row.location === null ? {} : { location: row.location }),
    ...(row.href === null ? {} : { href: row.href }),
    ...(row.version === null ? {} : { version: row.version }),
    ...(row.read_at === null ? {} : { readAt: row.read_at }),
    ...(row.excerpt === null ? {} : { excerpt: row.excerpt }),
    ...(row.archived_source_id === null ? {} : { archivedSourceId: row.archived_source_id }),
    ...(row.archived_revision === null ? {} : { archivedRevision: Number(row.archived_revision) }),
  };
}

function readTellingSources(db: DatabaseSync, tellingId: string, revision: number) {
  const rows = db.prepare(`SELECT src.source_id, src.story_id, src.telling_id, src.status, src.title, src.provider,
      src.location, src.href, src.version, src.read_at, src.excerpt,
      a.archived_source_id, a.archived_revision
    FROM research_telling_sources ts
    JOIN research_sources src ON src.source_id = ts.source_id
    LEFT JOIN research_source_archives a ON a.source_id = src.source_id
    WHERE ts.telling_id = ? AND ts.revision = ?
    ORDER BY ts.position`).all(tellingId, revision) as SourceRow[];
  return rows.map(toSource);
}

function readStoryTellings(db: DatabaseSync, storyId: string) {
  const rows = db.prepare(`SELECT t.story_id, t.telling_id, t.current_revision AS revision, r.title, r.body
    FROM research_tellings t
    JOIN research_telling_revisions r ON r.telling_id = t.telling_id AND r.revision = t.current_revision
    WHERE t.story_id = ?
    ORDER BY t.created_at, t.rowid`).all(storyId) as {
      story_id: string; telling_id: string; revision: number; title: string; body: string;
    }[];
  return rows.map(row => ({
    storyId: row.story_id,
    tellingId: row.telling_id,
    title: row.title,
    revision: Number(row.revision),
    body: row.body,
    sources: readTellingSources(db, row.telling_id, Number(row.revision)),
  }));
}

export function readTelling(db: DatabaseSync, tellingId: string, revision?: number) {
  const telling = requireTellingRow(db, tellingId);
  const targetRevision = revision ?? telling.current_revision;
  const row = db.prepare(`SELECT title, body FROM research_telling_revisions
    WHERE telling_id = ? AND revision = ?`).get(tellingId, targetRevision) as { title: string; body: string } | undefined;
  if (!row) {
    throw new OperationError(404, 'research_telling_revision_not_found',
      `Telling ${tellingId} has no revision ${targetRevision}.`);
  }
  return {
    storyId: telling.story_id,
    tellingId: telling.telling_id,
    title: row.title,
    revision: Number(targetRevision),
    body: row.body,
    sources: readTellingSources(db, tellingId, Number(targetRevision)),
  };
}

const noteLinkSelect = `
  SELECT n.note_id, n.target_kind, n.target_id, n.story_revision, n.excerpt,
    n.telling_id, n.telling_revision, n.source_id,
    ${diaryTitleSql('v')} AS title, substr(v.body, 1, 120) AS preview, v.revision AS note_revision,
    CASE n.target_kind
      WHEN 'story' THEN (SELECT r.title FROM research_stories s
        JOIN research_story_revisions r ON r.story_id = s.story_id AND r.revision = s.current_revision
        WHERE s.story_id = n.target_id)
      WHEN 'question' THEN (SELECT r.title FROM research_questions q
        JOIN research_question_revisions r ON r.question_id = q.question_id AND r.revision = q.current_revision
        WHERE q.question_id = n.target_id)
    END AS target_title,
    tr.title AS telling_title,
    src.version AS source_version
  FROM research_note_links n
  JOIN library_diary_revisions v ON v.note_id = n.note_id
    AND v.revision = (SELECT MAX(revision) FROM library_diary_revisions WHERE note_id = n.note_id)
  LEFT JOIN research_telling_revisions tr ON tr.telling_id = n.telling_id AND tr.revision = n.telling_revision
  LEFT JOIN research_sources src ON src.source_id = n.source_id
`;

function toNoteLink(row: NoteLinkRow) {
  return {
    noteId: row.note_id,
    title: row.title,
    preview: row.preview,
    revision: Number(row.note_revision),
    href: noteHref(row.note_id),
    targetKind: row.target_kind,
    targetId: row.target_id,
    targetTitle: row.target_title,
    ...(row.story_revision === null ? {} : { storyRevision: Number(row.story_revision) }),
    ...(row.telling_id === null ? {} : { tellingId: row.telling_id }),
    ...(row.telling_title === null ? {} : { tellingTitle: row.telling_title }),
    ...(row.telling_revision === null ? {} : { tellingRevision: Number(row.telling_revision) }),
    ...(row.source_id === null ? {} : { sourceId: row.source_id }),
    ...(row.source_version === null ? {} : { sourceVersion: row.source_version }),
    ...(row.excerpt === null ? {} : { excerpt: row.excerpt }),
  };
}

export function readNoteLinks(db: DatabaseSync, targetKind: 'story' | 'question', targetId: string) {
  const rows = db.prepare(`${noteLinkSelect}
    WHERE n.target_kind = ? AND n.target_id = ?
    ORDER BY n.created_at DESC, n.note_id ASC`).all(targetKind, targetId) as NoteLinkRow[];
  return rows.map(toNoteLink);
}

export function readNoteTargets(db: DatabaseSync, noteId: string) {
  const rows = db.prepare(`${noteLinkSelect}
    WHERE n.note_id = ?
    ORDER BY n.created_at DESC, n.target_kind ASC, n.target_id ASC`).all(noteId) as NoteLinkRow[];
  return rows.map(toNoteLink);
}

function readRelatedQuestions(db: DatabaseSync, storyId: string) {
  const rows = db.prepare(`SELECT q.question_id, q.current_revision AS revision, r.title
    FROM research_question_stories qs
    JOIN research_questions q ON q.question_id = qs.question_id
    JOIN research_question_revisions r ON r.question_id = q.question_id AND r.revision = q.current_revision
    WHERE qs.story_id = ?
    ORDER BY q.updated_at DESC, q.question_id ASC`).all(storyId) as {
      question_id: string; revision: number; title: string;
    }[];
  return rows.map(row => ({
    questionId: row.question_id,
    revision: Number(row.revision),
    title: row.title,
    href: questionHref(row.question_id),
  }));
}

export function readStory(db: DatabaseSync, storyId: string, revision?: number) {
  const row = revision === undefined
    ? requireStory(db, storyId)
    : db.prepare(`SELECT s.story_id, r.revision, r.title, r.summary, r.body, r.aliases, r.origin, r.excerpt, r.source_href,${storyCountColumns}
        FROM research_stories s
        JOIN research_story_revisions r ON r.story_id = s.story_id AND r.revision = ?
        WHERE s.story_id = ?`).get(revision, storyId) as StoryRow | undefined;
  if (!row) {
    if (revision !== undefined && db.prepare('SELECT 1 FROM research_stories WHERE story_id = ?').get(storyId)) {
      throw new OperationError(404, 'research_story_revision_not_found', `Story ${storyId} has no revision ${revision}.`);
    }
    throw new OperationError(404, 'research_story_not_found', `Story ${storyId} was not found.`);
  }
  const tellings = readStoryTellings(db, storyId);
  return {
    ...storyListValue(row),
    body: revision !== undefined && row.body ? row.body : tellings[0]?.body ?? row.body,
    tellings,
    notes: readNoteLinks(db, 'story', storyId),
    relatedQuestions: readRelatedQuestions(db, storyId),
  };
}
