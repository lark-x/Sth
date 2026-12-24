import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import {
  keyPattern,
  type Album,
  type AlbumRow,
  type GalleryItem,
  type KeyKind,
  type Param,
  type ParsedKey,
  type SourceRow,
  type Usage,
} from './contracts.ts';

const hookState = new WeakMap<DatabaseSync, string>();

export function nowIso() {
  return new Date().toISOString();
}

export function tableExists(db: DatabaseSync, name: string) {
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

export function parseKey(value: string): ParsedKey {
  const match = keyPattern.exec(value);
  if (!match) throw new OperationError(400, 'gallery_invalid_key', 'Use an image key of asset:UUID or media:UUID.');
  return { kind: match[1] as KeyKind, id: match[2], key: value };
}

export function sourceExists(db: DatabaseSync, parsed: ParsedKey) {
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

export function ensureImageRow(db: DatabaseSync, key: string, createdAt?: string | null) {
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

export function assertRevision(row: { revision?: number } | undefined, expected: number | undefined) {
  if (expected !== undefined && Number(row?.revision ?? 0) !== expected) {
    throw new OperationError(409, 'gallery_conflict', 'This gallery item changed. Reload before trying again.');
  }
}

export function sourceSql(db: DatabaseSync) {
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

export function queryRows(db: DatabaseSync, where: string, params: Param[], order: string, limit?: number, offset?: number) {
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

export function uniqueKeys(keys: string[]) {
  return [...new Set(keys)];
}

export function uniqueUsages(usages: Usage[]) {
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

export function toItems(db: DatabaseSync, rows: SourceRow[]) {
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

export function readItemsByKeys(db: DatabaseSync, keys: string[]) {
  if (!keys.length) return [];
  const placeholders = keys.map(() => '?').join(',');
  const rows = queryRows(db, `s.image_key IN (${placeholders})`, keys, '');
  const items = toItems(db, rows);
  const byKey = new Map(items.map(item => [item.key, item]));
  return keys.map(key => byKey.get(key)).filter((item): item is GalleryItem => Boolean(item));
}

function coverHrefForKey(db: DatabaseSync, key: string | null): string | undefined {
  if (!key) return undefined;
  try {
    const parsed = parseKey(key);
    if (!sourceExists(db, parsed)) return undefined;
    if (parsed.kind === 'asset') {
      const assetId = parsed.id.includes('~') ? parsed.id.slice(0, parsed.id.indexOf('~')) : parsed.id;
      return `/api/web/assets/${encodeURIComponent(assetId)}/content`;
    }
    return `/api/web/media/${encodeURIComponent(parsed.id)}/content`;
  } catch {
    return undefined;
  }
}

export function albumRows(db: DatabaseSync, clause = '', params: Param[] = []): Album[] {
  const rows = db.prepare(`SELECT al.album_id AS albumId, al.name AS name,
      al.created_at AS createdAt, al.updated_at AS updatedAt, al.revision AS revision,
      (SELECT COUNT(*) FROM gallery_album_images ai
        LEFT JOIN gallery_images g ON g.image_key = ai.image_key
        WHERE ai.album_id = al.album_id AND g.deleted_at IS NULL) AS itemCount,
      (SELECT ai.image_key FROM gallery_album_images ai
        LEFT JOIN gallery_images g ON g.image_key = ai.image_key
        WHERE ai.album_id = al.album_id AND g.deleted_at IS NULL
        ORDER BY ai.added_at DESC, ai.image_key DESC LIMIT 1) AS coverKey
    FROM gallery_albums al ${clause}
    ORDER BY lower(al.name), al.created_at`).all(...params) as unknown as AlbumRow[];
  return rows.map(row => {
    const coverHref = coverHrefForKey(db, row.coverKey);
    return {
      albumId: row.albumId,
      name: row.name,
      itemCount: Number(row.itemCount),
      ...(coverHref ? { coverHref } : {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      revision: Number(row.revision),
    };
  });
}

export function getAlbum(db: DatabaseSync, albumId: string) {
  const found = albumRows(db, 'WHERE al.album_id = ?', [albumId])[0];
  if (!found) throw new OperationError(404, 'gallery_album_not_found', 'The requested album does not exist.');
  return found;
}

export function albumNameKey(name: string) {
  return name.trim().toLowerCase();
}

export function checkedAlbumName(value: string) {
  const name = value.trim();
  if (!name || name.length > 80 || /[\p{Cc}\p{Surrogate}]/u.test(name)) {
    throw new OperationError(400, 'gallery_invalid_album_name', 'Album names must be 1–80 printable characters.');
  }
  return name;
}

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function validateIso(value: string) {
  if (Number.isNaN(Date.parse(value))) {
    throw new OperationError(400, 'gallery_invalid_date', 'Provide an ISO date for createdAt.');
  }
}
