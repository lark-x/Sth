import { bindPrompt, messagesForPrompt } from '../lab/prompts.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { freeRouter, resolveModel } from '../annotations/models.ts';
import { readModelJson } from '../generation/provider.ts';
import { queueGeneration, readArtImageBinary, readArtRouterRuntime, type GenerationPlan } from './index.ts';
import {
  ArtServiceError, generateArtImage, validatedArtImage,
  type ArtMethod, type ArtServiceId,
} from './providers.ts';

type JsonObject = Record<string, unknown>;
type WorkerOptions = { request?: typeof fetch; env?: NodeJS.ProcessEnv };

const chatTimeoutMs = 90_000;
const imageTimeoutMs = 180_000;
const leaseGraceMs = 30_000;

class ArtTextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArtTextError';
  }
}

function object(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonObject : undefined;
}

function parseJson<T>(value: string, fallback: T): T {
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function transaction<T>(db: DatabaseSync, run: () => T): T {
  if (db.isTransaction) return run();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function refreshGroup(db: DatabaseSync, groupId: string) {
  const group = db.prepare(`SELECT group_id, count, status FROM art_groups WHERE group_id = ?`).get(groupId) as
    { group_id: string; count: number; status: string } | undefined;
  if (!group) return;
  const rows = db.prepare(`SELECT status, image_key FROM art_generation_items WHERE group_id = ? ORDER BY position, rowid`)
    .all(groupId) as { status: string; image_key: string | null }[];
  const total = Number(group.count);
  const succeededRows = rows.filter(row => row.status === 'succeeded');
  const succeeded = succeededRows.length;
  const queued = rows.filter(row => row.status === 'queued').length;
  const running = rows.filter(row => row.status === 'running').length;
  const unknown = rows.filter(row => row.status === 'unknown').length;
  const failed = rows.filter(row => row.status === 'failed').length;
  const terminal = queued === 0 && running === 0;
  const status = !terminal ? (running > 0 ? 'running' : 'queued')
    : succeeded === total ? 'succeeded'
      : succeeded > 0 ? 'partial'
        : unknown > 0 ? 'unknown'
          : failed > 0 ? 'failed' : 'canceled';
  const at = Date.now();
  db.prepare(`UPDATE art_groups SET status = ?, completed_at = ? WHERE group_id = ?`)
    .run(status, terminal ? at : null, groupId);
  const imageKeys = succeededRows.flatMap(row => row.image_key ? [row.image_key] : []);
  const message = db.prepare(`SELECT message_id FROM art_messages
    WHERE job_id = ? AND kind = 'result' ORDER BY rowid DESC LIMIT 1`).get(groupId) as { message_id: string } | undefined;
  if (!message) return;
  const content = !terminal ? `正在生成 ${total} 张图片…`
    : status === 'succeeded' ? `已生成 ${succeeded} 张图片。`
      : status === 'partial' ? `已生成 ${succeeded} 张图片，其余 ${total - succeeded} 张未完成。`
        : status === 'unknown' ? '生成结果未确认，Sth 没有自动重复派发。'
          : status === 'failed' ? '生成失败，请查看每张候选的错误。' : '生成任务已取消。';
  const messageStatus = !terminal ? 'pending' : (status === 'succeeded' || status === 'partial') ? 'complete' : 'failed';
  db.prepare(`UPDATE art_messages SET content = ?, status = ?, image_keys_json = ?, updated_at = ?
    WHERE message_id = ?`).run(content, messageStatus, JSON.stringify(imageKeys), at, message.message_id);
}

function recoverExpired(db: DatabaseSync, at: number) {
  const expiredJob = db.prepare(`SELECT 1 FROM art_jobs WHERE status = 'running' AND lease_until <= ? LIMIT 1`).get(at);
  const expiredItem = db.prepare(`SELECT 1 FROM art_generation_items WHERE status = 'running' AND lease_until <= ? LIMIT 1`).get(at);
  if (!expiredJob && !expiredItem) return;
  transaction(db, () => {
    const jobs = db.prepare(`UPDATE art_jobs SET status = 'failed', error = ?, lease_token = NULL, lease_until = NULL, updated_at = ?
      WHERE status = 'running' AND lease_until <= ? RETURNING job_id, message_id`)
      .all('上次执行未确认，Sth 没有自动重复派发。', at, at) as { job_id: string; message_id: string }[];
    for (const job of jobs) {
      db.prepare(`UPDATE art_messages SET content = ?, status = 'failed', updated_at = ?
        WHERE message_id = ?`).run('上次执行未确认，Sth 没有自动重复派发。', at, job.message_id);
    }
    const items = db.prepare(`UPDATE art_generation_items SET status = 'unknown', error = ?, lease_token = NULL,
      lease_until = NULL, updated_at = ? WHERE status = 'running' AND lease_until <= ?
      RETURNING item_id, group_id`).all('上次执行未确认，Sth 没有自动重复派发。', at, at) as { item_id: string; group_id: string }[];
    for (const groupId of new Set(items.map(item => item.group_id))) refreshGroup(db, groupId);
  });
}

function claimChatJob(db: DatabaseSync, at: number) {
  const token = randomUUID();
  const row = db.prepare(`UPDATE art_jobs SET status = 'running', lease_token = ?, lease_until = ?,
    attempt = attempt + 1, error = NULL, updated_at = ?
    WHERE job_id = (SELECT job_id FROM art_jobs WHERE status = 'queued' ORDER BY created_at, rowid LIMIT 1)
    RETURNING job_id, branch_id, message_id, payload_json`).get(token, at + chatTimeoutMs + leaseGraceMs, at) as
    { job_id: string; branch_id: string; message_id: string; payload_json: string } | undefined;
  return row ? { ...row, lease_token: token } : undefined;
}

function claimImageItem(db: DatabaseSync, at: number) {
  const token = randomUUID();
  const row = db.prepare(`UPDATE art_generation_items SET status = 'running', lease_token = ?, lease_until = ?,
    attempt = attempt + 1, error = NULL, updated_at = ?
    WHERE item_id = (SELECT item_id FROM art_generation_items WHERE status = 'queued' ORDER BY created_at, rowid LIMIT 1)
    RETURNING item_id, group_id, position`).get(token, at + imageTimeoutMs + leaseGraceMs, at) as
    { item_id: string; group_id: string; position: number } | undefined;
  return row ? { ...row, lease_token: token } : undefined;
}

function cleanPromptOutput(value: string) {
  return value.trim().replace(/^\x60{3}(?:[\w-]+)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1').trim();
}

function chatErrorMessage(status: number, body: unknown) {
  if (status === 401 || status === 403) return '文字模型连接被拒绝，请检查密钥和模型权限。';
  if (status === 402 || status === 429) return '文字模型的额度暂时用完，请稍后重试。';
  if (status === 413 || /context.length|context.window|too.many.tokens|maximum context/i.test(JSON.stringify(body) ?? '')) {
    return '文字内容太长，请缩短后再试。';
  }
  return `文字模型返回 HTTP ${status}，请检查服务地址和模型名。`;
}

async function completeChat(model: { baseUrl: string; model: string; key?: string }, messages: { role: string; content: string }[],
  signal: AbortSignal, request: typeof fetch) {
  let response: Response;
  try {
    response = await request(model.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(chatTimeoutMs)]),
      headers: { 'Content-Type': 'application/json', ...(model.key ? { Authorization: `Bearer ${model.key}` } : {}) },
      body: JSON.stringify({
        model: model.model, stream: false, messages,
        ...(model.baseUrl === freeRouter ? { provider: { max_price: { prompt: 0, completion: 0, request: 0 } } } : {}),
      }),
    });
  } catch {
    throw new ArtTextError('无法连接文字模型或等待超时，请检查模型设置后重试。');
  }
  if (!response.ok) {
    let detail: unknown;
    if (response.status === 400) detail = await readModelJson(response).catch(() => null);
    else void response.body?.cancel().catch(() => {});
    throw new ArtTextError(chatErrorMessage(response.status, detail));
  }
  let data: JsonObject | undefined;
  try { data = object(await readModelJson(response)); }
  catch { throw new ArtTextError('文字模型返回了无法解析的结果。'); }
  const choice = object(Array.isArray(data?.choices) ? data.choices[0] : undefined);
  if (choice?.finish_reason === 'length') throw new ArtTextError('文字内容太长，模型输出被截断。');
  const content = object(choice?.message)?.content;
  if (typeof content !== 'string' || !content.trim()) throw new ArtTextError('文字模型没有返回有效内容。');
  return content;
}

async function runChatJob(db: DatabaseSync, job: {
  job_id: string; branch_id: string; message_id: string; payload_json: string; lease_token: string;
}, signal: AbortSignal, request: typeof fetch) {
  const payload = object(parseJson<unknown>(job.payload_json, undefined));
  const branchId = typeof payload?.branchId === 'string' ? payload.branchId : job.branch_id;
  const messageId = typeof payload?.messageId === 'string' ? payload.messageId : job.message_id;
  const purpose = payload?.purpose === 'prompt' ? 'prompt' : 'chat';
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  const modelId = typeof payload?.modelId === 'string' ? payload.modelId : '';
  const modelVersion = Number(payload?.modelVersion);
  let status: 'succeeded' | 'failed' = 'failed';
  let content = '文字模型没有返回有效内容。';
  try {
    if (!text || !modelId || !Number.isInteger(modelVersion)) throw new ArtTextError('对话任务数据不完整。');
    const model = resolveModel(db, modelId, modelVersion);
    const messages = Array.isArray(payload?.messages)
      ? payload.messages as { role: string; content: string }[]
      : messagesForPrompt(bindPrompt(purpose === 'chat' ? 'art_chat' : 'art_prompt'), text);
    const answer = await completeChat(model, messages, signal, request);
    const cleaned = purpose === 'prompt' ? cleanPromptOutput(answer) : answer.trim();
    if (!cleaned) throw new ArtTextError('文字模型没有返回有效内容。');
    if (cleaned.length > 12_000) throw new ArtTextError('文字模型返回的内容过长，请缩短后再试。');
    content = cleaned;
    status = 'succeeded';
  } catch (error) {
    if (signal.aborted) content = '服务已停止，本次请求未完成；Sth 不会自动重复派发。';
    else if (error instanceof OperationError || error instanceof ArtTextError) content = error.message;
    else content = '文字模型请求失败，请稍后重试。';
  }
  const at = Date.now();
  transaction(db, () => {
    const settled = db.prepare(`UPDATE art_jobs SET status = ?, error = ?, lease_token = NULL, lease_until = NULL, updated_at = ?
      WHERE job_id = ? AND lease_token = ?`).run(status, status === 'succeeded' ? null : content, at, job.job_id, job.lease_token);
    if (!settled.changes) return;
    if (status === 'succeeded' && payload?.plan) queueGeneration(db, payload.plan as GenerationPlan, content);
    db.prepare(`UPDATE art_messages SET content = ?, status = ?, updated_at = ? WHERE message_id = ?`)
      .run(content, status === 'succeeded' ? 'complete' : 'failed', at, messageId);
  });
}

function extensionFor(contentType: string) {
  if (contentType === 'image/jpeg') return 'jpg';
  if (contentType === 'image/webp') return 'webp';
  if (contentType === 'image/gif') return 'gif';
  return 'png';
}

function storeGeneratedImage(db: DatabaseSync, fields: {
  groupId: string; conceptId: string; itemId: string; position: number; parentKey: string | null;
  prompt: string; service: ArtServiceId; method: ArtMethod; parameters: Record<string, unknown>;
  bytes: Uint8Array; contentType: string;
}) {
  const checked = validatedArtImage(fields.bytes);
  const contentType = checked.contentType;
  const bytes = Buffer.from(checked.bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const existing = db.prepare('SELECT asset_id, kind FROM workspace_assets WHERE sha256 = ?').get(sha256) as
    { asset_id: string; kind: string } | undefined;
  if (existing && existing.kind !== 'image') throw new ArtServiceError('failed', '生成图片的哈希与已有非图片素材冲突。');
  const assetId = existing?.asset_id ?? randomUUID();
  if (!existing) {
    db.prepare(`INSERT INTO workspace_assets(asset_id, kind, name, content_type, sha256, byte_length, bytes)
      VALUES (?, 'image', ?, ?, ?, ?, ?)`).run(assetId,
      `art-${fields.groupId.slice(0, 8)}-${fields.position + 1}.${extensionFor(contentType)}`,
      contentType, sha256, bytes.byteLength, bytes);
  }
  // Identical bytes can represent separate takes. Only the asset content is shared.
  const imageKey = existing ? `asset:${assetId}~${fields.itemId}` : `asset:${assetId}`;
  const at = Date.now();
  db.prepare(`INSERT INTO art_image_metadata(image_key, concept_id, parent_key, prompt, service, method, group_id, parameters_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(image_key) DO UPDATE SET concept_id=excluded.concept_id, parent_key=excluded.parent_key,
      prompt=excluded.prompt, service=excluded.service, method=excluded.method, group_id=excluded.group_id,
      parameters_json=excluded.parameters_json, created_at=excluded.created_at`).run(
    imageKey, fields.conceptId, fields.parentKey, fields.prompt, fields.service, fields.method,
    fields.groupId, JSON.stringify(fields.parameters), at);
  db.prepare(`UPDATE art_generation_items SET status = 'succeeded', image_key = ?, error = NULL,
    lease_token = NULL, lease_until = NULL, updated_at = ? WHERE item_id = ?`).run(imageKey, at, fields.itemId);
  refreshGroup(db, fields.groupId);
  return imageKey;
}

async function runImageItem(db: DatabaseSync, item: { item_id: string; group_id: string; position: number; lease_token: string },
  signal: AbortSignal, request: typeof fetch, env: NodeJS.ProcessEnv) {
  const group = db.prepare(`SELECT group_id, concept_id, branch_id, reference_key, prompt, service, method, parameters_json
    FROM art_groups WHERE group_id = ?`).get(item.group_id) as {
    group_id: string; concept_id: string; branch_id: string; reference_key: string | null;
    prompt: string; service: ArtServiceId; method: ArtMethod; parameters_json: string;
  } | undefined;
  let status: 'succeeded' | 'failed' | 'unknown' = 'failed';
  let message = '生成失败，请稍后重试。';
  const callSignal = AbortSignal.any([signal, AbortSignal.timeout(imageTimeoutMs)]);
  try {
    if (!group) throw new OperationError(404, 'art_group_not_found', '找不到生成任务所属的构思。');
    const reference = group.method === 'edit'
      ? (() => {
          if (!group.reference_key) throw new OperationError(400, 'art_reference_required', '原图修改缺少参考图片。');
          const bytes = readArtImageBinary(db, group.reference_key);
          return { bytes: bytes.bytes, contentType: bytes.contentType, filename: `reference-${item.item_id}` };
        })()
      : undefined;
    const parameters = parseJson<Record<string, unknown>>(group.parameters_json, {});
    const result = await generateArtImage(group.service, {
      requestId: item.item_id, method: group.method, prompt: group.prompt,
      ...(reference ? { reference } : {}), parameters, signal: callSignal, request,
    }, env, readArtRouterRuntime(db));
    transaction(db, () => {
      const claimed = db.prepare('SELECT 1 FROM art_generation_items WHERE item_id=? AND lease_token=?').get(item.item_id, item.lease_token);
      if (!claimed) return;
      storeGeneratedImage(db, {
        groupId: group.group_id, conceptId: group.concept_id, itemId: item.item_id, position: item.position,
        parentKey: group.reference_key, prompt: group.prompt, service: group.service, method: group.method,
        parameters: result.parameters, bytes: result.bytes, contentType: result.contentType,
      });
    });
    status = 'succeeded';
  } catch (error) {
    if (signal.aborted) {
      status = 'unknown';
      message = '服务已停止，本次执行结果未确认；Sth 不会自动重复派发。';
    } else if (callSignal.aborted) {
      status = 'unknown';
      message = '绘图服务等待超时，本次执行结果未确认；Sth 不会自动重复派发。';
    } else if (error instanceof ArtServiceError) {
      status = error.state === 'unknown' ? 'unknown' : 'failed';
      message = error.message;
    } else if (error instanceof OperationError) {
      message = error.message;
    }
  }
  if (status === 'succeeded') return;
  const at = Date.now();
  transaction(db, () => {
    db.prepare(`UPDATE art_generation_items SET status = ?, error = ?, lease_token = NULL, lease_until = NULL,
      updated_at = ? WHERE item_id = ? AND lease_token = ?`).run(status, message, at, item.item_id, item.lease_token);
    if (group) refreshGroup(db, group.group_id);
  });
}

export async function runArtJob(db: DatabaseSync, shutdown: AbortSignal, request: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env) {
  if (shutdown.aborted) return false;
  const at = Date.now();
  recoverExpired(db, at);
  const chat = claimChatJob(db, at);
  if (chat) {
    await runChatJob(db, chat, shutdown, request);
    return true;
  }
  const image = claimImageItem(db, at);
  if (image) {
    await runImageItem(db, image, shutdown, request, env);
    return true;
  }
  return false;
}

export function startArtWorker(db: DatabaseSync, options: WorkerOptions = {}) {
  const shutdown = new AbortController();
  const request = options.request ?? fetch;
  const env = options.env ?? process.env;
  let active: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  function schedule(delay: number) {
    timer = setTimeout(() => { active = tick(); }, delay);
    timer.unref();
  }
  async function tick() {
    let worked = false;
    try {
      worked = await runArtJob(db, shutdown.signal, request, env);
    } catch {
      console.error('Could not process the next image creation task.');
    } finally {
      if (!shutdown.signal.aborted) schedule(worked ? 0 : 650);
    }
  }
  schedule(0);
  return async () => {
    if (timer) clearTimeout(timer);
    shutdown.abort();
    await active;
  };
}
