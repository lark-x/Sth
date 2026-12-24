import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import {
  clusterDetailSchema,
  clusterSummarySchema,
  diaryTitle,
  recordId,
  recordRevision,
  strict,
  type ClusterDetail,
  type ClusterSummary,
} from './record-studio-contracts.ts';
import { excerptText } from './record-studio-related.ts';
import { resolveRecordActor } from './record-studio-storage.ts';
import { assertStorableText, diaryUsedSql, readDiary, requireProject, toDiary, type DiaryRow } from './storage.ts';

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

function toDiarySqlColumns(): string {
  // Helper matching storage.ts diaryRevisions selection without exporting raw internal expressions.
  return `CASE WHEN trim(v.title, ' ' || char(9, 10, 13, 160, 12288)) <> '' THEN v.title ELSE COALESCE(NULLIF(substr(trim(substr(ltrim(v.body, ' ' || char(9, 10, 13, 160, 12288)), 1, instr(ltrim(v.body, ' ' || char(9, 10, 13, 160, 12288)) || char(10), char(10)) - 1), ' ' || char(9, 10, 13, 160, 12288)), 1, 40), ''), '无标题记录') END AS title,
    v.title AS stored_title, v.body, v.diary_date, v.revision, v.has_source_pins, d.project_id,
    c.character_id, c.name AS character_name, c.revision AS character_revision`;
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
      `SELECT d.note_id, ${toDiarySqlColumns()}, ci.position, ci.note, ci.added_at,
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

export function readClustersForNote(db: DatabaseSync, noteId: string): ClusterSummary[] {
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

export const recordClusterOperations = [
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
