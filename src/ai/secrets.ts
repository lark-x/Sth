import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';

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

export function sealModelSecret(db: DatabaseSync, binding: string, value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', workspaceKey(db, true), iv);
  cipher.setAAD(Buffer.from(binding));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function openModelSecret(db: DatabaseSync, binding: string, value: string): string {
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

export function readTextModelSecretForEndpoint(db: DatabaseSync, modelId: string, normalizedBaseUrl: string): string | undefined {
  const row = db.prepare('SELECT base_url, secret FROM text_model_connections WHERE model_id = ?').get(modelId) as
    { base_url?: string; secret?: string | null } | undefined;
  if (!row || !row.secret || String(row.base_url) !== normalizedBaseUrl) return undefined;
  return openModelSecret(db, modelId + normalizedBaseUrl, String(row.secret));
}
