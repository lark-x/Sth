import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

type Item = {
  key: string;
  kind: 'asset' | 'media';
  origin: 'imported' | 'generated';
  name?: string;
  contentHref: string;
  createdAt: string | null;
  favorite: boolean;
  deletedAt: string | null;
  revision: number;
  albumIds: string[];
  usages: { projectId: string; title: string; kind: string }[];
  parentKey?: string;
  prompt?: string;
  service?: string;
  method?: string;
  groupId?: string;
  parameters?: Record<string, string | number | boolean>;
  sourceText?: string;
};

type Album = {
  albumId: string;
  name: string;
  itemCount: number;
  coverHref?: string;
  revision: number;
};

function png(tag: string) {
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    Buffer.from(tag, 'utf8'),
  ]);
}

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(operationsDDL + workspaceDDL);
  db.exec('PRAGMA foreign_keys=OFF');
  const operations = new Operations(db, workspaceOperations);
  let sequence = 0;
  function call<T>(operationId: string, input: object) {
    return operations.invoke('web:owner', {
      operationId,
      input,
      stepId: `gallery-test-${++sequence}`,
    }).result as T;
  }
  function importImage(tag: string, name = `${tag}.png`) {
    return call<{ assetId: string }>('asset.import', {
      contentType: 'image/png',
      data: png(tag).toString('base64'),
      name,
    });
  }
  function insertMedia(projectId: string, projectTitle: string, createdAt: string) {
    db.prepare('INSERT INTO library_projects(project_id, title) VALUES (?, ?)').run(projectId, projectTitle);
    db.prepare(`INSERT INTO media_compositions
      (composition_id, project_id, scene_id, scene_revision, scene_title, scene_href, selected_candidate_id, selection_revision, created_at)
      VALUES (?, ?, ?, 1, ?, ?, NULL, 0, ?)`)
      .run(`composition-${projectId}`, projectId, `scene-${projectId}`, '雨后的渡口', `/scenes/scene-${projectId}`, createdAt);
    db.prepare(`INSERT INTO media_composition_candidates
      (composition_id, candidate_id, position, title, prompt) VALUES (?, ?, 1, ?, ?)`)
      .run(`composition-${projectId}`, `candidate-${projectId}`, '雨后的渡口', '保留暖黄灯光');
    db.prepare(`INSERT INTO media_jobs(job_id, project_id, title, mode, max_images, created_at)
      VALUES (?, ?, ?, 'manual', NULL, ?)`).run(`job-${projectId}`, projectId, '插画任务', createdAt);
    db.prepare(`INSERT INTO media_job_items
      (item_id, job_id, position, composition_id, candidate_id, status, attempt_number, next_action_at, lease_token, lease_until)
      VALUES (?, ?, 1, ?, ?, 'succeeded', 1, NULL, NULL, NULL)`)
      .run(`item-${projectId}`, `job-${projectId}`, `composition-${projectId}`, `candidate-${projectId}`);
    db.prepare(`INSERT INTO media_job_attempts
      (item_id, attempt_number, request_id, provider, provider_key, provider_job_id, parameters_json, status, message, started_at, updated_at)
      VALUES (?, 1, ?, 'comfy', 'key', 'provider-job', ?, 'succeeded', NULL, ?, ?)`)
      .run(`item-${projectId}`, `request-${projectId}`, JSON.stringify({ seed: 7 }), createdAt, createdAt);
    const bytes = png(`media-${projectId}`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const mediaId = `media-${projectId}`;
    db.prepare(`INSERT INTO media_images
      (media_id, item_id, attempt_number, content_type, sha256, width, height, bytes, created_at)
      VALUES (?, ?, 1, 'image/png', ?, 800, 1200, ?, ?)`)
      .run(mediaId, `item-${projectId}`, hash, bytes, createdAt);
    return `media:${mediaId}`;
  }
  function attachAssetToCharacter(projectId: string, projectTitle: string, assetId: string) {
    db.prepare('INSERT INTO library_projects(project_id, title) VALUES (?, ?)').run(projectId, projectTitle);
    db.prepare('INSERT INTO library_characters(character_id, project_id) VALUES (?, ?)').run('character-1', projectId);
    db.prepare(`INSERT INTO library_character_revisions(character_id, revision, name, name_key, persona)
      VALUES ('character-1', 1, '守塔人', '守塔人', '')`).run();
    db.prepare(`INSERT INTO library_character_entries(character_id, character_revision, position, entry_id, label)
      VALUES ('character-1', 1, 0, 'entry-1', '参考图')`).run();
    db.prepare(`INSERT INTO library_character_entry_blocks
      (character_id, character_revision, entry_position, position, block_json)
      VALUES ('character-1', 1, 0, 0, ?)`).run(JSON.stringify({ type: 'image', assetId }));
  }
  return { db, call, importImage, insertMedia, attachAssetToCharacter };
}

test('gallery merges imported assets and generated media, keeps optional provenance and work usage', () => {
  const { call, importImage, insertMedia, attachAssetToCharacter } = setup();
  const imported = importImage('imported', '雨巷.png');
  const generatedAsset = importImage('generated-asset', '改图.png');
  const mediaKey = insertMedia('project-1', '雾港来信', '2026-12-22T11:00:00.000Z');
  const importedKey = `asset:${imported.assetId}`;
  const generatedKey = `asset:${generatedAsset.assetId}`;
  attachAssetToCharacter('project-character', '灯塔手记', imported.assetId);

  call('gallery.metadata.set', {
    key: importedKey,
    createdAt: '2026-12-22T09:00:00.000Z',
  });
  call('gallery.metadata.set', {
    key: mediaKey,
    prompt: '雨后的渡口，保留暖黄灯光',
    groupId: 'idea-rain',
  });
  const described = call<{ item: Item }>('gallery.metadata.set', {
    key: generatedKey,
    parentKey: mediaKey,
    prompt: '雨后的渡口，保留暖黄灯光',
    service: 'GPT Image',
    method: '原图修改',
    groupId: 'idea-rain',
    parameters: { seed: 7, strength: 0.55 },
    sourceText: '雨停了，最后一班船已经开走。',
    createdAt: '2026-12-22T12:00:00.000Z',
  });
  assert.equal(described.item.origin, 'generated');
  assert.equal(described.item.parentKey, mediaKey);
  assert.equal(described.item.prompt, '雨后的渡口，保留暖黄灯光');
  assert.equal(described.item.service, 'GPT Image');
  assert.equal(described.item.method, '原图修改');
  assert.equal(described.item.groupId, 'idea-rain');

  const list = call<{ items: Item[]; total: number }>('gallery.list', {});
  assert.equal(list.total, 3);
  assert.deepEqual(list.items.map(item => item.key), [generatedKey, mediaKey, importedKey]);
  assert.equal(list.items[0].kind, 'asset');
  assert.equal(list.items[1].kind, 'media');
  assert.equal(list.items[1].origin, 'generated');
  assert.equal(list.items[1].usages[0]?.title, '雾港来信');
  assert.equal(list.items[2].origin, 'imported');
  assert.equal(list.items[2].usages[0]?.title, '灯塔手记');
  assert.equal(list.items[2].usages[0]?.kind, 'reference');
  assert.equal(list.items[0].contentHref, `/api/web/assets/${generatedAsset.assetId}/content`);
  assert.equal(list.items[1].contentHref, `/api/web/media/media-project-1/content`);
  assert.equal(call<{ total: number }>('gallery.list', { query: '渡口' }).total, 2);
  assert.equal(call<{ total: number }>('gallery.list', { query: '%' }).total, 0);

  const read = call<{
    item: Item;
    source?: Item;
    derived: Item[];
    versions: Item[];
    usages: { title: string }[];
  }>('gallery.read', { key: generatedKey });
  assert.equal(read.source?.key, mediaKey);
  assert.equal(read.usages[0]?.title, '雾港来信');
  assert.deepEqual(read.versions.map(item => item.key), [mediaKey, generatedKey]);

  const mediaRead = call<{ derived: Item[]; versions: Item[] }>('gallery.read', { key: mediaKey });
  assert.deepEqual(mediaRead.derived.map(item => item.key), [generatedKey]);
  assert.deepEqual(mediaRead.versions.map(item => item.key), [mediaKey, generatedKey]);

  assert.throws(() => call('gallery.metadata.set', { key: generatedKey, parentKey: generatedKey }),
    (error: unknown) => (error as { code?: string }).code === 'gallery_cycle');
});

test('gallery albums, favorites, recycle bin and revisions support the full management workflow', () => {
  const { call, importImage } = setup();
  const first = importImage('first', '第一张.png');
  const second = importImage('second', '第二张.png');
  const firstKey = `asset:${first.assetId}`;
  const secondKey = `asset:${second.assetId}`;

  const created = call<{ album: Album }>('gallery.album.create', { name: '渡口与船' });
  assert.equal(created.album.name, '渡口与船');
  assert.equal(created.album.itemCount, 0);
  assert.equal(created.album.coverHref, undefined);
  assert.throws(() => call('gallery.album.create', { name: '渡口与船' }),
    (error: unknown) => (error as { code?: string }).code === 'gallery_album_exists');

  const renamed = call<{ album: Album }>('gallery.album.rename', {
    albumId: created.album.albumId,
    name: '雨后的渡口',
    expectedRevision: created.album.revision,
  });
  assert.equal(renamed.album.name, '雨后的渡口');

  call('gallery.album.add', { albumId: created.album.albumId, keys: [firstKey, secondKey] });
  const albumList = call<{ items: Album[] }>('gallery.album.list', {});
  assert.equal(albumList.items[0]?.itemCount, 2);
  assert.ok(albumList.items[0]?.coverHref?.startsWith('/api/web/assets/'));
  const albumItems = call<{ items: Item[] }>('gallery.list', { scope: 'album', albumId: created.album.albumId });
  assert.deepEqual(albumItems.items.map(item => item.key).sort(), [firstKey, secondKey].sort());

  const beforeFavorite = call<{ items: Item[] }>('gallery.list', {}).items.find(item => item.key === firstKey)!;
  call('gallery.favorite', { keys: [firstKey], favorite: true, expectedRevisions: { [firstKey]: beforeFavorite.revision } });
  assert.equal(call<{ items: Item[] }>('gallery.list', { scope: 'favorites' }).items[0]?.key, firstKey);
  assert.throws(() => call('gallery.favorite', {
    keys: [firstKey], favorite: false, expectedRevisions: { [firstKey]: beforeFavorite.revision },
  }), (error: unknown) => (error as { code?: string }).code === 'gallery_conflict');

  const trashed = call<{ items: Item[]; usages: unknown[] }>('gallery.trash', { keys: [firstKey, secondKey] });
  assert.equal(trashed.items.length, 2);
  assert.equal(call<{ total: number }>('gallery.list', { scope: 'all' }).total, 0);
  assert.equal(call<{ items: Item[] }>('gallery.list', { scope: 'trash' }).items.length, 2);
  assert.deepEqual(call<{ items: Item[] }>('gallery.list', { scope: 'album', albumId: created.album.albumId }).items, []);
  assert.equal(call<{ items: Album[] }>('gallery.album.list', {}).items[0]?.coverHref, undefined);

  const restored = call<{ items: Item[] }>('gallery.restore', { keys: [firstKey] });
  assert.equal(restored.items[0]?.deletedAt, null);
  assert.equal(call<{ items: Album[] }>('gallery.album.list', {}).items[0]?.coverHref, `/api/web/assets/${first.assetId}/content`);
  assert.equal(call<{ items: Item[] }>('gallery.list', { scope: 'all' }).items[0]?.key, firstKey);
  assert.equal(call<{ items: Item[] }>('gallery.list', { scope: 'trash' }).items[0]?.key, secondKey);
  call('gallery.restore', { keys: [secondKey] });

  call('gallery.album.remove', { albumId: created.album.albumId, keys: [firstKey] });
  const afterRemove = call<{ items: Item[] }>('gallery.list', { scope: 'album', albumId: created.album.albumId });
  assert.deepEqual(afterRemove.items.map(item => item.key), [secondKey]);

  call('gallery.album.delete', { albumId: created.album.albumId, expectedRevision: renamed.album.revision + 2 });
  assert.equal(call<{ items: Album[] }>('gallery.album.list', {}).items.length, 0);
  assert.equal(call<{ total: number }>('gallery.list', { scope: 'all' }).total, 2);
});
