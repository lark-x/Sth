// 移动端路线 A 阶段 2–4 回归：Today 概览与上半区速记、作品 Hub、阅读优先正文+撤销重做+单列对比、World/Cast 降级、图库手势、SW 头与离线队列。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { mediaFiles, operation, webInvoke } from './writing-fixture.mjs';

const mobile = { width: 390, height: 844 };

test('移动端 Today 直出待办与继续写作，支持一键已阅、复制指令与上半区速记', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '汐港志' });
  await invoke('diary.create', { title: '潮声碎记', body: '退潮后礁石上有铜铃。' });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  await page.goto('/');
  await page.locator('[data-today-continue-card]').waitFor();
  assert.equal(await page.getByText('今天想写点什么？').count(), 0);
  await page.locator('[data-today-section="review"]').waitFor({ state: 'hidden' });
  await page.locator('[data-today-section="records"]').getByText('潮声碎记').waitFor();
  await assertFitsViewport(page);

  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  const box = await composer.boundingBox();
  assert.ok(box && box.y <= 2 && box.y + box.height <= mobile.height * 0.65);
  await composer.getByLabel('随手记一笔').fill('灯塔顶层的蓝玻璃。');
  await operation(page, 'diary.create', () => composer.getByRole('button', { name: '记下', exact: true }).tap());
  await composer.waitFor({ state: 'detached' });
  await page.getByText(/已记下：/).waitFor();

  // 从「继续写作」进入作品 Hub
  await page.locator('[data-today-continue-card]').tap();
  await page.waitForURL(`**/projects/${project.projectId}?step=hub`);
  await page.locator('[data-project-hub]').waitFor();
  await assertFitsViewport(page);
});

test('移动端作品 Hub → 正文阅读优先/编辑撤销重做/单列对比、World/Cast 只读与追加笔记', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '北湾旧事' });
  await invoke('project.profile.revise', {
    projectId: project.projectId,
    expectedRevision: 0,
    summary: '雾里的渡口与信件。',
    styleBible: { aesthetic: '冷调胶片' },
  });
  const char = await invoke('character.create', { projectId: project.projectId, name: '周宁', persona: '摆渡人。' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '渡口黄昏' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '初稿', body: '旧船靠岸，灯笼摇晃。' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '候选', body: '新船靠岸，风铃轻响。' });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  await page.goto('/books');
  await page.getByRole('button', { name: '打开作品：北湾旧事' }).tap();
  await page.waitForURL(`**/projects/${project.projectId}?step=hub`);
  await page.locator('[data-project-hub]').waitFor();

  // 1. World 只读视图
  await page.locator('[data-hub-step="world"]').tap();
  await page.locator('[data-world-mobile-readonly]').waitFor();
  assert.ok((await page.locator('[data-world-mobile-readonly]').textContent()).includes('冷调胶片'));
  await page.getByRole('button', { name: '返回', exact: true }).tap();
  await page.locator('[data-project-hub]').waitFor();

  // 2. Cast 只读卡片 + 追加随手笔记
  await page.locator('[data-hub-step="cast"]').tap();
  await page.getByRole('button', { name: /周宁/ }).tap();
  const castView = page.locator('[data-cast-mobile-readonly]');
  await castView.waitFor();
  await castView.getByPlaceholder('记下灵感、台词或细节…').fill('左袖沾有桐油味。');
  await operation(page, 'character.revise', () => castView.getByRole('button', { name: '保存笔记', exact: true }).tap());
  await castView.getByText('左袖沾有桐油味。').waitFor();
  const refreshedChar = await invoke('character.read', { characterId: char.characterId });
  assert.ok(JSON.stringify(refreshedChar.entries).includes('左袖沾有桐油味。'));

  // 3. Story 阅读优先 + 进编辑 + 撤销/重做/完成 + 单列合并差异
  await page.goto(`/projects/${project.projectId}?step=story&sceneId=${scene.sceneId}`);
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  await prose.waitFor();
  assert.equal(await prose.getAttribute('aria-readonly'), 'true');
  await page.getByRole('button', { name: '进入编辑', exact: true }).tap();
  assert.equal(await prose.getAttribute('aria-readonly'), null);
  await page.getByRole('button', { name: '撤销', exact: true }).waitFor();
  await page.getByRole('button', { name: '重做', exact: true }).waitFor();
  await page.getByRole('button', { name: '完成编辑', exact: true }).tap();
  assert.equal(await prose.getAttribute('aria-readonly'), 'true');

  await page.getByRole('button', { name: '版本与操作', exact: true }).tap();
  await page.getByRole('button', { name: '并排对比', exact: true }).tap();
  const unified = page.locator('[data-unified-diff]');
  await unified.waitFor();
  assert.ok((await unified.textContent()).includes('船靠岸'));
  await assertFitsViewport(page);
});

test('图库详情支持 data-pinch-zoom、索引徽标与左右滑切图不污染返回栈', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const files = await mediaFiles(t);
  const pngBase64 = (await readFile(files.png)).toString('base64');
  // Second distinct 1x1 PNG so content-addressed deduplication keeps two gallery items.
  const png2Base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const first = await invoke('asset.import', { name: '图一.png', contentType: 'image/png', data: pngBase64 });
  const second = await invoke('asset.import', { name: '图二.png', contentType: 'image/png', data: png2Base64 });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  await page.goto('/gallery');
  const gallery = page.locator('[data-gallery-page]');
  await gallery.locator('[data-gallery-card]').first().waitFor();
  await gallery.locator('[data-gallery-card]').first().locator('button').tap();
  await gallery.locator('[data-pinch-zoom]').waitFor();
  const indexText = await gallery.locator('[data-gallery-index]').innerText();
  assert.match(indexText, /^1 \/ 2$/);

  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('[data-gallery-index]')?.textContent?.trim() === '2 / 2');
  assert.ok(first.assetId && second.assetId);
  await page.getByRole('button', { name: '返回上一级', exact: true }).tap();
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('image'));
});

test('静态外壳头满足 Service Worker 缓存策略与严格 CSP，离线速记联网后按回执只写入一次', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);

  const swRes = await fetch(`${origin}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.match(swRes.headers.get('content-type') || '', /text\/javascript/);
  assert.equal(swRes.headers.get('cache-control'), 'no-cache');
  assert.equal(swRes.headers.get('service-worker-allowed'), '/');
  assert.match(swRes.headers.get('content-security-policy') || '', /style-src 'self'/);

  const htmlRes = await fetch(`${origin}/`);
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('cache-control'), 'no-store');

  const { context, page } = await openContext(t, origin, mobile, { timeoutMs: 10_000, ignoreResourceErrors: true });
  const calls = [];
  page.on('request', req => {
    if (/\/api\/web\/(receipt|invoke)$/.test(req.url())) {
      const payload = req.postDataJSON();
      if (payload?.operationId === 'diary.create') calls.push(req.url().split('/').at(-1));
    }
  });

  await page.goto('/');
  await page.locator('[data-today-composer-trigger]').waitFor();

  await context.setOffline(true);
  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.getByLabel('随手记一笔').fill('断网时写下的灯火。');
  await composer.getByRole('button', { name: '记下', exact: true }).tap();
  await page.locator('[data-offline-notes-banner]').waitFor();
  assert.match(await page.locator('[data-offline-notes-banner]').innerText(), /1 条离线速记/);

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('[data-offline-notes-banner]').waitFor({ state: 'detached' });

  assert.equal(calls[0], 'receipt', 'must check receipt before replaying offline quick-note');
  const notes = (await invoke('diary.list', {})).items;
  assert.equal(notes.filter(n => n.body === '断网时写下的灯火。').length, 1);
});
