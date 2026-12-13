import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import {
  autoRelatedItemSchema,
  clusterDetailSchema,
  clusterSummarySchema,
  diarySchema,
  diaryTagsSchema,
  diaryTitle,
  linkedDiaryItemSchema,
  recordId,
  recordLinkSchema,
  recordRevision,
  strict,
  type AutoRelatedItem,
  type ClusterDetail,
  type ClusterSummary,
  type LinkedDiaryItem,
  type RecordLink,
} from './record-studio-contracts.ts';
import {
  normalizeTagKey,
  readDiaryTags,
  resolveRecordActor,
  tableExists,
  writeDiaryTags,
} from './record-studio-storage.ts';
import {
  assertStorableText,
  currentCharacters,
  diaryDetails,
  diaryRecencyOrder,
  diaryUsedSql,
  readCharacterRow,
  readDiary,
  requireProject,
  toDiary,
  type DiaryRow,
} from './storage.ts';

type LinkRow = {
  link_id: string;
  note_a_id: string;
  note_b_id: string;
  status: 'confirmed' | 'suggested' | 'dismissed';
  reason: string;
  actor_kind: 'human' | 'harness';
  actor_label: string;
  created_at: string;
  updated_at: string;
};

type ClusterRow = {
  cluster_id: string;
  title: string;
  summary: string;
  project_id: string | null;
  revision: number;
  actor_kind: 'human' | 'harness';
  actor_label: string;
  created_at: string;
  updated_at: string;
  item_count?: number;
};

const STOP_CHARS = new Set(
  Array.from('的了着过在是和与有没不也很都就又才被把给从向到于对为说想看去来人我你他她它这那哪怎吗呢吧啊嘛个上中下里'),
);
const STOP_BIGRAMS = new Set([
  '的是', '也是', '就是', '不是', '还是', '可是', '但是', '而且', '如果', '因为', '所以', '虽然', '或者', '已经',
  '可以', '能够', '应该', '需要', '必须', '开始', '然后', '不过', '一下', '一些', '一个', '一种', '一样', '一直',
  '这样', '那样', '这么', '那么', '这里', '那里', '自己', '我们', '你们', '他们', '她们', '它们', '时候', '事情',
  '什么', '怎么', '为什么', '哪里', '不知', '知道', '觉得', '感觉', '发现', '看见', '听到', '没有', '起来', '出来',
  '回来', '回去', '过来', '过去', '下来', '下去',
]);
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'was', 'were', 'are', 'but', 'not',
  'you', 'his', 'her', 'she', 'him', 'its', 'they', 'them', 'what', 'when', 'where', 'will', 'would', 'could',
]);

function excerptText(body: string, maxChars = 120): string {
  const flat = body.replace(/\s+/gu, ' ').trim();
  const chars = [...flat];
  return chars.length <= maxChars ? flat : `${chars.slice(0, maxChars).join('')}…`;
}

function toRecordLink(row: LinkRow): RecordLink {
  return {
    linkId: row.link_id,
    noteAId: row.note_a_id,
    noteBId: row.note_b_id,
    status: row.status,
    reason: row.reason,
    actorKind: row.actor_kind,
    actorLabel: row.actor_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toClusterSummary(row: ClusterRow, itemCount = Number(row.item_count ?? 0)): ClusterSummary {
  return {
    clusterId: row.cluster_id,
    title: row.title,
    summary: row.summary,
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    revision: row.revision,
    itemCount,
    actorKind: row.actor_kind,
    actorLabel: row.actor_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readClusterRow(db: DatabaseSync, clusterId: string): ClusterRow {
  const row = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM record_cluster_items ci WHERE ci.cluster_id = c.cluster_id) AS item_count
       FROM record_clusters c WHERE c.cluster_id = ?`,
    )
    .get(clusterId) as ClusterRow | undefined;
  if (!row) {
    throw new OperationError(404, 'record_cluster_not_found', `Cluster ${clusterId} was not found.`);
  }
  return row;
}

function readClusterDetail(db: DatabaseSync, clusterId: string): ClusterDetail {
  const cluster = readClusterRow(db, clusterId);
  const rows = db
    .prepare(
      `SELECT d.note_id, ${toDiarySqlColumns('d', 'v')}, ci.position, ci.note, ci.added_at,
              (${diaryUsedSql}) AS is_used
       FROM record_cluster_items ci
       JOIN library_diaries d ON d.note_id = ci.note_id
       JOIN library_diary_revisions v ON v.note_id = d.note_id
         AND v.revision = (SELECT MAX(rv.revision) FROM library_diary_revisions rv WHERE rv.note_id = d.note_id)
       LEFT JOIN library_character_revisions c ON c.character_id = d.character_id AND c.revision = d.character_revision
       WHERE ci.cluster_id = ?
       ORDER BY ci.position ASC, ci.note_id ASC`,
    )
    .all(clusterId) as (DiaryRow & { position: number; note: string; added_at: string; is_used: 0 | 1 })[];

  const items = rows.map(row => {
    const diary = toDiary(db, row);
    return {
      noteId: diary.noteId,
      title: diary.title,
      ...(diary.untitled ? { untitled: true as const } : {}),
      excerpt: excerptText(diary.body),
      ...(diary.diaryDate ? { diaryDate: diary.diaryDate } : {}),
      ...(diary.projectId ? { projectId: diary.projectId } : {}),
      ...(diary.tags ? { tags: diary.tags } : {}),
      revision: diary.revision,
      href: diary.href,
      position: row.position,
      note: row.note,
      used: Boolean(row.is_used),
      addedAt: row.added_at,
    };
  });

  return {
    ...toClusterSummary(cluster, items.length),
    items,
  };
}

function toDiarySqlColumns(_diaryAlias: string, _revAlias: string): string {
  // Helper matching storage.ts diaryRevisions selection without exporting raw internal expressions.
  return `CASE WHEN trim(v.title, ' ' || char(9, 10, 13, 160, 12288)) <> '' THEN v.title ELSE COALESCE(NULLIF(substr(trim(substr(ltrim(v.body, ' ' || char(9, 10, 13, 160, 12288)), 1, instr(ltrim(v.body, ' ' || char(9, 10, 13, 160, 12288)) || char(10), char(10)) - 1), ' ' || char(9, 10, 13, 160, 12288)), 1, 40), ''), '无标题记录') END AS title,
    v.title AS stored_title, v.body, v.diary_date, v.revision, v.has_source_pins, d.project_id,
    c.character_id, c.name AS character_name, c.revision AS character_revision`;
}

function extractTokens(text: string): { cjk: Set<string>; latin: Set<string> } {
  const cjk = new Set<string>();
  const latin = new Set<string>();
  for (const match of text.matchAll(/\p{Script=Han}{2,}/gu)) {
    const chars = [...match[0]];
    for (let i = 0; i < chars.length - 1; i++) {
      const a = chars[i]!;
      const b = chars[i + 1]!;
      const bg = a + b;
      if (STOP_BIGRAMS.has(bg) || (STOP_CHARS.has(a) && STOP_CHARS.has(b))) continue;
      cjk.add(bg);
    }
  }
  for (const match of text.matchAll(/[A-Za-z0-9]{3,}/g)) {
    const token = match[0].toLowerCase();
    if (!STOP_WORDS.has(token)) latin.add(token);
  }
  return { cjk, latin };
}

function summarizeMatchedTerms(matchedCjk: string[], matchedLatin: string[], selfText: string, candText: string): string[] {
  // Collapse overlapping CJK 2-grams when they form a contiguous phrase shared by both notes.
  const remaining = new Set(matchedCjk);
  const phrases: string[] = [];
  for (const bg of matchedCjk) {
    if (!remaining.has(bg)) continue;
    let phrase = bg;
    remaining.delete(bg);
    let grew = true;
    while (grew) {
      grew = false;
      for (const candidate of [...remaining]) {
        if (candidate[0] === phrase[phrase.length - 1]) {
          const extended = phrase + candidate.slice(1);
          if (selfText.includes(extended) && candText.includes(extended)) {
            phrase = extended;
            remaining.delete(candidate);
            grew = true;
            break;
          }
        }
        if (candidate[candidate.length - 1] === phrase[0]) {
          const extended = candidate.slice(0, -1) + phrase;
          if (selfText.includes(extended) && candText.includes(extended)) {
            phrase = extended;
            remaining.delete(candidate);
            grew = true;
            break;
          }
        }
      }
    }
    phrases.push(phrase);
  }
  phrases.sort((a, b) => [...b].length - [...a].length);
  return [...phrases, ...matchedLatin].slice(0, 4);
}

function loadNamedRefsInSelf(db: DatabaseSync, selfTextLower: string): { lower: string; name: string }[] {
  const found = new Map<string, string>();
  const charRows = db.prepare(`SELECT r.name FROM (${currentCharacters}) r WHERE trim(r.name) <> ''`).all() as {
    name: string;
  }[];
  for (const row of charRows) {
    const name = row.name.trim();
    if ([...name].length < 2) continue;
    const lower = name.toLowerCase();
    if (selfTextLower.includes(lower) && !found.has(lower)) found.set(lower, name);
  }
  if (tableExists(db, 'entity_revisions') && tableExists(db, 'entities')) {
    const entRows = db
      .prepare(
        `SELECT r.name FROM entities e
         JOIN entity_revisions r ON r.entity_id = e.entity_id
           AND r.revision = (SELECT MAX(v.revision) FROM entity_revisions v WHERE v.entity_id = e.entity_id)
         WHERE trim(r.name) <> ''`,
      )
      .all() as { name: string }[];
    for (const row of entRows) {
      const name = row.name.trim();
      if ([...name].length < 2) continue;
      const lower = name.toLowerCase();
      if (selfTextLower.includes(lower) && !found.has(lower)) found.set(lower, name);
    }
  }
  return [...found.entries()].map(([lower, name]) => ({ lower, name }));
}

function readClustersForNote(db: DatabaseSync, noteId: string): ClusterSummary[] {
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM record_cluster_items all_ci WHERE all_ci.cluster_id = c.cluster_id) AS item_count
       FROM record_clusters c
       JOIN record_cluster_items ci ON ci.cluster_id = c.cluster_id
       WHERE ci.note_id = ?
       ORDER BY c.updated_at DESC, c.cluster_id ASC`,
    )
    .all(noteId) as ClusterRow[];
  return rows.map(row => toClusterSummary(row));
}

function dedupeIds(ids: readonly string[] | undefined): string[] {
  if (!ids?.length) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of ids) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

function moveDiary(db: DatabaseSync, noteId: string, projectId: string | null) {
  if (projectId !== null) requireProject(db, projectId);
  const row = db
    .prepare('SELECT project_id, character_id, character_revision FROM library_diaries WHERE note_id = ?')
    .get(noteId) as {
    project_id: string | null;
    character_id: string | null;
    character_revision: number | null;
  };
  if (row.character_id && row.character_revision !== null) {
    const character = readCharacterRow(db, row.character_id, row.character_revision);
    if (character.project_id !== null && projectId !== character.project_id) {
      throw new OperationError(
        409,
        'character_project_mismatch',
        'Cannot move a character diary outside the assigned character project.',
      );
    }
  }
  db.prepare('UPDATE library_diaries SET project_id = ? WHERE note_id = ?').run(projectId, noteId);
  if (tableExists(db, 'resource_review_states')) {
    db.prepare("UPDATE resource_review_states SET project_id = ? WHERE resource_kind = 'diary' AND resource_id = ?").run(
      projectId,
      noteId,
    );
  }
}

export const recordStudioOperations = [
  defineOperation({
    id: 'diary.organize',
    effect: 'write',
    description:
      'Organize a record by moving it between the universal brain-dump pool (projectId: null) and a specific project (projectId), and/or replacing its tags.',
    interaction: { resultLink: { hrefField: 'href', labelField: 'title', revisionField: 'revision' } },
    inputSchema: Type.Object(
      {
        noteId: recordId,
        projectId: Type.Optional(Type.Union([recordId, Type.Null()])),
        tags: Type.Optional(diaryTagsSchema),
      },
      strict,
    ),
    outputSchema: diarySchema,
    run(input, { db }) {
      assertStorableText(input.noteId);
      readDiary(db, input.noteId);

      if (input.projectId !== undefined) moveDiary(db, input.noteId, input.projectId);

      if (input.tags !== undefined) {
        writeDiaryTags(db, input.noteId, input.tags);
      }

      return readDiary(db, input.noteId);
    },
  }),

  defineOperation({
    id: 'diary.organize-batch',
    effect: 'write',
    description: 'Atomically assign records to a project (null returns them to the pool) and/or append tags. Check each content revision and previous project, preserving concurrent tags. Does not edit the text or cite records.',
    inputSchema: Type.Object({
      notes: Type.Array(Type.Object({
        noteId: recordId, expectedRevision: recordRevision, expectedProjectId: Type.Union([recordId, Type.Null()]),
      }, strict), { minItems: 1, maxItems: 50 }),
      projectId: Type.Optional(Type.Union([recordId, Type.Null()])),
      addTags: Type.Optional(diaryTagsSchema),
    }, strict),
    outputSchema: Type.Object({ noteIds: Type.Array(recordId, { maxItems: 50 }) }, strict),
    run({ notes, projectId, addTags }, { db }) {
      const noteIds = notes.map(n => n.noteId);
      if (new Set(noteIds).size !== notes.length || (projectId === undefined && !addTags?.length)) {
        throw new OperationError(400, 'invalid_record_batch', 'Choose distinct records and a project or tags to add.');
      }
      for (const { noteId, expectedRevision, expectedProjectId } of notes) {
        assertStorableText(noteId);
        const note = readDiary(db, noteId);
        if (note.revision !== expectedRevision || (note.projectId ?? null) !== expectedProjectId) {
          throw new OperationError(409, 'diary_batch_conflict', 'Recheck the selected records before organizing.');
        }
        if (projectId !== undefined) moveDiary(db, noteId, projectId);
        if (addTags?.length) writeDiaryTags(db, noteId, [...(note.tags ?? []), ...addTags]);
      }
      return { noteIds };
    },
  }),

  defineOperation({
    id: 'diary.tags.list',
    effect: 'read',
    description: 'List record tags ordered by usage count, optionally filtered by projectId or unassignedOnly.',
    inputSchema: Type.Object(
      {
        projectId: Type.Optional(recordId),
        unassignedOnly: Type.Optional(Type.Boolean()),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 50 })),
      },
      strict,
    ),
    outputSchema: Type.Object(
      {
        items: Type.Array(
          Type.Object(
            {
              tag: Type.String(),
              count: Type.Integer({ minimum: 1 }),
            },
            strict,
          ),
        ),
      },
      strict,
    ),
    run({ projectId, unassignedOnly = false, limit = 50 }, { db }) {
      if (projectId !== undefined && unassignedOnly) {
        throw new OperationError(400, 'diary_filter_conflict', 'Cannot combine projectId with unassignedOnly.');
      }
      const conditions: string[] = [];
      const params: SQLInputValue[] = [];
      if (projectId !== undefined) {
        conditions.push('d.project_id = ?');
        params.push(projectId);
      } else if (unassignedOnly) {
        conditions.push('d.project_id IS NULL');
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT MIN(t.tag) AS tag, COUNT(*) AS count
           FROM library_diary_tags t
           JOIN library_diaries d ON d.note_id = t.note_id
           ${where}
           GROUP BY t.tag_key
           ORDER BY count DESC, MIN(t.position) ASC, tag ASC
           LIMIT ?`,
        )
        .all(...params, limit) as { tag: string; count: number }[];
      return { items: rows.map(row => ({ tag: row.tag, count: Number(row.count) })) };
    },
  }),

  defineOperation({
    id: 'diary.link.save',
    effect: 'write',
    description:
      'Create or update an undirected link between two records with an optional reason. Author links save as confirmed; AI harness links save as suggested without overriding confirmed or dismissed links.',
    inputSchema: Type.Object(
      {
        noteId: recordId,
        targetNoteId: recordId,
        reason: Type.Optional(Type.String({ maxLength: 500 })),
      },
      strict,
    ),
    outputSchema: recordLinkSchema,
    run(input, { db, namespace }) {
      assertStorableText(input.noteId, input.targetNoteId, input.reason);
      if (input.noteId === input.targetNoteId) {
        throw new OperationError(400, 'record_link_self', 'A record cannot be linked to itself.');
      }
      readDiary(db, input.noteId);
      readDiary(db, input.targetNoteId);

      const [noteAId, noteBId] =
        input.noteId < input.targetNoteId ? [input.noteId, input.targetNoteId] : [input.targetNoteId, input.noteId];
      const actor = resolveRecordActor(db, namespace);
      const existing = db
        .prepare('SELECT * FROM record_links WHERE note_a_id = ? AND note_b_id = ?')
        .get(noteAId, noteBId) as LinkRow | undefined;
      const now = new Date().toISOString();

      if (!existing) {
        const linkId = randomUUID();
        const status = actor.actorKind === 'human' ? 'confirmed' : 'suggested';
        const reason = (input.reason ?? '').trim();
        db.prepare(
          `INSERT INTO record_links (link_id, note_a_id, note_b_id, status, reason, actor_kind, actor_label, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(linkId, noteAId, noteBId, status, reason, actor.actorKind, actor.actorLabel, now, now);
        return toRecordLink(db.prepare('SELECT * FROM record_links WHERE link_id = ?').get(linkId) as LinkRow);
      }

      if (actor.actorKind === 'human') {
        const nextReason = input.reason !== undefined ? input.reason.trim() : existing.reason;
        db.prepare(
          `UPDATE record_links
           SET status = 'confirmed', reason = ?, actor_kind = ?, actor_label = ?, updated_at = ?
           WHERE link_id = ?`,
        ).run(nextReason, actor.actorKind, actor.actorLabel, now, existing.link_id);
        return toRecordLink(db.prepare('SELECT * FROM record_links WHERE link_id = ?').get(existing.link_id) as LinkRow);
      }

      if (existing.status === 'suggested') {
        const nextReason = input.reason !== undefined ? input.reason.trim() : existing.reason;
        db.prepare(
          `UPDATE record_links
           SET reason = ?, actor_kind = ?, actor_label = ?, updated_at = ?
           WHERE link_id = ?`,
        ).run(nextReason, actor.actorKind, actor.actorLabel, now, existing.link_id);
        return toRecordLink(db.prepare('SELECT * FROM record_links WHERE link_id = ?').get(existing.link_id) as LinkRow);
      }

      // Never overwrite an author's confirmed or dismissed link status from a harness suggestion.
      return toRecordLink(existing);
    },
  }),

  defineOperation({
    id: 'diary.link.respond',
    effect: 'write',
    description: 'Confirm or dismiss a suggested or existing record link.',
    inputSchema: Type.Object(
      {
        linkId: recordId,
        status: Type.Union([Type.Literal('confirmed'), Type.Literal('dismissed')]),
        reason: Type.Optional(Type.String({ maxLength: 500 })),
      },
      strict,
    ),
    outputSchema: recordLinkSchema,
    run(input, { db, namespace }) {
      assertStorableText(input.linkId, input.reason);
      const existing = db.prepare('SELECT * FROM record_links WHERE link_id = ?').get(input.linkId) as LinkRow | undefined;
      if (!existing) {
        throw new OperationError(404, 'record_link_not_found', `Record link ${input.linkId} was not found.`);
      }
      const actor = resolveRecordActor(db, namespace);
      const nextReason = input.reason !== undefined ? input.reason.trim() : existing.reason;
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE record_links SET status = ?, reason = ?, actor_kind = ?, actor_label = ?, updated_at = ? WHERE link_id = ?`,
      ).run(input.status, nextReason, actor.actorKind, actor.actorLabel, now, input.linkId);
      return toRecordLink(db.prepare('SELECT * FROM record_links WHERE link_id = ?').get(input.linkId) as LinkRow);
    },
  }),

  defineOperation({
    id: 'diary.link.remove',
    effect: 'write',
    description: 'Delete a record link.',
    inputSchema: Type.Object({ linkId: recordId }, strict),
    outputSchema: Type.Object({ linkId: recordId, removed: Type.Literal(true) }, strict),
    run({ linkId }, { db }) {
      const info = db.prepare('DELETE FROM record_links WHERE link_id = ?').run(linkId);
      if (info.changes === 0) {
        throw new OperationError(404, 'record_link_not_found', `Record link ${linkId} was not found.`);
      }
      return { linkId, removed: true as const };
    },
  }),

  defineOperation({
    id: 'diary.related',
    effect: 'read',
    description:
      'Read confirmed links, AI-suggested links, clusters, and explainable auto-discovered related records (via shared characters/entities, tags, clusters, and distinctive terms) for a record.',
    inputSchema: Type.Object(
      {
        noteId: recordId,
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 30, default: 12 })),
      },
      strict,
    ),
    outputSchema: Type.Object(
      {
        noteId: recordId,
        confirmed: Type.Array(linkedDiaryItemSchema),
        suggested: Type.Array(linkedDiaryItemSchema),
        autoRelated: Type.Array(autoRelatedItemSchema),
        clusters: Type.Array(clusterSummarySchema),
      },
      strict,
    ),
    run({ noteId, limit = 12 }, { db }) {
      const self = readDiary(db, noteId);
      const linkRows = db
        .prepare(
          `SELECT * FROM record_links
           WHERE note_a_id = ? OR note_b_id = ?
           ORDER BY updated_at DESC, link_id ASC`,
        )
        .all(noteId, noteId) as LinkRow[];

      const excludedIds = new Set<string>([noteId]);
      const confirmed: LinkedDiaryItem[] = [];
      const suggested: LinkedDiaryItem[] = [];

      for (const link of linkRows) {
        const partnerId = link.note_a_id === noteId ? link.note_b_id : link.note_a_id;
        excludedIds.add(partnerId);
        if (link.status === 'dismissed') continue;
        const partner = readDiary(db, partnerId);
        const item: LinkedDiaryItem = {
          linkId: link.link_id,
          noteId: partner.noteId,
          title: partner.title,
          ...(partner.untitled ? { untitled: true as const } : {}),
          excerpt: excerptText(partner.body),
          ...(partner.diaryDate ? { diaryDate: partner.diaryDate } : {}),
          ...(partner.projectId ? { projectId: partner.projectId } : {}),
          ...(partner.tags ? { tags: partner.tags } : {}),
          revision: partner.revision,
          href: partner.href,
          status: link.status,
          reason: link.reason,
          actorKind: link.actor_kind,
          actorLabel: link.actor_label,
          updatedAt: link.updated_at,
        };
        if (link.status === 'confirmed') confirmed.push(item);
        else suggested.push(item);
      }

      const clusters = readClustersForNote(db, noteId);
      const selfClusterMap = new Map(clusters.map(c => [c.clusterId, c.title]));
      const selfTagSet = new Set((self.tags ?? []).map(normalizeTagKey));
      const selfText = `${self.untitled ? '' : self.title}\n${self.body}`;
      const selfTextLower = selfText.toLowerCase();
      const selfTokens = extractTokens(selfText);
      const matchedNamesInSelf = loadNamedRefsInSelf(db, selfTextLower);

      const candidateRows = db
        .prepare(
          `${diaryDetails}
           AND d.note_id <> ?
           AND NOT EXISTS (
             SELECT 1 FROM record_links l
             WHERE (l.note_a_id = ? AND l.note_b_id = d.note_id)
                OR (l.note_b_id = ? AND l.note_a_id = d.note_id)
           )
           ORDER BY ${diaryRecencyOrder}
           LIMIT 200`,
        )
        .all(noteId, noteId, noteId) as DiaryRow[];

      const candidates = candidateRows
        .filter(row => !excludedIds.has(row.note_id))
        .map((row, recencyIdx) => {
          const diary = toDiary(db, row);
          const candText = `${diary.untitled ? '' : diary.title}\n${diary.body}`;
          return {
            diary,
            recencyIdx,
            candText,
            candTextLower: candText.toLowerCase(),
            tokens: extractTokens(candText),
          };
        });

      const candidateIds = candidates.map(c => c.diary.noteId);
      const candidateClusterMap = new Map<string, { clusterId: string; title: string }[]>();
      if (candidateIds.length > 0 && selfClusterMap.size > 0) {
        const placeholders = candidateIds.map(() => '?').join(',');
        const ciRows = db
          .prepare(
            `SELECT ci.note_id, c.cluster_id, c.title
             FROM record_cluster_items ci
             JOIN record_clusters c ON c.cluster_id = ci.cluster_id
             WHERE ci.note_id IN (${placeholders})`,
          )
          .all(...candidateIds) as { note_id: string; cluster_id: string; title: string }[];
        for (const r of ciRows) {
          let list = candidateClusterMap.get(r.note_id);
          if (!list) {
            list = [];
            candidateClusterMap.set(r.note_id, list);
          }
          list.push({ clusterId: r.cluster_id, title: r.title });
        }
      }

      const poolSize = candidates.length + 1;
      const cjkFreq = new Map<string, number>();
      const latinFreq = new Map<string, number>();
      if (poolSize >= 8) {
        for (const t of selfTokens.cjk) cjkFreq.set(t, 1);
        for (const t of selfTokens.latin) latinFreq.set(t, 1);
        for (const cand of candidates) {
          for (const t of cand.tokens.cjk) cjkFreq.set(t, (cjkFreq.get(t) ?? 0) + 1);
          for (const t of cand.tokens.latin) latinFreq.set(t, (latinFreq.get(t) ?? 0) + 1);
        }
      }
      const maxDocFreq = poolSize >= 8 ? Math.floor(poolSize * 0.35) : Number.MAX_SAFE_INTEGER;

      const scored: { item: AutoRelatedItem; recencyIdx: number }[] = [];
      for (const cand of candidates) {
        let score = 0;
        const reasons: string[] = [];

        // 1. Shared tags
        for (const tag of cand.diary.tags ?? []) {
          if (selfTagSet.has(normalizeTagKey(tag))) {
            score += 4;
            reasons.push(`同标签：${tag}`);
          }
        }

        // 2. Shared clusters
        for (const cl of candidateClusterMap.get(cand.diary.noteId) ?? []) {
          if (selfClusterMap.has(cl.clusterId)) {
            score += 3;
            reasons.push(`同属故事团：${cl.title}`);
          }
        }

        // 3. Shared workspace character / entity names
        for (const ref of matchedNamesInSelf) {
          if (cand.candTextLower.includes(ref.lower)) {
            score += 4;
            reasons.push(`共同提到：${ref.name}`);
          }
        }

        // 4. Distinctive term overlap (IDF-suppressed when poolSize >= 8)
        const overlapCjk: string[] = [];
        for (const t of selfTokens.cjk) {
          if ((cjkFreq.get(t) ?? 0) <= maxDocFreq && cand.tokens.cjk.has(t)) overlapCjk.push(t);
        }
        const overlapLatin: string[] = [];
        for (const t of selfTokens.latin) {
          if ((latinFreq.get(t) ?? 0) <= maxDocFreq && cand.tokens.latin.has(t)) overlapLatin.push(t);
        }
        const overlapCount = overlapCjk.length + overlapLatin.length;
        if (overlapCount >= 2) {
          score += Math.min(6, overlapCount * 1.5);
          const phrases = summarizeMatchedTerms(overlapCjk, overlapLatin, selfText, cand.candText);
          if (phrases.length) reasons.push(`关键词相近：${phrases.slice(0, 3).join('、')}`);
        }

        // 5. Same project slight boost only when content/tag/entity/cluster signal already exists
        if (score > 0 && self.projectId && cand.diary.projectId === self.projectId) {
          score += 1;
        }

        if (score >= 3 && reasons.length > 0) {
          scored.push({
            recencyIdx: cand.recencyIdx,
            item: {
              noteId: cand.diary.noteId,
              title: cand.diary.title,
              ...(cand.diary.untitled ? { untitled: true as const } : {}),
              excerpt: excerptText(cand.diary.body),
              ...(cand.diary.diaryDate ? { diaryDate: cand.diary.diaryDate } : {}),
              ...(cand.diary.projectId ? { projectId: cand.diary.projectId } : {}),
              ...(cand.diary.tags ? { tags: cand.diary.tags } : {}),
              revision: cand.diary.revision,
              href: cand.diary.href,
              score,
              reasons: reasons.slice(0, 6),
            },
          });
        }
      }

      scored.sort((a, b) => b.item.score - a.item.score || a.recencyIdx - b.recencyIdx);

      return {
        noteId,
        confirmed,
        suggested,
        autoRelated: scored.slice(0, limit).map(entry => entry.item),
        clusters,
      };
    },
  }),

  defineOperation({
    id: 'diary.cluster.list',
    effect: 'read',
    description: 'List story clusters (碎片故事团), optionally filtered by projectId, unassignedOnly, or containing a noteId.',
    inputSchema: Type.Object(
      {
        projectId: Type.Optional(recordId),
        unassignedOnly: Type.Optional(Type.Boolean()),
        noteId: Type.Optional(recordId),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 20 })),
        offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0 })),
      },
      strict,
    ),
    outputSchema: Type.Object({ items: Type.Array(clusterSummarySchema, { maxItems: 50 }) }, strict),
    run({ projectId, unassignedOnly = false, noteId, limit = 20, offset = 0 }, { db }) {
      if (projectId !== undefined && unassignedOnly) {
        throw new OperationError(400, 'diary_filter_conflict', 'Cannot combine projectId with unassignedOnly.');
      }
      const conditions: string[] = [];
      const params: SQLInputValue[] = [];
      if (projectId !== undefined) {
        conditions.push('c.project_id = ?');
        params.push(projectId);
      } else if (unassignedOnly) {
        conditions.push('c.project_id IS NULL');
      }
      if (noteId !== undefined) {
        conditions.push('EXISTS (SELECT 1 FROM record_cluster_items ci WHERE ci.cluster_id = c.cluster_id AND ci.note_id = ?)');
        params.push(noteId);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT c.*, (SELECT COUNT(*) FROM record_cluster_items ci WHERE ci.cluster_id = c.cluster_id) AS item_count
           FROM record_clusters c
           ${where}
           ORDER BY c.updated_at DESC, c.cluster_id ASC
           LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as ClusterRow[];
      return { items: rows.map(row => toClusterSummary(row)) };
    },
  }),

  defineOperation({
    id: 'diary.cluster.read',
    effect: 'read',
    description: 'Read a story cluster and its ordered record items.',
    inputSchema: Type.Object({ clusterId: recordId }, strict),
    outputSchema: clusterDetailSchema,
    run: ({ clusterId }, { db }) => readClusterDetail(db, clusterId),
  }),

  defineOperation({
    id: 'diary.cluster.create',
    effect: 'write',
    description: 'Create a story cluster (故事团 / 线索堆) optionally bound to a project and initial records.',
    inputSchema: Type.Object(
      {
        title: diaryTitle,
        summary: Type.Optional(Type.String({ maxLength: 4000 })),
        projectId: Type.Optional(recordId),
        noteIds: Type.Optional(Type.Array(recordId, { maxItems: 200 })),
      },
      strict,
    ),
    outputSchema: clusterDetailSchema,
    run(input, { db, namespace }) {
      assertStorableText(input.title, input.summary);
      if (input.projectId !== undefined) requireProject(db, input.projectId);
      const uniqueIds = dedupeIds(input.noteIds);
      for (const id of uniqueIds) readDiary(db, id);

      const clusterId = randomUUID();
      const actor = resolveRecordActor(db, namespace);
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO record_clusters (cluster_id, title, summary, project_id, revision, actor_kind, actor_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      ).run(clusterId, input.title.trim(), (input.summary ?? '').trim(), input.projectId ?? null, actor.actorKind, actor.actorLabel, now, now);

      const insertItem = db.prepare(
        'INSERT INTO record_cluster_items (cluster_id, note_id, position, note, added_at) VALUES (?, ?, ?, ?, ?)',
      );
      uniqueIds.forEach((id, position) => {
        insertItem.run(clusterId, id, position, '', now);
      });

      return readClusterDetail(db, clusterId);
    },
  }),

  defineOperation({
    id: 'diary.cluster.revise',
    effect: 'write',
    description:
      'Revise a story cluster title, summary, project scope, or member records using expectedRevision (supports full noteIds replacement or incremental addNoteIds/removeNoteIds).',
    inputSchema: Type.Object(
      {
        clusterId: recordId,
        expectedRevision: recordRevision,
        title: Type.Optional(diaryTitle),
        summary: Type.Optional(Type.String({ maxLength: 4000 })),
        projectId: Type.Optional(Type.Union([recordId, Type.Null()])),
        noteIds: Type.Optional(Type.Array(recordId, { maxItems: 200 })),
        addNoteIds: Type.Optional(Type.Array(recordId, { maxItems: 50 })),
        removeNoteIds: Type.Optional(Type.Array(recordId, { maxItems: 50 })),
      },
      strict,
    ),
    outputSchema: clusterDetailSchema,
    run(input, { db, namespace }) {
      assertStorableText(input.clusterId, input.title, input.summary);
      if (input.noteIds !== undefined && (input.addNoteIds !== undefined || input.removeNoteIds !== undefined)) {
        throw new OperationError(
          400,
          'record_cluster_items_conflict',
          'Provide either noteIds or addNoteIds/removeNoteIds, not both.',
        );
      }

      const existing = readClusterRow(db, input.clusterId);
      if (existing.revision !== input.expectedRevision) {
        throw new OperationError(
          409,
          'record_cluster_revision_conflict',
          `Cluster is at revision ${existing.revision}. Read it before revising.`,
        );
      }

      const nextTitle = input.title === undefined ? existing.title : input.title.trim();
      const nextSummary = input.summary === undefined ? existing.summary : input.summary.trim();
      const nextProjectId = input.projectId === undefined ? existing.project_id : input.projectId;
      if (nextProjectId !== null) requireProject(db, nextProjectId);

      const currentItems = db
        .prepare('SELECT note_id, note, added_at FROM record_cluster_items WHERE cluster_id = ? ORDER BY position ASC, note_id ASC')
        .all(input.clusterId) as { note_id: string; note: string; added_at: string }[];
      const currentOrder = currentItems.map(item => item.note_id);
      const itemMeta = new Map(currentItems.map(item => [item.note_id, { note: item.note, addedAt: item.added_at }]));

      let nextOrder: string[];
      if (input.noteIds !== undefined) {
        nextOrder = dedupeIds(input.noteIds);
      } else {
        const removeSet = new Set(input.removeNoteIds ?? []);
        nextOrder = currentOrder.filter(id => !removeSet.has(id));
        const present = new Set(nextOrder);
        for (const id of dedupeIds(input.addNoteIds)) {
          if (!present.has(id)) {
            present.add(id);
            nextOrder.push(id);
          }
        }
      }

      if (nextOrder.length > 200) {
        throw new OperationError(400, 'record_cluster_too_many_items', 'A story cluster may contain at most 200 records.');
      }

      for (const id of nextOrder) {
        if (!itemMeta.has(id)) readDiary(db, id);
      }

      if (
        nextTitle === existing.title &&
        nextSummary === existing.summary &&
        nextProjectId === existing.project_id &&
        isDeepStrictEqual(nextOrder, currentOrder)
      ) {
        return readClusterDetail(db, input.clusterId);
      }

      const actor = resolveRecordActor(db, namespace);
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE record_clusters
         SET title = ?, summary = ?, project_id = ?, revision = ?, actor_kind = ?, actor_label = ?, updated_at = ?
         WHERE cluster_id = ?`,
      ).run(nextTitle, nextSummary, nextProjectId, existing.revision + 1, actor.actorKind, actor.actorLabel, now, input.clusterId);

      db.prepare('DELETE FROM record_cluster_items WHERE cluster_id = ?').run(input.clusterId);
      const insertItem = db.prepare(
        'INSERT INTO record_cluster_items (cluster_id, note_id, position, note, added_at) VALUES (?, ?, ?, ?, ?)',
      );
      nextOrder.forEach((id, position) => {
        const prev = itemMeta.get(id);
        insertItem.run(input.clusterId, id, position, prev?.note ?? '', prev?.addedAt ?? now);
      });

      return readClusterDetail(db, input.clusterId);
    },
  }),

  defineOperation({
    id: 'diary.cluster.delete',
    effect: 'write',
    description: 'Dissolve a story cluster without deleting its member records.',
    inputSchema: Type.Object({ clusterId: recordId, expectedRevision: recordRevision }, strict),
    outputSchema: Type.Object({ clusterId: recordId, deleted: Type.Literal(true) }, strict),
    run({ clusterId, expectedRevision }, { db }) {
      const existing = readClusterRow(db, clusterId);
      if (existing.revision !== expectedRevision) {
        throw new OperationError(
          409,
          'record_cluster_revision_conflict',
          `Cluster is at revision ${existing.revision}. Read it before deleting.`,
        );
      }
      db.prepare('DELETE FROM record_clusters WHERE cluster_id = ?').run(clusterId);
      return { clusterId, deleted: true as const };
    },
  }),
];
