import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import {
  discoverRouterModels,
  FREE_ROUTER_BASE_URL,
  isValidApiKey,
  openModelSecret,
  parseHttpBaseUrl,
  readTextModelSecretForEndpoint,
  sealModelSecret,
  type DiscoveredModel,
} from '../ai/index.ts';
import { defineOperation, OperationError, type OperationContext } from '../core/index.ts';
import { recordId as id, strict } from '../library/record-studio-contracts.ts';
import { isLanAddress } from '../network.ts';

export {
  discoverRouterModels,
  openModelSecret,
  readTextModelSecretForEndpoint,
  sealModelSecret,
  type DiscoveredModel,
};

const version = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const baseUrl = Type.String({ minLength: 1, maxLength: 512 });
const model = Type.String({ minLength: 1, maxLength: 200 });
const settings = Type.Object({
  revision: version, defaultId: Type.Union([id, Type.Null()]),
  items: Type.Array(Type.Object({ modelId: id, baseUrl, model, hasKey: Type.Boolean() }, strict)),
}, strict);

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

export const freeRouter = FREE_ROUTER_BASE_URL;

function checkedAddress(address: string, name: string, selfHosted: boolean) {
  const url = parseHttpBaseUrl(address);
  if (!url || !/^[^\s\p{Cc}\p{Surrogate}]+$/u.test(name)) {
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
  const key = row.secret ? openModelSecret(db, modelId + base, String(row.secret)) : undefined;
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
        if (key && !isValidApiKey(key)) throw new OperationError(400, 'model_key_invalid', '请检查密钥格式。');
        let secret: string | null = null;
        if (key) secret = sealModelSecret(db, modelId + address, key);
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
