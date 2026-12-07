import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/operations.ts';
import { serializeJson } from '../core/json.ts';
import { assertStorableText, requireProject } from '../library/storage.ts';
import type { StudioCanvasUpdate } from './tools.ts';

export interface StudioAttachment {
  assetId: string;
  name?: string;
  kind?: 'image' | 'audio';
  contentType?: string;
  href?: string;
}
export interface StudioToolEvent {
  name: string;
  toolCallId?: string;
  status?: 'running' | 'done' | 'error';
  arguments?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  canvasUpdates?: StudioCanvasUpdate[];
}
export interface StudioThread {
  threadId: string;
  projectId: string;
  title: string;
  model?: string;
  createdAt: string;
  updatedAt: string;
}
export interface StudioMessage {
  messageId: string;
  threadId: string;
  position: number;
  role: 'user' | 'assistant';
  text: string;
  attachments: StudioAttachment[];
  toolEvents: StudioToolEvent[];
  model?: string;
  createdAt: string;
}
type ThreadRow = {
  thread_id: string; project_id: string; title: string; model: string | null; created_at: string; updated_at: string;
};
type MessageRow = {
  message_id: string; thread_id: string; position: number; role: StudioMessage['role']; text: string;
  attachments_json: string; tool_events_json: string; model: string | null; created_at: string;
};
function threadFrom(row: ThreadRow): StudioThread {
  return { threadId: row.thread_id, projectId: row.project_id, title: row.title,
    ...(row.model === null ? {} : { model: row.model }), createdAt: row.created_at, updatedAt: row.updated_at };
}
function messageFrom(row: MessageRow): StudioMessage {
  return { messageId: row.message_id, threadId: row.thread_id, position: row.position, role: row.role, text: row.text,
    attachments: JSON.parse(row.attachments_json), toolEvents: JSON.parse(row.tool_events_json),
    ...(row.model === null ? {} : { model: row.model }), createdAt: row.created_at };
}
function requireThread(db: DatabaseSync, threadId: string) {
  assertStorableText(threadId);
  const row = db.prepare('SELECT * FROM studio_threads WHERE thread_id = ?').get(threadId) as ThreadRow | undefined;
  if (!row) throw new OperationError(404, 'studio_thread_not_found', '找不到这段创作对话。');
  return threadFrom(row);
}
function atomic<T>(db: DatabaseSync, work: () => T): T {
  const savepoint = `studio_${randomUUID().replaceAll('-', '')}`;
  const nested = db.isTransaction;
  db.exec(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec(nested ? `RELEASE ${savepoint}` : 'COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec(nested ? `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` : 'ROLLBACK');
    throw error;
  }
}
function cleanTitle(value: string) {
  assertStorableText(value);
  if (!value.trim() || value.length > 300) throw new OperationError(400, 'studio_invalid_title', '对话标题应为 1 到 300 个字符。');
  return value.trim();
}
function nextTimestamp(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

export function listThreads(db: DatabaseSync, projectId: string): StudioThread[] {
  requireProject(db, projectId);
  return (db.prepare('SELECT * FROM studio_threads WHERE project_id = ? ORDER BY updated_at DESC, thread_id')
    .all(projectId) as ThreadRow[]).map(threadFrom);
}
export function createThread(db: DatabaseSync, input: { projectId: string; title?: string; model?: string }): StudioThread {
  requireProject(db, input.projectId);
  assertStorableText(input.model);
  const threadId = randomUUID();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO studio_threads (thread_id, project_id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(threadId, input.projectId, cleanTitle(input.title ?? '创作对话'), input.model ?? null, now, now);
  return requireThread(db, threadId);
}
export function readThread(db: DatabaseSync, threadId: string): { thread: StudioThread; messages: StudioMessage[] } {
  const thread = requireThread(db, threadId);
  const messages = (db.prepare('SELECT * FROM studio_messages WHERE thread_id = ? ORDER BY position')
    .all(threadId) as MessageRow[]).map(messageFrom);
  return { thread, messages };
}
export function getOrCreateDefaultThread(db: DatabaseSync, projectId: string, model?: string): StudioThread {
  return atomic(db, () => listThreads(db, projectId)[0] ?? createThread(db, { projectId, model }));
}
export function updateThread(db: DatabaseSync, threadId: string, input: { title?: string; model?: string | null }): StudioThread {
  return atomic(db, () => {
    const current = requireThread(db, threadId);
    assertStorableText(input.model ?? undefined);
    db.prepare('UPDATE studio_threads SET title = ?, model = ?, updated_at = ? WHERE thread_id = ?')
      .run(input.title === undefined ? current.title : cleanTitle(input.title),
        input.model === undefined ? current.model ?? null : input.model, nextTimestamp(current.updatedAt), threadId);
    return requireThread(db, threadId);
  });
}
export function appendMessage(db: DatabaseSync, threadId: string, input: {
  role: StudioMessage['role']; text: string; attachments?: StudioAttachment[]; toolEvents?: StudioToolEvent[]; model?: string;
}): StudioMessage {
  assertStorableText(input.text, input.model);
  if (!Array.isArray(input.attachments ?? []) || !Array.isArray(input.toolEvents ?? [])) {
    throw new OperationError(400, 'studio_invalid_message', '附件和工具记录必须是数组。');
  }
  const attachments = serializeJson(input.attachments ?? []);
  const events = serializeJson(input.toolEvents ?? []);
  return atomic(db, () => {
    const thread = requireThread(db, threadId);
    const messageId = randomUUID();
    const now = nextTimestamp(thread.updatedAt);
    db.prepare(`INSERT INTO studio_messages
      (message_id, thread_id, position, role, text, attachments_json, tool_events_json, model, created_at)
      SELECT ?, ?, COALESCE(MAX(position), 0) + 1, ?, ?, ?, ?, ?, ? FROM studio_messages WHERE thread_id = ?`)
      .run(messageId, threadId, input.role, input.text, attachments, events, input.model ?? null, now, threadId);
    db.prepare('UPDATE studio_threads SET updated_at = ? WHERE thread_id = ?').run(now, threadId);
    return messageFrom(db.prepare('SELECT * FROM studio_messages WHERE message_id = ?').get(messageId) as MessageRow);
  });
}
