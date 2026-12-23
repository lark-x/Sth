import { bindPrompt, messagesForPrompt } from '../lab/prompts.ts';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Type, type Static } from '@sinclair/typebox';
import { defaultModel, openModelSecret, sealModelSecret } from '../annotations/models.ts';
import { defineOperation, OperationError } from '../core/index.ts';
import { artRuntime, type ArtMethod, type ArtRouterProtocol, type ArtServiceId, type StoredArtRouter } from './providers.ts';

const strict = { additionalProperties: false };
const id = Type.String({ minLength: 1, maxLength: 128, pattern: '^[^\\s\\x00-\\x1f\\x7f]+$' });
const imageKey = Type.String({ minLength: 1, maxLength: 160, pattern: '^(asset|media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$' });
const serviceId = Type.Union([Type.Literal('auto'), Type.Literal('comfyui'), Type.Literal('gpt-image')]);
const method = Type.Union([Type.Literal('generate'), Type.Literal('edit'), Type.Literal('redraw')]);
const count = Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(4)]);
const timestamp = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const messageKind = Type.Union([Type.Literal('chat'), Type.Literal('prompt'), Type.Literal('result'), Type.Literal('error')]);
const messageStatus = Type.Union([Type.Literal('complete'), Type.Literal('pending'), Type.Literal('failed')]);
const itemStatus = Type.Union([
  Type.Literal('queued'), Type.Literal('running'), Type.Literal('succeeded'),
  Type.Literal('failed'), Type.Literal('unknown'), Type.Literal('canceled'),
]);
const groupStatus = Type.Union([
  Type.Literal('queued'), Type.Literal('running'), Type.Literal('succeeded'),
  Type.Literal('partial'), Type.Literal('failed'), Type.Literal('unknown'), Type.Literal('canceled'),
]);

const conceptSchema = Type.Object({
  conceptId: id,
  title: Type.String(),
  sourceKind: Type.Optional(Type.String()),
  sourceId: Type.Optional(Type.String()),
  sourceRevision: Type.Optional(revision),
  sourceText: Type.Optional(Type.String()),
  createdAt: timestamp,
  updatedAt: timestamp,
}, strict);

const branchSchema = Type.Object({
  branchId: id,
  conceptId: id,
  imageKey: Type.Optional(imageKey),
  parentKey: Type.Optional(imageKey),
  href: Type.Optional(Type.String()),
  createdAt: timestamp,
}, strict);

const draftSchema = Type.Object({
  branchId: id,
  revision,
  text: Type.String(),
  updatedAt: timestamp,
}, strict);

const messageSchema = Type.Object({
  messageId: id,
  role: Type.Union([Type.Literal('user'), Type.Literal('assistant'), Type.Literal('system')]),
  kind: messageKind,
  content: Type.String(),
  status: messageStatus,
  imageKeys: Type.Array(imageKey),
  createdAt: timestamp,
  updatedAt: timestamp,
  jobId: Type.Optional(id),
}, strict);

const groupItemSchema = Type.Object({
  itemId: id,
  position: Type.Integer({ minimum: 0 }),
  status: itemStatus,
  error: Type.Optional(Type.String()),
  imageKey: Type.Optional(imageKey),
  href: Type.Optional(Type.String()),
  createdAt: timestamp,
  updatedAt: timestamp,
}, strict);

const groupSchema = Type.Object({
  groupId: id,
  conceptId: id,
  branchId: id,
  referenceKey: Type.Optional(imageKey),
  prompt: Type.String(),
  service: Type.Union([Type.Literal('comfyui'), Type.Literal('gpt-image')]),
  method,
  count,
  status: groupStatus,
  parameters: Type.Record(Type.String(), Type.Unknown()),
  createdAt: timestamp,
  completedAt: Type.Optional(timestamp),
  items: Type.Array(groupItemSchema),
}, strict);

const branchStateSchema = Type.Object({
  concept: conceptSchema,
  branch: branchSchema,
  draft: draftSchema,
  messages: Type.Array(messageSchema),
  groups: Type.Array(groupSchema),
}, strict);

const capabilitySchema = Type.Object({
  generate: Type.Boolean(),
  edit: Type.Boolean(),
  redraw: Type.Boolean(),
  multi: Type.Boolean(),
}, strict);

const serviceInfoSchema = Type.Object({
  id: Type.Union([Type.Literal('comfyui'), Type.Literal('gpt-image')]),
  label: Type.String(),
  available: Type.Boolean(),
  capabilities: capabilitySchema,
  message: Type.String(),
}, strict);

const protocolSchema = Type.Union([Type.Literal('auto'), Type.Literal('images'), Type.Literal('chat')]);

const routerSettingsSchema = Type.Object({
  baseUrl: Type.String(),
  model: Type.String(),
  protocol: protocolSchema,
  size: Type.String(),
  quality: Type.String(),
  hasKey: Type.Boolean(),
  activeSource: Type.Union([Type.Literal('router'), Type.Literal('env'), Type.Literal('none')]),
}, strict);

const settingsSchema = Type.Object({
  revision,
  promptPreview: Type.Boolean(),
  textModelReady: Type.Boolean(),
  defaultService: serviceId,
  services: Type.Array(serviceInfoSchema),
  router: routerSettingsSchema,
}, strict);

const ideaSchema = Type.Object({
  conceptId: id,
  title: Type.String(),
  sourceKind: Type.Optional(Type.String()),
  sourceId: Type.Optional(Type.String()),
  sourceRevision: Type.Optional(revision),
  sourceText: Type.Optional(Type.String()),
  createdAt: timestamp,
  updatedAt: timestamp,
  branchId: id,
  lastImageKey: Type.Optional(imageKey),
}, strict);

export const artDDL = `
CREATE TABLE IF NOT EXISTS art_settings (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
  prompt_preview INTEGER NOT NULL DEFAULT 0 CHECK(prompt_preview IN (0, 1)),
  default_service TEXT NOT NULL DEFAULT 'auto' CHECK(default_service IN ('auto', 'comfyui', 'gpt-image'))
) STRICT;
INSERT OR IGNORE INTO art_settings(singleton, revision, prompt_preview, default_service) VALUES (1, 0, 0, 'auto');

CREATE TABLE IF NOT EXISTS art_router_config (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  protocol TEXT NOT NULL DEFAULT 'auto' CHECK(protocol IN ('auto', 'images', 'chat')),
  size TEXT NOT NULL DEFAULT '1024x1024',
  quality TEXT NOT NULL DEFAULT 'auto',
  secret TEXT
) STRICT;
INSERT OR IGNORE INTO art_router_config(singleton) VALUES (1);

CREATE TABLE IF NOT EXISTS art_concepts (
  concept_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_kind TEXT,
  source_id TEXT,
  source_revision INTEGER CHECK(source_revision IS NULL OR source_revision >= 0),
  source_text TEXT,
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS art_branches (
  branch_id TEXT PRIMARY KEY,
  concept_id TEXT NOT NULL REFERENCES art_concepts(concept_id),
  image_key TEXT,
  parent_key TEXT,
  created_at INTEGER NOT NULL CHECK(created_at >= 0)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS art_branches_root
  ON art_branches(concept_id) WHERE image_key IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS art_branches_image
  ON art_branches(concept_id, image_key) WHERE image_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS art_branches_by_image ON art_branches(image_key, created_at);

CREATE TABLE IF NOT EXISTS art_image_metadata (
  image_key TEXT PRIMARY KEY,
  concept_id TEXT REFERENCES art_concepts(concept_id),
  parent_key TEXT,
  prompt TEXT,
  service TEXT,
  method TEXT,
  group_id TEXT,
  parameters_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL CHECK(created_at >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS art_drafts (
  branch_id TEXT PRIMARY KEY REFERENCES art_branches(branch_id),
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
  text TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS art_messages (
  message_id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES art_branches(branch_id),
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
  kind TEXT NOT NULL CHECK(kind IN ('chat', 'prompt', 'result', 'error')),
  content TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('complete', 'pending', 'failed')),
  job_id TEXT,
  image_keys_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0)
) STRICT;
CREATE INDEX IF NOT EXISTS art_messages_by_branch ON art_messages(branch_id, created_at);

CREATE TABLE IF NOT EXISTS art_groups (
  group_id TEXT PRIMARY KEY,
  concept_id TEXT NOT NULL REFERENCES art_concepts(concept_id),
  branch_id TEXT NOT NULL REFERENCES art_branches(branch_id),
  reference_key TEXT,
  prompt TEXT NOT NULL,
  service TEXT NOT NULL CHECK(service IN ('comfyui', 'gpt-image')),
  method TEXT NOT NULL CHECK(method IN ('generate', 'edit', 'redraw')),
  count INTEGER NOT NULL CHECK(count IN (1, 2, 4)),
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'partial', 'failed', 'unknown', 'canceled')),
  parameters_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  completed_at INTEGER CHECK(completed_at IS NULL OR completed_at >= 0)
) STRICT;
CREATE INDEX IF NOT EXISTS art_groups_by_branch ON art_groups(branch_id, created_at DESC);

CREATE TABLE IF NOT EXISTS art_generation_inputs (
  group_id TEXT PRIMARY KEY REFERENCES art_groups(group_id) ON DELETE CASCADE,
  thought TEXT NOT NULL,
  prompt_job TEXT,
  history_json TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS art_generation_items (
  item_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES art_groups(group_id),
  position INTEGER NOT NULL CHECK(position >= 0),
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'failed', 'unknown', 'canceled')),
  image_key TEXT,
  error TEXT,
  attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt >= 0),
  lease_token TEXT,
  lease_until INTEGER,
  provider_job_id TEXT,
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0),
  UNIQUE(group_id, position),
  CHECK((lease_token IS NULL) = (lease_until IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS art_generation_items_queue
  ON art_generation_items(status, created_at);

CREATE TABLE IF NOT EXISTS art_jobs (
  job_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind = 'chat'),
  branch_id TEXT NOT NULL REFERENCES art_branches(branch_id),
  message_id TEXT NOT NULL REFERENCES art_messages(message_id),
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'failed', 'unknown')),
  payload_json TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt >= 0),
  lease_token TEXT,
  lease_until INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0),
  CHECK((lease_token IS NULL) = (lease_until IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS art_jobs_queue ON art_jobs(status, created_at);
`;

type ConceptRow = {
  concept_id: string;
  title: string;
  source_kind: string | null;
  source_id: string | null;
  source_revision: number | null;
  source_text: string | null;
  created_at: number;
  updated_at: number;
};
type BranchRow = {
  branch_id: string;
  concept_id: string;
  image_key: string | null;
  parent_key: string | null;
  created_at: number;
};

export type ArtImageMetadata = {
  parentKey?: string;
  prompt?: string;
  service?: string;
  method?: string;
  groupId?: string;
};

function now() { return Date.now(); }

function invalid(message: string): never {
  throw new OperationError(400, 'art_invalid_input', message);
}

function assertText(value: string | undefined, label: string, required = false) {
  if (value === undefined) {
    if (required) invalid(`${label}不能为空。`);
    return;
  }
  if (/[\0\p{Surrogate}]/u.test(value)) invalid(`${label}包含无法保存的字符。`);
  if (required && !value.trim()) invalid(`${label}不能为空。`);
}

function cleanTitle(value: string | undefined, fallback: string) {
  const title = value?.trim().replace(/\s+/g, ' ').slice(0, 120);
  return title || fallback;
}

function titleFromText(text: string | undefined) {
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

function imageExists(db: DatabaseSync, key: string) {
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

function readSettingsRow(db: DatabaseSync) {
  return db.prepare('SELECT revision, prompt_preview, default_service FROM art_settings WHERE singleton = 1').get() as
    { revision: number; prompt_preview: number; default_service: 'auto' | ArtServiceId };
}

type RouterRow = {
  base_url: string;
  model: string;
  protocol: ArtRouterProtocol;
  size: string;
  quality: string;
  secret: string | null;
};

function readRouterRow(db: DatabaseSync): RouterRow {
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

function readSettings(db: DatabaseSync, env: NodeJS.ProcessEnv = process.env) {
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

function requireConcept(db: DatabaseSync, conceptId: string): ConceptRow {
  const row = db.prepare(`SELECT concept_id, title, source_kind, source_id, source_revision, source_text, created_at, updated_at
    FROM art_concepts WHERE concept_id = ?`).get(conceptId) as ConceptRow | undefined;
  if (!row) throw new OperationError(404, 'art_concept_not_found', '这个图片构思已不存在。');
  return row;
}

function requireBranch(db: DatabaseSync, branchId: string): BranchRow {
  const row = db.prepare('SELECT branch_id, concept_id, image_key, parent_key, created_at FROM art_branches WHERE branch_id = ?')
    .get(branchId) as BranchRow | undefined;
  if (!row) throw new OperationError(404, 'art_branch_not_found', '这个图片分支已不存在。');
  return row;
}

function ensureDraft(db: DatabaseSync, branchId: string) {
  db.prepare(`INSERT OR IGNORE INTO art_drafts(branch_id, revision, text, updated_at) VALUES (?, 0, '', ?)`)
    .run(branchId, now());
}

function conceptDto(row: ConceptRow) {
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

function readDraft(db: DatabaseSync, branchId: string) {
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

function readGroup(db: DatabaseSync, groupId: string) {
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

function branchState(db: DatabaseSync, branchId: string) {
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

function createConcept(db: DatabaseSync, fields: {
  title: string; sourceKind?: string; sourceId?: string; sourceRevision?: number; sourceText?: string;
}) {
  const conceptId = randomUUID();
  const at = now();
  db.prepare(`INSERT INTO art_concepts(concept_id, title, source_kind, source_id, source_revision, source_text, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(conceptId, fields.title, fields.sourceKind ?? null, fields.sourceId ?? null,
    fields.sourceRevision ?? null, fields.sourceText ?? null, at, at);
  return conceptId;
}

function createBranch(db: DatabaseSync, conceptId: string, key?: string, parentKey?: string) {
  const branchId = randomUUID();
  db.prepare('INSERT INTO art_branches(branch_id, concept_id, image_key, parent_key, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(branchId, conceptId, key ?? null, parentKey ?? null, now());
  ensureDraft(db, branchId);
  return branchId;
}

function addInitialThought(db: DatabaseSync, branchId: string, text: string | undefined) {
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

function sourceInputSchema() {
  return Type.Object({
    kind: Type.Union([Type.Literal('diary'), Type.Literal('draft'), Type.Literal('text')]),
    id,
    revision,
    text: Type.String({ maxLength: 12_000 }),
  }, strict);
}

const parametersSchema = Type.Object({
  width: Type.Optional(Type.Integer({ minimum: 64, maximum: 4096 })),
  height: Type.Optional(Type.Integer({ minimum: 64, maximum: 4096 })),
  steps: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  cfg: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
  seed: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
  negativePrompt: Type.Optional(Type.String({ maxLength: 4000 })),
  size: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
  quality: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
}, strict);

function requireAuthor(namespace?: string) {
  if (namespace !== 'web:owner') throw new OperationError(403, 'art_owner_only', '请在 Sth 网页中使用绘图服务。');
}

function chatSnapshot(db: DatabaseSync, branchId: string, purpose: 'chat' | 'prompt', input: string) {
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

function updateTitle(db: DatabaseSync, branchId: string, text: string, at: number) {
  db.prepare(`UPDATE art_concepts SET title=CASE WHEN title='新的图片构思' THEN ? ELSE title END,
    updated_at=? WHERE concept_id=(SELECT concept_id FROM art_branches WHERE branch_id=?)`)
    .run(titleFromText(text), at, branchId);
}

const generateOptions = Type.Object({
  mode: method,
  referenceKey: Type.Optional(imageKey),
  service: Type.Optional(serviceId),
  count: Type.Optional(count),
  parameters: Type.Optional(parametersSchema),
}, strict);

function prepareGeneration(db: DatabaseSync, branchId: string, input: Static<typeof generateOptions>, thought: string, promptJob?: string) {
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

export const artOperations = [
  defineOperation({
    id: 'art.settings.read', effect: 'read',
    description: 'Read image creation preferences and whether ComfyUI and GPT Image are configured with generate, edit and multi-candidate capabilities.',
    inputSchema: Type.Object({}, strict), outputSchema: settingsSchema,
    run(_, { db }) { return readSettings(db); },
  }),
  defineOperation({
    id: 'art.settings.change', effect: 'write',
    description: 'Change prompt preview, default image service, and optional OpenAI-compatible image router configuration using optimistic revision checks.',
    inputSchema: Type.Object({
      expectedRevision: revision,
      promptPreview: Type.Optional(Type.Boolean()),
      defaultService: Type.Optional(serviceId),
      router: Type.Optional(Type.Object({
        baseUrl: Type.String({ maxLength: 512 }),
        model: Type.String({ maxLength: 200 }),
        protocol: Type.Optional(protocolSchema),
        size: Type.Optional(Type.String({ maxLength: 32 })),
        quality: Type.Optional(Type.String({ maxLength: 32 })),
        apiKey: Type.Optional(Type.String({ maxLength: 4096 })),
      }, strict)),
    }, strict),
    outputSchema: settingsSchema,
    run(input, { db, namespace }) {
      requireAuthor(namespace);
      const current = readSettingsRow(db);
      if (Number(current.revision) !== input.expectedRevision) {
        throw new OperationError(409, 'art_settings_conflict', '绘图设置已在别处更新，请重新读取。');
      }
      if (input.router) {
        const rawUrl = input.router.baseUrl.trim();
        const model = input.router.model.trim();
        if (!rawUrl && !model) {
          db.prepare(`INSERT INTO art_router_config(singleton, base_url, model, protocol, size, quality, secret)
            VALUES (1, '', '', 'auto', '1024x1024', 'auto', NULL)
            ON CONFLICT(singleton) DO UPDATE SET base_url='', model='', protocol='auto', size='1024x1024', quality='auto', secret=NULL`).run();
        } else {
          const url = URL.parse(rawUrl);
          if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || /[?#]/.test(rawUrl)) {
            throw new OperationError(400, 'art_router_invalid', '请填写有效的模型路由地址（如 http://192.168.1.2:3425/v1）。');
          }
          if (!model || !/^[^\s\p{Cc}\p{Surrogate}]{1,200}$/u.test(model)) {
            throw new OperationError(400, 'art_router_invalid', '请选择或填写有效的绘图模型名。');
          }
          const size = input.router.size?.trim() || '1024x1024';
          if (!/^\d{2,5}x\d{2,5}$/.test(size)) {
            throw new OperationError(400, 'art_router_invalid', '画幅尺寸格式应为 宽x高（如 1024x1024）。');
          }
          const quality = input.router.quality?.trim() || 'auto';
          if (!/^[A-Za-z0-9_-]{1,32}$/.test(quality)) {
            throw new OperationError(400, 'art_router_invalid', '画质参数格式无效。');
          }
          const protocol: ArtRouterProtocol = input.router.protocol === 'images' || input.router.protocol === 'chat'
            ? input.router.protocol : 'auto';
          const normalized = url.href.replace(/\/+$/, '');
          const rawKey = input.router.apiKey?.trim();
          if (rawKey && !/^[\x21-\x7e]+$/.test(rawKey)) {
            throw new OperationError(400, 'art_router_invalid', '请检查密钥格式。');
          }
          const existing = readRouterRow(db);
          let secret: string | null = null;
          if (rawKey) {
            secret = sealModelSecret(db, 'art-router:' + normalized, rawKey);
          } else if (input.router.apiKey === undefined && existing.secret && String(existing.base_url) === normalized) {
            secret = String(existing.secret);
          }
          db.prepare(`INSERT INTO art_router_config(singleton, base_url, model, protocol, size, quality, secret)
            VALUES (1, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(singleton) DO UPDATE SET base_url=excluded.base_url, model=excluded.model,
              protocol=excluded.protocol, size=excluded.size, quality=excluded.quality, secret=excluded.secret`)
            .run(normalized, model, protocol, size, quality, secret);
        }
      }
      db.prepare(`UPDATE art_settings SET revision = revision + 1, prompt_preview = ?, default_service = ? WHERE singleton = 1`)
        .run(input.promptPreview === undefined ? current.prompt_preview : Number(input.promptPreview),
          input.defaultService === undefined ? current.default_service : input.defaultService);
      return readSettings(db);
    },
  }),
  defineOperation({
    id: 'art.branch.open', effect: 'write',
    description: 'Open or create a concept branch for an image, a text source or a new independent idea. Returns conversation, draft and generation history for the branch.',
    inputSchema: Type.Object({
      conceptId: Type.Optional(id),
      imageKey: Type.Optional(imageKey),
      initialText: Type.Optional(Type.String({ maxLength: 12_000 })),
      title: Type.Optional(Type.String({ maxLength: 120 })),
      source: Type.Optional(sourceInputSchema()),
    }, strict),
    outputSchema: branchStateSchema,
    run(input, { db }) {
      assertText(input.initialText, '感想');
      assertText(input.title, '标题');
      if (input.source) assertText(input.source.text, '来源文字');
      let conceptId = input.conceptId;
      if (conceptId) requireConcept(db, conceptId);
      if (input.imageKey) {
        imageExists(db, input.imageKey);
        const existing = db.prepare(`SELECT b.branch_id, b.concept_id FROM art_branches b
          JOIN art_concepts c ON c.concept_id = b.concept_id WHERE b.image_key = ? ORDER BY b.created_at LIMIT 1`).get(input.imageKey) as
          { branch_id: string; concept_id: string } | undefined;
        if (existing) {
          if (conceptId && conceptId !== existing.concept_id) {
            // A picture has one owning concept; opening it from another concept still returns its original branch.
            conceptId = existing.concept_id;
          }
          return branchState(db, existing.branch_id);
        }
        const metadata = db.prepare('SELECT concept_id, parent_key FROM art_image_metadata WHERE image_key = ?').get(input.imageKey) as
          { concept_id: string | null; parent_key: string | null } | undefined;
        if (metadata?.concept_id) conceptId = metadata.concept_id;
        if (conceptId) requireConcept(db, conceptId);
        else {
          conceptId = createConcept(db, {
            title: cleanTitle(input.title, titleFromText(input.initialText)),
            ...(input.source ? { sourceKind: input.source.kind, sourceId: input.source.id, sourceRevision: input.source.revision, sourceText: input.source.text } : {}),
          });
        }
        const parentKey = metadata?.parent_key ?? undefined;
        const branchId = createBranch(db, conceptId, input.imageKey, parentKey);
        if (!metadata) {
          db.prepare(`INSERT INTO art_image_metadata(image_key, concept_id, parent_key, method, created_at) VALUES (?, ?, ?, 'import', ?)`)
            .run(input.imageKey, conceptId, parentKey ?? null, now());
        }
        addInitialThought(db, branchId, input.initialText);
        db.prepare('UPDATE art_concepts SET updated_at = ? WHERE concept_id = ?').run(now(), conceptId);
        return branchState(db, branchId);
      }
      if (conceptId) {
        const root = db.prepare('SELECT branch_id FROM art_branches WHERE concept_id = ? AND image_key IS NULL').get(conceptId) as
          { branch_id: string } | undefined;
        const branchId = root?.branch_id ?? createBranch(db, conceptId);
        addInitialThought(db, branchId, input.initialText);
        db.prepare('UPDATE art_concepts SET updated_at = ? WHERE concept_id = ?').run(now(), conceptId);
        return branchState(db, branchId);
      }
      conceptId = createConcept(db, {
        title: cleanTitle(input.title, titleFromText(input.initialText)),
        ...(input.source ? { sourceKind: input.source.kind, sourceId: input.source.id, sourceRevision: input.source.revision, sourceText: input.source.text } : {}),
      });
      const branchId = createBranch(db, conceptId);
      addInitialThought(db, branchId, input.initialText);
      return branchState(db, branchId);
    },
  }),
  defineOperation({
    id: 'art.idea.list', effect: 'read',
    description: 'List independent image concepts with their most recent branch image.',
    inputSchema: Type.Object({}, strict),
    outputSchema: Type.Object({ items: Type.Array(ideaSchema) }, strict),
    run(_, { db }) {
      const items = db.prepare(`SELECT c.*, b.branch_id, b.image_key AS last_image_key
        FROM art_concepts c JOIN art_branches b ON b.branch_id=(
          SELECT a.branch_id FROM art_branches a JOIN art_drafts d ON d.branch_id=a.branch_id
          WHERE a.concept_id=c.concept_id AND (trim(d.text)<>'' OR EXISTS (
            SELECT 1 FROM art_messages m WHERE m.branch_id=a.branch_id))
          ORDER BY max(d.updated_at, COALESCE((SELECT max(updated_at) FROM art_messages m WHERE m.branch_id=a.branch_id),0)) DESC LIMIT 1)
        ORDER BY c.updated_at DESC, c.rowid DESC`).all().map(row => ({
        branchId: String(row.branch_id),
        ...conceptDto(row as ConceptRow),
        ...(row.last_image_key ? { lastImageKey: String(row.last_image_key) } : {}),
      }));
      return { items };
    },
  }),
  defineOperation({
    id: 'art.branch.read', effect: 'read',
    description: 'Read a branch conversation, saved draft and grouped generation results.',
    inputSchema: Type.Object({ branchId: id }, strict), outputSchema: branchStateSchema,
    run({ branchId }, { db }) { return branchState(db, branchId); },
  }),
  defineOperation({
    id: 'art.draft.save', effect: 'write',
    description: 'Save the branch draft with optimistic revision checking. Conflicts preserve the caller draft.',
    inputSchema: Type.Object({ branchId: id, expectedRevision: revision, text: Type.String({ maxLength: 12_000 }) }, strict),
    outputSchema: draftSchema,
    run({ branchId, expectedRevision, text }, { db }) {
      assertText(text, '草稿');
      requireBranch(db, branchId);
      const draft = readDraft(db, branchId);
      if (draft.revision !== expectedRevision) {
        throw new OperationError(409, 'art_draft_conflict', '草稿已在别处更新，本地内容已保留。');
      }
      const at = now();
      db.prepare('UPDATE art_drafts SET revision = revision + 1, text = ?, updated_at = ? WHERE branch_id = ?').run(text, at, branchId);
      updateTitle(db, branchId, text, at);
      return { branchId, revision: expectedRevision + 1, text, updatedAt: at };
    },
  }),
  defineOperation({
    id: 'art.chat.send', effect: 'write',
    description: 'Queue a real text-model conversation or prompt-refinement turn using the configured default text model.',
    inputSchema: Type.Object({
      branchId: id,
      text: Type.String({ minLength: 1, maxLength: 12_000 }),
      generate: Type.Optional(generateOptions),
      purpose: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('prompt')])),
    }, strict),
    outputSchema: Type.Object({
      jobId: id, groupId: Type.Optional(id), branchId: id, userMessage: messageSchema, assistantMessage: messageSchema,
    }, strict),
    run({ branchId, text, purpose = 'chat', generate }, { db, namespace }) {
      requireAuthor(namespace);
      assertText(text, '消息', true);
      requireBranch(db, branchId);
      const model = defaultModel(db);
      if (generate && purpose !== 'prompt') invalid('只有整理提示词时可以接着出图。');
      const jobId = randomUUID();
      const plan = generate ? prepareGeneration(db, branchId, generate, text.trim(), jobId) : undefined;
      const snapshot = chatSnapshot(db, branchId, purpose, text.trim());
      const at = now();
      const kind: 'chat' | 'prompt' = purpose === 'prompt' ? 'prompt' : 'chat';
      const userMessageId = randomUUID();
      const assistantMessageId = randomUUID();
      const assistantContent = purpose === 'prompt' ? '正在整理提示词…' : '正在思考画面…';
      db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, image_keys_json, created_at, updated_at)
        VALUES (?, ?, 'user', ?, ?, 'complete', '[]', ?, ?)`).run(userMessageId, branchId, kind, text.trim(), at, at);
      db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, job_id, image_keys_json, created_at, updated_at)
        VALUES (?, ?, 'assistant', ?, ?, 'pending', ?, '[]', ?, ?)`)
        .run(assistantMessageId, branchId, kind, assistantContent, jobId, at, at);
      db.prepare(`INSERT INTO art_jobs(job_id, kind, branch_id, message_id, status, payload_json, created_at, updated_at)
        VALUES (?, 'chat', ?, ?, 'queued', ?, ?, ?)`).run(jobId, branchId, assistantMessageId,
        JSON.stringify({ branchId, messageId: assistantMessageId, modelId: model.id, modelVersion: model.version, purpose, text: text.trim(), plan, ...snapshot }), at, at);
      updateTitle(db, branchId, text, at);
      const userMessage: Static<typeof messageSchema> = {
        messageId: userMessageId, role: 'user', kind, content: text.trim(), status: 'complete',
        imageKeys: [], createdAt: at, updatedAt: at,
      };
      const assistantMessage: Static<typeof messageSchema> = {
        messageId: assistantMessageId, role: 'assistant', kind, content: assistantContent,
        status: 'pending', imageKeys: [], createdAt: at, updatedAt: at, jobId,
      };
      return {
        jobId, branchId, userMessage, assistantMessage, ...(plan ? { groupId: plan.groupId } : {}),
      };
    },
  }),
  defineOperation({
    id: 'art.generate', effect: 'write',
    description: 'Queue one, two or four real image generations. Edit uses the reference image; redraw reuses the text prompt without sending the image.',
    inputSchema: Type.Object({
      branchId: id,
      prompt: Type.String({ minLength: 1, maxLength: 12_000 }),
      thought: Type.Optional(Type.String({ maxLength: 12_000 })),
      promptJob: Type.Optional(id),
      ...generateOptions.properties,
    }, strict),
    outputSchema: groupSchema,
    run(input, { db, namespace }) {
      requireAuthor(namespace);
      assertText(input.prompt, '提示词', true);
      if (input.promptJob && !db.prepare(`SELECT 1 FROM art_jobs WHERE job_id=? AND branch_id=? AND status='succeeded'`)
        .get(input.promptJob, input.branchId)) invalid('找不到这次提示词整理的记录。');
      const plan = prepareGeneration(db, input.branchId, input, input.thought ?? input.prompt, input.promptJob);
      queueGeneration(db, plan, input.prompt);
      return readGroup(db, plan.groupId);
    },
  }),
  defineOperation({
    id: 'art.group.get', effect: 'read',
    description: 'Read one generation group and the status of every candidate.',
    inputSchema: Type.Object({ groupId: id }, strict), outputSchema: groupSchema,
    run({ groupId }, { db }) { return readGroup(db, groupId); },
  }),
  defineOperation({
    id: 'art.group.retry', effect: 'write',
    description: 'Manually requeue failed or unconfirmed candidates. Automatic workers never redispatch a running request.',
    inputSchema: Type.Object({ groupId: id, itemIds: Type.Optional(Type.Array(id, { maxItems: 4 })) }, strict),
    outputSchema: groupSchema,
    run({ groupId, itemIds }, { db, namespace }) {
      requireAuthor(namespace);
      const group = readGroup(db, groupId);
      const wanted = new Set(itemIds ?? []);
      const eligible = group.items.filter(item => (wanted.size === 0 || wanted.has(item.itemId))
        && (item.status === 'failed' || item.status === 'unknown'));
      if (!eligible.length) throw new OperationError(400, 'art_no_failed_items', '这组任务没有可重试的失败项。');
      const at = now();
      for (const item of eligible) {
        db.prepare(`UPDATE art_generation_items SET status = 'queued', error = NULL, lease_token = NULL, lease_until = NULL,
          provider_job_id = NULL, updated_at = ? WHERE item_id = ?`).run(at, item.itemId);
      }
      db.prepare(`UPDATE art_groups SET status = 'queued', completed_at = NULL WHERE group_id = ?`).run(groupId);
      db.prepare(`UPDATE art_messages SET status = 'pending', content = ?, updated_at = ?
        WHERE job_id = ? AND kind = 'result'`).run('正在重新生成图片…', at, groupId);
      return readGroup(db, groupId);
    },
  }),
];

export { readSettings as readArtSettings, branchState as readArtBranchState, readGroup as readArtGroup };
