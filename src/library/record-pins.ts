import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import type { LinkedRecordPin, RecordPin } from './record-pin-contracts.ts';
import { assertStorableText, diaryTitleSql, readDiary } from './storage.ts';

export type RecordPinOwner = { kind: 'scene' | 'draft'; id: string; revision: number };

const recordHref = (noteId: string, revision: number) => `/diaries/${encodeURIComponent(noteId)}?revision=${revision}`;

/** 去掉读取时附加的 title 与 href，得到可写回的引用。 */
export function plainRecordPins(pins?: readonly LinkedRecordPin[]): RecordPin[] {
  return (pins ?? []).map(({ noteId, revision, excerpt }) => ({ noteId, revision, ...(excerpt === undefined ? {} : { excerpt }) }));
}

/** 与引用方的修订在同一事务里写入；每条记录在一个修订里只引用一次，摘录必须逐字出现在所引用的修订中。 */
export function writeRecordPins(db: DatabaseSync, owner: RecordPinOwner, pins: readonly RecordPin[]) {
  if (pins.length === 0) return;
  if (!db.isTransaction) {
    throw new OperationError(500, 'record_pin_transaction_required', 'Persist record pins in the owner revision transaction.');
  }
  const seen = new Set<string>();
  const readBody = db.prepare('SELECT body FROM library_diary_revisions WHERE note_id = ? AND revision = ?');
  const insert = db.prepare(`INSERT INTO record_pins
    (owner_kind, owner_id, owner_revision, position, note_id, note_revision, excerpt) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  pins.forEach((pin, position) => {
    assertStorableText(pin.noteId, pin.excerpt);
    if (seen.has(pin.noteId)) {
      throw new OperationError(400, 'record_pin_duplicate', `Record ${pin.noteId} is cited more than once in this revision.`);
    }
    seen.add(pin.noteId);
    const row = readBody.get(pin.noteId, pin.revision) as { body: string } | undefined;
    if (!row) throw new OperationError(404, 'record_revision_not_found', `Record ${pin.noteId} has no revision ${pin.revision}.`);
    if (pin.excerpt !== undefined && !row.body.includes(pin.excerpt)) {
      throw new OperationError(400, 'record_excerpt_mismatch', `The excerpt does not match record ${pin.noteId} at revision ${pin.revision}.`);
    }
    insert.run(owner.kind, owner.id, owner.revision, position, pin.noteId, pin.revision, pin.excerpt ?? null);
  });
}

export function readRecordPins(db: DatabaseSync, owner: RecordPinOwner): LinkedRecordPin[] {
  const rows = db.prepare(`SELECT p.note_id, p.note_revision, p.excerpt, ${diaryTitleSql('v')} AS title
    FROM record_pins p JOIN library_diary_revisions v ON v.note_id = p.note_id AND v.revision = p.note_revision
    WHERE p.owner_kind = ? AND p.owner_id = ? AND p.owner_revision = ? ORDER BY p.position`)
    .all(owner.kind, owner.id, owner.revision) as { note_id: string; note_revision: number; excerpt: string | null; title: string }[];
  return rows.map(row => ({
    noteId: row.note_id, revision: row.note_revision, ...(row.excerpt === null ? {} : { excerpt: row.excerpt }),
    title: row.title, href: recordHref(row.note_id, row.note_revision),
  }));
}

type BacklinkRow = {
  kind: 'scene' | 'draft' | 'character'; id: string; revision: number; title: string;
  record_revision: number; excerpt: string | null; current: 0 | 1; adopted: number | null; project_id: string | null;
};

const backlinkQuery = `
SELECT links.*, chapter.project_id FROM (
  SELECT 'scene' AS kind, p.owner_id AS id, p.owner_revision AS revision, r.title AS title, p.note_revision AS record_revision,
    p.excerpt AS excerpt, (p.owner_revision = (SELECT MAX(revision) FROM story_scene_revisions WHERE scene_id = p.owner_id)) AS current,
    p.owner_id AS scene_id, 0 AS adopted
  FROM record_pins p JOIN story_scene_revisions r ON r.scene_id = p.owner_id AND r.revision = p.owner_revision
  WHERE p.owner_kind = 'scene' AND p.note_id = $noteId
  UNION ALL
  SELECT 'draft', p.owner_id, p.owner_revision, r.title, p.note_revision, p.excerpt,
    (p.owner_revision = (SELECT MAX(revision) FROM story_draft_revisions WHERE draft_id = p.owner_id)), r.scene_id,
    (s.adopted_draft_id = r.draft_id AND s.adopted_draft_revision = r.revision)
  FROM record_pins p JOIN story_draft_revisions r ON r.draft_id = p.owner_id AND r.revision = p.owner_revision
  JOIN story_scene_revisions s ON s.scene_id = r.scene_id
    AND s.revision = (SELECT MAX(revision) FROM story_scene_revisions WHERE scene_id = r.scene_id)
  WHERE p.owner_kind = 'draft' AND p.note_id = $noteId
  UNION ALL
  SELECT DISTINCT 'character', b.character_id, b.character_revision, COALESCE(NULLIF(c.name, ''), '未命名角色'), b.resource_revision,
    json_extract(b.block_json, '$.excerpt'),
    (b.character_revision = (SELECT MAX(revision) FROM library_character_revisions WHERE character_id = b.character_id)), NULL, 0
  FROM library_character_entry_blocks b
    JOIN library_character_revisions c ON c.character_id = b.character_id AND c.revision = b.character_revision
  WHERE b.resource_kind = 'diary' AND b.resource_id = $noteId
) AS links
LEFT JOIN story_chapter_scenes placement ON placement.scene_id = links.scene_id
LEFT JOIN story_chapters chapter ON chapter.chapter_id = placement.chapter_id
WHERE ($revision IS NULL OR record_revision = $revision) AND ($currentOnly = 0 OR current = 1)
ORDER BY current DESC, adopted IS 1 DESC, kind, id, links.revision DESC, record_revision, excerpt LIMIT $limit OFFSET $offset`;

const backlinkHref = (kind: BacklinkRow['kind'], id: string, revision: number) =>
  `/${kind === 'scene' ? 'scenes' : kind === 'draft' ? 'drafts' : 'characters'}/${encodeURIComponent(id)}?revision=${revision}`;

/** 一条记录被哪些场景、候选稿和人物条目引用；current 表示引用出现在该对象的当前修订里。 */
export function readRecordBacklinks(db: DatabaseSync, options: {
  noteId: string; revision?: number; currentOnly?: boolean; limit?: number; offset?: number;
}) {
  const { noteId, revision, currentOnly = false, limit = 20, offset = 0 } = options;
  assertStorableText(noteId);
  readDiary(db, noteId, revision);
  const rows = db.prepare(backlinkQuery).all({
    $noteId: noteId, $revision: revision ?? null, $currentOnly: Number(currentOnly), $limit: limit + 1, $offset: offset,
  }) as BacklinkRow[];
  const items = rows.slice(0, limit).map(row => ({
    kind: row.kind, id: row.id, revision: row.revision, title: row.title, href: backlinkHref(row.kind, row.id, row.revision),
    recordRevision: row.record_revision, ...(row.excerpt === null ? {} : { excerpt: row.excerpt }), current: row.current === 1,
    ...(row.adopted ? { adopted: true as const } : {}),
    ...(row.project_id ? { projectId: row.project_id } : {}),
  }));
  return rows.length > limit ? { items, nextOffset: offset + limit } : { items };
}
