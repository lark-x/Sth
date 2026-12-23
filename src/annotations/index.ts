import { annotationBindings } from '../lab/prompts.ts';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { assertStorableText, readDiary, writeDiaryRevision } from '../library/storage.ts';
import { recordId as id, recordRevision as revision, strict } from '../library/record-studio-contracts.ts';
import { validRange, relocateAnchor, type TextRange } from './anchors.ts';
import { entriesAt, writeEntry } from './storage.ts';
import { defaultModel } from './models.ts';
import {
  annotationsPage, changeSchema, countSchema, jobSchema, rangeSchema,
  type Annotation, type AnnotationContent, type QueryJob,
} from './schema.ts';

function currentDiary(db: DatabaseSync, noteId: string, expected: number) {
  const current = readDiary(db, noteId);
  if (current.revision !== expected) {
    throw new OperationError(409, 'diary_revision_conflict', '记录已在别处更新，请先读取最新版本。');
  }
  return current;
}

function checkRange(body: string, range: TextRange | null) {
  if (range && !validRange(body, range)) {
    throw new OperationError(400, 'annotation_range_invalid', '选区无效，请重新选择一段正文。');
  }
}

function readJob(db: DatabaseSync, namespace: string, jobId: string): QueryJob {
  const row = db.prepare('SELECT * FROM annotation_queries WHERE job_id = ? AND namespace = ?').get(jobId, namespace);
  if (!row) throw new OperationError(404, 'annotation_query_not_found', '未找到本次查询，请重新查询。');
  return {
    jobId, noteId: String(row.note_id), revision: Number(row.revision), count: Number(row.amount),
    selection: row.selection_json ? JSON.parse(String(row.selection_json)) : null,
    status: row.status as QueryJob['status'], items: row.result_json ? JSON.parse(String(row.result_json)) : [],
    ...(row.message ? { message: String(row.message) } : {}),
  };
}

function checkedContent(content: AnnotationContent) {
  const { title, quote, note, source, url } = content;
  assertStorableText(title, quote ?? undefined, note, source, url);
  const link = URL.parse(url);
  if (url && (!link || !['http:', 'https:'].includes(link.protocol) || link.username || link.password)) {
    throw new OperationError(400, 'annotation_url_invalid', '请填写有效的网页地址或留空。');
  }
  return { title: title.trim(), quote, note: note.trim(), source: source.trim(), url: url.trim() };
}

export const annotationOperations = [
  defineOperation({
    id: 'diary.annotations.find', effect: 'write',
    description: 'Start one requested annotation search on a saved diary revision. Sends the full diary body to the default model unless selection is supplied (UTF-16 start inclusive, end exclusive). The search service gets short public queries only. Poll diary.annotations.get. Does not change the diary.',
    inputSchema: Type.Object({ noteId: id, expectedRevision: revision, selection: Type.Optional(rangeSchema),
      count: Type.Optional(countSchema) }, strict), outputSchema: jobSchema,
    run({ noteId, expectedRevision, selection, count = 2 }, { db, namespace }) {
      const current = currentDiary(db, noteId, expectedRevision);
      checkRange(current.body, selection ?? null);
      const model = defaultModel(db);
      const jobId = randomUUID();
      const stamp = Date.now();
      db.prepare(`DELETE FROM annotation_queries WHERE status IN ('failed','succeeded') AND created_at < ?`)
        .run(stamp - 24 * 60 * 60 * 1000);
      db.prepare(`INSERT INTO annotation_queries
        (job_id, namespace, note_id, revision, selection_json, amount, model_id, model_version, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`)
        .run(jobId, namespace!, noteId, current.revision, selection ? JSON.stringify(selection) : null, count, model.id, model.version, stamp);
      db.prepare('INSERT INTO annotation_prompt_snapshots VALUES (?, ?)').run(jobId, JSON.stringify(annotationBindings(db)));
      return readJob(db, namespace!, jobId);
    },
  }),
  defineOperation({
    id: 'diary.annotations.get', effect: 'read',
    description: 'Read this caller’s temporary annotation suggestions by job ID. Indexes start at zero. Candidates are not saved notes.',
    inputSchema: Type.Object({ jobId: id }, strict), outputSchema: jobSchema,
    run({ jobId }, { db, namespace }) { return readJob(db, namespace!, jobId); },
  }),
  defineOperation({
    id: 'diary.annotations.read', effect: 'read',
    description: 'Read annotations for one diary, optionally at a historical revision. Includes original captures and recoverable deleted annotations. Null range means at the end of this diary. Follow nextOffset with the returned revision.',
    inputSchema: Type.Object({ noteId: id, revision: Type.Optional(revision),
      offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })) }, strict),
    outputSchema: annotationsPage,
    run({ noteId, revision, offset = 0 }, { db }) {
      const current = readDiary(db, noteId, revision);
      const items = entriesAt(db, noteId, current.revision, offset, 51);
      return { noteId, revision: current.revision, items: items.slice(0, 50),
        ...(items.length > 50 ? { nextOffset: offset + 50 } : {}) };
    },
  }),
  defineOperation({
    id: 'diary.annotations.change', effect: 'write',
    description: 'Save selected zero-based suggestion indexes for the same diary, edit a note, move it to a selection or to the end (null), delete, restore or reset its captured content. Each change creates one diary revision without altering its body, pins or prior versions.',
    inputSchema: changeSchema,
    outputSchema: Type.Object({ noteId: id, revision, annotationIds: Type.Array(id, { maxItems: 10 }) }, strict),
    run({ noteId, expectedRevision, change }, { db, namespace }) {
      const current = currentDiary(db, noteId, expectedRevision);
      const items = entriesAt(db, noteId, current.revision);
      const pending: { item: Annotation; position: number }[] = [];
      if (change.action === 'add') {
        const job = readJob(db, namespace!, change.jobId);
        if (job.noteId !== noteId || job.status !== 'succeeded') {
          throw new OperationError(400, 'annotation_query_mismatch', '请从这篇记录已完成的查询中选择注释。');
        }
        const before = readDiary(db, noteId, job.revision).body;
        for (const index of change.indexes) {
          const candidate = job.items[index];
          if (!candidate) throw new OperationError(400, 'annotation_candidate_missing', '没有这条候选注释。');
          const annotationId = `${job.jobId}-${index}`;
          if (items.some(item => item.annotationId === annotationId)) continue;
          const { range, capturedAt, ...original } = candidate;
          const item = { ...original, original, capturedAt, annotationId, deleted: false,
            range: relocateAnchor(before, current.body, range) };
          pending.push({ item, position: items.length + pending.length });
        }
      } else {
        const position = items.findIndex(item => item.annotationId === change.annotationId);
        const prior = items[position];
        if (!prior) throw new OperationError(404, 'annotation_not_found', '这篇记录中没有找到这条注释。');
        if (prior.deleted && change.action !== 'restore' && change.action !== 'delete') {
          throw new OperationError(409, 'annotation_deleted', '请先恢复已删除的注释。');
        }
        const item = { ...prior };
        switch (change.action) {
          case 'edit': Object.assign(item, checkedContent(change.content)); break;
          case 'move': checkRange(current.body, change.range); item.range = change.range; break;
          case 'delete': item.deleted = true; break;
          case 'restore': item.deleted = false; break;
          case 'reset': Object.assign(item, prior.original); break;
        }
        if (!isDeepStrictEqual(item, prior)) pending.push({ item, position });
      }
      if (!pending.length) return { noteId, revision: current.revision, annotationIds: [] };
      const next = current.revision + 1;
      writeDiaryRevision(db, {
        noteId, revision: next, title: current.untitled ? '' : current.title, body: current.body,
        diaryDate: current.diaryDate ?? '', projectId: current.projectId,
        sourcePins: current.sourcePins?.map(({ href: _, ...pin }) => pin),
      });
      for (const { position, item } of pending) writeEntry(db, noteId, next, position, item);
      return { noteId, revision: next, annotationIds: pending.map(({ item }) => item.annotationId) };
    },
  }),
];
