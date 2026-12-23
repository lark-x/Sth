import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import type { SourcePin } from '../sources/contracts.ts';
import { readSourcePins, writeSourcePins } from '../sources/pins.ts';
import type { CharacterBlock, CharacterEntry } from './character-contracts.ts';
import { characterEntryMetaDDL } from './character-entry-meta.ts';
import { readDiaryTags, recordStudioDDL } from './record-studio-storage.ts';
import { annotationDDL } from '../annotations/schema.ts';

/**
 * 稿件最近编辑表。记录列表按它排序，所以随资料库一起建表；
 * 场景、候选稿与记录的写入触发器和旧数据回填仍由 manuscripts.ts 负责。
 * SQL 文本与原先 manuscripts.ts 中的定义逐字相同，已有数据库不受影响。
 */
export const manuscriptActivityDDL = `
CREATE TABLE IF NOT EXISTS manuscript_activity (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('diary', 'scene', 'draft')),
  resource_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  UNIQUE (kind, resource_id)
) STRICT;
CREATE INDEX IF NOT EXISTS manuscript_activity_by_updated ON manuscript_activity(updated_at DESC, sequence DESC);
`;

/**
 * 场景与候选稿对记录（日记与随手记）的引用。引用方没有外键，因为资料库表先于故事表建立；
 * 已有数据库由 database.ts 在启动时补建，SQL 文本与新库相同。
 */
export const recordPinsDDL = `
CREATE TABLE IF NOT EXISTS record_pins (
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('scene', 'draft')),
  owner_id TEXT NOT NULL,
  owner_revision INTEGER NOT NULL CHECK (owner_revision BETWEEN 1 AND 9007199254740991),
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 19),
  note_id TEXT NOT NULL,
  note_revision INTEGER NOT NULL,
  excerpt TEXT,
  PRIMARY KEY (owner_kind, owner_id, owner_revision, position),
  UNIQUE (owner_kind, owner_id, owner_revision, note_id),
  FOREIGN KEY (note_id, note_revision) REFERENCES library_diary_revisions(note_id, revision)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS record_pins_by_record ON record_pins(note_id, note_revision);
`;

/** 记录按最近一次编辑倒序（网页、助手与生成写入都会更新）；没有编辑时间的旧记录按创建顺序靠后。library_diaries 的别名须为 d。 */
export const diaryUpdatedAt = `COALESCE((SELECT a.updated_at FROM manuscript_activity a WHERE a.kind = 'diary' AND a.resource_id = d.note_id), 0)`;
export const diaryRecencyOrder = `${diaryUpdatedAt} DESC,
  COALESCE((SELECT a.sequence FROM manuscript_activity a WHERE a.kind = 'diary' AND a.resource_id = d.note_id), 0) DESC, d.rowid DESC`;

/**
 * 记录是否已编入故事：被任何内容的当前修订引用即算已编入，包括人物条目、场景和候选稿。
 * 只看当前修订：引用方改版去掉引用后，记录重新算作未编入。library_diaries 的别名须为 d。
 */
export const diaryUsedSql = `(EXISTS (SELECT 1 FROM library_character_entry_blocks b
  WHERE b.resource_kind = 'diary' AND b.resource_id = d.note_id
    AND b.character_revision = (SELECT MAX(revision) FROM library_character_revisions WHERE character_id = b.character_id))
  OR EXISTS (SELECT 1 FROM record_pins p WHERE p.note_id = d.note_id AND (
    (p.owner_kind = 'scene' AND p.owner_revision = (SELECT MAX(revision) FROM story_scene_revisions WHERE scene_id = p.owner_id))
    OR (p.owner_kind = 'draft' AND (
      p.owner_revision = (SELECT MAX(revision) FROM story_draft_revisions WHERE draft_id = p.owner_id)
      OR EXISTS (SELECT 1 FROM story_drafts dft JOIN story_scene_revisions live ON live.scene_id = dft.scene_id
        WHERE dft.draft_id = p.owner_id AND live.revision = (SELECT MAX(revision) FROM story_scene_revisions WHERE scene_id = dft.scene_id)
          AND live.adopted_draft_id = p.owner_id AND live.adopted_draft_revision = p.owner_revision))))))`;

export const libraryDDL = `
CREATE TABLE IF NOT EXISTS library_projects (
  project_id TEXT PRIMARY KEY,
  title TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS library_characters (
  character_id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES library_projects(project_id)
) STRICT;

CREATE TABLE IF NOT EXISTS library_character_revisions (
  character_id TEXT NOT NULL REFERENCES library_characters(character_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  persona TEXT NOT NULL,
  PRIMARY KEY (character_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS library_character_entries (
  character_id TEXT NOT NULL,
  character_revision INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  entry_id TEXT NOT NULL,
  label TEXT NOT NULL,
  PRIMARY KEY (character_id, character_revision, position),
  UNIQUE (character_id, character_revision, entry_id),
  FOREIGN KEY (character_id, character_revision) REFERENCES library_character_revisions(character_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS library_character_entry_blocks (
  character_id TEXT NOT NULL,
  character_revision INTEGER NOT NULL,
  entry_position INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  block_json TEXT NOT NULL CHECK (json_valid(block_json) AND json_type(block_json) = 'object'),
  resource_kind TEXT GENERATED ALWAYS AS (json_extract(block_json, '$.kind')) VIRTUAL,
  resource_id TEXT GENERATED ALWAYS AS (json_extract(block_json, '$.id')) VIRTUAL,
  resource_revision INTEGER GENERATED ALWAYS AS (json_extract(block_json, '$.revision')) VIRTUAL,
  PRIMARY KEY (character_id, character_revision, entry_position, position),
  FOREIGN KEY (character_id, character_revision, entry_position)
    REFERENCES library_character_entries(character_id, character_revision, position)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS library_character_blocks_by_resource
  ON library_character_entry_blocks(resource_kind, resource_id, resource_revision) WHERE resource_kind IS NOT NULL;

CREATE TABLE IF NOT EXISTS library_diaries (
  note_id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES library_projects(project_id),
  character_id TEXT,
  character_revision INTEGER,
  CHECK ((character_id IS NULL) = (character_revision IS NULL)),
  FOREIGN KEY (character_id, character_revision)
    REFERENCES library_character_revisions(character_id, revision)
) STRICT;

CREATE TABLE IF NOT EXISTS library_diary_revisions (
  note_id TEXT NOT NULL REFERENCES library_diaries(note_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  diary_date TEXT NOT NULL,
  has_source_pins INTEGER NOT NULL CHECK (has_source_pins IN (0, 1)),
  PRIMARY KEY (note_id, revision)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS library_characters_by_project ON library_characters(project_id, character_id);
CREATE INDEX IF NOT EXISTS library_character_revisions_by_name ON library_character_revisions(name_key, character_id);
CREATE INDEX IF NOT EXISTS library_diary_revisions_by_date ON library_diary_revisions(diary_date DESC, note_id);
CREATE INDEX IF NOT EXISTS library_diaries_by_project ON library_diaries(project_id, note_id);
` + characterEntryMetaDDL + manuscriptActivityDDL + recordPinsDDL + recordStudioDDL + annotationDDL;

const characterRevisions = `
  SELECT c.character_id, c.project_id, r.name, r.name_key, r.persona, r.revision
  FROM library_characters c
  JOIN library_character_revisions r ON r.character_id = c.character_id`;

export const currentCharacters = `${characterRevisions}
  AND r.revision = (SELECT MAX(revision) FROM library_character_revisions WHERE character_id = c.character_id)`;

/**
 * 记录（日记与随手记）的显示标题：作者填了标题就用标题，否则取正文第一行的前 40 个字符。
 * 所有读取记录标题的 SQL 都用这个表达式，保证列表、反查、来源追踪和导出显示一致。
 * 不依赖模块级常量，避免循环导入时取到未初始化的值。
 */
export function diaryTitleSql(alias: string) {
  const blank = `' ' || char(9, 10, 13, 160, 12288)`;
  const body = `ltrim(${alias}.body, ${blank})`;
  const firstLine = `trim(substr(${body}, 1, instr(${body} || char(10), char(10)) - 1), ${blank})`;
  return `CASE WHEN trim(${alias}.title, ${blank}) <> '' THEN ${alias}.title ELSE COALESCE(NULLIF(substr(${firstLine}, 1, 40), ''), '无标题记录') END`;
}

/** 与 diaryTitleSql 相同的规则，供写入时（例如来源引用的归属标题）在 TypeScript 里使用。 */
export function diaryDisplayTitle(title: string, body: string) {
  if (title.trim()) return title;
  const line = body.replace(/^\s+/u, '').split('\n', 1)[0]!.trim();
  return [...line].slice(0, 40).join('') || '无标题记录';
}

const diaryRevisions = `
  SELECT d.note_id, ${diaryTitleSql('v')} AS title, v.title AS stored_title, v.body, v.diary_date, v.revision, v.has_source_pins, d.project_id,
    c.character_id, c.name AS character_name, c.revision AS character_revision
  FROM library_diaries d
  JOIN library_diary_revisions v ON v.note_id = d.note_id
  LEFT JOIN library_character_revisions c ON c.character_id = d.character_id AND c.revision = d.character_revision
`;

export const diaryDetails = `${diaryRevisions}
  WHERE v.revision = (SELECT MAX(revision) FROM library_diary_revisions WHERE note_id = d.note_id)
`;

export type CharacterRow = {
  character_id: string;
  project_id: string | null;
  name: string;
  persona: string;
  revision: number;
};

export type DiaryRow = {
  note_id: string;
  title: string;
  stored_title: string;
  body: string;
  diary_date: string;
  revision: number;
  has_source_pins: 0 | 1;
  project_id: string | null;
} & (
  | { character_id: null; character_name: null; character_revision: null }
  | { character_id: string; character_name: string; character_revision: number }
);

export function assertStorableText(...values: (string | undefined)[]) {
  // Node SQLite truncates text at NUL on read and replaces unpaired UTF-16 surrogates on write.
  if (values.some(value => value !== undefined && /[\0\p{Surrogate}]/u.test(value))) {
    throw new OperationError(400, 'library_invalid_text', 'Provide well-formed text without NUL characters.');
  }
}

export function displayCharacterName(name: string) {
  return name || '未命名角色';
}

function characterHref(characterId: string, revision?: number) {
  const path = `/characters/${encodeURIComponent(characterId)}`;
  return revision === undefined ? path : `${path}?revision=${revision}`;
}

export function toCharacterLink(row: Omit<CharacterRow, 'persona'>, historical = false) {
  return {
    characterId: row.character_id,
    name: displayCharacterName(row.name),
    revision: row.revision,
    href: characterHref(row.character_id, historical ? row.revision : undefined),
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
  };
}

export function toCharacter(db: DatabaseSync, row: CharacterRow, historical = false) {
  const rows = db.prepare(`SELECT e.entry_id, e.label, b.block_json, m.role, m.export_policy FROM library_character_entries e
    LEFT JOIN library_character_entry_meta m ON m.character_id = e.character_id
      AND m.character_revision = e.character_revision AND m.entry_id = e.entry_id
    LEFT JOIN library_character_entry_blocks b ON b.character_id = e.character_id
      AND b.character_revision = e.character_revision AND b.entry_position = e.position
    WHERE e.character_id = ? AND e.character_revision = ? ORDER BY e.position, b.position`)
    .all(row.character_id, row.revision) as { entry_id: string; label: string; block_json: string | null;
      role: CharacterEntry['role'] | null; export_policy: CharacterEntry['exportPolicy'] | null }[];
  const entries = new Map<string, CharacterEntry>();
  for (const { entry_id, label, block_json, role, export_policy } of rows) {
    let entry = entries.get(entry_id);
    if (!entry) {
      entry = { entryId: entry_id, label, blocks: [],
        ...(role == null ? {} : { role }), ...(export_policy == null ? {} : { exportPolicy: export_policy }) };
      entries.set(entry_id, entry);
    }
    if (block_json !== null) entry.blocks.push(JSON.parse(block_json) as CharacterBlock);
  }
  return {
    ...toCharacterLink(row, historical),
    ...(row.name === '' ? {} : { authorName: row.name }),
    ...(row.persona === '' ? {} : { description: row.persona }),
    persona: row.persona,
    entries: [...entries.values()],
  };
}

function diaryHref(noteId: string, revision?: number) {
  const path = `/diaries/${encodeURIComponent(noteId)}`;
  return revision === undefined ? path : `${path}?revision=${revision}`;
}

export function toDiary(db: DatabaseSync, row: DiaryRow, historical = false) {
  const tags = readDiaryTags(db, row.note_id);
  return {
    noteId: row.note_id,
    title: row.title,
    ...(row.stored_title.trim() === '' ? { untitled: true as const } : {}),
    body: row.body,
    ...(row.diary_date === '' ? {} : { diaryDate: row.diary_date }),
    revision: row.revision,
    href: diaryHref(row.note_id, historical ? row.revision : undefined),
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    ...(tags.length === 0 ? {} : { tags }),
    ...(row.character_id === null ? {} : {
      character: { characterId: row.character_id, name: displayCharacterName(row.character_name), revision: row.character_revision },
    }),
    ...(row.has_source_pins === 0 ? {} : {
      sourcePins: readSourcePins(db, { kind: 'diary', id: row.note_id, revision: row.revision }),
    }),
  };
}

export function requireProject(db: DatabaseSync, projectId: string) {
  if (!db.prepare('SELECT 1 FROM library_projects WHERE project_id = ?').get(projectId)) {
    throw new OperationError(404, 'project_not_found', `Project ${projectId} was not found.`);
  }
}

export function readCharacterRow(db: DatabaseSync, characterId: string, revision?: number) {
  const row = (revision === undefined
    ? db.prepare(`${currentCharacters} WHERE c.character_id = ?`).get(characterId)
    : db.prepare(`${characterRevisions} WHERE c.character_id = ? AND r.revision = ?`).get(characterId, revision)) as CharacterRow | undefined;
  if (row) return row;
  if (revision !== undefined && db.prepare('SELECT 1 FROM library_characters WHERE character_id = ?').get(characterId)) {
    throw new OperationError(404, 'character_revision_not_found', `Character ${characterId} has no revision ${revision}.`);
  }
  throw new OperationError(404, 'character_not_found', `Character ${characterId} was not found.`);
}

export function readCharacter(db: DatabaseSync, characterId: string, revision?: number) {
  return toCharacter(db, readCharacterRow(db, characterId, revision), revision !== undefined);
}

export function nameKey(name: string) {
  return name.trim().normalize().toLowerCase();
}

export function writeCharacterRevision(
  db: DatabaseSync, characterId: string, revision: number, name: string, persona: string, entries: readonly CharacterEntry[],
) {
  db.prepare(`INSERT INTO library_character_revisions (character_id, revision, name, name_key, persona)
    VALUES (?, ?, ?, ?, ?)`).run(characterId, revision, name, nameKey(displayCharacterName(name)), persona);
  if (entries.length === 0) return;
  const insertEntry = db.prepare(`INSERT INTO library_character_entries
    (character_id, character_revision, position, entry_id, label) VALUES (?, ?, ?, ?, ?)`);
  const insertBlock = db.prepare(`INSERT INTO library_character_entry_blocks
    (character_id, character_revision, entry_position, position, block_json) VALUES (?, ?, ?, ?, ?)`);
  const insertMeta = db.prepare(`INSERT INTO library_character_entry_meta
    (character_id, character_revision, entry_id, role, export_policy) VALUES (?, ?, ?, ?, ?)`);
  entries.forEach(({ entryId, label, blocks, role, exportPolicy }, position) => {
    insertEntry.run(characterId, revision, position, entryId, label);
    if (role !== undefined || exportPolicy !== undefined) insertMeta.run(characterId, revision, entryId, role ?? null, exportPolicy ?? null);
    blocks.forEach((block, blockIndex) => insertBlock.run(characterId, revision, position, blockIndex, JSON.stringify(block)));
  });
}

export function readDiary(db: DatabaseSync, noteId: string, revision?: number) {
  const row = revision === undefined
    ? db.prepare(`${diaryDetails} AND d.note_id = ?`).get(noteId)
    : db.prepare(`${diaryRevisions} WHERE d.note_id = ? AND v.revision = ?`).get(noteId, revision);
  if (!row) {
    if (revision !== undefined && db.prepare('SELECT 1 FROM library_diaries WHERE note_id = ?').get(noteId)) {
      throw new OperationError(404, 'diary_revision_not_found', `Diary ${noteId} has no revision ${revision}.`);
    }
    throw new OperationError(404, 'diary_not_found', `Diary ${noteId} was not found.`);
  }
  return toDiary(db, row as DiaryRow, revision !== undefined);
}

export function writeDiaryRevision(db: DatabaseSync, fields: {
  noteId: string; revision: number; title: string; body: string; diaryDate: string; projectId?: string;
  sourcePins?: readonly SourcePin[];
}) {
  const { noteId, revision, title, body, diaryDate, projectId, sourcePins = [] } = fields;
  db.prepare(`INSERT INTO library_diary_revisions (note_id, revision, title, body, diary_date, has_source_pins)
    VALUES (?, ?, ?, ?, ?, ?)`).run(noteId, revision, title, body, diaryDate, Number(sourcePins.length > 0));
  if (sourcePins.length > 0) {
    writeSourcePins(db, { kind: 'diary', id: noteId, revision, title: diaryDisplayTitle(title, body), href: diaryHref(noteId, revision), projectId }, sourcePins);
  }
}
