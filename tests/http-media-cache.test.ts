import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database.ts';
import { IMMUTABLE_PRIVATE_CACHE } from '../src/http/media.ts';
import { matchesIfNoneMatch } from '../src/http/utils.ts';
import { createApp } from '../src/server.ts';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('matchesIfNoneMatch handles strong, weak, list, wildcard, and mismatch headers', () => {
  const etag = '"abc123"';
  assert.equal(matchesIfNoneMatch(undefined, etag), false);
  assert.equal(matchesIfNoneMatch('', etag), false);
  assert.equal(matchesIfNoneMatch('*', etag), true);
  assert.equal(matchesIfNoneMatch('"abc123"', etag), true);
  assert.equal(matchesIfNoneMatch('W/"abc123"', etag), true);
  assert.equal(matchesIfNoneMatch('"other", W/"abc123"', etag), true);
  assert.equal(matchesIfNoneMatch('"other", "different"', etag), false);
});

test('assets and media serve immutable private cache headers and 304 on matching ETag', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sth-http-cache-'));
  const db = openDatabase(directory);
  const server = createApp(db);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const origin = `http://127.0.0.1:${addr.port}`;
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    db.close();
    await rm(directory, { recursive: true, force: true });
  });

  // Verify non-immutable endpoints stay no-store
  const health = await fetch(origin + '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  const session = await fetch(origin + '/api/web/session');
  assert.equal(session.status, 200);
  assert.equal(session.headers.get('cache-control'), 'no-store');

  // Import an image asset
  const imported = await fetch(origin + '/api/web/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      operationId: 'asset.import',
      stepId: randomUUID(),
      input: { name: 'dot.png', contentType: 'image/png', data: PNG_1X1.toString('base64') },
    }),
  });
  assert.equal(imported.status, 200);
  const { result: asset } = await imported.json() as { result: { assetId: string; href: string; sha256: string } };

  const assetRes = await fetch(origin + asset.href);
  assert.equal(assetRes.status, 200);
  assert.equal(assetRes.headers.get('cache-control'), IMMUTABLE_PRIVATE_CACHE);
  assert.equal(assetRes.headers.get('etag'), `"${asset.sha256}"`);
  assert.deepEqual(Buffer.from(await assetRes.arrayBuffer()), PNG_1X1);

  const asset304 = await fetch(origin + asset.href, { headers: { 'if-none-match': `"${asset.sha256}"` } });
  assert.equal(asset304.status, 304);
  assert.equal(asset304.headers.get('cache-control'), IMMUTABLE_PRIVATE_CACHE);
  assert.equal((await asset304.arrayBuffer()).byteLength, 0);

  const assetWeak304 = await fetch(origin + asset.href, { headers: { 'if-none-match': `W/"${asset.sha256}"` } });
  assert.equal(assetWeak304.status, 304);

  const assetMiss = await fetch(origin + asset.href, { headers: { 'if-none-match': '"stale"' } });
  assert.equal(assetMiss.status, 200);

  const assetRange = await fetch(origin + asset.href, { headers: { range: 'bytes=0-7' } });
  assert.equal(assetRange.status, 206);
  assert.equal(assetRange.headers.get('content-range'), `bytes 0-7/${PNG_1X1.length}`);

  const assetBadRange = await fetch(origin + asset.href, { headers: { range: 'bytes=9999-' } });
  assert.equal(assetBadRange.status, 416);

  const assetHead = await fetch(origin + asset.href, { method: 'HEAD' });
  assert.equal(assetHead.status, 200);
  assert.equal(assetHead.headers.get('content-length'), String(PNG_1X1.length));

  // Insert a synthetic media_images record with minimal FK graph
  const now = new Date().toISOString();
  const projectId = randomUUID();
  const chapterId = randomUUID();
  const sceneId = randomUUID();
  const compositionId = randomUUID();
  const candidateId = randomUUID();
  const jobId = randomUUID();
  const itemId = randomUUID();
  const mediaId = randomUUID();
  const sha = createHash('sha256').update(PNG_1X1).digest('hex');

  db.prepare('INSERT INTO library_projects(project_id, title) VALUES (?, ?)').run(projectId, 'Cache Test');
  db.prepare('INSERT INTO story_chapters(chapter_id, project_id, title, title_key, position) VALUES (?, ?, ?, ?, 1)')
    .run(chapterId, projectId, 'Ch1', 'ch1');
  db.prepare('INSERT INTO story_scenes(scene_id) VALUES (?)').run(sceneId);
  db.prepare('INSERT INTO story_scene_revisions(scene_id, revision, title, title_key) VALUES (?, 1, ?, ?)')
    .run(sceneId, 'S1', 's1');
  db.prepare(`INSERT INTO media_compositions
    (composition_id, project_id, scene_id, scene_revision, scene_title, scene_href, selected_candidate_id, selection_revision, created_at)
    VALUES (?, ?, ?, 1, 'S1', ?, NULL, 0, ?)`).run(compositionId, projectId, sceneId, `/scenes/${sceneId}`, now);
  db.prepare('INSERT INTO media_composition_candidates(composition_id, candidate_id, position, title, prompt) VALUES (?, ?, 1, ?, ?)')
    .run(compositionId, candidateId, 'Cand', 'Prompt');
  db.prepare("INSERT INTO media_jobs(job_id, project_id, title, mode, max_images, created_at) VALUES (?, ?, 'Job', 'manual', NULL, ?)")
    .run(jobId, projectId, now);
  db.prepare(`INSERT INTO media_job_items
    (item_id, job_id, position, composition_id, candidate_id, status, attempt_number, next_action_at, lease_token, lease_until)
    VALUES (?, ?, 1, ?, ?, 'succeeded', 1, NULL, NULL, NULL)`).run(itemId, jobId, compositionId, candidateId);
  db.prepare(`INSERT INTO media_job_attempts
    (item_id, attempt_number, request_id, provider, provider_key, provider_job_id, parameters_json, status, message, started_at, updated_at)
    VALUES (?, 1, ?, 'comfy', 'key', 'pj', '{}', 'succeeded', NULL, ?, ?)`).run(itemId, randomUUID(), now, now);
  db.prepare(`INSERT INTO media_images
    (media_id, item_id, attempt_number, content_type, sha256, width, height, bytes, created_at)
    VALUES (?, ?, 1, 'image/png', ?, 1, 1, ?, ?)`).run(mediaId, itemId, sha, PNG_1X1, now);

  const mediaUrl = `${origin}/api/web/media/${mediaId}/content`;
  const mediaRes = await fetch(mediaUrl);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get('cache-control'), IMMUTABLE_PRIVATE_CACHE);
  assert.equal(mediaRes.headers.get('etag'), `"${sha}"`);
  assert.deepEqual(Buffer.from(await mediaRes.arrayBuffer()), PNG_1X1);

  const media304 = await fetch(mediaUrl, { headers: { 'if-none-match': `"${sha}"` } });
  assert.equal(media304.status, 304);
  assert.equal((await media304.arrayBuffer()).byteLength, 0);

  const mediaHead = await fetch(mediaUrl, { method: 'HEAD' });
  assert.equal(mediaHead.status, 200);
  assert.equal(mediaHead.headers.get('content-length'), String(PNG_1X1.length));
  assert.equal((await mediaHead.arrayBuffer()).byteLength, 0);
});
