import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Static } from '@sinclair/typebox';
import { openModelSecret } from '../ai/index.ts';
import { OperationError } from '../core/index.ts';
import { bindPrompt, messagesForPrompt } from '../lab/prompts.ts';
import type { ArtImageMetadata, BranchRow, ConceptRow, generateOptions, RouterRow } from './contracts.ts';
import { artRuntime, type ArtMethod, type ArtRouterProtocol, type ArtServiceId, type StoredArtRouter } from './providers.ts';

export function now() { return Date.now(); }

export function invalid(message: string): never {
  throw new OperationError(400, 'art_invalid_input', message);
}

export function assertText(value: string | undefined, label: string, required = false) {
  if (value === undefined) {
    if (required) invalid(`${label}不能为空。`);
    return;
  }
  if (/[\0\p{Surrogate}]/u.test(value)) invalid(`${label}包含无法保存的字符。`);
  if (required && !value.trim()) invalid(`${label}不能为空。`);
}

export function cleanTitle(value: string | undefined, fallback: string) {
  const title = value?.trim().replace(/\s+/g, ' ').slice(0, 120);
  return title || fallback;
}

export function titleFromText(text: string | undefined) {
  const line = text?.trim().replace(/\s+/g, ' ').slice(0, 48);
  return line || '新的图片构思';
}

function splitImageKey(key: string): { kind: 'asset' | 'media'; id: string } {
  const match = /^(asset|media):([A-Za-z0-9_-]{1,128})(~[a-f0-9-]{36})?$/.exec(key);
  if (!match) invalid('图片引用必须是 asset:UUID 或 media:UUID。');
  return { kind: match[1] as 'asset' | 'media', id: match[2] };
}

export function artImageHref(key: string): string {
  const { kind, id: value } = splitImageKey(key);
  return kind === 'asset'
    ? `/api/web/assets/${encodeURIComponent(value)}/content`
    : `/api/web/media/${encodeURIComponent(value)}/content`;
}

export function readArtImageBinary(db: DatabaseSync, key: string): { bytes: Buffer; contentType: string; sha256: string } {
  const { kind, id: value } = splitImageKey(key);
  if (kind === 'asset') {
    const row = db.prepare('SELECT bytes, content_type, sha256 FROM workspace_assets WHERE asset_id = ? AND kind = \'image\'').get(value) as
      { bytes: Uint8Array; content_type: string; sha256: string } | undefined;
    if (!row) throw new OperationError(404, 'art_image_not_found', '找不到这张参考图片。');
    return { bytes: Buffer.from(row.bytes), contentType: row.content_type, sha256: row.sha256 };
  }
  const row = db.prepare('SELECT bytes, content_type, sha256 FROM media_images WHERE media_id = ?').get(value) as
    { bytes: Uint8Array; content_type: string; sha256: string } | undefined;
  if (!row) throw new OperationError(404, 'art_image_not_found', '找不到这张参考图片。');
  return { bytes: Buffer.from(row.bytes), contentType: row.content_type, sha256: row.sha256 };
}

export function imageExists(db: DatabaseSync, key: string) {
  if (key.includes('~') && !db.prepare('SELECT 1 FROM art_image_metadata WHERE image_key=?').get(key)) {
    throw new OperationError(404, 'art_image_not_found', '找不到这个图片版本。');
  }
  const { kind, id: value } = splitImageKey(key);
  const row = kind === 'asset'
    ? db.prepare('SELECT 1 FROM workspace_assets WHERE asset_id = ? AND kind = \'image\'').get(value)
    : db.prepare('SELECT 1 FROM media_images WHERE media_id = ?').get(value);
  if (!row) throw new OperationError(404, 'art_image_not_found', '找不到这张图片。');
}

export function artMetadata(db: DatabaseSync, key: string): ArtImageMetadata {
  const row = db.prepare(`SELECT parent_key, prompt, service, method, group_id
    FROM art_image_metadata WHERE image_key = ?`).get(key) as {
    parent_key: string | null; prompt: string | null; service: string | null; method: string | null; group_id: string | null;
  } | undefined;
  if (!row) return {};
  return {
    ...(row.parent_key ? { parentKey: row.parent_key } : {}),
    ...(row.prompt ? { prompt: row.prompt } : {}),
    ...(row.service ? { service: row.service } : {}),
    ...(row.method ? { method: row.method } : {}),
    ...(row.group_id ? { groupId: row.group_id } : {}),
  };
}

export function readSettingsRow(db: DatabaseSync) {
  return db.prepare('SELECT revision, prompt_preview, default_service FROM art_settings WHERE singleton = 1').get() as
    { revision: number; prompt_preview: number; default_service: 'auto' | ArtServiceId };
}

export function readRouterRow(db: DatabaseSync): RouterRow {
  const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='art_router_config'").get();
  if (!exists) {
    return { base_url: '', model: '', protocol: 'auto', size: '1024x1024', quality: 'auto', secret: null };
  }
  const row = db.prepare(`SELECT base_url, model, protocol, size, quality, secret
    FROM art_router_config WHERE singleton = 1`).get() as RouterRow | undefined;
  return row ?? { base_url: '', model: '', protocol: 'auto', size: '1024x1024', quality: 'auto', secret: null };
}

export function readArtRouterRuntime(db: DatabaseSync): StoredArtRouter | undefined {
  const row = readRouterRow(db);
  if (!row.base_url.trim() || !row.model.trim()) return undefined;
  const apiKey = row.secret ? openModelSecret(db, 'art-router:' + row.base_url, String(row.secret)) : undefined;
  return {
    baseUrl: String(row.base_url),
    model: String(row.model),
    protocol: row.protocol === 'images' || row.protocol === 'chat' ? row.protocol : 'auto',
    size: String(row.size || '1024x1024'),
    quality: String(row.quality || 'auto'),
    ...(apiKey ? { apiKey } : {}),
  };
}

export function readSettings(db: DatabaseSync, env: NodeJS.ProcessEnv = process.env) {
  const row = readSettingsRow(db);
  const routerRow = readRouterRow(db);
  const protocol: ArtRouterProtocol = routerRow.protocol === 'images' || routerRow.protocol === 'chat'
    ? routerRow.protocol : 'auto';
  const router: StoredArtRouter | undefined = routerRow.base_url.trim() && routerRow.model.trim()
    ? {
        baseUrl: String(routerRow.base_url),
        model: String(routerRow.model),
        protocol,
        size: String(routerRow.size || '1024x1024'),
        quality: String(routerRow.quality || 'auto'),
      }
    : undefined;
  const runtime = artRuntime(env, router);
  const activeSource: 'router' | 'env' | 'none' = router && runtime.gpt
    ? 'router'
    : runtime.gpt ? 'env' : 'none';
  return {
    revision: Number(row.revision),
    promptPreview: Boolean(row.prompt_preview),
    textModelReady: Boolean(db.prepare('SELECT default_id FROM text_model_settings WHERE singleton=1').get()?.default_id),
    defaultService: row.default_service,
    services: runtime.services,
    router: {
      baseUrl: String(routerRow.base_url),
      model: String(routerRow.model),
      protocol,
      size: String(routerRow.size || '1024x1024'),
      quality: String(routerRow.quality || 'auto'),
      hasKey: Boolean(routerRow.secret),
      activeSource,
    },
  };
}

export function requireConcept(db: DatabaseSync, conceptId: string): ConceptRow {
  const row = db.prepare(`SELECT concept_id, title, source_kind, source_id, source_revision, source_text, created_at, updated_at
    FROM art_concepts WHERE concept_id = ?`).get(conceptId) as ConceptRow | undefined;
  if (!row) throw new OperationError(404, 'art_concept_not_found', '这个图片构思已不存在。');
  return row;
}

export function requireBranch(db: DatabaseSync, branchId: string): BranchRow {
  const row = db.prepare('SELECT branch_id, concept_id, image_key, parent_key, created_at FROM art_branches WHERE branch_id = ?')
    .get(branchId) as BranchRow | undefined;
  if (!row) throw new OperationError(404, 'art_branch_not_found', '这个图片分支已不存在。');
  return row;
}

function ensureDraft(db: DatabaseSync, branchId: string) {
  db.prepare(`INSERT OR IGNORE INTO art_drafts(branch_id, revision, text, updated_at) VALUES (?, 0, '', ?)`)
    .run(branchId, now());
}

export function conceptDto(row: ConceptRow) {
  return {
    conceptId: row.concept_id,
    title: row.title,
    ...(row.source_kind ? { sourceKind: row.source_kind } : {}),
    ...(row.source_id ? { sourceId: row.source_id } : {}),
    ...(row.source_revision !== null ? { sourceRevision: Number(row.source_revision) } : {}),
    ...(row.source_text !== null ? { sourceText: row.source_text } : {}),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function branchDto(row: BranchRow) {
  return {
    branchId: row.branch_id,
    conceptId: row.concept_id,
    ...(row.image_key ? { imageKey: row.image_key, href: artImageHref(row.image_key) } : {}),
    ...(row.parent_key ? { parentKey: row.parent_key } : {}),
    createdAt: Number(row.created_at),
  };
}

function parseJson<T>(value: string, fallback: T): T {
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

export function readDraft(db: DatabaseSync, branchId: string) {
  ensureDraft(db, branchId);
  const row = db.prepare('SELECT branch_id, revision, text, updated_at FROM art_drafts WHERE branch_id = ?').get(branchId) as
    { branch_id: string; revision: number; text: string; updated_at: number };
  return { branchId: row.branch_id, revision: Number(row.revision), text: row.text, updatedAt: Number(row.updated_at) };
}

function readMessages(db: DatabaseSync, branchId: string) {
  return db.prepare(`SELECT message_id, role, kind, content, status, job_id, image_keys_json, created_at, updated_at
    FROM art_messages WHERE branch_id = ? ORDER BY created_at, rowid`).all(branchId).map(row => ({
    messageId: String(row.message_id),
    role: String(row.role) as 'user' | 'assistant' | 'system',
    kind: String(row.kind) as 'chat' | 'prompt' | 'result' | 'error',
    content: String(row.content),
    status: String(row.status) as 'complete' | 'pending' | 'failed',
    imageKeys: parseJson<string[]>(String(row.image_keys_json), []),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    ...(row.job_id ? { jobId: String(row.job_id) } : {}),
  }));
}

export function readGroup(db: DatabaseSync, groupId: string) {
  const group = db.prepare(`SELECT group_id, concept_id, branch_id, reference_key, prompt, service, method, count,
    status, parameters_json, created_at, completed_at FROM art_groups WHERE group_id = ?`).get(groupId) as
    Record<string, unknown> | undefined;
  if (!group) throw new OperationError(404, 'art_group_not_found', '找不到这组生成任务。');
  const items = db.prepare(`SELECT item_id, position, status, image_key, error, created_at, updated_at
    FROM art_generation_items WHERE group_id = ? ORDER BY position, rowid`).all(groupId).map(item => ({
    itemId: String(item.item_id),
    position: Number(item.position),
    status: String(item.status) as 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown' | 'canceled',
    ...(item.error ? { error: String(item.error) } : {}),
    ...(item.image_key ? { imageKey: String(item.image_key), href: artImageHref(String(item.image_key)) } : {}),
    createdAt: Number(item.created_at),
    updatedAt: Number(item.updated_at),
  }));
  return {
    groupId: String(group.group_id),
    conceptId: String(group.concept_id),
    branchId: String(group.branch_id),
    ...(group.reference_key ? { referenceKey: String(group.reference_key) } : {}),
    prompt: String(group.prompt),
    service: String(group.service) as ArtServiceId,
    method: String(group.method) as ArtMethod,
    count: Number(group.count) as 1 | 2 | 4,
    status: String(group.status) as 'queued' | 'running' | 'succeeded' | 'partial' | 'failed' | 'unknown' | 'canceled',
    parameters: parseJson<Record<string, unknown>>(String(group.parameters_json), {}),
    createdAt: Number(group.created_at),
    ...(group.completed_at !== null && group.completed_at !== undefined ? { completedAt: Number(group.completed_at) } : {}),
    items,
  };
}

function readGroups(db: DatabaseSync, branchId: string) {
  return db.prepare('SELECT group_id FROM art_groups WHERE branch_id = ? ORDER BY created_at, rowid')
    .all(branchId).map(row => readGroup(db, String(row.group_id)));
}

export function branchState(db: DatabaseSync, branchId: string) {
  const branch = requireBranch(db, branchId);
  const concept = requireConcept(db, branch.concept_id);
  return {
    concept: conceptDto(concept),
    branch: branchDto(branch),
    draft: readDraft(db, branchId),
    messages: readMessages(db, branchId),
    groups: readGroups(db, branchId),
  };
}

export function createConcept(db: DatabaseSync, fields: {
  title: string; sourceKind?: string; sourceId?: string; sourceRevision?: number; sourceText?: string;
}) {
  const conceptId = randomUUID();
  const at = now();
  db.prepare(`INSERT INTO art_concepts(concept_id, title, source_kind, source_id, source_revision, source_text, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(conceptId, fields.title, fields.sourceKind ?? null, fields.sourceId ?? null,
    fields.sourceRevision ?? null, fields.sourceText ?? null, at, at);
  return conceptId;
}

export function createBranch(db: DatabaseSync, conceptId: string, key?: string, parentKey?: string) {
  const branchId = randomUUID();
  db.prepare('INSERT INTO art_branches(branch_id, concept_id, image_key, parent_key, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(branchId, conceptId, key ?? null, parentKey ?? null, now());
  ensureDraft(db, branchId);
  return branchId;
}

export function addInitialThought(db: DatabaseSync, branchId: string, text: string | undefined) {
  const value = text?.trim();
  if (!value) return;
  const draft = readDraft(db, branchId);
  if (!draft.text) {
    db.prepare('UPDATE art_drafts SET revision = revision + 1, text = ?, updated_at = ? WHERE branch_id = ?')
      .run(value, now(), branchId);
  }
  const existing = db.prepare('SELECT 1 FROM art_messages WHERE branch_id = ? LIMIT 1').get(branchId);
  if (!existing) {
    const at = now();
    db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, image_keys_json, created_at, updated_at)
      VALUES (?, ?, 'user', 'chat', ?, 'complete', '[]', ?, ?)`).run(randomUUID(), branchId, value, at, at);
  }
}

function chooseService(db: DatabaseSync, requested: string | undefined, requestedMethod: ArtMethod): ArtServiceId {
  const storedRouter = readArtRouterRuntime(db);
  const runtime = artRuntime(process.env, storedRouter);
  const settings = readSettingsRow(db);
  const explicit = requested && requested !== 'auto' ? requested : (settings.default_service !== 'auto' ? settings.default_service : undefined);
  const candidateIds: ArtServiceId[] = explicit
    ? [explicit as ArtServiceId]
    : (requestedMethod === 'edit' || storedRouter) ? ['gpt-image', 'comfyui'] : ['comfyui', 'gpt-image'];
  for (const candidate of candidateIds) {
    const info = runtime.services.find(item => item.id === candidate);
    if (!info?.available) continue;
    if (!info.capabilities[requestedMethod]) continue;
    return candidate;
  }
  const configured = runtime.services.find(item => item.id === explicit);
  if (configured && !configured.available) {
    throw new OperationError(400, 'art_service_unavailable', configured.message);
  }
  if (configured && !configured.capabilities[requestedMethod]) {
    const label = requestedMethod === 'edit' ? '原图修改' : requestedMethod === 'redraw' ? '按词重画' : '生成';
    throw new OperationError(400, 'art_capability_unsupported', `${configured.label} 暂不支持${label}，请切换绘图服务或调整方式。`);
  }
  throw new OperationError(400, 'art_service_unavailable', '没有可用的生图服务，请先在「设置 → AI 模型」里配置生图模型或本地 ComfyUI。');
}

export function requireAuthor(namespace?: string) {
  if (namespace !== 'web:owner') throw new OperationError(403, 'art_owner_only', '请在 Sth 网页中使用绘图服务。');
}

export function chatSnapshot(db: DatabaseSync, branchId: string, purpose: 'chat' | 'prompt', input: string) {
  const prompt = bindPrompt(purpose === 'chat' ? 'art_chat' : 'art_prompt', db);
  const history = db.prepare(`SELECT role, content FROM art_messages
    WHERE branch_id=? AND kind IN ('chat','prompt') AND status='complete'
    ORDER BY created_at DESC, rowid DESC LIMIT 12`).all(branchId).reverse();
  const context = db.prepare(`SELECT c.source_text, m.prompt FROM art_branches b
    JOIN art_concepts c ON c.concept_id=b.concept_id
    LEFT JOIN art_image_metadata m ON m.image_key=b.image_key WHERE b.branch_id=?`).get(branchId);
  const messages = messagesForPrompt(prompt, input);
  const question = messages.pop()!;
  const materials = [
    context?.source_text && '作者选段：' + context.source_text,
    context?.prompt && '参考图的原提示词：' + context.prompt,
  ].filter(Boolean);
  if (materials.length) messages.push({ role: 'user', content: materials.join('\n') });
  if (history.at(-1)?.role === 'user' && history.at(-1)?.content === input) history.pop();
  return { promptId: prompt.promptId, promptVersion: prompt.version, messages: [...messages, ...history, question] };
}

export function updateTitle(db: DatabaseSync, branchId: string, text: string, at: number) {
  db.prepare(`UPDATE art_concepts SET title=CASE WHEN title='新的图片构思' THEN ? ELSE title END,
    updated_at=? WHERE concept_id=(SELECT concept_id FROM art_branches WHERE branch_id=?)`)
    .run(titleFromText(text), at, branchId);
}

export function prepareGeneration(db: DatabaseSync, branchId: string, input: Static<typeof generateOptions>, thought: string, promptJob?: string) {
  const branch = requireBranch(db, branchId);
  const referenceKey = input.mode === 'generate' ? undefined : input.referenceKey ?? branch.image_key ?? undefined;
  if (input.referenceKey) imageExists(db, input.referenceKey);
  if (input.mode === 'edit' && !referenceKey) {
    throw new OperationError(400, 'art_reference_required', '原图修改需要先选择一张参考图片。');
  }
  const service = chooseService(db, input.service, input.mode);
  const candidateCount = input.count ?? 1;
  const parameters = input.parameters ?? {};
  const runtime = artRuntime(process.env, readArtRouterRuntime(db));
  const allowed = service === 'comfyui' ? ['width', 'height', 'steps', 'cfg', 'seed', 'negativePrompt'] : ['size', 'quality'];
  if (Object.keys(parameters).some(key => !allowed.includes(key))) invalid('所选服务不支持这些绘图参数。');
  const storedParameters = runtime.describe(service, parameters);
  const history = db.prepare(`SELECT message_id FROM art_messages WHERE branch_id=? AND status='complete'
    ORDER BY created_at DESC, rowid DESC LIMIT 12`).all(branchId).map(row => row.message_id).reverse();
  return { groupId: randomUUID(), branchId, conceptId: branch.concept_id, referenceKey, service, thought, promptJob, history,
    candidateCount, storedParameters, mode: input.mode };
}

export type GenerationPlan = ReturnType<typeof prepareGeneration>;

export function queueGeneration(db: DatabaseSync, plan: GenerationPlan, prompt: string) {
  const { groupId, branchId, conceptId, referenceKey, service, candidateCount, storedParameters, mode } = plan;
  const at = now();
  db.prepare(`INSERT INTO art_groups(group_id, concept_id, branch_id, reference_key, prompt, service, method, count, status, parameters_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`).run(groupId, conceptId, branchId,
    referenceKey ?? null, prompt.trim(), service, mode, candidateCount, JSON.stringify(storedParameters), at);
  db.prepare('INSERT INTO art_generation_inputs VALUES (?, ?, ?, ?)').run(
    groupId, plan.thought, plan.promptJob ?? null, JSON.stringify(plan.history));
  const insertItem = db.prepare(`INSERT INTO art_generation_items(item_id, group_id, position, status, created_at, updated_at)
    VALUES (?, ?, ?, 'queued', ?, ?)`);
  for (let position = 0; position < candidateCount; position++) insertItem.run(randomUUID(), groupId, position, at, at);
  db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, job_id, image_keys_json, created_at, updated_at)
    VALUES (?, ?, 'assistant', 'result', ?, 'pending', ?, '[]', ?, ?)`).run(randomUUID(), branchId,
    `正在生成 ${candidateCount} 张图片…`, groupId, at, at);
  updateTitle(db, branchId, prompt, at);
}
