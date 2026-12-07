import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { readAssetMetadata } from '../assets/index.ts';
import { OperationError, type Operations } from '../core/operations.ts';
import { assertStorableText } from '../library/storage.ts';
import { listStudioModels, runStudioChatTurn, type StudioConfig } from './llm.ts';
import { appendMessage, createThread, getOrCreateDefaultThread, listThreads, readThread, updateThread,
  type StudioAttachment } from './storage.ts';
import type { StudioImageGenerator } from './tools.ts';

interface StudioRequestContext {
  db: DatabaseSync;
  operations: Operations;
  config: StudioConfig;
  generateImage: StudioImageGenerator;
  readBody(req: IncomingMessage): Promise<Record<string, unknown>>;
}
function invalid(message: string): never { throw new OperationError(400, 'studio_invalid_request', message); }
function text(value: unknown, field: string, max = 128, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) invalid(`${field} 格式无效。`);
  assertStorableText(value);
  return value;
}
function optionalText(value: unknown, field: string, max: number) { return value === undefined ? undefined : text(value, field, max); }
function json(res: ServerResponse, data: unknown) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function attachments(db: DatabaseSync, input: unknown): StudioAttachment[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 16) invalid('附件必须是最多 16 项的数组。');
  return input.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalid('附件格式无效。');
    const asset = readAssetMetadata(db, text(item.assetId, 'assetId'));
    return { assetId: asset.assetId, ...(asset.name === undefined ? {} : { name: asset.name }),
      kind: asset.kind, contentType: asset.contentType, href: asset.href };
  });
}
function focus(input: unknown) {
  if (input === undefined || input === null) return input;
  if (typeof input !== 'object' || Array.isArray(input)) invalid('画布焦点格式无效。');
  const value = input as Record<string, unknown>;
  if (!['world', 'character', 'entity', 'scene'].includes(String(value.kind))) invalid('画布焦点类型无效。');
  return { kind: value.kind, label: text(value.label, 'focus.label', 300),
    ...(value.id === undefined ? {} : { id: text(value.id, 'focus.id') }) };
}

export async function handleStudioRequest(req: IncomingMessage, res: ServerResponse, url: URL, ctx: StudioRequestContext): Promise<void> {
  const { db, operations, config, generateImage } = ctx;
  const path = url.pathname;
  if (path === '/api/web/studio/models' && req.method === 'GET') return json(res, await listStudioModels(config));
  if (path === '/api/web/studio/threads' && req.method === 'GET') {
    const threadId = url.searchParams.get('threadId');
    const selected = threadId !== null ? readThread(db, text(threadId, 'threadId'))
      : readThread(db, getOrCreateDefaultThread(db, text(url.searchParams.get('projectId'), 'projectId'), config.defaultModel).threadId);
    return json(res, { threads: listThreads(db, selected.thread.projectId), activeThread: { ...selected.thread, messages: selected.messages } });
  }
  if (path === '/api/web/studio/threads' && req.method === 'POST') {
    const input = await ctx.readBody(req);
    const thread = createThread(db, { projectId: text(input.projectId, 'projectId'), title: optionalText(input.title, 'title', 300),
      model: optionalText(input.model, 'model', 300) ?? config.defaultModel });
    return json(res, { thread: { ...thread, messages: [] } });
  }
  if (path !== '/api/web/studio/chat' || req.method !== 'POST') {
    throw new OperationError(404, 'missing_endpoint', '接口不存在。');
  }
  const input = await ctx.readBody(req);
  const projectId = text(input.projectId, 'projectId'), threadId = text(input.threadId, 'threadId');
  const userText = text(input.text ?? '', 'text', 100_000, true);
  const model = optionalText(input.model, 'model', 300);
  const focusContext = focus(input.focus);
  const { thread } = readThread(db, threadId);
  if (thread.projectId !== projectId) throw new OperationError(409, 'studio_project_mismatch', '对话不属于当前作品。');
  const resolvedAttachments = attachments(db, input.attachments);
  if (!userText.trim() && !resolvedAttachments.length) invalid('请输入内容或添加参考素材。');

  req.socket?.setTimeout(0);
  res.setTimeout(0);
  const controller = new AbortController();
  const onClose = () => { if (!res.writableEnded) controller.abort(); };
  const onAborted = () => controller.abort();
  res.on('close', onClose);
  req.on('aborted', onAborted);
  let keepalive: ReturnType<typeof setInterval> | undefined;
  const emit = (event: string, data: unknown) => {
    if (!controller.signal.aborted && !res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    if (req.aborted || res.destroyed) controller.abort();
    controller.signal.throwIfAborted();
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    const userMessage = appendMessage(db, threadId, { role: 'user', text: userText, attachments: resolvedAttachments });
    const title = userMessage.position === 1 && thread.title === '创作对话' && userText.trim()
      ? [...userText.trim()].slice(0, 24).join('') : undefined;
    if (title || (model && model !== thread.model)) updateThread(db, threadId, { ...(title ? { title } : {}), ...(model ? { model } : {}) });
    emit('message_saved', { userMessage });
    keepalive = setInterval(() => {
      if (!controller.signal.aborted && !res.writableEnded && !res.destroyed) res.write(': keepalive\n\n');
    }, 15_000);
    keepalive.unref();
    const turn = await runStudioChatTurn({ db, operations, config, generateImage, projectId, threadId, userMessage, model, focus: focusContext }, {
      textDelta: delta => emit('text_delta', { delta }), toolStart: event => emit('tool_start', event),
      toolDone: event => emit('tool_done', event), canvasUpdated: updates => emit('canvas_updated', { updates }),
    }, controller.signal);
    if (!controller.signal.aborted) {
      const assistantMessage = appendMessage(db, threadId, { role: 'assistant', text: turn.text, toolEvents: turn.toolEvents, model: turn.model });
      emit('done', { assistantMessage });
    }
  } catch (error) {
    if (!controller.signal.aborted && !res.writableEnded) emit('error', {
      code: error instanceof OperationError ? error.code : 'studio_chat_failed',
      message: error instanceof OperationError ? error.message : '对话暂时无法完成，请稍后重试。',
    });
  } finally {
    clearInterval(keepalive);
    req.off('aborted', onAborted);
    res.off('close', onClose);
    res.end();
  }
}
