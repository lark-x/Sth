// 移动端导航地基回归：验证根页单层底栏、二级页隐底栏、左对齐根标题、搜索最近访问、设置→任务以及多级图库往返。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { mediaFiles, webInvoke } from './writing-fixture.mjs';

const mobile = { width: 390, height: 844 };
const button = (root, name) => root.getByRole('button', { name, exact: true });

test('四个根页展示底栏与统一顶栏设置入口，进入任意二级/详情页立即隐藏底栏', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const note = await invoke('diary.create', { title: '测试记录', body: '用于验证移动端层级底栏显隐。' });
  const project = await invoke('project.create', { title: '雾港手记' });
  const files = await mediaFiles(t);
  const pngBase64 = (await readFile(files.png)).toString('base64');
  const asset = await invoke('asset.import', { name: '海雾灯塔.png', contentType: 'image/png', data: pngBase64 });
  const imageKey = `asset:${asset.assetId}`;
  const album = await invoke('gallery.album.create', { name: '老家' });
  await invoke('gallery.album.add', { albumId: album.album.albumId, keys: [imageKey] });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  const tabBar = page.locator('[data-mobile-tabbar]');

  for (const [path, title] of [['/', '今天'], ['/diaries', '记录'], ['/books', '作品'], ['/gallery', '图库']]) {
    await page.goto(path);
    await tabBar.waitFor();
    assert.equal(await page.locator('[aria-label="打开导航"]').count(), 0);
    assert.equal(await page.locator('.mobile-root-title').innerText(), title);
    await button(page, '设置').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs ?? null), null);
    await assertFitsViewport(page);
  }

  for (const nestedPath of [
    `/diaries/${note.noteId}`,
    '/diaries/new',
    `/projects/${project.projectId}?step=story`,
    `/gallery?album=${album.album.albumId}`,
    `/gallery?image=${encodeURIComponent(imageKey)}`,
    '/gallery?compose=',
    '/settings',
    '/jobs',
  ]) {
    await page.goto(nestedPath);
    await page.waitForFunction(() => document.querySelectorAll('[data-mobile-tabbar]').length === 0);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs), 'hidden', nestedPath);
    await assertFitsViewport(page);
  }
});

test('上半区速记弹层贴顶展示，Action Sheet 贴合视口底边不悬空', async t => {
  const origin = await startService(t);
  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });

  await page.goto('/');
  await page.locator('[data-mobile-tabbar]').waitFor();
  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-today-composer]');
    return el && el.getAnimations().every(a => a.playState !== 'running');
  });
  const composerBox = await composer.boundingBox();
  assert.ok(composerBox && composerBox.y <= 2 && composerBox.y + composerBox.height <= mobile.height * 0.65, `expected upper composer anchored to top, got ${JSON.stringify(composerBox)}`);
  await button(composer, '取消').tap();
  await composer.waitFor({ state: 'detached' });

  await page.goto('/diaries');
  await button(page, '记录列表更多操作').tap();
  const sheet = page.locator('[data-action-sheet]');
  await sheet.waitFor();
  await page.waitForTimeout(360);
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-action-sheet]');
    return el && el.getAnimations().every(a => a.playState !== 'running');
  });
  const box = await sheet.boundingBox();
  assert.ok(box && box.y + box.height <= mobile.height + 1 && mobile.height - (box.y + box.height) <= 24, `expected action sheet anchored near bottom (${mobile.height}), got ${JSON.stringify(box)}`);
});

test('搜索空态整合最近访问（置顶/改名/别名搜索/移除），设置顶部入口直达任务并返回', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const note = await invoke('diary.create', { title: '雪停渡口', body: '河岸边有雾气。' });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  await page.goto(`/diaries/${note.noteId}`);
  await page.locator('#record-body').waitFor();
  await button(page, '返回').tap();
  await page.waitForURL('**/diaries');

  await button(page.locator('[data-mobile-tabbar]'), '今天').tap();
  await button(page, '全站搜索').tap();
  const search = page.locator('[data-global-search-embedded]');
  const row = search.locator(`[data-visit="diary:${note.noteId}"]`);
  await row.waitFor();

  await button(search, '管理 雪停渡口').tap();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '置顶', exact: true }).tap();
  await page.locator('[data-action-sheet]').waitFor({ state: 'detached' });
  await search.getByText('置顶', { exact: true }).waitFor();

  await button(search, '管理 雪停渡口').tap();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '修改侧栏名称' }).tap();
  await search.getByLabel('侧栏名称').fill('渡口手记');
  await search.getByLabel('侧栏名称').press('Enter');

  const input = search.getByRole('searchbox', { name: '全站搜索关键词' });
  await input.fill('渡口手记');
  await search.locator(`[data-visit="diary:${note.noteId}"]`).filter({ hasText: '渡口手记' }).waitFor();

  await input.fill('');
  await search.locator(`[data-visit="diary:${note.noteId}"]`).tap();
  await page.waitForURL(`**/diaries/${note.noteId}`);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, '返回').tap();
  await page.waitForURL('**/');
  await page.locator('[data-mobile-tabbar]').waitFor();

  await button(page, '全站搜索').tap();
  await button(search, '管理 渡口手记').tap();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '从最近访问移除' }).tap();
  await search.locator(`[data-visit="diary:${note.noteId}"]`).waitFor({ state: 'detached' });
  await button(search, '取消').tap();

  // 设置顶部工作区入口 -> 任务 -> 返回设置 -> 关闭设置回今天
  await button(page, '设置').tap();
  await page.waitForURL('**/settings');
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await page.locator('a[href="/jobs"]').tap();
  await page.waitForURL('**/jobs');
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, '返回').tap();
  await page.waitForURL('**/settings');
  await button(page, '关闭设置').tap();
  await page.waitForURL('**/');
  await page.locator('[data-mobile-tabbar]').waitFor();
});

test('图库多级钻取与逐级返回无残留遮罩（相册 → 相册详情 → 图片详情 → 返回）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const files = await mediaFiles(t);
  const pngBase64 = (await readFile(files.png)).toString('base64');
  const asset = await invoke('asset.import', { name: '港湾灯塔.png', contentType: 'image/png', data: pngBase64 });
  const imageKey = `asset:${asset.assetId}`;
  const created = await invoke('gallery.album.create', { name: '旅途' });
  await invoke('gallery.album.add', { albumId: created.album.albumId, keys: [imageKey] });

  const { page } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  await page.goto('/gallery');
  const gallery = page.locator('[data-gallery-page]');
  await gallery.locator('[data-gallery-card]').first().waitFor();
  await page.locator('[data-mobile-tabbar]').waitFor();

  await gallery.getByRole('button', { name: /^相册(?:\s+\d+)?$/ }).tap();
  await gallery.locator('[data-gallery-albums]').waitFor();
  await gallery.getByRole('button', { name: '打开相册 旅途' }).tap();
  await page.waitForURL(`**/gallery?album=${created.album.albumId}`);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);

  await gallery.locator(`[data-gallery-card="${imageKey}"] button`).tap();
  await page.waitForURL(url => url.searchParams.get('image') === imageKey);
  await gallery.locator('[data-gallery-detail]').waitFor();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await assertFitsViewport(page);

  await button(gallery, '返回上一级').tap();
  await page.waitForURL(url => url.searchParams.get('album') === created.album.albumId && !url.searchParams.has('image'));
  await gallery.locator('[data-album-header]').waitFor();

  await gallery.getByRole('button', { name: '返回全部相册' }).tap();
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('album'));
  await gallery.locator('[data-gallery-albums]').waitFor();
  await page.locator('[data-mobile-tabbar]').waitFor();
  await assertFitsViewport(page);
});
