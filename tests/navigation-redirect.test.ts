import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database.ts';
import { createApp, type ServerSettings } from '../src/server.ts';

async function start(directory: string, settings?: ServerSettings) {
  const db = openDatabase(directory);
  const server = createApp(db, settings);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    db,
    async stop() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
      db.close();
    },
  };
}

function webInvoke(origin: string, headers: Record<string, string> = {}) {
  return async <T = any>(operationId: string, input: object): Promise<T> => {
    const res = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ operationId, stepId: crypto.randomUUID(), input }),
    });
    const json = await res.json();
    assert.equal(res.status, 200, JSON.stringify(json));
    return json.result as T;
  };
}

test('server-side canonical redirects, immutable /vue/* cache, and navigation.resolve single-hop lookup', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sth-nav-redirect-'));
  const app = await start(dir);
  t.after(async () => {
    await app.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const invoke = webInvoke(app.origin);
  const project = await invoke<{ projectId: string }>('project.create', { title: '汐声集' });
  const ch1 = await invoke<{ chapterId: string }>('chapter.create', { projectId: project.projectId, title: '第一章' });
  const sc1 = await invoke<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId: ch1.chapterId, title: '第一幕' });
  const sc2 = await invoke<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId: ch1.chapterId, title: '第二幕' });
  const draft2 = await invoke<{ draftId: string }>('draft.create', {
    sceneId: sc2.sceneId,
    sceneRevision: sc2.revision,
    title: '二幕初稿',
    body: '潮水涨到石阶边。',
  });
  const char = await invoke<{ characterId: string }>('character.create', { projectId: project.projectId, name: '阿岚' });

  // 1. Pure path synchronous redirects (302)
  for (const [source, expected] of [
    ['/home', '/'],
    ['/recent', '/'],
    [`/vault/${project.projectId}`, `/projects/${project.projectId}?step=world`],
    [`/?projectId=${project.projectId}`, `/projects/${project.projectId}?step=world`],
    ['/generations', '/jobs'],
    ['/generation-batches', '/jobs'],
    [`/characters?projectId=${project.projectId}`, `/projects/${project.projectId}?step=cast`],
  ]) {
    const res = await fetch(`${app.origin}${source}`, { redirect: 'manual' });
    assert.equal(res.status, 302, `${source} should 302`);
    assert.equal(res.headers.get('location'), expected);
    await res.body?.cancel();
  }

  // 2. Single-hop resource redirects with sceneId included
  const draftRes = await fetch(`${app.origin}/drafts/${draft2.draftId}`, { redirect: 'manual' });
  assert.equal(draftRes.status, 302);
  assert.equal(
    draftRes.headers.get('location'),
    `/projects/${project.projectId}?step=story&focusKind=draft&focusId=${draft2.draftId}&sceneId=${sc2.sceneId}`,
  );
  await draftRes.body?.cancel();

  const charRes = await fetch(`${app.origin}/characters/${char.characterId}`, { redirect: 'manual' });
  assert.equal(charRes.status, 302);
  assert.equal(
    charRes.headers.get('location'),
    `/projects/${project.projectId}?step=cast&focusKind=character&focusId=${char.characterId}`,
  );
  await charRes.body?.cancel();

  // 3. Revision-pinned legacy URLs must NOT 302 (render read-only archive SPA)
  const pinnedRes = await fetch(`${app.origin}/drafts/${draft2.draftId}?revision=1`, { redirect: 'manual' });
  assert.equal(pinnedRes.status, 200);
  assert.equal(pinnedRes.headers.get('cache-control'), 'no-store');
  await pinnedRes.body?.cancel();

  // 4. navigation.resolve backend operation
  const resolved = await invoke<{
    resolved: boolean;
    targetUrl?: string;
    projectId?: string;
    step?: string;
    focusKind?: string;
    focusId?: string;
    sceneId?: string;
  }>('navigation.resolve', { path: `/drafts/${draft2.draftId}#anchor` });
  assert.deepEqual(resolved, {
    resolved: true,
    targetUrl: `/projects/${project.projectId}?step=story&focusKind=draft&focusId=${draft2.draftId}&sceneId=${sc2.sceneId}#anchor`,
    projectId: project.projectId,
    step: 'story',
    focusKind: 'draft',
    focusId: draft2.draftId,
    sceneId: sc2.sceneId,
  });

  const unresolved = await invoke<{ resolved: boolean }>('navigation.resolve', { path: `/drafts/${draft2.draftId}?revision=1` });
  assert.deepEqual(unresolved, { resolved: false });

  // 5. Hashed /vue/* assets carry immutable Cache-Control while / and /api/health stay no-store
  const vueFiles = await readdir(join(process.cwd(), 'frontend/dist/vue'));
  const jsAsset = vueFiles.find(name => name.endsWith('.js'));
  assert(jsAsset, 'built /vue/*.js asset must exist');
  const assetRes = await fetch(`${app.origin}/vue/${jsAsset}`);
  assert.equal(assetRes.status, 200);
  assert.equal(assetRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  await assetRes.body?.cancel();

  const healthRes = await fetch(`${app.origin}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('cache-control'), 'no-store');
  await healthRes.body?.cancel();
});

test('remote auth guard never redirects or leaks resource projectIds before login', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sth-nav-auth-'));
  const password = 'redirect-guard-password';
  const app = await start(dir, { publicOrigin: 'https://sth.example.test', webPassword: password });
  t.after(async () => {
    await app.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const basic = 'Basic ' + Buffer.from(`sth:${password}`).toString('base64');
  const invoke = webInvoke(app.origin, { authorization: basic });
  const project = await invoke<{ projectId: string }>('project.create', { title: '隐私作品' });
  const ch = await invoke<{ chapterId: string }>('chapter.create', { projectId: project.projectId, title: '第一章' });
  const sc = await invoke<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId: ch.chapterId, title: '秘密场景' });
  const draft = await invoke<{ draftId: string }>('draft.create', {
    sceneId: sc.sceneId,
    sceneRevision: sc.revision,
    title: '未公开稿',
    body: '仅登录后可见。',
  });

  // Unauthenticated browser GET must NOT 302 or leak projectId in Location
  const anonRes = await fetch(`${app.origin}/drafts/${draft.draftId}`, { redirect: 'manual' });
  assert.equal(anonRes.status, 200);
  assert.equal(anonRes.headers.get('location'), null);
  await anonRes.body?.cancel();

  // Login to receive cookie session
  const loginRes = await fetch(`${app.origin}/api/web/session/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  assert.equal(loginRes.status, 200);
  const rawCookie = loginRes.headers.get('set-cookie');
  assert(rawCookie, 'login must issue session cookie');
  const cookie = rawCookie.split(';')[0]!;
  await loginRes.body?.cancel();

  // Authenticated GET now performs the single-hop 302 canonical redirect
  const authedRes = await fetch(`${app.origin}/drafts/${draft.draftId}`, {
    redirect: 'manual',
    headers: { cookie },
  });
  assert.equal(authedRes.status, 302);
  assert.equal(
    authedRes.headers.get('location'),
    `/projects/${project.projectId}?step=story&focusKind=draft&focusId=${draft.draftId}&sceneId=${sc.sceneId}`,
  );
  await authedRes.body?.cancel();
});
