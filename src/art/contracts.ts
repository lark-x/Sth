import { Type } from '@sinclair/typebox';

export const strict = { additionalProperties: false };
export const id = Type.String({ minLength: 1, maxLength: 128, pattern: '^[^\\s\\x00-\\x1f\\x7f]+$' });
export const imageKey = Type.String({ minLength: 1, maxLength: 160, pattern: '^(asset|media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$' });
export const serviceId = Type.Union([Type.Literal('auto'), Type.Literal('comfyui'), Type.Literal('gpt-image')]);
export const method = Type.Union([Type.Literal('generate'), Type.Literal('edit'), Type.Literal('redraw')]);
export const count = Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(4)]);
export const timestamp = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const messageKind = Type.Union([Type.Literal('chat'), Type.Literal('prompt'), Type.Literal('result'), Type.Literal('error')]);
export const messageStatus = Type.Union([Type.Literal('complete'), Type.Literal('pending'), Type.Literal('failed')]);
export const itemStatus = Type.Union([
  Type.Literal('queued'), Type.Literal('running'), Type.Literal('succeeded'),
  Type.Literal('failed'), Type.Literal('unknown'), Type.Literal('canceled'),
]);
export const groupStatus = Type.Union([
  Type.Literal('queued'), Type.Literal('running'), Type.Literal('succeeded'),
  Type.Literal('partial'), Type.Literal('failed'), Type.Literal('unknown'), Type.Literal('canceled'),
]);

export const conceptSchema = Type.Object({
  conceptId: id,
  title: Type.String(),
  sourceKind: Type.Optional(Type.String()),
  sourceId: Type.Optional(Type.String()),
  sourceRevision: Type.Optional(revision),
  sourceText: Type.Optional(Type.String()),
  createdAt: timestamp,
  updatedAt: timestamp,
}, strict);

export const branchSchema = Type.Object({
  branchId: id,
  conceptId: id,
  imageKey: Type.Optional(imageKey),
  parentKey: Type.Optional(imageKey),
  href: Type.Optional(Type.String()),
  createdAt: timestamp,
}, strict);

export const draftSchema = Type.Object({
  branchId: id,
  revision,
  text: Type.String(),
  updatedAt: timestamp,
}, strict);

export const messageSchema = Type.Object({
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

export const groupItemSchema = Type.Object({
  itemId: id,
  position: Type.Integer({ minimum: 0 }),
  status: itemStatus,
  error: Type.Optional(Type.String()),
  imageKey: Type.Optional(imageKey),
  href: Type.Optional(Type.String()),
  createdAt: timestamp,
  updatedAt: timestamp,
}, strict);

export const groupSchema = Type.Object({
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

export const branchStateSchema = Type.Object({
  concept: conceptSchema,
  branch: branchSchema,
  draft: draftSchema,
  messages: Type.Array(messageSchema),
  groups: Type.Array(groupSchema),
}, strict);

export const capabilitySchema = Type.Object({
  generate: Type.Boolean(),
  edit: Type.Boolean(),
  redraw: Type.Boolean(),
  multi: Type.Boolean(),
}, strict);

export const serviceInfoSchema = Type.Object({
  id: Type.Union([Type.Literal('comfyui'), Type.Literal('gpt-image')]),
  label: Type.String(),
  available: Type.Boolean(),
  capabilities: capabilitySchema,
  message: Type.String(),
}, strict);

export const protocolSchema = Type.Union([Type.Literal('auto'), Type.Literal('images'), Type.Literal('chat')]);

export const routerSettingsSchema = Type.Object({
  baseUrl: Type.String(),
  model: Type.String(),
  protocol: protocolSchema,
  size: Type.String(),
  quality: Type.String(),
  hasKey: Type.Boolean(),
  activeSource: Type.Union([Type.Literal('router'), Type.Literal('env'), Type.Literal('none')]),
}, strict);

export const settingsSchema = Type.Object({
  revision,
  promptPreview: Type.Boolean(),
  textModelReady: Type.Boolean(),
  defaultService: serviceId,
  services: Type.Array(serviceInfoSchema),
  router: routerSettingsSchema,
}, strict);

export const ideaSchema = Type.Object({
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

export function sourceInputSchema() {
  return Type.Object({
    kind: Type.Union([Type.Literal('diary'), Type.Literal('draft'), Type.Literal('text')]),
    id,
    revision,
    text: Type.String({ maxLength: 12_000 }),
  }, strict);
}

export const parametersSchema = Type.Object({
  width: Type.Optional(Type.Integer({ minimum: 64, maximum: 4096 })),
  height: Type.Optional(Type.Integer({ minimum: 64, maximum: 4096 })),
  steps: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  cfg: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
  seed: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
  negativePrompt: Type.Optional(Type.String({ maxLength: 4000 })),
  size: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
  quality: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
}, strict);

export const generateOptions = Type.Object({
  mode: method,
  referenceKey: Type.Optional(imageKey),
  service: Type.Optional(serviceId),
  count: Type.Optional(count),
  parameters: Type.Optional(parametersSchema),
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

export type ConceptRow = {
  concept_id: string;
  title: string;
  source_kind: string | null;
  source_id: string | null;
  source_revision: number | null;
  source_text: string | null;
  created_at: number;
  updated_at: number;
};

export type BranchRow = {
  branch_id: string;
  concept_id: string;
  image_key: string | null;
  parent_key: string | null;
  created_at: number;
};

export type RouterRow = {
  base_url: string;
  model: string;
  protocol: 'auto' | 'images' | 'chat';
  size: string;
  quality: string;
  secret: string | null;
};

export type ArtImageMetadata = {
  parentKey?: string;
  prompt?: string;
  service?: string;
  method?: string;
  groupId?: string;
};
