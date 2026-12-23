import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { SourcePinsSchema } from '../sources/contracts.ts';
import {
  adoptionEntries, authorEntries, authorFields, character, characterBacklink, characterName, characterSummary, resourceKind,
} from './character-contracts.ts';
import { adoptCharacterEntries, prepareCharacterEntries, readCharacterBacklinks } from './character-entries.ts';
import { projectProfileOperations } from './project-profile.ts';
import { projectInventoryOperations } from './project-inventory.ts';
import { readRecordBacklinks } from './record-pins.ts';
import { diarySchema, diaryTagsSchema, tagSchema } from './record-studio-contracts.ts';
import { normalizeTagKey, writeDiaryTags } from './record-studio-storage.ts';
import { recordStudioOperations } from './record-studio.ts';
import { moveAnnotations } from '../annotations/storage.ts';
import { annotationOperations } from '../annotations/index.ts';
import {
  assertStorableText, currentCharacters, diaryDetails, diaryRecencyOrder, diaryUpdatedAt, diaryUsedSql, nameKey, readCharacter, readCharacterRow, readDiary,
  requireProject, toCharacter, toDiary,
  writeCharacterRevision, writeDiaryRevision, type CharacterRow, type DiaryRow,
} from './storage.ts';

export { readCharacterBacklinks } from './character-entries.ts';
export { libraryDDL } from './storage.ts';

const strict = { additionalProperties: false };
const id = Type.String({ minLength: 1, maxLength: 128 });
const revision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const title = Type.String({ maxLength: 300, pattern: '\\S' });
const text = Type.String({ maxLength: 100_000, pattern: '\\S' });
const diaryDate = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const projectId = Type.Optional(id);
// 记录（日记与随手记）的标题和日期可以不填；空字符串表示未填写。
const optionalDiaryTitle = Type.Optional(Type.String({ maxLength: 300 }));
const optionalDiaryDate = Type.Optional(Type.String({ pattern: '^(\\d{4}-\\d{2}-\\d{2})?$' }));

const defaultLimit = 20;
const maxLimit = 50;
const pagination = {
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: maxLimit, default: defaultLimit })),
  offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0 })),
};

const project = Type.Object({ projectId: id, title }, strict);
const editTime = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const book = Type.Object({
  ...project.properties,
  sceneCount: Type.Optional(Type.Integer({ minimum: 0 })),
  recentScene: Type.Optional(Type.Object({ sceneId: id, chapterTitle: title, title, updatedAt: editTime }, strict)),
}, strict);
const diary = diarySchema;

function itemList<T extends TSchema>(item: T) {
  return Type.Object({ items: Type.Array(item, { maxItems: maxLimit }) }, strict);
}

function authorPersona({ description, persona }: { description?: string; persona?: string }) {
  assertStorableText(description, persona);
  if (description !== undefined && persona !== undefined && description !== persona) {
    throw new OperationError(400, 'character_description_conflict', 'Provide the same value for description and persona, or provide one field.');
  }
  const value = description ?? persona;
  return value === undefined || value.trim() ? value : '';
}

function assertDiaryDate(date: string | undefined) {
  if (date === undefined || date === '') return;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (date.startsWith('0000') || !Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new OperationError(400, 'diary_date_invalid', 'Provide a valid calendar date in YYYY-MM-DD form.');
  }
}

const resultLink = { hrefField: 'href', labelField: 'title', revisionField: 'revision' };
const characterResultLink = { hrefField: 'href', labelField: 'name' };

const diaryCreateInput = Type.Object({
  title: optionalDiaryTitle, body: text, diaryDate: optionalDiaryDate, characterId: Type.Optional(id), expectedCharacterRevision: Type.Optional(revision), projectId,
  tags: Type.Optional(diaryTagsSchema),
  sourcePins: Type.Optional(SourcePinsSchema),
}, strict);
type DiaryCreateInput = Static<typeof diaryCreateInput>;

export function createDiaryRecord(db: DatabaseSync, input: DiaryCreateInput) {
  assertStorableText(input.title, input.body);
  assertDiaryDate(input.diaryDate);
  let projectId = input.projectId;
  if (input.characterId === undefined) {
    if (input.expectedCharacterRevision !== undefined) {
      throw new OperationError(400, 'diary_character_required', 'Provide characterId with expectedCharacterRevision.');
    }
  } else {
    if (input.expectedCharacterRevision === undefined) {
      throw new OperationError(400, 'diary_character_revision_required', 'Provide expectedCharacterRevision with characterId.');
    }
    const current = readCharacterRow(db, input.characterId);
    if (current.project_id !== null && projectId !== undefined && current.project_id !== projectId) {
      throw new OperationError(409, 'character_project_mismatch', 'The character belongs to a different project.');
    }
    if (current.revision !== input.expectedCharacterRevision) {
      throw new OperationError(409, 'character_revision_conflict', `Character is at revision ${current.revision}. Read it before creating a diary.`);
    }
    projectId ??= current.project_id ?? undefined;
  }
  if (projectId !== undefined) requireProject(db, projectId);
  const noteId = randomUUID();
  db.prepare(`INSERT INTO library_diaries (note_id, project_id, character_id, character_revision)
    VALUES (?, ?, ?, ?)`).run(noteId, projectId ?? null, input.characterId ?? null, input.expectedCharacterRevision ?? null);
  writeDiaryRevision(db, { ...input, noteId, revision: 1, title: (input.title ?? '').trim(), diaryDate: input.diaryDate ?? '', projectId });
  if (input.tags?.length) writeDiaryTags(db, noteId, input.tags);
  return readDiary(db, noteId);
}

export const libraryOperations = [
  defineOperation({
    id: 'project.create', effect: 'write', description: 'Create a project with a title.',
    inputSchema: Type.Object({ title }, strict), outputSchema: project,
    run(input, { db }) {
      assertStorableText(input.title);
      const result = { projectId: randomUUID(), title: input.title.trim() };
      db.prepare('INSERT INTO library_projects (project_id, title) VALUES (?, ?)').run(result.projectId, result.title);
      return result;
    },
  }),
  defineOperation({
    id: 'project.list', effect: 'read', description: 'List projects in ID order. Set includeProgress for scene counts and the last edited scene (updatedAt in Unix milliseconds).',
    inputSchema: Type.Object({ ...pagination, includeProgress: Type.Optional(Type.Boolean()) }, strict), outputSchema: itemList(book),
    run({ limit = defaultLimit, offset = 0, includeProgress }, { db }) {
      if (includeProgress) {
        const rows = db.prepare(`WITH page AS (
          SELECT project_id, title FROM library_projects ORDER BY project_id LIMIT ? OFFSET ?
        ), scenes AS (
          SELECT c.project_id, c.title AS chapter_title, m.scene_id
          FROM page JOIN story_chapters c USING (project_id) JOIN story_chapter_scenes m USING (chapter_id)
        ), edits AS (
          SELECT s.*, a.updated_at, a.sequence FROM scenes s
          JOIN manuscript_activity a ON a.kind = 'scene' AND a.resource_id = s.scene_id
          UNION ALL
          SELECT s.*, a.updated_at, a.sequence FROM scenes s JOIN story_drafts d USING (scene_id)
          JOIN manuscript_activity a ON a.kind = 'draft' AND a.resource_id = d.draft_id
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY updated_at DESC, sequence DESC) AS position
          FROM edits WHERE updated_at > 0
        )
        SELECT p.*, (SELECT COUNT(*) FROM scenes s WHERE s.project_id = p.project_id) AS scene_count,
          r.scene_id, r.chapter_title, r.updated_at,
          (SELECT title FROM story_scene_revisions WHERE scene_id = r.scene_id ORDER BY revision DESC LIMIT 1) AS scene_title
        FROM page p LEFT JOIN ranked r ON r.project_id = p.project_id AND r.position = 1 ORDER BY p.project_id`)
          .all(limit, offset) as {
            project_id: string; title: string; scene_count: number; scene_id: string | null;
            chapter_title: string; updated_at: number; scene_title: string;
          }[];
        return { items: rows.map(row => ({
          projectId: row.project_id, title: row.title, sceneCount: row.scene_count,
          ...(row.scene_id ? { recentScene: {
            sceneId: row.scene_id, chapterTitle: row.chapter_title, title: row.scene_title, updatedAt: row.updated_at,
          } } : {}),
        })) };
      }
      const rows = db.prepare('SELECT project_id, title FROM library_projects ORDER BY project_id LIMIT ? OFFSET ?')
        .all(limit, offset) as { project_id: string; title: string }[];
      return { items: rows.map(row => ({ projectId: row.project_id, title: row.title })) };
    },
  }),
  ...projectProfileOperations,
  ...projectInventoryOperations,
  defineOperation({
    id: 'character.create', effect: 'write',
    description: 'Create a character with an optional name, description (also accepted as persona), project, and ordered entries. Entry IDs can be omitted and will be assigned. A personal character can be reused across projects.',
    interaction: { resultLink: characterResultLink },
    inputSchema: Type.Object({ ...authorFields, projectId, entries: authorEntries }, strict), outputSchema: character,
    run(input, { db }) {
      assertStorableText(input.name);
      const persona = authorPersona(input) ?? '';
      if (input.projectId !== undefined) requireProject(db, input.projectId);
      const entries = prepareCharacterEntries(db, input.entries ?? []);
      const characterId = randomUUID();
      db.prepare('INSERT INTO library_characters (character_id, project_id) VALUES (?, ?)')
        .run(characterId, input.projectId ?? null);
      writeCharacterRevision(db, characterId, 1, input.name?.trim() ?? '', persona, entries);
      return readCharacter(db, characterId);
    },
  }),
  defineOperation({
    id: 'character.list', effect: 'read',
    description: 'List characters in ID order. Use name for a case-insensitive exact match and projectId to filter by assignment. Omit projectId to search across all assignments and personal characters. Use limit and offset to page through matches and choose a characterId.',
    inputSchema: Type.Object({ name: Type.Optional(characterName), projectId, ...pagination }, strict),
    outputSchema: itemList(character),
    run({ name, projectId, limit = defaultLimit, offset = 0 }, { db }) {
      const conditions: string[] = [];
      const parameters: string[] = [];
      if (name !== undefined) {
        assertStorableText(name);
        conditions.push('r.name_key = ?');
        parameters.push(nameKey(name));
      }
      if (projectId !== undefined) {
        conditions.push('c.project_id = ?');
        parameters.push(projectId);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db.prepare(`${currentCharacters} ${where} ORDER BY c.character_id LIMIT ? OFFSET ?`)
        .all(...parameters, limit, offset) as CharacterRow[];
      return { items: rows.map(row => toCharacter(db, row)) };
    },
  }),
  defineOperation({
    id: 'character.read', effect: 'read',
    description: 'Read the current character and its ordered entries by stable ID. Supply revision for a historical snapshot.',
    interaction: { resultLink: characterResultLink },
    inputSchema: Type.Object({ characterId: id, revision: Type.Optional(revision) }, strict), outputSchema: character,
    run: ({ characterId, revision }, { db }) => readCharacter(db, characterId, revision),
  }),
  defineOperation({
    id: 'character.revise', effect: 'write',
    description: 'Revise a character using the current revision as expectedRevision. Omit fields to keep them, use an empty name or description to clear it, and send entries with their entry IDs to preserve identity. Supplied entries replace the previous entries, including optional role and exportPolicy; omit those entry fields to clear them. Use [] to clear entries.',
    interaction: { resultLink: characterResultLink },
    inputSchema: Type.Object({ characterId: id, expectedRevision: revision, ...authorFields, entries: authorEntries }, strict),
    outputSchema: character,
    run(input, { db }) {
      assertStorableText(input.name);
      const current = readCharacter(db, input.characterId);
      if (current.revision !== input.expectedRevision) {
        throw new OperationError(409, 'character_revision_conflict', `Character is at revision ${current.revision}. Read it before revising.`);
      }
      const previousName = current.authorName ?? '';
      const name = input.name?.trim() ?? previousName;
      const persona = authorPersona(input) ?? current.persona;
      const entries = input.entries === undefined ? current.entries : prepareCharacterEntries(db, input.entries);
      if (previousName === name && current.persona === persona && isDeepStrictEqual(current.entries, entries)) return current;
      writeCharacterRevision(db, input.characterId, current.revision + 1, name, persona, entries);
      return readCharacter(db, input.characterId);
    },
  }),
  defineOperation({
    id: 'character.adopt-entries', effect: 'write',
    description: 'Append only the author-selected entries from exact source or draft passages and pinned judgments. Supply a UTF-16 range (or location) for repeated passages. Identical entries are reused and other character fields are preserved. Supply expectedRevision if the adoption must apply to a particular character revision.',
    interaction: { resultLink: characterResultLink },
    inputSchema: Type.Object({ characterId: id, expectedRevision: Type.Optional(revision), entries: adoptionEntries }, strict),
    outputSchema: character,
    run: (input, { db }) => adoptCharacterEntries(db, input),
  }),
  defineOperation({
    id: 'character.backlinks', effect: 'read',
    description: 'List character entry blocks that link to a source, scene, draft, diary, character or judgment. Filter by target revision, or set currentOnly to return only links in current character versions. Use limit and offset to page.',
    inputSchema: Type.Object({
      kind: resourceKind, id, revision: Type.Optional(revision), currentOnly: Type.Optional(Type.Boolean()), ...pagination,
    }, strict),
    outputSchema: itemList(characterBacklink),
    run(input, { db }) {
      return { items: readCharacterBacklinks(db, input) };
    },
  }),
  defineOperation({
    id: 'diary.create', effect: 'write',
    description: 'Save a record (a diary entry or a quick note). title and diaryDate are optional: omit them or pass "" for an untitled or undated record. The output title then falls back to the first line of the body and untitled is true. When given, diaryDate is YYYY-MM-DD. For a character diary, use character.read and supply both its characterId and current expectedCharacterRevision. An assigned character sets the diary project if omitted. A personal character can be used in any project. To cite sources, provide sourcePins with a sourceId, revision, and exact excerpt from source.read.',
    interaction: { localDateField: 'diaryDate', resultLink },
    inputSchema: diaryCreateInput,
    outputSchema: diary,
    run: (input, { db }) => createDiaryRecord(db, input),
  }),
  defineOperation({
    id: 'diary.read', effect: 'read', description: 'Read the latest diary by its noteId or supply revision to read a historical version. Includes pinned character and linked source versions when present.',
    interaction: { resultLink },
    inputSchema: Type.Object({ noteId: id, revision: Type.Optional(revision) }, strict), outputSchema: diary,
    run: ({ noteId, revision }, { db }) => readDiary(db, noteId, revision),
  }),
  defineOperation({
    id: 'diary.list', effect: 'read',
    description: 'List records (diary entries and quick notes) by most recent edit first, across web, assistants and generation. Filter by projectId, unassignedOnly (universal pool), unusedOnly / usedOnly, tag, or clusterId. Request includeUpdatedAt for Unix milliseconds (0 for unknown).',
    inputSchema: Type.Object({
      projectId,
      unassignedOnly: Type.Optional(Type.Boolean()),
      unusedOnly: Type.Optional(Type.Boolean()),
      usedOnly: Type.Optional(Type.Boolean()),
      tag: Type.Optional(tagSchema),
      clusterId: Type.Optional(id),
      includeUpdatedAt: Type.Optional(Type.Boolean()),
      ...pagination,
    }, strict),
    outputSchema: itemList(Type.Object({ ...diary.properties, updatedAt: Type.Optional(editTime) }, strict)),
    run({ projectId, includeUpdatedAt, unassignedOnly = false, unusedOnly = false, usedOnly = false, tag, clusterId, limit = defaultLimit, offset = 0 }, { db }) {
      if (projectId !== undefined && unassignedOnly) {
        throw new OperationError(400, 'diary_filter_conflict', 'Cannot combine projectId with unassignedOnly.');
      }
      if (unusedOnly && usedOnly) {
        throw new OperationError(400, 'diary_filter_conflict', 'Cannot combine unusedOnly with usedOnly.');
      }
      const conditions: string[] = [];
      const parameters: SQLInputValue[] = [];
      let clusterJoin = '';
      if (clusterId !== undefined) {
        if (!db.prepare('SELECT 1 FROM record_clusters WHERE cluster_id = ?').get(clusterId)) {
          throw new OperationError(404, 'record_cluster_not_found', `Cluster ${clusterId} was not found.`);
        }
        clusterJoin = 'JOIN record_cluster_items ci ON ci.cluster_id = ? AND ci.note_id = d.note_id';
        parameters.push(clusterId);
      }
      if (projectId !== undefined) {
        conditions.push('d.project_id = ?');
        parameters.push(projectId);
      } else if (unassignedOnly) {
        conditions.push('d.project_id IS NULL');
      }
      if (unusedOnly) {
        conditions.push(`NOT ${diaryUsedSql}`);
      } else if (usedOnly) {
        conditions.push(`${diaryUsedSql}`);
      }
      if (tag !== undefined) {
        assertStorableText(tag);
        conditions.push('EXISTS (SELECT 1 FROM library_diary_tags t WHERE t.note_id = d.note_id AND t.tag_key = ?)');
        parameters.push(normalizeTagKey(tag));
      }
      const where = conditions.length ? `AND ${conditions.join(' AND ')}` : '';
      const orderBy = clusterId !== undefined ? 'ci.position ASC, d.note_id ASC' : diaryRecencyOrder;
      const details = includeUpdatedAt ? diaryDetails.replace('SELECT d.note_id', `SELECT ${diaryUpdatedAt} AS updated_at, d.note_id`) : diaryDetails;
      const baseQuery = clusterJoin ? details.replace('JOIN library_diary_revisions', `${clusterJoin} JOIN library_diary_revisions`) : details;
      const rows = db.prepare(`${baseQuery} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
        .all(...parameters, limit, offset) as (DiaryRow & { updated_at?: number })[];
      return { items: rows.map(row => ({ ...toDiary(db, row), ...(includeUpdatedAt ? { updatedAt: row.updated_at } : {}) })) };
    },
  }),
  defineOperation({
    id: 'diary.revise', effect: 'write',
    description: 'Revise a record body, title, and date using its current revision as expectedRevision. Omit title or diaryDate to keep the current value, or pass "" to clear it. When untitled is true the title is derived from the body, so do not send it back as title. The diary keeps its project and character pin. Omit sourcePins to carry the old pins forward, or provide a replacement list. Use [] to clear pins from the new revision.',
    interaction: { localDateField: 'diaryDate', resultLink },
    inputSchema: Type.Object({
      noteId: id, title: optionalDiaryTitle, body: text, diaryDate: optionalDiaryDate, expectedRevision: revision, sourcePins: Type.Optional(SourcePinsSchema),
    }, strict),
    outputSchema: diary,
    run(input, { db }) {
      assertStorableText(input.title, input.body);
      assertDiaryDate(input.diaryDate);
      const current = readDiary(db, input.noteId);
      if (current.revision !== input.expectedRevision) {
        throw new OperationError(409, 'diary_revision_conflict', `Diary is at revision ${current.revision}. Read it before revising.`);
      }
      const storedTitle = current.untitled ? '' : current.title;
      const title = input.title === undefined ? storedTitle : input.title.trim();
      const diaryDate = input.diaryDate ?? current.diaryDate ?? '';
      const previousPins = (current.sourcePins ?? []).map(({ href: _, ...pin }) => pin);
      const sourcePins = input.sourcePins ?? previousPins;
      const samePins = isDeepStrictEqual(sourcePins, previousPins);
      if (title === storedTitle && input.body === current.body && diaryDate === (current.diaryDate ?? '') && samePins) return current;
      writeDiaryRevision(db, { ...input, revision: current.revision + 1, title, diaryDate, projectId: current.projectId, sourcePins });
      moveAnnotations(db, current.noteId, current.revision + 1, current.body, input.body);
      return readDiary(db, input.noteId);
    },
  }),
  defineOperation({
    id: 'diary.backlinks', effect: 'read',
    description: 'List the scenes, candidate drafts and character entries that cite a record (diary entry or quick note). current is true when the citation is in the latest revision of that scene, draft or character. adopted marks an exact draft revision currently selected by its scene, including older revisions. projectId denotes current chapter placement. Filter by the cited record revision, or set currentOnly to return only current citations. Page with limit and nextOffset.',
    inputSchema: Type.Object({ noteId: id, revision: Type.Optional(revision), currentOnly: Type.Optional(Type.Boolean()), ...pagination }, strict),
    outputSchema: Type.Object({
      items: Type.Array(Type.Object({
        kind: Type.Union([Type.Literal('scene'), Type.Literal('draft'), Type.Literal('character')]),
        id, revision, title: Type.String({ maxLength: 300 }), href: Type.String(), recordRevision: revision,
        excerpt: Type.Optional(Type.String()), current: Type.Boolean(),
        adopted: Type.Optional(Type.Literal(true)), projectId: Type.Optional(id),
      }, strict), { maxItems: maxLimit }),
      nextOffset: Type.Optional(Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
    }, strict),
    run: (input, { db }) => readRecordBacklinks(db, input),
  }),
  ...recordStudioOperations,
  ...annotationOperations,
];
