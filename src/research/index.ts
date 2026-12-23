import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { createDiaryRecord } from '../library/index.ts';
import { assertStorableText } from '../library/storage.ts';
import { archiveRead, getJob } from '../sources/external-storage.ts';
import { readSource } from '../sources/storage.ts';
import {
  aliases, decodeAliases, id, noteLink, optionalText, pagination, question, questionHref, revision, sourceInputs, strict, story,
  storyBaseSelect, storyListItem, storyListValue, storySearchMatchSql, text, title, telling,
  readNoteLinks, readNoteTargets, readStory, readTelling, requireStory, requireTellingRow,
  type SourceInput, type StoryRow,
} from './model.ts';
import { researchSearch } from './search.ts';

export { migrateResearch, researchDDL } from './schema.ts';

const now = () => Date.now();
const trimText = (value: string | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};
const nonblankExcerpt = (value: string | undefined): string | null =>
  value === undefined || value.trim() === '' ? null : value;
const requiredBody = Type.String({ maxLength: 100_000, pattern: '\\S' });

function assertRequiredBody(value: string) {
  assertStorableText(value);
  if (!value.trim()) {
    throw new OperationError(400, 'research_body_required', 'Provide nonblank body text.');
  }
}

function assertHttpUrl(value: string | null) {
  if (value === null) return;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new OperationError(400, 'research_source_href_invalid', 'Source href must be an http or https URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new OperationError(400, 'research_source_href_invalid', 'Source href must be an http or https URL.');
  }
}

function assertSourceText(sources: readonly SourceInput[] | undefined) {
  for (const item of sources ?? []) {
    assertStorableText(item.title, item.provider, item.location, item.href, item.version, item.readAt, item.excerpt);
  }
}

const externalSelection = Type.Object({
  jobId: id,
  docId: Type.String({ minLength: 1, maxLength: 512, pattern: '\\S' }),
  start: Type.Integer({ minimum: 0, maximum: 2_000_000 }),
  end: Type.Integer({ minimum: 0, maximum: 2_000_000 }),
}, strict);

function assertNoExternalSourceConflict(input: {
  external?: unknown; sources?: unknown; origin?: string; excerpt?: string; sourceHref?: string;
}) {
  if (input.external === undefined) return;
  if (input.sources !== undefined || input.origin !== undefined || input.excerpt !== undefined || input.sourceHref !== undefined) {
    throw new OperationError(400, 'research_external_source_conflict',
      'Provide either external or sources/legacy source fields, not both.');
  }
}

type ArchiveRef = { sourceId: string; revision: number };
type PreparedSource = SourceInput & { archive?: ArchiveRef };

function archiveExternalSource(
  db: DatabaseSync, selection: { jobId: string; docId: string; start: number; end: number },
): PreparedSource {
  assertStorableText(selection.jobId, selection.docId);
  const job = getJob(db, selection.jobId, selection.docId);
  if (!job.result || !('documents' in job.result)) {
    throw new OperationError(404, 'external_document_not_in_job', 'This document is not in the stored read result.');
  }
  const document = job.result.documents[0];
  if (!document) {
    throw new OperationError(404, 'external_document_not_in_job', 'This document is not in the stored read result.');
  }
  assertStorableText(document.title, document.provider, document.origin, document.url, document.upstreamRevision, job.updatedAt);
  assertHttpUrl(document.url ?? null);
  const archived = archiveRead(db, selection.jobId, selection.docId, [], { start: selection.start, end: selection.end });
  const stored = readSource(db, archived.sourceId, archived.revision);
  const origin = document.origin.trim();
  return {
    title: document.title,
    provider: document.provider,
    location: origin ? `${origin} · ${selection.start}-${selection.end}` : `${selection.start}-${selection.end}`,
    ...(document.url ? { href: document.url } : {}),
    ...(document.upstreamRevision ? { version: document.upstreamRevision } : {}),
    readAt: job.updatedAt,
    excerpt: stored.body,
    archive: { sourceId: archived.sourceId, revision: archived.revision },
  };
}

function requireDiary(db: DatabaseSync, noteId: string) {
  if (!db.prepare('SELECT 1 FROM library_diaries WHERE note_id = ?').get(noteId)) {
    throw new OperationError(404, 'diary_not_found', `Diary ${noteId} was not found.`);
  }
}

function requireQuestion(db: DatabaseSync, questionId: string) {
  const row = db.prepare(`SELECT q.question_id, q.current_revision AS revision, r.title
    FROM research_questions q
    JOIN research_question_revisions r ON r.question_id = q.question_id AND r.revision = q.current_revision
    WHERE q.question_id = ?`).get(questionId) as { question_id: string; revision: number; title: string } | undefined;
  if (!row) throw new OperationError(404, 'research_question_not_found', `Question ${questionId} was not found.`);
  return row;
}

function readQuestion(db: DatabaseSync, questionId: string) {
  const current = requireQuestion(db, questionId);
  const stories = db.prepare(`SELECT s.story_id, s.current_revision AS revision, r.title, r.summary
    FROM research_question_stories qs
    JOIN research_stories s ON s.story_id = qs.story_id
    JOIN research_story_revisions r ON r.story_id = s.story_id AND r.revision = s.current_revision
    WHERE qs.question_id = ? ORDER BY qs.position, s.story_id`).all(questionId) as
    { story_id: string; revision: number; title: string; summary: string }[];
  return {
    questionId: current.question_id,
    revision: Number(current.revision),
    title: current.title,
    href: questionHref(questionId),
    stories: stories.map(item => ({
      storyId: item.story_id,
      revision: Number(item.revision),
      title: item.title,
      summary: item.summary,
      href: `/research/stories/${encodeURIComponent(item.story_id)}`,
    })),
    notes: readNoteLinks(db, 'question', questionId),
  };
}

function addStoryToQuestion(db: DatabaseSync, questionId: string, storyId: string, timestamp: number) {
  const existing = db.prepare('SELECT 1 FROM research_question_stories WHERE question_id = ? AND story_id = ?')
    .get(questionId, storyId);
  if (existing) return;
  const position = Number((db.prepare(
    'SELECT COALESCE(MAX(position), -1) + 1 AS position FROM research_question_stories WHERE question_id = ?',
  ).get(questionId) as { position: number }).position);
  db.prepare('INSERT INTO research_question_stories (question_id, story_id, position, created_at) VALUES (?, ?, ?, ?)')
    .run(questionId, storyId, position, timestamp);
  db.prepare('UPDATE research_questions SET updated_at = ? WHERE question_id = ?').run(timestamp, questionId);
}

function insertSource(
  db: DatabaseSync, storyId: string, tellingId: string, input: PreparedSource, timestamp: number,
): { sourceId: string; excerpt: string | null } {
  const provider = trimText(input.provider);
  const location = trimText(input.location);
  const href = trimText(input.href);
  const version = trimText(input.version);
  const readAt = trimText(input.readAt);
  const excerpt = nonblankExcerpt(input.excerpt);
  assertHttpUrl(href);
  const status = !input.pending && excerpt !== null && (location !== null || href !== null) ? 'checked' : 'pending';
  const sourceId = randomUUID();
  db.prepare(`INSERT INTO research_sources
    (source_id, story_id, telling_id, status, title, provider, location, href, version, read_at, excerpt, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    sourceId, storyId, tellingId, status, input.title.trim(), provider, location, href, version, readAt, excerpt, timestamp,
  );
  if (input.archive) {
    db.prepare(`INSERT INTO research_source_archives (source_id, archived_source_id, archived_revision)
      VALUES (?, ?, ?)`).run(sourceId, input.archive.sourceId, input.archive.revision);
  }
  return { sourceId, excerpt };
}

function createTelling(
  db: DatabaseSync, storyId: string, tellingTitle: string, body: string,
  sources: readonly PreparedSource[], timestamp: number,
): { tellingId: string; firstExcerpt: { sourceId: string; excerpt: string } | null } {
  const tellingId = randomUUID();
  db.prepare(`INSERT INTO research_tellings (telling_id, story_id, title, current_revision, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?)`).run(tellingId, storyId, tellingTitle, timestamp, timestamp);
  db.prepare(`INSERT INTO research_telling_revisions (telling_id, revision, title, body, created_at)
    VALUES (?, 1, ?, ?, ?)`).run(tellingId, tellingTitle, body, timestamp);
  const inserted = sources.map(input => insertSource(db, storyId, tellingId, input, timestamp));
  const insertMapping = db.prepare(`INSERT INTO research_telling_sources (telling_id, revision, position, source_id)
    VALUES (?, 1, ?, ?)`);
  inserted.forEach((item, position) => insertMapping.run(tellingId, position, item.sourceId));
  const first = inserted.find(item => item.excerpt !== null);
  return { tellingId, firstExcerpt: first ? { sourceId: first.sourceId, excerpt: first.excerpt! } : null };
}

function legacySources(input: { title: string; origin?: string; excerpt?: string; sourceHref?: string }): PreparedSource[] {
  const origin = input.origin?.trim() ?? '';
  const excerpt = nonblankExcerpt(input.excerpt);
  const href = input.sourceHref?.trim() ?? '';
  if (!origin && excerpt === null && !href) return [];
  return [{
    title: origin || input.title.trim(),
    ...(href ? { href } : {}),
    ...(excerpt === null ? {} : { excerpt }),
  }];
}

type ResolvedAnchor = {
  tellingId: string | null;
  tellingRevision: number | null;
  sourceId: string | null;
  excerpt: string | null;
};

function resolveAnchor(
  db: DatabaseSync, storyId: string,
  input: { storyRevision?: number; tellingId?: string; tellingRevision?: number; sourceId?: string; excerpt?: string },
): ResolvedAnchor {
  if (input.tellingRevision !== undefined && input.tellingId === undefined) {
    throw new OperationError(400, 'research_telling_revision_requires_telling', 'Provide tellingId with tellingRevision.');
  }
  if (input.storyRevision !== undefined) {
    const exists = db.prepare('SELECT 1 FROM research_story_revisions WHERE story_id = ? AND revision = ?')
      .get(storyId, input.storyRevision);
    if (!exists) {
      throw new OperationError(404, 'research_story_revision_not_found',
        `Story ${storyId} has no revision ${input.storyRevision}.`);
    }
  }
  let tellingId: string | null = null;
  let tellingRevision: number | null = null;
  let source: { source_id: string; story_id: string; telling_id: string; version: string | null; excerpt: string | null } | undefined;
  if (input.sourceId !== undefined) {
    source = db.prepare('SELECT source_id, story_id, telling_id, version, excerpt FROM research_sources WHERE source_id = ?')
      .get(input.sourceId) as typeof source;
    if (!source) throw new OperationError(404, 'research_source_not_found', `Source ${input.sourceId} was not found.`);
    if (source.story_id !== storyId) {
      throw new OperationError(400, 'research_source_story_mismatch', 'The source belongs to a different story.');
    }
  }
  if (input.tellingId !== undefined) {
    const tellingRow = requireTellingRow(db, input.tellingId);
    if (tellingRow.story_id !== storyId) {
      throw new OperationError(400, 'research_telling_story_mismatch', 'The telling belongs to a different story.');
    }
    if (source && source.telling_id !== tellingRow.telling_id) {
      throw new OperationError(400, 'research_source_telling_mismatch', 'The source belongs to a different telling.');
    }
    tellingId = tellingRow.telling_id;
    tellingRevision = input.tellingRevision ?? tellingRow.current_revision;
  } else if (source) {
    const tellingRow = requireTellingRow(db, source.telling_id);
    tellingId = tellingRow.telling_id;
    tellingRevision = tellingRow.current_revision;
  }
  if (tellingId !== null && tellingRevision !== null) {
    const exists = db.prepare('SELECT 1 FROM research_telling_revisions WHERE telling_id = ? AND revision = ?')
      .get(tellingId, tellingRevision);
    if (!exists) {
      throw new OperationError(404, 'research_telling_revision_not_found',
        `Telling ${tellingId} has no revision ${tellingRevision}.`);
    }
    if (source) {
      const included = db.prepare(
        'SELECT 1 FROM research_telling_sources WHERE telling_id = ? AND revision = ? AND source_id = ?',
      ).get(tellingId, tellingRevision, source.source_id);
      if (!included) {
        throw new OperationError(400, 'research_source_telling_mismatch', 'The source is not part of the selected telling revision.');
      }
    }
  }
  let excerpt: string | null;
  if (source) {
    const stored = nonblankExcerpt(source.excerpt ?? undefined);
    if (stored === null) {
      throw new OperationError(400, 'research_source_excerpt_missing',
        'The selected source has no saved excerpt to anchor.');
    }
    const submitted = nonblankExcerpt(input.excerpt);
    if (submitted !== null && submitted !== stored) {
      throw new OperationError(400, 'research_source_excerpt_mismatch',
        'The excerpt must match the saved source excerpt.');
    }
    excerpt = stored;
  } else {
    excerpt = nonblankExcerpt(input.excerpt);
  }
  return { tellingId, tellingRevision, sourceId: input.sourceId ?? null, excerpt };
}

function insertStoryNoteLink(
  db: DatabaseSync, noteId: string, storyId: string, tellingId: string | null, tellingRevision: number | null,
  sourceId: string | null, excerpt: string | null, timestamp: number,
) {
  db.prepare(`INSERT INTO research_note_links
    (note_id, target_kind, target_id, story_revision, excerpt, created_at, telling_id, telling_revision, source_id)
    VALUES (?, 'story', ?, NULL, ?, ?, ?, ?, ?)`).run(
    noteId, storyId, excerpt, timestamp, tellingId, tellingRevision, sourceId,
  );
}

export const researchOperations = [
  defineOperation({
    id: 'research.story.create', effect: 'write',
    description: 'Save a story with its first telling and optional sources, or archive an explicit external read selection with external. questionId adds it to a kept question; noteId links a record to the new telling and its first real excerpt. questionId and noteId cannot be combined.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({
      title, summary: Type.Optional(text), body: requiredBody, aliases: Type.Optional(aliases),
      origin: optionalText, excerpt: optionalText, sourceHref: Type.Optional(Type.String({ maxLength: 2_000 })),
      tellingTitle: Type.Optional(title), sources: Type.Optional(sourceInputs),
      external: Type.Optional(externalSelection),
      questionId: Type.Optional(id), noteId: Type.Optional(id),
    }, strict),
    outputSchema: story,
    run(input, { db }) {
      assertStorableText(input.title, input.summary, ...(input.aliases ?? []), input.origin, input.excerpt,
        input.sourceHref, input.tellingTitle);
      assertRequiredBody(input.body);
      assertSourceText(input.sources);
      if (input.questionId !== undefined && input.noteId !== undefined) {
        throw new OperationError(400, 'research_create_target_conflict', 'Provide either questionId or noteId, not both.');
      }
      assertNoExternalSourceConflict(input);
      if (input.questionId !== undefined) requireQuestion(db, input.questionId);
      if (input.noteId !== undefined) requireDiary(db, input.noteId);
      assertHttpUrl(trimText(input.sourceHref));
      const externalSource = input.external === undefined ? null : archiveExternalSource(db, input.external);
      const timestamp = now();
      const storyId = randomUUID();
      db.prepare('INSERT INTO research_stories (story_id, current_revision, created_at, updated_at) VALUES (?, 1, ?, ?)')
        .run(storyId, timestamp, timestamp);
      db.prepare(`INSERT INTO research_story_revisions
        (story_id, revision, title, summary, body, aliases, origin, excerpt, source_href, created_at)
        VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        storyId, input.title.trim(), input.summary?.trim() ?? '', '',
        JSON.stringify(input.aliases ?? []), trimText(input.origin), nonblankExcerpt(input.excerpt), trimText(input.sourceHref), timestamp,
      );
      const storyTitle = input.title.trim();
      const initialTitle = input.tellingTitle?.trim() || storyTitle;
      const sources = externalSource ? [externalSource] : (input.sources ?? legacySources(input));
      const { tellingId, firstExcerpt } = createTelling(db, storyId, initialTitle, input.body.trim(), sources, timestamp);
      if (input.questionId !== undefined) addStoryToQuestion(db, input.questionId, storyId, timestamp);
      if (input.noteId !== undefined) {
        insertStoryNoteLink(db, input.noteId, storyId, tellingId, 1, firstExcerpt?.sourceId ?? null,
          firstExcerpt?.excerpt ?? null, timestamp);
      }
      return readStory(db, storyId);
    },
  }),
  defineOperation({
    id: 'research.story.list', effect: 'read',
    description: 'List saved stories, optionally filtering story metadata, current tellings and their sources, and linked records. Use limit and offset for stable paging.',
    inputSchema: Type.Object({ query: Type.Optional(Type.String({ maxLength: 300 })), ...pagination }, strict),
    outputSchema: Type.Object({ items: Type.Array(storyListItem, { maxItems: 50 }) }, strict),
    run({ query, limit = 20, offset = 0 }, { db }) {
      const term = query?.trim() ?? '';
      const rows = db.prepare(`${storyBaseSelect}
        WHERE (:query = '' OR ${storySearchMatchSql})
        ORDER BY s.updated_at DESC, s.story_id ASC LIMIT ? OFFSET ?`)
        .all({ query: term }, limit, offset) as StoryRow[];
      return { items: rows.map(storyListValue) };
    },
  }),
  defineOperation({
    id: 'research.story.read', effect: 'read',
    description: 'Read story metadata with all current tellings, sources, linked records and questions. The compatibility body previews the first telling. Use research.telling.read for an exact historical revision.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({ storyId: id, revision: Type.Optional(revision) }, strict),
    outputSchema: story,
    run: ({ storyId, revision }, { db }) => readStory(db, storyId, revision),
  }),
  defineOperation({
    id: 'research.story.revise', effect: 'write',
    description: 'Revise a saved story\'s metadata with an expected revision. Tellings, sources and body are not changed.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({
      storyId: id, expectedRevision: revision, title: Type.Optional(title), summary: optionalText,
      aliases: Type.Optional(aliases),
    }, strict),
    outputSchema: story,
    run(input, { db }) {
      const current = requireStory(db, input.storyId);
      if (current.revision !== input.expectedRevision) {
        throw new OperationError(409, 'research_story_revision_conflict',
          `Story is at revision ${current.revision}. Read it before revising.`);
      }
      assertStorableText(input.title, input.summary, ...(input.aliases ?? []));
      const next = current.revision + 1;
      const timestamp = now();
      const nextTitle = input.title?.trim() ?? current.title;
      const nextSummary = input.summary?.trim() ?? current.summary;
      const nextBody = current.body ?? '';
      const nextAliases = JSON.stringify(input.aliases ?? decodeAliases(current.aliases));
      db.prepare(`INSERT INTO research_story_revisions
        (story_id, revision, title, summary, body, aliases, origin, excerpt, source_href, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        input.storyId, next, nextTitle, nextSummary, nextBody, nextAliases,
        current.origin, current.excerpt, current.source_href, timestamp,
      );
      db.prepare('UPDATE research_stories SET current_revision = ?, updated_at = ? WHERE story_id = ?')
        .run(next, timestamp, input.storyId);
      return readStory(db, input.storyId);
    },
  }),
  defineOperation({
    id: 'research.telling.create', effect: 'write',
    description: 'Add another telling to an existing story, with its own sources or an explicit external read selection to archive. questionId adds the story to a kept question; noteId links a record to this telling revision and its first real excerpt when the record is not linked yet.',
    inputSchema: Type.Object({
      storyId: id, title, body: requiredBody, sources: Type.Optional(sourceInputs),
      external: Type.Optional(externalSelection),
      questionId: Type.Optional(id), noteId: Type.Optional(id),
    }, strict),
    outputSchema: telling,
    run(input, { db }) {
      assertStorableText(input.title);
      assertRequiredBody(input.body);
      assertSourceText(input.sources);
      if (input.questionId !== undefined && input.noteId !== undefined) {
        throw new OperationError(400, 'research_create_target_conflict', 'Provide either questionId or noteId, not both.');
      }
      assertNoExternalSourceConflict(input);
      requireStory(db, input.storyId);
      if (input.questionId !== undefined) requireQuestion(db, input.questionId);
      if (input.noteId !== undefined) requireDiary(db, input.noteId);
      const externalSource = input.external === undefined ? null : archiveExternalSource(db, input.external);
      const timestamp = now();
      const { tellingId, firstExcerpt } = createTelling(db, input.storyId, input.title.trim(), input.body.trim(),
        externalSource ? [externalSource] : (input.sources ?? []), timestamp);
      db.prepare('UPDATE research_stories SET updated_at = ? WHERE story_id = ?').run(timestamp, input.storyId);
      if (input.questionId !== undefined) addStoryToQuestion(db, input.questionId, input.storyId, timestamp);
      if (input.noteId !== undefined) {
        const existing = db.prepare(
          `SELECT 1 FROM research_note_links WHERE note_id = ? AND target_kind = 'story' AND target_id = ?`,
        ).get(input.noteId, input.storyId);
        if (!existing) {
          insertStoryNoteLink(db, input.noteId, input.storyId, tellingId, 1, firstExcerpt?.sourceId ?? null,
            firstExcerpt?.excerpt ?? null, timestamp);
        }
      }
      return readTelling(db, tellingId);
    },
  }),
  defineOperation({
    id: 'research.telling.revise', effect: 'write',
    description: 'Revise a telling with an expected revision. Existing sources are carried forward; supplied sources are appended. Older revisions and their source snapshots never change.',
    inputSchema: Type.Object({
      tellingId: id, expectedRevision: revision, body: requiredBody, sources: Type.Optional(sourceInputs),
    }, strict),
    outputSchema: telling,
    run(input, { db }) {
      assertRequiredBody(input.body);
      assertSourceText(input.sources);
      const current = requireTellingRow(db, input.tellingId);
      if (current.current_revision !== input.expectedRevision) {
        throw new OperationError(409, 'research_telling_revision_conflict',
          `Telling is at revision ${current.current_revision}. Read it before revising.`);
      }
      const timestamp = now();
      const next = current.current_revision + 1;
      const previousRevision = db.prepare(
        'SELECT title FROM research_telling_revisions WHERE telling_id = ? AND revision = ?',
      ).get(input.tellingId, current.current_revision) as { title: string } | undefined;
      const revisionTitle = previousRevision?.title ?? current.title;
      db.prepare(`INSERT INTO research_telling_revisions (telling_id, revision, title, body, created_at)
        VALUES (?, ?, ?, ?, ?)`).run(input.tellingId, next, revisionTitle, input.body.trim(), timestamp);
      const previous = db.prepare(
        'SELECT source_id FROM research_telling_sources WHERE telling_id = ? AND revision = ? ORDER BY position',
      ).all(input.tellingId, current.current_revision) as { source_id: string }[];
      const added = (input.sources ?? []).map(item => insertSource(db, current.story_id, input.tellingId, item, timestamp));
      const sourceIds = [...previous.map(row => row.source_id), ...added.map(item => item.sourceId)];
      const insertMapping = db.prepare(
        'INSERT INTO research_telling_sources (telling_id, revision, position, source_id) VALUES (?, ?, ?, ?)',
      );
      sourceIds.forEach((sourceId, position) => insertMapping.run(input.tellingId, next, position, sourceId));
      db.prepare('UPDATE research_tellings SET current_revision = ?, updated_at = ? WHERE telling_id = ?')
        .run(next, timestamp, input.tellingId);
      db.prepare('UPDATE research_stories SET updated_at = ? WHERE story_id = ?').run(timestamp, current.story_id);
      return readTelling(db, input.tellingId);
    },
  }),
  defineOperation({
    id: 'research.telling.read', effect: 'read',
    description: 'Read a telling by ID, or a historical revision with its immutable source snapshot.',
    inputSchema: Type.Object({ tellingId: id, revision: Type.Optional(revision) }, strict),
    outputSchema: telling,
    run: ({ tellingId, revision }, { db }) => readTelling(db, tellingId, revision),
  }),
  defineOperation({
    id: 'research.question.create', effect: 'write',
    description: 'Keep a research question before or after finding stories.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({ title }, strict),
    outputSchema: question,
    run(input, { db }) {
      assertStorableText(input.title);
      const questionId = randomUUID();
      const timestamp = now();
      db.prepare('INSERT INTO research_questions (question_id, current_revision, created_at, updated_at) VALUES (?, 1, ?, ?)')
        .run(questionId, timestamp, timestamp);
      db.prepare('INSERT INTO research_question_revisions (question_id, revision, title, created_at) VALUES (?, 1, ?, ?)')
        .run(questionId, input.title.trim(), timestamp);
      return readQuestion(db, questionId);
    },
  }),
  defineOperation({
    id: 'research.question.list', effect: 'read',
    description: 'List kept research questions and their linked stories and records.',
    inputSchema: Type.Object({ query: Type.Optional(Type.String({ maxLength: 300 })), ...pagination }, strict),
    outputSchema: Type.Object({ items: Type.Array(question, { maxItems: 50 }) }, strict),
    run({ query, limit = 20, offset = 0 }, { db }) {
      const term = query?.trim() ?? '';
      const rows = db.prepare(`SELECT q.question_id FROM research_questions q
        JOIN research_question_revisions r ON r.question_id = q.question_id AND r.revision = q.current_revision
        WHERE instr(lower(r.title), lower(:query))
        ORDER BY (r.title = :query) DESC, q.updated_at DESC, q.question_id ASC LIMIT ? OFFSET ?`)
        .all({ query: term }, limit, offset) as { question_id: string }[];
      return { items: rows.map(row => readQuestion(db, row.question_id)) };
    },
  }),
  defineOperation({
    id: 'research.question.read', effect: 'read',
    description: 'Read a kept research question, its stories and all linked records.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({ questionId: id }, strict),
    outputSchema: question,
    run: ({ questionId }, { db }) => readQuestion(db, questionId),
  }),
  defineOperation({
    id: 'research.question.revise', effect: 'write',
    description: 'Rename a kept research question with an expected revision.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object({ questionId: id, expectedRevision: revision, title }, strict),
    outputSchema: question,
    run(input, { db }) {
      const current = requireQuestion(db, input.questionId);
      if (current.revision !== input.expectedRevision) {
        throw new OperationError(409, 'research_question_revision_conflict',
          `Question is at revision ${current.revision}. Read it before revising.`);
      }
      assertStorableText(input.title);
      const next = current.revision + 1;
      const timestamp = now();
      db.prepare('INSERT INTO research_question_revisions (question_id, revision, title, created_at) VALUES (?, ?, ?, ?)')
        .run(input.questionId, next, input.title.trim(), timestamp);
      db.prepare('UPDATE research_questions SET current_revision = ?, updated_at = ? WHERE question_id = ?')
        .run(next, timestamp, input.questionId);
      return readQuestion(db, input.questionId);
    },
  }),
  defineOperation({
    id: 'research.question.relate', effect: 'write',
    description: 'Add or remove a story from a kept question.',
    inputSchema: Type.Object({
      questionId: id, storyId: id, action: Type.Union([Type.Literal('add'), Type.Literal('remove')]),
    }, strict),
    outputSchema: question,
    run({ questionId, storyId, action }, { db }) {
      requireQuestion(db, questionId);
      requireStory(db, storyId);
      const timestamp = now();
      if (action === 'add') {
        addStoryToQuestion(db, questionId, storyId, timestamp);
      } else {
        db.prepare('DELETE FROM research_question_stories WHERE question_id = ? AND story_id = ?').run(questionId, storyId);
        const rows = db.prepare('SELECT story_id FROM research_question_stories WHERE question_id = ? ORDER BY position')
          .all(questionId) as { story_id: string }[];
        rows.forEach((row, index) => db.prepare(
          'UPDATE research_question_stories SET position = ? WHERE question_id = ? AND story_id = ?',
        ).run(index, questionId, row.story_id));
        db.prepare('UPDATE research_questions SET updated_at = ? WHERE question_id = ?').run(timestamp, questionId);
      }
      return readQuestion(db, questionId);
    },
  }),
  defineOperation({
    id: 'research.note.link', effect: 'write',
    description: 'Link a record to a story or question. A story link can fix a telling revision and a source excerpt. add creates a missing link without changing an existing one; set explicitly replaces the anchor; remove is idempotent.',
    inputSchema: Type.Object({
      noteId: id,
      targetKind: Type.Union([Type.Literal('story'), Type.Literal('question')]),
      targetId: id,
      action: Type.Union([Type.Literal('add'), Type.Literal('set'), Type.Literal('remove')]),
      storyRevision: Type.Optional(revision),
      tellingId: Type.Optional(id),
      tellingRevision: Type.Optional(revision),
      sourceId: Type.Optional(id),
      excerpt: optionalText,
    }, strict),
    outputSchema: Type.Object({ links: Type.Array(noteLink) }, strict),
    run(input, { db }) {
      requireDiary(db, input.noteId);
      assertStorableText(input.excerpt);
      if (input.targetKind === 'story') requireStory(db, input.targetId);
      else requireQuestion(db, input.targetId);
      const hasAnchorInput = input.tellingId !== undefined || input.tellingRevision !== undefined
        || input.sourceId !== undefined || input.storyRevision !== undefined;
      if (input.targetKind === 'question' && hasAnchorInput) {
        throw new OperationError(400, 'research_link_anchor_requires_story',
          'Telling, source and story revision anchors require a story target.');
      }
      const timestamp = now();
      if (input.action === 'remove') {
        db.prepare('DELETE FROM research_note_links WHERE note_id = ? AND target_kind = ? AND target_id = ?')
          .run(input.noteId, input.targetKind, input.targetId);
      } else {
        const anchor = input.targetKind === 'story'
          ? resolveAnchor(db, input.targetId, input)
          : { tellingId: null, tellingRevision: null, sourceId: null, excerpt: nonblankExcerpt(input.excerpt) };
        const storyRevision = input.targetKind === 'story' ? (input.storyRevision ?? null) : null;
        db.prepare(`INSERT INTO research_note_links
          (note_id, target_kind, target_id, story_revision, excerpt, created_at, telling_id, telling_revision, source_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(note_id, target_kind, target_id) DO UPDATE SET
            story_revision = excluded.story_revision, excerpt = excluded.excerpt,
            telling_id = excluded.telling_id, telling_revision = excluded.telling_revision,
            source_id = excluded.source_id WHERE ? = 'set'`).run(
          input.noteId, input.targetKind, input.targetId, storyRevision, anchor.excerpt, timestamp,
          anchor.tellingId, anchor.tellingRevision, anchor.sourceId, input.action,
        );
      }
      return { links: readNoteLinks(db, input.targetKind, input.targetId) };
    },
  }),
  defineOperation({
    id: 'research.note.links', effect: 'read',
    description: 'List all records linked to a story or a question, with their fixed anchors.',
    inputSchema: Type.Object({
      targetKind: Type.Union([Type.Literal('story'), Type.Literal('question')]), targetId: id,
    }, strict),
    outputSchema: Type.Object({ links: Type.Array(noteLink) }, strict),
    run({ targetKind, targetId }, { db }) {
      if (targetKind === 'story') requireStory(db, targetId);
      else requireQuestion(db, targetId);
      return { links: readNoteLinks(db, targetKind, targetId) };
    },
  }),
  defineOperation({
    id: 'research.note.targets', effect: 'read',
    description: 'List every story and question a record is linked to, with each link anchor.',
    inputSchema: Type.Object({ noteId: id }, strict),
    outputSchema: Type.Object({ links: Type.Array(noteLink) }, strict),
    run({ noteId }, { db }) {
      requireDiary(db, noteId);
      return { links: readNoteTargets(db, noteId) };
    },
  }),
  defineOperation({
    id: 'research.reflection.create', effect: 'write',
    description: 'Create one real record and link it to a story or question in the same transaction. For a story, an optional telling revision and source fix the context.',
    inputSchema: Type.Object({
      title: Type.Optional(Type.String({ maxLength: 300 })),
      body: requiredBody,
      targetKind: Type.Union([Type.Literal('story'), Type.Literal('question')]),
      targetId: id,
      tellingId: Type.Optional(id),
      tellingRevision: Type.Optional(revision),
      sourceId: Type.Optional(id),
    }, strict),
    outputSchema: Type.Object({ noteId: id, href: Type.String() }, strict),
    run(input, { db }) {
      assertStorableText(input.title, input.body);
      const hasAnchorInput = input.tellingId !== undefined || input.tellingRevision !== undefined
        || input.sourceId !== undefined;
      let anchor: ResolvedAnchor;
      if (input.targetKind === 'story') {
        requireStory(db, input.targetId);
        anchor = resolveAnchor(db, input.targetId, {
          tellingId: input.tellingId, tellingRevision: input.tellingRevision, sourceId: input.sourceId,
        });
      } else {
        requireQuestion(db, input.targetId);
        if (hasAnchorInput) {
          throw new OperationError(400, 'research_link_anchor_requires_story',
            'Telling and source anchors require a story target.');
        }
        anchor = { tellingId: null, tellingRevision: null, sourceId: null, excerpt: null };
      }
      const diary = createDiaryRecord(db, { title: input.title, body: input.body });
      const timestamp = now();
      db.prepare(`INSERT INTO research_note_links
        (note_id, target_kind, target_id, story_revision, excerpt, created_at, telling_id, telling_revision, source_id)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)`).run(
        diary.noteId, input.targetKind, input.targetId, anchor.excerpt, timestamp,
        anchor.tellingId, anchor.tellingRevision, anchor.sourceId,
      );
      return { noteId: diary.noteId, href: diary.href };
    },
  }),
  researchSearch,
];
