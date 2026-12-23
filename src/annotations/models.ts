import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError, type OperationContext } from '../core/index.ts';
import { readBounded } from '../jobs/provider.ts';
import { recordId as id, strict } from '../library/record-studio-contracts.ts';
import { isLanAddress } from '../network.ts';

const version = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const baseUrl = Type.String({ minLength: 1, maxLength: 512 });
const model = Type.String({ minLength: 1, maxLength: 200 });
const settings = Type.Object({
  revision: version, defaultId: Type.Union([id, Type.Null()]),
  items: Type.Array(Type.Object({ modelId: id, baseUrl, model, hasKey: Type.Boolean() }, strict)),
}, strict);

const memoryKeys = new WeakMap<DatabaseSync, Buffer>();

// Keep the encryption key outside SQLite, including its WAL, operation receipts and snapshots.
function workspaceKey(db: DatabaseSync, create: boolean): Buffer {
  const file = db.location();
  if (!file) {
    if (!memoryKeys.has(db)) memoryKeys.set(db, randomBytes(32));
    return memoryKeys.get(db)!;
  }
  const path = join(dirname(file), 'text-models.key');
  if (create && !existsSync(path)) {
    writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 });
  }
  return readFileSync(path);
}

function seal(db: DatabaseSync, binding: string, value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', workspaceKey(db, true), iv);
  cipher.setAAD(Buffer.from(binding));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function openSecret(db: DatabaseSync, binding: string, value: string) {
  try {
    const bytes = Buffer.from(value, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', workspaceKey(db, false), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    decipher.setAAD(Buffer.from(binding));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new OperationError(400, 'model_key_unavailable', '无法读取模型密钥，请在设置里重新填写。');
  }
}

export function sealModelSecret(db: DatabaseSync, binding: string, value: string): string {
  return seal(db, binding, value);
}

export function openModelSecret(db: DatabaseSync, binding: string, value: string): string {
  return openSecret(db, binding, value);
}

export function readTextModelSecretForEndpoint(db: DatabaseSync, modelId: string, normalizedBaseUrl: string): string | undefined {
  const row = db.prepare('SELECT base_url, secret FROM text_model_connections WHERE model_id = ?').get(modelId) as
    { base_url?: string; secret?: string | null } | undefined;
  if (!row || !row.secret || String(row.base_url) !== normalizedBaseUrl) return undefined;
  return openSecret(db, modelId + normalizedBaseUrl, String(row.secret));
}

function owner(ctx: OperationContext) {
  if (ctx.namespace !== 'web:owner') throw new OperationError(403, 'model_owner_only', '请在 Sth 网页设置里管理模型。');
}

function readSettings(db: DatabaseSync) {
  const row = db.prepare('SELECT revision, default_id FROM text_model_settings WHERE singleton = 1').get();
  const items = db.prepare(`SELECT model_id, base_url, model, secret IS NOT NULL AS has_key
    FROM text_model_connections ORDER BY rowid`).all().map(item => ({
    modelId: String(item.model_id), baseUrl: String(item.base_url), model: String(item.model), hasKey: !!item.has_key,
  }));
  return { revision: Number(row?.revision ?? 0), defaultId: row?.default_id ? String(row.default_id) : null, items };
}

export const freeRouter = 'https://openrouter.ai/api/v1';

function checkedAddress(address: string, name: string, selfHosted: boolean) {
  const url = URL.parse(address.trim());
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !/^[^\s\p{Cc}\p{Surrogate}]+$/u.test(name) || /[?#]/.test(address)) {
    throw new OperationError(400, 'model_url_invalid', '请填写服务地址和模型名。密钥请单独填写。');
  }
  const normalized = url.href.replace(/\/+$/, '');
  if (normalized === freeRouter) {
    if (name !== 'openrouter/free' && !/^[\w.-]+\/[\w.-]+:free$/.test(name)) {
      throw new OperationError(400, 'model_free_only', '只支持 openrouter/free 或模型名以 :free 结尾的免费版本。');
    }
  } else if (!selfHosted || (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !isLanAddress(url.hostname))
      || !/^\/(?:api\/)?v1\/?$/.test(url.pathname)) {
    throw new OperationError(400, 'model_free_only', '请选择本机或局域网自托管的免费推理服务（地址以 /v1 结尾），或使用 OpenRouter 免费模型。');
  }
  return normalized;
}

const IMAGE_MODEL_RE = /(?:^|[-/_:.])(image|img|flux|dall-e|dalle|imagen|sdxl|sd3|stable-diffusion|midjourney|kolors|ideogram|recraft|seedream|wanx|banana|gpt-image|cogview|kling|jimeng)(?:$|[-/_:.0-9])/i;
const SKIP_MODEL_KINDS = new Set(['video', 'speech', 'transcription', 'audio', 'embedding', 'rerank', 'moderation', 'realtime']);
const IMAGE_ENDPOINTS = new Set(['image-generation', 'image-edit']);
const CHAT_ENDPOINTS = new Set(['chat', 'responses', 'messages', 'completions']);
const NON_VISUAL_ENDPOINT_RE = /video|audio|speech|transcription|embedding|rerank/i;
const MAX_DISCOVER_BYTES = 2 * 1024 * 1024;

export type DiscoveredModel = {
  id: string;
  ownedBy?: string;
  displayName?: string;
  suggestedKind: 'image' | 'text';
  supportsEdit?: boolean;
  supportsVision?: boolean;
};

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map(entry => entry.trim().toLowerCase())
    .filter(Boolean);
}

function classifyDiscoveredModel(item: Record<string, unknown>, rawId: string): DiscoveredModel | null {
  const kind = typeof item.kind === 'string' ? item.kind.trim().toLowerCase() : '';
  if (kind && SKIP_MODEL_KINDS.has(kind)) return null;
  const endpoints = stringList(item.supported_endpoint_types);
  const hasImageEndpoint = endpoints.some(endpoint => IMAGE_ENDPOINTS.has(endpoint));
  const hasChatEndpoint = endpoints.some(endpoint => CHAT_ENDPOINTS.has(endpoint));
  if (endpoints.length > 0 && !hasImageEndpoint && !hasChatEndpoint && endpoints.some(endpoint => NON_VISUAL_ENDPOINT_RE.test(endpoint))) {
    return null;
  }
  const modalities = item.modalities && typeof item.modalities === 'object' && !Array.isArray(item.modalities)
    ? item.modalities as Record<string, unknown>
    : undefined;
  const inputModalities = new Set([...stringList(item.input_modalities), ...stringList(modalities?.input)]);
  const outputModalities = new Set([...stringList(item.output_modalities), ...stringList(modalities?.output)]);

  const suggestedKind: 'image' | 'text' =
    kind === 'image' || outputModalities.has('image') || hasImageEndpoint
      ? 'image'
      : kind === 'chat' || kind === 'text'
        ? 'text'
        : IMAGE_MODEL_RE.test(rawId) ? 'image' : 'text';

  const ownedBy = typeof item.owned_by === 'string' && item.owned_by.trim() ? item.owned_by.trim().slice(0, 120) : undefined;
  const rawDisplay = typeof item.display_name === 'string' ? item.display_name.trim().slice(0, 120) : '';
  const displayName = rawDisplay && rawDisplay !== rawId ? rawDisplay : undefined;
  const supportsEdit = endpoints.includes('image-edit') || undefined;
  const supportsVision = inputModalities.has('image') || undefined;

  return {
    id: rawId,
    ...(ownedBy ? { ownedBy } : {}),
    ...(displayName ? { displayName } : {}),
    suggestedKind,
    ...(supportsEdit ? { supportsEdit } : {}),
    ...(supportsVision ? { supportsVision } : {}),
  };
}

export async function discoverRouterModels(
  db: DatabaseSync,
  input: Record<string, unknown>,
  request: typeof fetch = fetch,
): Promise<{ baseUrl: string; models: DiscoveredModel[] }> {
  const rawBaseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const url = URL.parse(rawBaseUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || /[?#]/.test(rawBaseUrl)) {
    throw new OperationError(400, 'model_url_invalid', '请填写有效的路由地址（以 /v1 结尾）。');
  }
  const normalized = url.href.replace(/\/+$/, '');
  const rawKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (rawKey && !/^[\x21-\x7e]+$/.test(rawKey)) {
    throw new OperationError(400, 'model_key_invalid', '请检查密钥格式。');
  }
  let apiKey: string | undefined = rawKey || undefined;
  if (!apiKey && input.reuseSavedFrom === 'art') {
    const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='art_router_config'").get();
    if (exists) {
      const row = db.prepare('SELECT base_url, secret FROM art_router_config WHERE singleton = 1').get() as
        { base_url?: string; secret?: string | null } | undefined;
      if (row?.secret && String(row.base_url) === normalized) {
        apiKey = openSecret(db, 'art-router:' + normalized, String(row.secret));
      }
    }
  } else if (!apiKey && input.reuseSavedFrom === 'text' && typeof input.modelId === 'string' && input.modelId) {
    apiKey = readTextModelSecretForEndpoint(db, input.modelId, normalized);
  }
  const fetchModels = async (target: string) => {
    try {
      return await request(target, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Accept: 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
      });
    } catch {
      throw new OperationError(400, 'model_discover_unreachable', '无法连接到该路由地址，请检查地址与服务状态。');
    }
  };
  let response = await fetchModels(`${normalized}/models?kind=all`);
  if (!response.ok && response.status !== 401 && response.status !== 403) {
    await response.body?.cancel().catch(() => {});
    response = await fetchModels(`${normalized}/models`);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      throw new OperationError(400, 'model_discover_auth', '路由拒绝访问，请检查密钥。');
    }
    throw new OperationError(400, 'model_discover_failed', `拉取模型列表失败（HTTP ${response.status}）。`);
  }
  let parsed: unknown;
  try {
    const bytes = await readBounded(response, MAX_DISCOVER_BYTES);
    parsed = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new OperationError(400, 'model_discover_failed', '路由返回的模型列表无法解析。');
  }
  const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  const rawList = Array.isArray(obj?.data) ? obj.data : Array.isArray(obj?.models) ? obj.models : null;
  if (!rawList) {
    throw new OperationError(400, 'model_discover_failed', '路由返回格式不受支持，未找到模型列表。');
  }
  const byId = new Map<string, DiscoveredModel>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const rawId = typeof item.id === 'string' ? item.id.trim() : typeof item.name === 'string' ? item.name.trim() : '';
    if (!rawId || rawId.length > 200 || !/^[^\s\p{Cc}\p{Surrogate}]+$/u.test(rawId)) continue;
    if (byId.has(rawId)) continue;
    const classified = classifyDiscoveredModel(item, rawId);
    if (!classified) continue;
    byId.set(rawId, classified);
  }
  const models = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  return { baseUrl: normalized, models };
}

export function defaultModel(db: DatabaseSync) {
  const row = db.prepare(`SELECT m.model_id, m.version FROM text_model_connections m
    JOIN text_model_settings s ON s.default_id = m.model_id`).get();
  if (!row) throw new OperationError(400, 'model_not_configured', '请先在设置里添加一个免费的文字模型。');
  return { id: String(row.model_id), version: Number(row.version) };
}

// A queued job always uses its original connection. Never send text to a replacement URL.
export function resolveModel(db: DatabaseSync, modelId: string, version: number) {
  const row = db.prepare('SELECT * FROM text_model_connections WHERE model_id = ? AND version = ?').get(modelId, version);
  if (!row) throw new OperationError(400, 'model_changed', '查询时使用的模型配置已变更，请重新查询。');
  const name = String(row.model);
  const base = checkedAddress(String(row.base_url), name, true);
  const key = row.secret ? openSecret(db, modelId + base, String(row.secret)) : undefined;
  return { baseUrl: base, model: name, key };
}

export const modelOperations = [
  defineOperation({
    id: 'generation.models.read', effect: 'read',
    description: 'Web owner only. List text model connections and the default model. No secrets are returned.',
    inputSchema: Type.Object({}, strict), outputSchema: settings,
    run(_, ctx) { owner(ctx); return readSettings(ctx.db); },
  }),
  defineOperation({
    id: 'generation.models.change', effect: 'write',
    description: 'Web owner only. Add, edit, remove or select the default free text model. For self-hosted models, confirm actual local inference. Omitted credentials are kept only for the same endpoint. An empty key clears credentials.',
    inputSchema: Type.Object({
      expectedRevision: version,
      change: Type.Union([
        Type.Object({ action: Type.Literal('save'), modelId: Type.Optional(id), baseUrl, model,
          apiKey: Type.Optional(Type.String({ maxLength: 4096 })), selfHosted: Type.Optional(Type.Boolean()) }, strict),
        Type.Object({ action: Type.Union([Type.Literal('default'), Type.Literal('remove')]), modelId: id }, strict),
      ]),
    }, strict),
    outputSchema: settings,
    run({ expectedRevision, change }, ctx) {
      owner(ctx);
      const { db } = ctx;
      const current = readSettings(db);
      if (current.revision !== expectedRevision) throw new OperationError(409, 'model_conflict', '模型配置已在别处更新，请重新读取。');
      const currentId = change.modelId;
      const existing = current.items.find(item => item.modelId === currentId);
      if (currentId && !existing) throw new OperationError(404, 'model_not_found', '这个模型已移除。');
      let defaultId = current.defaultId;
      const next = current.revision + 1;
      if (change.action === 'save') {
        const modelId = currentId ?? randomUUID();
        const name = change.model.trim();
        const address = checkedAddress(change.baseUrl, name, !!change.selfHosted);
        if (current.items.some(item => item.modelId !== modelId && item.model === name && item.baseUrl === address)) {
          throw new OperationError(400, 'model_duplicate', '这个地址下已配置同名模型。');
        }
        const key = change.apiKey?.trim();
        if (key && !/^[\x21-\x7e]+$/.test(key)) throw new OperationError(400, 'model_key_invalid', '请检查密钥格式。');
        let secret: string | null = null;
        if (key) secret = seal(db, modelId + address, key);
        else if (key === undefined && existing?.hasKey && existing.baseUrl === address) {
          secret = String(db.prepare('SELECT secret FROM text_model_connections WHERE model_id = ?').get(modelId)!.secret);
        }
        if (address === freeRouter && !secret) throw new OperationError(400, 'model_key_missing', 'OpenRouter 免费模型需要填写密钥。');
        db.prepare(`INSERT INTO text_model_connections (model_id, base_url, model, version, secret) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(model_id) DO UPDATE SET base_url=excluded.base_url, model=excluded.model,
            version=excluded.version, secret=excluded.secret`).run(modelId, address, name, next, secret);
        defaultId ??= modelId;
      } else if (change.action === 'default') {
        defaultId = change.modelId;
      } else {
        if (defaultId === change.modelId && current.items.length > 1) {
          throw new OperationError(400, 'model_default_required', '移除前请先将其他模型设为默认。');
        }
        db.prepare('DELETE FROM text_model_connections WHERE model_id = ?').run(change.modelId);
        if (defaultId === change.modelId) defaultId = null;
      }
      db.prepare(`INSERT INTO text_model_settings (singleton, revision, default_id) VALUES (1, ?, ?)
        ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision, default_id=excluded.default_id`).run(next, defaultId);
      return readSettings(db);
    },
  }),
];
