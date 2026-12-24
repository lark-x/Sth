import { randomUUID } from 'node:crypto';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import {
  album,
  expectedRevisions,
  galleryDDL,
  galleryItem,
  imageKey,
  optionalNullableText,
  parameters,
  revision,
  strict,
  usage,
  type Param,
} from './contracts.ts';
import {
  albumNameKey,
  albumRows,
  assertRevision,
  checkedAlbumName,
  ensureGalleryHooks,
  ensureImageRow,
  escapeLike,
  getAlbum,
  nowIso,
  parseKey,
  queryRows,
  readItemsByKeys,
  sourceExists,
  sourceSql,
  toItems,
  uniqueKeys,
  uniqueUsages,
  validateIso,
} from './storage.ts';

export { galleryDDL, ensureGalleryHooks };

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
