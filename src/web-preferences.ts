import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from './core/index.ts';

export type ReaderTheme = 'day' | 'night' | 'book';
export type ReaderDensity = 'compact' | 'comfortable';
export type ReaderSize = 'small' | 'normal' | 'large' | 'xl';
export type ReaderMeasure = 'short' | 'normal' | 'wide';
export type ReaderSpacing = 'compact' | 'normal' | 'relaxed';
export type PreferredOrigin = 'lan' | 'public';

export interface ReaderPreferences {
  theme: ReaderTheme;
  density: ReaderDensity;
  size: ReaderSize;
  measure: ReaderMeasure;
  spacing: ReaderSpacing;
}

export interface WebPreferencesSnapshot {
  reader: Partial<ReaderPreferences>;
  resumeScenes: Record<string, string>;
  covers: Record<string, string>;
}

export const webPreferencesDDL = `
CREATE TABLE IF NOT EXISTS web_preferences (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;
`;

const readerEnums = {
  theme: new Set<string>(['day', 'night', 'book']),
  density: new Set<string>(['compact', 'comfortable']),
  size: new Set<string>(['small', 'normal', 'large', 'xl']),
  measure: new Set<string>(['short', 'normal', 'wide']),
  spacing: new Set<string>(['compact', 'normal', 'relaxed']),
} as const;

const TOP_KEYS = new Set(['reader', 'resumeScenes', 'covers']);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_MAP_ENTRIES = 200;

export function migrateWebPreferences(db: DatabaseSync): void {
  if (!db.isTransaction) throw new Error('Web preferences migration requires the database startup transaction.');
  db.exec(webPreferencesDDL);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function failInvalid(message: string): never {
  throw new OperationError(400, 'invalid_preferences', message);
}

function parseStoredObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readStoredMap(db: DatabaseSync): Map<string, Record<string, unknown>> {
  const rows = db.prepare('SELECT key, value_json FROM web_preferences WHERE key IN (?, ?, ?)')
    .all('reader', 'resumeScenes', 'covers') as { key: string; value_json: string }[];
  const map = new Map<string, Record<string, unknown>>();
  for (const row of rows) map.set(row.key, parseStoredObject(row.value_json));
  return map;
}

function sanitizeReader(raw: Record<string, unknown>): Partial<ReaderPreferences> {
  const out: Partial<ReaderPreferences> = {};
  for (const field of ['theme', 'density', 'size', 'measure', 'spacing'] as const) {
    const val = raw[field];
    if (typeof val === 'string' && readerEnums[field].has(val)) {
      (out as Record<string, string>)[field] = val;
    }
  }
  return out;
}

function sanitizeIdMap(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (ID_RE.test(k) && typeof v === 'string' && ID_RE.test(v)) out[k] = v;
  }
  return out;
}

export function readWebPreferences(db: DatabaseSync): WebPreferencesSnapshot {
  const map = readStoredMap(db);
  return {
    reader: sanitizeReader(map.get('reader') ?? {}),
    resumeScenes: sanitizeIdMap(map.get('resumeScenes') ?? {}),
    covers: sanitizeIdMap(map.get('covers') ?? {}),
  };
}

function validateAndMergeIdMap(current: Record<string, string>, rawPatch: unknown, label: string): Record<string, string> {
  if (!isPlainRecord(rawPatch)) failInvalid(`${label}必须是键值对象。`);
  const entries = Object.entries(rawPatch);
  if (entries.length > MAX_MAP_ENTRIES) failInvalid(`${label}单次更新不能超过 ${MAX_MAP_ENTRIES} 项。`);
  const next = new Map<string, string>(Object.entries(current));
  for (const [k, v] of entries) {
    if (!ID_RE.test(k)) failInvalid(`${label}键名格式无效。`);
    if (typeof v !== 'string' || (v !== '' && !ID_RE.test(v))) failInvalid(`${label}取值格式无效。`);
    next.delete(k);
    if (v !== '') next.set(k, v);
  }
  while (next.size > MAX_MAP_ENTRIES) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return Object.fromEntries(next);
}

function withPreferenceTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const ownTransaction = !db.isTransaction;
  if (ownTransaction) db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    if (ownTransaction) db.exec('COMMIT');
    return result;
  } catch (error) {
    if (ownTransaction && db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function writeWebPreferences(db: DatabaseSync, patch: Record<string, unknown>): WebPreferencesSnapshot {
  if (!isPlainRecord(patch)) failInvalid('偏好设置必须是 JSON 对象。');
  for (const key of Object.keys(patch)) {
    if (!TOP_KEYS.has(key)) failInvalid(`不支持的偏好设置字段：${key}`);
  }

  let nextReaderPatch: Partial<ReaderPreferences> | undefined;
  if (Object.hasOwn(patch, 'reader')) {
    if (!isPlainRecord(patch.reader)) failInvalid('reader 必须是对象。');
    nextReaderPatch = {};
    for (const [field, value] of Object.entries(patch.reader)) {
      if (!Object.hasOwn(readerEnums, field)) failInvalid(`不支持的阅读选项：${field}`);
      const allowed = readerEnums[field as keyof typeof readerEnums];
      if (typeof value !== 'string' || !allowed.has(value)) failInvalid(`阅读选项 ${field} 的取值无效。`);
      (nextReaderPatch as Record<string, string>)[field] = value;
    }
  }

  return withPreferenceTransaction(db, () => {
    const current = readWebPreferences(db);
    const updatedAt = new Date().toISOString();
    const upsert = db.prepare(`INSERT INTO web_preferences (key, value_json, updated_at)
      VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`);

    let reader = current.reader;
    if (nextReaderPatch) {
      reader = { ...current.reader, ...nextReaderPatch };
      upsert.run('reader', JSON.stringify(reader), updatedAt);
    }

    let resumeScenes = current.resumeScenes;
    if (Object.hasOwn(patch, 'resumeScenes')) {
      resumeScenes = validateAndMergeIdMap(current.resumeScenes, patch.resumeScenes, 'resumeScenes');
      upsert.run('resumeScenes', JSON.stringify(resumeScenes), updatedAt);
    }

    let covers = current.covers;
    if (Object.hasOwn(patch, 'covers')) {
      covers = validateAndMergeIdMap(current.covers, patch.covers, 'covers');
      upsert.run('covers', JSON.stringify(covers), updatedAt);
    }

    return { reader, resumeScenes, covers };
  });
}

export function readPreferredOrigin(db: DatabaseSync): PreferredOrigin {
  const row = db.prepare('SELECT value_json FROM web_preferences WHERE key = ?')
    .get('preferredOrigin') as { value_json?: unknown } | undefined;
  if (typeof row?.value_json !== 'string' || !row.value_json) return 'lan';
  try {
    const parsed = JSON.parse(row.value_json);
    if (parsed === 'public' || (isPlainRecord(parsed) && parsed.preferred === 'public')) {
      return 'public';
    }
  } catch {
    /* Fall back to default 'lan' when stored preference is malformed. */
  }
  return 'lan';
}

export function writePreferredOrigin(db: DatabaseSync, raw: unknown): PreferredOrigin {
  if (raw !== 'lan' && raw !== 'public') {
    throw new OperationError(400, 'invalid_origin_preference', '默认入口只能选择局域网或公网。');
  }
  return withPreferenceTransaction(db, () => {
    db.prepare(`INSERT INTO web_preferences (key, value_json, updated_at)
      VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
      .run('preferredOrigin', JSON.stringify(raw), new Date().toISOString());
    return raw;
  });
}
