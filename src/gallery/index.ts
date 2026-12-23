import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Type, type Static } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';

const strict = { additionalProperties: false } as const;
const keyPattern = /^(asset|media):([^:\s]{1,128})$/;
type KeyKind = 'asset' | 'media';
type ParsedKey = { kind: KeyKind; id: string; key: string };
type Param = string | number | null;

const imageKey = Type.String({ pattern: '^(asset|media):[^:\\s]{1,128}$', maxLength: 140 });
const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const nullableText = (maxLength: number) => Type.Union([Type.String({ maxLength }), Type.Null()]);
const optionalNullableText = (maxLength: number) => Type.Optional(nullableText(maxLength));
const parameterValue = Type.Union([Type.String(), Type.Number(), Type.Boolean()]);
const parameters = Type.Record(Type.String(), parameterValue);
const expectedRevisions = Type.Optional(Type.Record(Type.String(), revision));

const usage = Type.Object({
  projectId: Type.String({ minLength: 1, maxLength: 128 }),
  title: Type.String({ minLength: 1, maxLength: 300 }),
  kind: Type.Union([Type.Literal('illustration'), Type.Literal('reference')]),
  href: Type.Optional(Type.String()),
}, strict);

const galleryItem = Type.Object({
  key: imageKey,
  kind: Type.Union([Type.Literal('asset'), Type.Literal('media')]),
  origin: Type.Union([Type.Literal('imported'), Type.Literal('generated')]),
  assetId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  mediaId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  name: Type.Optional(Type.String()),
  contentType: Type.String({ minLength: 1, maxLength: 100 }),
  byteLength: Type.Integer({ minimum: 1 }),
  sha256: Type.String({ minLength: 1, maxLength: 128 }),
  contentHref: Type.String({ minLength: 1 }),
  href: Type.String({ minLength: 1 }),
  createdAt: Type.Union([Type.String(), Type.Null()]),
  width: Type.Optional(Type.Integer({ minimum: 1 })),
  height: Type.Optional(Type.Integer({ minimum: 1 })),
  favorite: Type.Boolean(),
  deletedAt: Type.Union([Type.String(), Type.Null()]),
  revision,
  albumIds: Type.Array(Type.String({ minLength: 1, maxLength: 128 })),
  usages: Type.Array(usage),
  parentKey: Type.Optional(imageKey),
  prompt: Type.Optional(Type.String()),
  service: Type.Optional(Type.String()),
  method: Type.Optional(Type.String()),
  groupId: Type.Optional(Type.String()),
  parameters: Type.Optional(parameters),
  sourceText: Type.Optional(Type.String()),
}, strict);

const album = Type.Object({
  albumId: Type.String({ minLength: 1, maxLength: 128 }),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  itemCount: Type.Integer({ minimum: 0 }),
  createdAt: Type.String(),
  updatedAt: Type.String(),
  revision,
}, strict);

type GalleryItem = Static<typeof galleryItem>;
type Album = Static<typeof album>;
type Usage = Static<typeof usage>;

interface SourceRow {
  imageKey: string | null;
  kind: KeyKind | null;
  assetId: string | null;
  mediaId: string | null;
  name: string | null;
  contentType: string | null;
  byteLength: number | null;
  sha256: string | null;
  sourceOrder: number | null;
  width: number | null;
  height: number | null;
  sourceCreatedAt: string | null;
  projectId: string | null;
  projectTitle: string | null;
  parentKey: string | null;
  prompt: string | null;
  service: string | null;
  method: string | null;
  groupId: string | null;
  parametersJson: string | null;
  sourceText: string | null;
  createdAt: string | null;
  favorite: number | null;
  deletedAt: string | null;
  revision: number | null;
}

interface AlbumRow {
  albumId: string;
  name: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export const galleryDDL = `
CREATE TABLE IF NOT EXISTS gallery_images (
  image_key TEXT PRIMARY KEY,
  parent_key TEXT,
  prompt TEXT,
  service TEXT,
  method TEXT,
  group_id TEXT,
  parameters_json TEXT,
  source_text TEXT,
  created_at TEXT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),
  deleted_at TEXT,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS gallery_images_by_created ON gallery_images(created_at DESC);
CREATE INDEX IF NOT EXISTS gallery_images_by_parent ON gallery_images(parent_key);
CREATE INDEX IF NOT EXISTS gallery_images_by_group ON gallery_images(group_id);
CREATE INDEX IF NOT EXISTS gallery_images_by_deleted ON gallery_images(deleted_at);
CREATE TABLE IF NOT EXISTS gallery_albums (
  album_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0)
) STRICT;
CREATE TABLE IF NOT EXISTS gallery_album_images (
  album_id TEXT NOT NULL REFERENCES gallery_albums(album_id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY(album_id, image_key)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS gallery_album_images_by_image ON gallery_album_images(image_key);
`;

const hookState = new WeakMap<DatabaseSync, string>();

function nowIso() {
  return new Date().toISOString();
}

function tableExists(db: DatabaseSync, name: string) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));
}

export function ensureGalleryHooks(db: DatabaseSync) {
  const hasAssets = tableExists(db, 'workspace_assets');
  const hasMedia = tableExists(db, 'media_images');
  const signature = `${hasAssets ? 1 : 0}:${hasMedia ? 1 : 0}`;
  if (hookState.get(db) === signature) return;
  const now = nowIso();
  if (hasAssets) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS gallery_asset_created
      AFTER INSERT ON workspace_assets
      WHEN NEW.kind = 'image'
      BEGIN
        INSERT OR IGNORE INTO gallery_images(image_key, created_at, updated_at)
        VALUES ('asset:' || NEW.asset_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
      END;`);
    db.prepare(`INSERT OR IGNORE INTO gallery_images(image_key, created_at, updated_at)
      SELECT 'asset:' || asset_id, NULL, ? FROM workspace_assets WHERE kind='image'`).run(now);
  }
  if (hasMedia) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS gallery_media_created
      AFTER INSERT ON media_images
      BEGIN
        INSERT OR IGNORE INTO gallery_images(image_key, created_at, updated_at)
        VALUES ('media:' || NEW.media_id, NEW.created_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
      END;`);
    db.prepare(`INSERT OR IGNORE INTO gallery_images(image_key, created_at, updated_at)
      SELECT 'media:' || media_id, created_at, strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM media_images`).run();
    db.prepare(`UPDATE gallery_images SET created_at = (
        SELECT m.created_at FROM media_images m WHERE 'media:' || m.media_id = gallery_images.image_key
      ), updated_at = ?
      WHERE image_key LIKE 'media:%' AND created_at IS NULL`).run(now);
  }
  hookState.set(db, signature);
}

function parseKey(value: string): ParsedKey {
  const match = keyPattern.exec(value);
  if (!match) throw new OperationError(400, 'gallery_invalid_key', 'Use an image key of asset:UUID or media:UUID.');
  return { kind: match[1] as KeyKind, id: match[2], key: value };
}

function sourceExists(db: DatabaseSync, parsed: ParsedKey) {
  if (parsed.kind === 'asset') {
    if (parsed.id.includes('~')) return tableExists(db, 'art_image_metadata')
      && Boolean(db.prepare('SELECT 1 FROM art_image_metadata WHERE image_key=?').get(parsed.key));
    return tableExists(db, 'workspace_assets')
      && Boolean(db.prepare("SELECT 1 FROM workspace_assets WHERE asset_id=? AND kind='image'").get(parsed.id));
  }
  return tableExists(db, 'media_images')
    && Boolean(db.prepare('SELECT 1 FROM media_images WHERE media_id=?').get(parsed.id));
}

function sourceCreatedAt(db: DatabaseSync, parsed: ParsedKey) {
  if (parsed.kind !== 'media' || !tableExists(db, 'media_images')) return null;
  const row = db.prepare('SELECT created_at FROM media_images WHERE media_id=?').get(parsed.id) as { created_at?: string } | undefined;
  return row?.created_at ?? null;
}

function ensureImageRow(db: DatabaseSync, key: string, createdAt?: string | null) {
  const parsed = parseKey(key);
  if (!sourceExists(db, parsed)) {
    throw new OperationError(404, 'gallery_image_not_found', 'The requested gallery image does not exist.');
  }
  const now = nowIso();
  db.prepare(`INSERT INTO gallery_images(image_key, created_at, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(image_key) DO NOTHING`)
    .run(key, createdAt ?? sourceCreatedAt(db, parsed) ?? now, now);
  return db.prepare('SELECT revision FROM gallery_images WHERE image_key=?').get(key) as { revision: number };
}

function assertRevision(row: { revision?: number } | undefined, expected: number | undefined) {
  if (expected !== undefined && Number(row?.revision ?? 0) !== expected) {
    throw new OperationError(409, 'gallery_conflict', 'This gallery item changed. Reload before trying again.');
  }
}

function sourceSql(db: DatabaseSync) {
  const parts: string[] = [];
  if (tableExists(db, 'workspace_assets')) {
    parts.push(`SELECT 'asset:' || a.asset_id AS image_key, 'asset' AS kind,
      a.asset_id AS asset_id, NULL AS media_id, a.name AS name, a.content_type AS content_type,
      a.byte_length AS byte_length, a.sha256 AS sha256, a.rowid AS source_order,
      NULL AS width, NULL AS height, NULL AS source_created_at,
      NULL AS project_id, NULL AS project_title, NULL AS source_prompt
      FROM workspace_assets a WHERE a.kind='image'`);
  }
  if (parts.length && tableExists(db, 'art_image_metadata')) {
    parts.push(`SELECT m.image_key, 'asset', a.asset_id, NULL, a.name, a.content_type, a.byte_length,
      a.sha256, m.rowid, NULL, NULL, NULL, NULL, NULL, NULL
      FROM art_image_metadata m JOIN workspace_assets a
      ON a.asset_id=substr(m.image_key,7,instr(m.image_key,'~')-7)
      WHERE instr(m.image_key,'~')>0`);
  }
  const mediaTables = ['media_images', 'media_job_items', 'media_compositions', 'media_composition_candidates'];
  if (mediaTables.every(name => tableExists(db, name))) {
    const hasProjects = tableExists(db, 'library_projects');
    parts.push(`SELECT 'media:' || m.media_id AS image_key, 'media' AS kind,
      NULL AS asset_id, m.media_id AS media_id, p.title AS name, m.content_type AS content_type,
      length(m.bytes) AS byte_length, m.sha256 AS sha256, m.rowid AS source_order,
      m.width AS width, m.height AS height, m.created_at AS source_created_at,
      c.project_id AS project_id, ${hasProjects ? 'lp.title' : 'NULL'} AS project_title, p.prompt AS source_prompt
      FROM media_images m
      JOIN media_job_items i ON i.item_id = m.item_id
      JOIN media_compositions c ON c.composition_id = i.composition_id
      JOIN media_composition_candidates p ON p.composition_id = i.composition_id AND p.candidate_id = i.candidate_id
      ${hasProjects ? 'LEFT JOIN library_projects lp ON lp.project_id = c.project_id' : ''}`);
  }
  if (!parts.length) {
    return `SELECT NULL AS image_key, NULL AS kind, NULL AS asset_id, NULL AS media_id,
      NULL AS name, NULL AS content_type, NULL AS byte_length, NULL AS sha256, NULL AS source_order,
      NULL AS width, NULL AS height, NULL AS source_created_at, NULL AS project_id, NULL AS project_title, NULL AS source_prompt
      WHERE 0`;
  }
  return parts.join(' UNION ALL ');
}

const outerColumns = `s.image_key AS imageKey, s.kind AS kind, s.asset_id AS assetId, s.media_id AS mediaId,
  s.name AS name, s.content_type AS contentType, s.byte_length AS byteLength, s.sha256 AS sha256,
  s.source_order AS sourceOrder, s.width AS width, s.height AS height, s.source_created_at AS sourceCreatedAt,
  s.project_id AS projectId, s.project_title AS projectTitle, g.parent_key AS parentKey,
  COALESCE(g.prompt, s.source_prompt) AS prompt, g.service AS service, g.method AS method, g.group_id AS groupId,
  g.parameters_json AS parametersJson, g.source_text AS sourceText,
  COALESCE(g.created_at, s.source_created_at) AS createdAt,
  COALESCE(g.favorite, 0) AS favorite, g.deleted_at AS deletedAt, COALESCE(g.revision, 0) AS revision`;

function queryRows(db: DatabaseSync, where: string, params: Param[], order: string, limit?: number, offset?: number) {
  const tail = limit === undefined ? '' : ' LIMIT ? OFFSET ?';
  const values = limit === undefined ? params : [...params, limit, offset ?? 0];
  const sql = `SELECT ${outerColumns}
    FROM (${sourceSql(db)}) s LEFT JOIN gallery_images g ON g.image_key = s.image_key
    ${where ? `WHERE ${where}` : ''}
    ${order ? `ORDER BY ${order}` : ''}${tail}`;
  return db.prepare(sql).all(...values) as unknown as SourceRow[];
}

function parseParameters(json: string | null): Record<string, string | number | boolean> | undefined {
  if (!json) return undefined;
  try {
    const value: unknown = JSON.parse(json);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const result: Record<string, string | number | boolean> = {};
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') result[key] = item;
    }
    return Object.keys(result).length ? result : undefined;
  } catch {
    return undefined;
  }
}

function toItem(row: SourceRow, albumIds: string[]): GalleryItem {
  if (!row.imageKey || !row.kind || !row.contentType || !row.sha256) {
    throw new OperationError(404, 'gallery_image_not_found', 'The requested gallery image does not exist.');
  }
  const id = row.kind === 'asset' ? row.assetId : row.mediaId;
  if (!id) throw new OperationError(404, 'gallery_image_not_found', 'The requested gallery image does not exist.');
  const generated = row.kind === 'media'
    || (row.method !== 'import' && Boolean(row.parentKey || row.groupId || row.prompt || row.service || row.method));
  const usages: Usage[] = row.projectId
    ? [{ projectId: row.projectId, title: row.projectTitle || '未命名作品', kind: 'illustration' }]
    : [];
  const parsedParameters = parseParameters(row.parametersJson);
  return {
    key: row.imageKey,
    kind: row.kind,
    origin: generated ? 'generated' : 'imported',
    ...(row.kind === 'asset' ? { assetId: id } : { mediaId: id }),
    ...(row.name ? { name: row.name } : {}),
    contentType: row.contentType,
    byteLength: Number(row.byteLength),
    sha256: row.sha256,
    contentHref: `/api/web/${row.kind === 'asset' ? 'assets' : 'media'}/${encodeURIComponent(id)}/content`,
    href: `/gallery?image=${encodeURIComponent(row.imageKey)}`,
    createdAt: row.createdAt ?? null,
    ...(row.width ? { width: Number(row.width) } : {}),
    ...(row.height ? { height: Number(row.height) } : {}),
    favorite: Boolean(row.favorite),
    deletedAt: row.deletedAt ?? null,
    revision: Number(row.revision ?? 0),
    albumIds,
    usages,
    ...(row.parentKey ? { parentKey: row.parentKey } : {}),
    ...(row.prompt ? { prompt: row.prompt } : {}),
    ...(row.service ? { service: row.service } : {}),
    ...(row.method ? { method: row.method } : {}),
    ...(row.groupId ? { groupId: row.groupId } : {}),
    ...(parsedParameters ? { parameters: parsedParameters } : {}),
    ...(row.sourceText ? { sourceText: row.sourceText } : {}),
  };
}

function albumIdsForKeys(db: DatabaseSync, keys: string[]) {
  const map = new Map<string, string[]>();
  if (!keys.length) return map;
  const placeholders = keys.map(() => '?').join(',');
  const rows = db.prepare(`SELECT image_key, album_id FROM gallery_album_images
    WHERE image_key IN (${placeholders}) ORDER BY added_at, album_id`).all(...keys) as
    { image_key: string; album_id: string }[];
  for (const row of rows) {
    const list = map.get(row.image_key);
    if (list) list.push(row.album_id);
    else map.set(row.image_key, [row.album_id]);
  }
  return map;
}

function toItems(db: DatabaseSync, rows: SourceRow[]) {
  const albumMap = albumIdsForKeys(db, rows.map(row => row.imageKey).filter((key): key is string => Boolean(key)));
  const assetIds = rows
    .filter(row => row.kind === 'asset' && row.assetId)
    .map(row => row.assetId as string);
  const assetUsages = assetUsagesForIds(db, [...new Set(assetIds)]);
  const parentKeys = [...new Set(rows
    .map(row => row.parentKey)
    .filter((key): key is string => Boolean(key)))];
  const parentUsages = new Map<string, Usage[]>();
  if (parentKeys.length) {
    const placeholders = parentKeys.map(() => '?').join(',');
    const parents = queryRows(db, `s.image_key IN (${placeholders})`, parentKeys, '');
    for (const parent of parents) {
      if (!parent.imageKey || !parent.projectId) continue;
      parentUsages.set(parent.imageKey, [{
        projectId: parent.projectId,
        title: parent.projectTitle || '未命名作品',
        kind: 'illustration',
      }]);
    }
  }
  return rows.map(row => {
    const item = toItem(row, albumMap.get(row.imageKey ?? '') ?? []);
    const ownUsages = uniqueUsages([
      ...item.usages,
      ...(row.assetId ? assetUsages.get(row.assetId) ?? [] : []),
    ]);
    const inherited = row.parentKey ? parentUsages.get(row.parentKey) : undefined;
    return { ...item, usages: uniqueUsages([...ownUsages, ...(inherited ?? [])]) };
  });
}

function readItemsByKeys(db: DatabaseSync, keys: string[]) {
  if (!keys.length) return [];
  const placeholders = keys.map(() => '?').join(',');
  const rows = queryRows(db, `s.image_key IN (${placeholders})`, keys, '');
  const items = toItems(db, rows);
  const byKey = new Map(items.map(item => [item.key, item]));
  return keys.map(key => byKey.get(key)).filter((item): item is GalleryItem => Boolean(item));
}

function albumRows(db: DatabaseSync, clause = '', params: Param[] = []): Album[] {
  const rows = db.prepare(`SELECT al.album_id AS albumId, al.name AS name,
      al.created_at AS createdAt, al.updated_at AS updatedAt, al.revision AS revision,
      (SELECT COUNT(*) FROM gallery_album_images ai
        LEFT JOIN gallery_images g ON g.image_key = ai.image_key
        WHERE ai.album_id = al.album_id AND g.deleted_at IS NULL) AS itemCount
    FROM gallery_albums al ${clause}
    ORDER BY lower(al.name), al.created_at`).all(...params) as unknown as AlbumRow[];
  return rows.map(row => ({
    albumId: row.albumId,
    name: row.name,
    itemCount: Number(row.itemCount),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    revision: Number(row.revision),
  }));
}

function getAlbum(db: DatabaseSync, albumId: string) {
  const found = albumRows(db, 'WHERE al.album_id = ?', [albumId])[0];
  if (!found) throw new OperationError(404, 'gallery_album_not_found', 'The requested album does not exist.');
  return found;
}

function albumNameKey(name: string) {
  return name.trim().toLowerCase();
}

function checkedAlbumName(value: string) {
  const name = value.trim();
  if (!name || name.length > 80 || /[\p{Cc}\p{Surrogate}]/u.test(name)) {
    throw new OperationError(400, 'gallery_invalid_album_name', 'Album names must be 1–80 printable characters.');
  }
  return name;
}

function uniqueKeys(keys: string[]) {
  return [...new Set(keys)];
}

function uniqueUsages(usages: Usage[]) {
  const map = new Map<string, Usage>();
  for (const item of usages) map.set(`${item.projectId}:${item.kind}`, item);
  return [...map.values()];
}

function assetUsagesForIds(db: DatabaseSync, assetIds: string[]) {
  const map = new Map<string, Usage[]>();
  if (!assetIds.length) return map;
  const placeholders = assetIds.map(() => '?').join(',');
  const add = (assetId: string, projectId: string, title: string, kind: Usage['kind']) => {
    const usages = map.get(assetId) ?? [];
    if (!usages.some(item => item.projectId === projectId && item.kind === kind)) {
      usages.push({ projectId, title: title || '未命名作品', kind });
      map.set(assetId, usages);
    }
  };
  const hasProjects = tableExists(db, 'library_projects');
  if (hasProjects && tableExists(db, 'library_project_profiles')) {
    const rows = db.prepare(`SELECT DISTINCT j.value AS assetId, p.project_id AS projectId, p.title AS title
      FROM library_project_profiles pp
      JOIN library_projects p ON p.project_id = pp.project_id
      JOIN json_each(pp.style_bible_json, '$.masterAssetIds') j
      WHERE j.value IN (${placeholders})`).all(...assetIds) as unknown as
      { assetId: string; projectId: string; title: string }[];
    for (const row of rows) add(String(row.assetId), row.projectId, row.title, 'reference');
  }
  if (hasProjects && tableExists(db, 'library_character_entry_blocks') && tableExists(db, 'library_characters')) {
    const rows = db.prepare(`SELECT DISTINCT json_extract(b.block_json, '$.assetId') AS assetId,
        p.project_id AS projectId, p.title AS title
      FROM library_character_entry_blocks b
      JOIN library_characters c ON c.character_id = b.character_id
      JOIN library_projects p ON p.project_id = c.project_id
      WHERE json_extract(b.block_json, '$.assetId') IN (${placeholders})`).all(...assetIds) as unknown as
      { assetId: string; projectId: string; title: string }[];
    for (const row of rows) add(String(row.assetId), row.projectId, row.title, 'reference');
  }
  if (hasProjects && tableExists(db, 'entity_entry_blocks') && tableExists(db, 'entities')) {
    const rows = db.prepare(`SELECT DISTINCT json_extract(b.block_json, '$.assetId') AS assetId,
        p.project_id AS projectId, p.title AS title
      FROM entity_entry_blocks b
      JOIN entities e ON e.entity_id = b.entity_id
      JOIN library_projects p ON p.project_id = e.project_id
      WHERE json_extract(b.block_json, '$.assetId') IN (${placeholders})`).all(...assetIds) as unknown as
      { assetId: string; projectId: string; title: string }[];
    for (const row of rows) add(String(row.assetId), row.projectId, row.title, 'reference');
  }
  return map;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function validateIso(value: string) {
  if (Number.isNaN(Date.parse(value))) {
    throw new OperationError(400, 'gallery_invalid_date', 'Provide an ISO date for createdAt.');
  }
}

export const galleryOperations = [
  defineOperation({
    id: 'gallery.list',
    effect: 'read',
    description: 'List imported assets and generated media images in one gallery, newest first. Supports favorites, albums, trash, kind and text filters.',
    inputSchema: Type.Object({
      scope: Type.Optional(Type.Union([
        Type.Literal('all'), Type.Literal('favorites'), Type.Literal('album'), Type.Literal('trash'),
      ])),
      albumId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
      kind: Type.Optional(Type.Union([Type.Literal('asset'), Type.Literal('media')])),
      query: Type.Optional(Type.String({ maxLength: 200 })),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
      offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
    }, strict),
    outputSchema: Type.Object({
      items: Type.Array(galleryItem, { maxItems: 100 }),
      total: Type.Integer({ minimum: 0 }),
    }, strict),
    run({ scope = 'all', albumId, kind, query, limit = 60, offset = 0 }, { db }) {
      ensureGalleryHooks(db);
      if (scope === 'album') {
        if (!albumId) throw new OperationError(400, 'gallery_album_required', 'Choose an album to browse.');
        getAlbum(db, albumId);
      }
      const where: string[] = [];
      const params: Param[] = [];
      if (scope === 'all') where.push('g.deleted_at IS NULL');
      else if (scope === 'favorites') where.push('g.deleted_at IS NULL AND COALESCE(g.favorite, 0) = 1');
      else if (scope === 'trash') where.push('g.deleted_at IS NOT NULL');
      else {
        where.push('g.deleted_at IS NULL');
        where.push('EXISTS (SELECT 1 FROM gallery_album_images ai WHERE ai.image_key = s.image_key AND ai.album_id = ?)');
        params.push(albumId!);
      }
      if (kind) {
        where.push('s.kind = ?');
        params.push(kind);
      }
      const search = query?.trim();
      if (search) {
        where.push(`lower(COALESCE(s.name, '') || ' ' || COALESCE(g.prompt, s.source_prompt, '') || ' ' || COALESCE(g.service, '')
          || ' ' || COALESCE(g.method, '') || ' ' || COALESCE(g.group_id, '') || ' ' || s.image_key) LIKE ? ESCAPE '\\'`);
        params.push(`%${escapeLike(search.toLowerCase())}%`);
      }
      const whereSql = where.length ? where.join(' AND ') : '';
      const base = `FROM (${sourceSql(db)}) s LEFT JOIN gallery_images g ON g.image_key = s.image_key
        ${whereSql ? `WHERE ${whereSql}` : ''}`;
      const count = db.prepare(`SELECT COUNT(*) AS total ${base}`).get(...params) as { total?: number } | undefined;
      const rows = queryRows(db, whereSql, params,
        "COALESCE(g.created_at, s.source_created_at, '') DESC, s.source_order DESC, s.image_key DESC", limit, offset);
      return { items: toItems(db, rows), total: Number(count?.total ?? 0) };
    },
  }),

  defineOperation({
    id: 'gallery.read',
    effect: 'read',
    description: 'Read one gallery image with its source, direct derivatives, all versions in the same idea, album memberships and work references.',
    inputSchema: Type.Object({ key: imageKey }, strict),
    outputSchema: Type.Object({
      item: galleryItem,
      source: Type.Optional(galleryItem),
      derived: Type.Array(galleryItem),
      versions: Type.Array(galleryItem),
      albums: Type.Array(album),
      usages: Type.Array(usage),
    }, strict),
    run({ key }, { db }) {
      ensureGalleryHooks(db);
      const rows = queryRows(db, 's.image_key = ?', [key], '', 1);
      if (!rows[0]) throw new OperationError(404, 'gallery_image_not_found', 'The requested gallery image does not exist.');
      const item = toItems(db, rows)[0];
      const sourceRows = item.parentKey ? queryRows(db, 's.image_key = ?', [item.parentKey], '', 1) : [];
      const derivedRows = queryRows(db, 'g.parent_key = ?', [key],
        "COALESCE(g.created_at, s.source_created_at, '') ASC, s.source_order ASC");
      const versionRows = item.groupId
        ? queryRows(db, 'g.group_id = ?', [item.groupId], "COALESCE(g.created_at, s.source_created_at, '') ASC, s.source_order ASC")
        : rows;
      const sourceItems = toItems(db, sourceRows);
      const usages = uniqueUsages([
        ...item.usages,
        ...(sourceItems[0]?.usages ?? []),
      ]);
      return {
        item,
        ...(sourceItems[0] ? { source: sourceItems[0] } : {}),
        derived: toItems(db, derivedRows),
        versions: toItems(db, versionRows),
        albums: albumRows(db, 'JOIN gallery_album_images ai ON ai.album_id = al.album_id WHERE ai.image_key = ?', [key]),
        usages,
      };
    },
  }),

  defineOperation({
    id: 'gallery.favorite',
    effect: 'write',
    description: 'Set the favorite flag for one or more gallery images. Send expectedRevisions to reject stale changes.',
    inputSchema: Type.Object({
      keys: Type.Array(imageKey, { minItems: 1, maxItems: 100 }),
      favorite: Type.Boolean(),
      expectedRevisions,
    }, strict),
    outputSchema: Type.Object({ items: Type.Array(galleryItem) }, strict),
    run({ keys, favorite, expectedRevisions: expected }, { db }) {
      ensureGalleryHooks(db);
      const unique = uniqueKeys(keys);
      for (const key of unique) {
        const row = ensureImageRow(db, key);
        assertRevision(row, expected?.[key]);
      }
      const now = nowIso();
      for (const key of unique) {
        db.prepare('UPDATE gallery_images SET favorite=?, revision=revision+1, updated_at=? WHERE image_key=?')
          .run(favorite ? 1 : 0, now, key);
      }
      return { items: readItemsByKeys(db, unique) };
    },
  }),

  defineOperation({
    id: 'gallery.trash',
    effect: 'write',
    description: 'Move selected gallery images to the recycle bin. Album memberships and derived images stay intact; existing work references remain readable.',
    inputSchema: Type.Object({
      keys: Type.Array(imageKey, { minItems: 1, maxItems: 100 }),
      expectedRevisions,
    }, strict),
    outputSchema: Type.Object({
      items: Type.Array(galleryItem),
      usages: Type.Array(usage),
    }, strict),
    run({ keys, expectedRevisions: expected }, { db }) {
      ensureGalleryHooks(db);
      const unique = uniqueKeys(keys);
      for (const key of unique) {
        const row = ensureImageRow(db, key);
        assertRevision(row, expected?.[key]);
      }
      const now = nowIso();
      for (const key of unique) {
        db.prepare(`UPDATE gallery_images SET deleted_at=?, revision=revision+1, updated_at=?
          WHERE image_key=? AND deleted_at IS NULL`).run(now, now, key);
      }
      const items = readItemsByKeys(db, unique);
      return { items, usages: uniqueUsages(items.flatMap(item => item.usages)) };
    },
  }),

  defineOperation({
    id: 'gallery.restore',
    effect: 'write',
    description: 'Restore selected gallery images from the recycle bin.',
    inputSchema: Type.Object({
      keys: Type.Array(imageKey, { minItems: 1, maxItems: 100 }),
      expectedRevisions,
    }, strict),
    outputSchema: Type.Object({ items: Type.Array(galleryItem) }, strict),
    run({ keys, expectedRevisions: expected }, { db }) {
      ensureGalleryHooks(db);
      const unique = uniqueKeys(keys);
      for (const key of unique) {
        const row = ensureImageRow(db, key);
        assertRevision(row, expected?.[key]);
      }
      const now = nowIso();
      for (const key of unique) {
        db.prepare(`UPDATE gallery_images SET deleted_at=NULL, revision=revision+1, updated_at=?
          WHERE image_key=? AND deleted_at IS NOT NULL`).run(now, key);
      }
      return { items: readItemsByKeys(db, unique) };
    },
  }),

  defineOperation({
    id: 'gallery.metadata.set',
    effect: 'write',
    description: 'Attach optional generation metadata (source parent, prompt, service, method, idea group and parameters) to an imported or generated image. Omitted fields stay unchanged; null clears a field.',
    inputSchema: Type.Object({
      key: imageKey,
      parentKey: Type.Optional(Type.Union([imageKey, Type.Null()])),
      prompt: optionalNullableText(20000),
      service: optionalNullableText(120),
      method: optionalNullableText(120),
      groupId: optionalNullableText(128),
      parameters: Type.Optional(Type.Union([parameters, Type.Null()])),
      sourceText: optionalNullableText(20000),
      createdAt: Type.Optional(Type.Union([Type.String({ maxLength: 64 }), Type.Null()])),
      expectedRevision: Type.Optional(revision),
    }, strict),
    outputSchema: Type.Object({ item: galleryItem }, strict),
    run(input, { db }) {
      ensureGalleryHooks(db);
      const current = ensureImageRow(db, input.key);
      assertRevision(current, input.expectedRevision);
      if (typeof input.parentKey === 'string') {
        if (input.parentKey === input.key) throw new OperationError(400, 'gallery_cycle', 'An image cannot derive from itself.');
        const parent = parseKey(input.parentKey);
        if (!sourceExists(db, parent)) {
          throw new OperationError(404, 'gallery_parent_not_found', 'The source image for this derivation does not exist.');
        }
        let cursor: string | null = input.parentKey;
        for (let depth = 0; cursor && depth < 200; depth += 1) {
          if (cursor === input.key) throw new OperationError(400, 'gallery_cycle', 'Image derivation cannot form a cycle.');
          const row = db.prepare('SELECT parent_key FROM gallery_images WHERE image_key=?').get(cursor) as
            { parent_key?: string | null } | undefined;
          cursor = row?.parent_key ?? null;
        }
      }
      const sets: string[] = [];
      const values: Param[] = [];
      const setText = (column: string, value: string | null | undefined) => {
        if (value === undefined) return;
        sets.push(`${column} = ?`);
        values.push(value);
      };
      setText('parent_key', input.parentKey);
      setText('prompt', input.prompt);
      setText('service', input.service);
      setText('method', input.method);
      setText('group_id', input.groupId);
      setText('source_text', input.sourceText);
      if (input.parameters !== undefined) {
        sets.push('parameters_json = ?');
        values.push(input.parameters === null ? null : JSON.stringify(input.parameters));
      }
      if (input.createdAt !== undefined) {
        if (input.createdAt !== null) validateIso(input.createdAt);
        sets.push('created_at = ?');
        values.push(input.createdAt === null ? null : new Date(input.createdAt).toISOString());
      }
      if (sets.length) {
        sets.push('updated_at = ?', 'revision = revision + 1');
        values.push(nowIso(), input.key);
        db.prepare(`UPDATE gallery_images SET ${sets.join(', ')} WHERE image_key = ?`).run(...values);
      }
      return { item: readItemsByKeys(db, [input.key])[0] };
    },
  }),

  defineOperation({
    id: 'gallery.album.list',
    effect: 'read',
    description: 'List self-created gallery albums with the number of active images in each.',
    inputSchema: Type.Object({}, strict),
    outputSchema: Type.Object({ items: Type.Array(album) }, strict),
    run(_input, { db }) {
      ensureGalleryHooks(db);
      return { items: albumRows(db) };
    },
  }),

  defineOperation({
    id: 'gallery.album.create',
    effect: 'write',
    description: 'Create a gallery album. Album names are unique ignoring letter case.',
    inputSchema: Type.Object({ name: Type.String({ minLength: 1, maxLength: 80 }) }, strict),
    outputSchema: Type.Object({ album }, strict),
    run({ name }, { db }) {
      ensureGalleryHooks(db);
      const checked = checkedAlbumName(name);
      const key = albumNameKey(checked);
      if (db.prepare('SELECT 1 FROM gallery_albums WHERE name_key=?').get(key)) {
        throw new OperationError(409, 'gallery_album_exists', 'An album with this name already exists.');
      }
      const albumId = randomUUID();
      const now = nowIso();
      db.prepare(`INSERT INTO gallery_albums(album_id, name, name_key, created_at, updated_at, revision)
        VALUES (?, ?, ?, ?, ?, 0)`).run(albumId, checked, key, now, now);
      return { album: getAlbum(db, albumId) };
    },
  }),

  defineOperation({
    id: 'gallery.album.rename',
    effect: 'write',
    description: 'Rename an existing gallery album. Send expectedRevision to reject a stale album.',
    inputSchema: Type.Object({
      albumId: Type.String({ minLength: 1, maxLength: 128 }),
      name: Type.String({ minLength: 1, maxLength: 80 }),
      expectedRevision: Type.Optional(revision),
    }, strict),
    outputSchema: Type.Object({ album }, strict),
    run({ albumId, name, expectedRevision }, { db }) {
      ensureGalleryHooks(db);
      const current = getAlbum(db, albumId);
      assertRevision(current, expectedRevision);
      const checked = checkedAlbumName(name);
      const key = albumNameKey(checked);
      if (db.prepare('SELECT 1 FROM gallery_albums WHERE name_key=? AND album_id<>?').get(key, albumId)) {
        throw new OperationError(409, 'gallery_album_exists', 'An album with this name already exists.');
      }
      db.prepare(`UPDATE gallery_albums SET name=?, name_key=?, updated_at=?, revision=revision+1
        WHERE album_id=?`).run(checked, key, nowIso(), albumId);
      return { album: getAlbum(db, albumId) };
    },
  }),

  defineOperation({
    id: 'gallery.album.delete',
    effect: 'write',
    description: 'Delete an album and remove its memberships. The images themselves are not deleted.',
    inputSchema: Type.Object({
      albumId: Type.String({ minLength: 1, maxLength: 128 }),
      expectedRevision: Type.Optional(revision),
    }, strict),
    outputSchema: Type.Object({ albumId: Type.String() }, strict),
    run({ albumId, expectedRevision }, { db }) {
      ensureGalleryHooks(db);
      const current = getAlbum(db, albumId);
      assertRevision(current, expectedRevision);
      db.prepare('DELETE FROM gallery_album_images WHERE album_id=?').run(albumId);
      db.prepare('DELETE FROM gallery_albums WHERE album_id=?').run(albumId);
      return { albumId };
    },
  }),

  defineOperation({
    id: 'gallery.album.add',
    effect: 'write',
    description: 'Add one or more gallery images to an album. Existing memberships are left unchanged.',
    inputSchema: Type.Object({
      albumId: Type.String({ minLength: 1, maxLength: 128 }),
      keys: Type.Array(imageKey, { minItems: 1, maxItems: 100 }),
    }, strict),
    outputSchema: Type.Object({ album }, strict),
    run({ albumId, keys }, { db }) {
      ensureGalleryHooks(db);
      getAlbum(db, albumId);
      const unique = uniqueKeys(keys);
      for (const key of unique) ensureImageRow(db, key);
      const now = nowIso();
      let changed = 0;
      for (const key of unique) {
        const result = db.prepare(`INSERT OR IGNORE INTO gallery_album_images(album_id, image_key, added_at)
          VALUES (?, ?, ?)`).run(albumId, key, now);
        changed += Number(result.changes);
      }
      if (changed) {
        db.prepare('UPDATE gallery_albums SET updated_at=?, revision=revision+1 WHERE album_id=?').run(now, albumId);
      }
      return { album: getAlbum(db, albumId) };
    },
  }),

  defineOperation({
    id: 'gallery.album.remove',
    effect: 'write',
    description: 'Remove one or more gallery images from an album without deleting the images.',
    inputSchema: Type.Object({
      albumId: Type.String({ minLength: 1, maxLength: 128 }),
      keys: Type.Array(imageKey, { minItems: 1, maxItems: 100 }),
    }, strict),
    outputSchema: Type.Object({ album }, strict),
    run({ albumId, keys }, { db }) {
      ensureGalleryHooks(db);
      getAlbum(db, albumId);
      const unique = uniqueKeys(keys);
      let changed = 0;
      for (const key of unique) {
        const result = db.prepare('DELETE FROM gallery_album_images WHERE album_id=? AND image_key=?').run(albumId, key);
        changed += Number(result.changes);
      }
      if (changed) {
        db.prepare('UPDATE gallery_albums SET updated_at=?, revision=revision+1 WHERE album_id=?').run(nowIso(), albumId);
      }
      return { album: getAlbum(db, albumId) };
    },
  }),
];
