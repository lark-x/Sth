import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { isValidApiKey, parseHttpBaseUrl, readBounded } from './http.ts';
import { openModelSecret, readTextModelSecretForEndpoint } from './secrets.ts';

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

export function classifyDiscoveredModel(item: Record<string, unknown>, rawId: string): DiscoveredModel | null {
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
  const url = parseHttpBaseUrl(rawBaseUrl);
  if (!url) {
    throw new OperationError(400, 'model_url_invalid', '请填写有效的路由地址（以 /v1 结尾）。');
  }
  const normalized = url.href.replace(/\/+$/, '');
  const rawKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (rawKey && !isValidApiKey(rawKey)) {
    throw new OperationError(400, 'model_key_invalid', '请检查密钥格式。');
  }
  let apiKey: string | undefined = rawKey || undefined;
  if (!apiKey && input.reuseSavedFrom === 'art') {
    const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='art_router_config'").get();
    if (exists) {
      const row = db.prepare('SELECT base_url, secret FROM art_router_config WHERE singleton = 1').get() as
        { base_url?: string; secret?: string | null } | undefined;
      if (row?.secret && String(row.base_url) === normalized) {
        apiKey = openModelSecret(db, 'art-router:' + normalized, String(row.secret));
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
