import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError, type Operations } from '../core/operations.ts';
import { readThread, type StudioMessage, type StudioToolEvent } from './storage.ts';
import { buildStudioSystemPrompt, executeStudioTool, STUDIO_TOOL_DEFINITIONS,
  type StudioCanvasUpdate, type StudioImageGenerator } from './tools.ts';

export interface StudioConfig {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  imageModel: string;
}
export function createStudioConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StudioConfig {
  return {
    baseUrl: (env.STH_STUDIO_BASE_URL?.trim() || 'http://127.0.0.1:3425/v1').replace(/\/+$/, ''),
    apiKey: env.STH_STUDIO_API_KEY?.trim() || 'magpie',
    defaultModel: env.STH_STUDIO_DEFAULT_MODEL?.trim() || 'codex/gpt-6.2-astra',
    imageModel: env.STH_STUDIO_IMAGE_MODEL?.trim() || 'group/image',
  };
}
export interface StudioModelsState {
  configured: boolean;
  defaultModel: string;
  imageModel: string;
  models: Array<{ id: string; label: string }>;
  error: string | null;
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export async function listStudioModels(config: StudioConfig, signal?: AbortSignal): Promise<StudioModelsState> {
  const state = { defaultModel: config.defaultModel, imageModel: config.imageModel };
  try {
    const response = await fetch(`${config.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
      signal: AbortSignal.any([AbortSignal.timeout(5_000), ...(signal ? [signal] : [])]),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error('Model discovery failed');
    }
    const body: unknown = await response.json();
    if (!object(body) || !Array.isArray(body.data) || body.data.some(item => !object(item) || typeof item.id !== 'string' || !item.id.trim())) {
      throw new Error('Invalid model catalog');
    }
    const ids = new Set([config.defaultModel, ...body.data.map(item => item.id as string)]);
    return { ...state, configured: true, models: [...ids].map(id => ({ id, label: id })), error: null };
  } catch {
    return { ...state, configured: false, models: [], error: '无法连接模型网关，请检查 STH_STUDIO_BASE_URL 与模型服务状态。' };
  }
}

export interface StudioTurnToolEvent extends StudioToolEvent {
  id: string;
  toolCallId: string;
  label: string;
  status: 'done' | 'error';
  summary: string;
  canvasUpdates: StudioCanvasUpdate[];
}
type ToolStart = { id: string; name: string; label: string };
export interface StudioChatEmitter {
  textDelta(delta: string): void;
  toolStart(event: ToolStart): void;
  toolDone(event: ToolStart & { status: 'done' | 'error'; summary: string }): void;
  canvasUpdated(updates: StudioCanvasUpdate[]): void;
}
export interface StudioChatTurnParams {
  db: DatabaseSync;
  operations: Operations;
  config: StudioConfig;
  generateImage?: StudioImageGenerator;
  projectId: string;
  threadId: string;
  userMessage: StudioMessage;
  model?: string;
  focus?: unknown;
}
export const MAX_TOOL_ROUNDS = 8;
const toolLabels: Record<string, string> = {
  get_project_overview: '读取作品概览', update_world_bible: '更新世界与画风',
  upsert_character: '整理人物卡片', upsert_entity: '整理地点与设定', write_scene: '撰写场景正文',
  record_decision_or_fact: '记录设定与事实', generate_reference_image: '生成视觉参考图', list_project_assets: '查看素材库',
};
const streamError = () => new OperationError(502, 'studio_chat_failed', '模型对话暂时中断，请检查模型网关后重试。');

/** Decode bytes before splitting lines: both a UTF-8 character and CRLF may span chunks. */
async function* streamFrames(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '', data: string[] = [], frameBytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      let start = 0;
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] !== '\n' && buffer[i] !== '\r') continue;
        if (buffer[i] === '\r' && i === buffer.length - 1 && !chunk.done) break;
        const line = buffer.slice(start, i);
        if (buffer[i] === '\r' && buffer[i + 1] === '\n') i++;
        start = i + 1;
        if (!line) {
          const payload = data.join('\n');
          data = []; frameBytes = 0;
          if (!payload) continue;
          if (payload.trim() === '[DONE]') return;
          yield JSON.parse(payload) as unknown;
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':');
          if ((colon < 0 ? line : line.slice(0, colon)) === 'data') {
            let value = colon < 0 ? '' : line.slice(colon + 1);
            if (value.startsWith(' ')) value = value.slice(1);
            data.push(value); frameBytes += value.length;
            if (frameBytes > 1024 * 1024) throw streamError();
          }
        }
      }
      buffer = buffer.slice(start);
      if (buffer.length > 1024 * 1024) throw streamError();
      if (chunk.done) throw streamError(); // A truncated stream must never commit partial tool arguments.
    }
  } finally {
    try { await reader.cancel(); } catch { /* An aborted fetch may already be closed. */ }
    reader.releaseLock();
  }
}
type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
type ChatMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };

export async function runStudioChatTurn(params: StudioChatTurnParams, emit: StudioChatEmitter, signal: AbortSignal) {
  signal.throwIfAborted();
  const { db, operations, projectId, threadId, config, userMessage, generateImage } = params;
  const saved = readThread(db, threadId);
  if (saved.thread.projectId !== projectId || userMessage.threadId !== threadId) {
    throw new OperationError(409, 'studio_project_mismatch', '对话不属于当前作品。');
  }
  const selectedModel = params.model ?? saved.thread.model ?? config.defaultModel;
  const messages: ChatMessage[] = [{ role: 'system', content: buildStudioSystemPrompt(db, projectId, params.focus) },
    ...saved.messages.filter(message => message.position <= userMessage.position).slice(-24).map(message => ({
      role: message.role,
      content: message.text + (message.role === 'user' && message.attachments.length
        ? `\n[用户附带参考素材：${message.attachments.map(asset => `assetId=${asset.assetId}`).join('，')}]` : ''),
    }))];
  const toolEvents: StudioTurnToolEvent[] = [];
  let fullAssistantText = '';
  const textDelta = (delta: string) => { fullAssistantText += delta; emit.textDelta(delta); };
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    signal.throwIfAborted();
    const calls = new Map<number, ToolCall>();
    let roundText = '';
    try {
      const upstreamSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: selectedModel, stream: true, messages, tools: STUDIO_TOOL_DEFINITIONS, tool_choice: 'auto' }),
        signal: upstreamSignal,
      });
      if (!response.ok || !response.body || !response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
        await response.body?.cancel();
        throw streamError();
      }
      for await (const frame of streamFrames(response.body, upstreamSignal)) {
        if (!object(frame) || frame.error || !Array.isArray(frame.choices)) throw streamError();
        // Empty choices are valid usage-only frames.
        const choice = frame.choices.find(item => object(item) && (item.index === 0 || item.index === undefined));
        if (!choice) continue;
        if (!object(choice) || !object(choice.delta)) throw streamError();
        const delta = choice.delta;
        if (typeof delta.content === 'string') { roundText += delta.content; textDelta(delta.content); }
        if (delta.tool_calls !== undefined) {
          if (!Array.isArray(delta.tool_calls)) throw streamError();
          for (const item of delta.tool_calls) {
            if (!object(item) || !Number.isSafeInteger(item.index) || Number(item.index) < 0 || Number(item.index) >= 32) throw streamError();
            const index = item.index as number;
            const call = calls.get(index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
            if (typeof item.id === 'string') call.id += item.id;
            if (object(item.function)) {
              if (typeof item.function.name === 'string') call.function.name += item.function.name;
              if (typeof item.function.arguments === 'string') call.function.arguments += item.function.arguments;
            }
            if (call.function.arguments.length > 1024 * 1024) throw streamError();
            calls.set(index, call);
          }
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      throw error instanceof OperationError ? error : streamError();
    }
    if (!calls.size) return { text: fullAssistantText, toolEvents, model: selectedModel };
    const toolCalls = [...calls].sort(([a], [b]) => a - b).map(([, call]) => ({ ...call, id: call.id || randomUUID() }));
    messages.push({ role: 'assistant', content: roundText || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      signal.throwIfAborted();
      const { id, function: { name, arguments: rawArgs } } = call;
      const label = Object.hasOwn(toolLabels, name) ? toolLabels[name] : '执行创作工具';
      emit.toolStart({ id, name, label });
      let event: StudioTurnToolEvent, output: unknown;
      try {
        const result = await executeStudioTool({ db, operations, projectId, generateImage }, name, rawArgs, signal);
        signal.throwIfAborted();
        const summary = result.canvasUpdates.map(update => update.label).join('；') || `${label}完成`;
        event = { id, toolCallId: id, name, label, status: 'done', summary, canvasUpdates: result.canvasUpdates, result: result.result };
        output = result.result;
      } catch (error) {
        signal.throwIfAborted();
        const summary = error instanceof OperationError ? error.message : '创作工具暂时无法完成，请稍后重试。';
        event = { id, toolCallId: id, name, label, status: 'error', summary, error: summary, canvasUpdates: [] };
        output = { error: error instanceof OperationError ? error.code : 'studio_tool_failed', message: summary };
      }
      toolEvents.push(event);
      emit.toolDone({ id, name, label, status: event.status, summary: event.summary });
      if (event.canvasUpdates.length) emit.canvasUpdated(event.canvasUpdates);
      messages.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(output) });
    }
  }
  textDelta('\n本轮已达到工具调用上限，已完成的更新已保存。请继续对话以完成后续内容。');
  return { text: fullAssistantText, toolEvents, model: selectedModel };
}
