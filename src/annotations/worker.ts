import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { readDiary } from '../library/storage.ts';
import { validRange, type TextRange } from './anchors.ts';
import { resolveModel } from './models.ts';
import { findAnnotations } from './pipeline.ts';
import { LookupError } from './search.ts';

const timeout = 300_000;

// Claim atomically. HTTP calls and inference always run outside SQLite transactions.
export async function runAnnotationJob(db: DatabaseSync, shutdown: AbortSignal, request: typeof fetch = fetch) {
  const now = Date.now();
  // Idle services should not keep acquiring a write lock on the author's database.
  if (shutdown.aborted || !db.prepare(`SELECT 1 FROM annotation_queries WHERE status='queued'
    OR (status='running' AND lease_until <= ?) LIMIT 1`).get(now)) return false;
  const token = randomUUID();
  const row = db.prepare(`UPDATE annotation_queries SET status='running', lease_token=?, lease_until=?
    WHERE job_id=(SELECT job_id FROM annotation_queries WHERE status='queued'
      OR (status='running' AND lease_until <= ?) ORDER BY created_at, rowid LIMIT 1)
    RETURNING job_id, note_id, revision, selection_json, amount, model_id, model_version`)
    .get(token, now + timeout + 10_000, now);
  if (!row) return false;
  const signal = AbortSignal.any([shutdown, AbortSignal.timeout(timeout)]);
  let status = 'succeeded';
  let json: string | null = null;
  let message: string | null = null;
  try {
    const model = resolveModel(db, String(row.model_id), Number(row.model_version));
    const { body } = readDiary(db, String(row.note_id), Number(row.revision));
    const selection: TextRange | null = row.selection_json ? JSON.parse(String(row.selection_json)) : null;
    if (selection && !validRange(body, selection)) throw new LookupError('选区已失效，请重新选择。');
    const text = selection ? body.slice(selection.start, selection.end) : body;
    const snapshot = db.prepare('SELECT prompts_json FROM annotation_prompt_snapshots WHERE job_id=?').get(row.job_id);
    const output = await findAnnotations(model, text, selection, Number(row.amount), signal, request,
      snapshot ? JSON.parse(String(snapshot.prompts_json)) : undefined);
    signal.throwIfAborted();
    json = JSON.stringify(output.items);
    message = output.message ?? null;
  } catch (error) {
    status = shutdown.aborted ? 'queued' : 'failed';
    if (!shutdown.aborted) {
      message = signal.aborted ? '等待注释超时，请稍后重试。'
        : error instanceof LookupError || error instanceof OperationError ? error.message : '注释查询失败，请稍后重试。';
    }
  }
  db.prepare(`UPDATE annotation_queries SET status=?, message=?, result_json=?, lease_token=NULL, lease_until=NULL
    WHERE job_id=? AND lease_token=?`).run(status, message, json, row.job_id, token);
  return true;
}

export function startAnnotationWorker(db: DatabaseSync) {
  const shutdown = new AbortController();
  let active: Promise<void> | undefined;
  let timer: NodeJS.Timeout;
  function schedule(delay: number) {
    timer = setTimeout(() => { active = tick(); }, delay);
    timer.unref();
  }
  async function tick() {
    let worked = false;
    try {
      worked = await runAnnotationJob(db, shutdown.signal);
    } catch {
      // Provider exceptions, including raw responses, must never enter the server log.
      console.error('Could not process the next annotation query.');
    } finally {
      if (!shutdown.signal.aborted) schedule(worked ? 0 : 650);
    }
  }
  schedule(0);
  return {
    async stop() {
      clearTimeout(timer);
      shutdown.abort();
      await active;
    },
  };
}
