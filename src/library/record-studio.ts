import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { recordClusterOperations, readClustersForNote } from './record-studio-clusters.ts';
import {
  autoRelatedItemSchema,
  clusterSummarySchema,
  diarySchema,
  diaryTagsSchema,
  linkedDiaryItemSchema,
  recordId,
  recordLinkSchema,
  recordRevision,
  strict,
  type LinkedDiaryItem,
  type RecordLink,
} from './record-studio-contracts.ts';
import { excerptText, findAutoRelated } from './record-studio-related.ts';
import { resolveRecordActor, tableExists, writeDiaryTags } from './record-studio-storage.ts';
import { assertStorableText, readCharacterRow, readDiary, requireProject } from './storage.ts';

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

const coreOperations = [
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
      const autoRelated = findAutoRelated(db, self, excludedIds, selfClusterMap, limit);

      return {
        noteId,
        confirmed,
        suggested,
        autoRelated,
        clusters,
      };
    },
  }),
];

export const recordStudioOperations = [...coreOperations, ...recordClusterOperations];
