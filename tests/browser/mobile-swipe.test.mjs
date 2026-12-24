// 移动端全屏右滑返回回归：校验双层视差跟手、斜向竖滚误触拦截、短拖回弹、设置子页与图库相册/详情逐级返回。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { openContext, startService } from './harness.mjs';
import { mediaFiles, webInvoke } from './writing-fixture.mjs';

const mobile = { width: 390, height: 844 };

async function swipeSteps(session, from, to, steps = 10, pauseMs = 14) {
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from[0], y: from[1], id: 1 }],
  });
  for (let i = 1; i <= steps; i++) {
    const ratio = i / steps;
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{
        x: from[0] + (to[0] - from[0]) * ratio,
        y: from[1] + (to[1] - from[1]) * ratio,
        id: 1,
      }],
    });
    if (pauseMs) await new Promise(resolve => setTimeout(resolve, pauseMs));
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('记录详情支持全屏右滑双层视差跟手、斜向竖滚不误触、短拖回弹且收尾无残留内联样式', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const note = await invoke('diary.create', {
    title: '全屏右滑验证',
    body: Array.from({ length: 18 }, (_, i) => `第 ${i + 1} 段正文内容用于测试斜向滚动和全屏右滑返回体验。`).join('\n\n'),
  });
  const { page, context } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  const session = await context.newCDPSession(page);

  await page.goto('/diaries');
  await page.getByRole('link', { name: /全屏右滑验证/ }).tap();
  await page.waitForURL('**/diaries/' + note.noteId);
  await page.locator('#record-body').waitFor();

  // 1. 较陡的斜向竖滑不应触发返回
  await swipeSteps(session, [160, 420], [200, 250], 8, 12);
  await page.waitForTimeout(260);
  assert.equal(new URL(page.url()).pathname, '/diaries/' + note.noteId);

  // 2. 屏幕中部缓慢短拖未过阈值应回弹并留在当前页
  await swipeSteps(session, [110, 120], [155, 122], 8, 35);
  await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).pathname, '/diaries/' + note.noteId);

  // 3. 屏幕中部（未聚焦的正文区）右滑时底层列表应实时显现（双层视差），松手后完成返回且无残留 transform
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 100, y: 320, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 100 + i * 35, y: 320, id: 1 }],
    });
    await new Promise(resolve => setTimeout(resolve, 14));
  }
  const midDrag = await page.evaluate(() => {
    const list = document.querySelector('[data-records-page] .mobile-back-underlay');
    const detail = document.querySelector('[data-records-page] .mobile-back-top');
    return {
      listVisibility: list ? getComputedStyle(list).visibility : '',
      listTransform: list?.style.transform ?? '',
      detailLeft: detail ? detail.getBoundingClientRect().left : 0,
      detailDragging: detail?.classList.contains('mobile-stack-detail--dragging') ?? false,
    };
  });
  assert.equal(midDrag.listVisibility, 'visible');
  assert.equal(midDrag.detailDragging, true);
  assert.ok(midDrag.detailLeft > 20, `expected detailLeft > 20, got ${midDrag.detailLeft}`);
  assert.notEqual(midDrag.listTransform, '');

  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForURL('**/diaries');
  await page.waitForTimeout(300);
  const afterSettle = await page.evaluate(() => {
    const list = document.querySelector('[data-records-page] .mobile-back-underlay');
    const track = document.querySelector('[data-records-page] [data-back-track]');
    return {
      listTransform: list?.style.transform ?? '',
      mounted: track?.getAttribute('data-back-mounted') ?? '',
      navInstant: document.documentElement.dataset.navInstant ?? '',
    };
  });
  assert.equal(afterSettle.listTransform, '');
  assert.equal(afterSettle.mounted, '');
  assert.equal(afterSettle.navInstant, '');
});

test('设置子页支持双层全屏右滑返回设置首页，且顶栏随页面一起滑动', async t => {
  const origin = await startService(t);
  const { page, context } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  const session = await context.newCDPSession(page);

  await page.goto('/settings');
  await page.getByRole('link', { name: /AI 模型/ }).tap();
  await page.waitForURL('**/settings/models');
  await page.waitForTimeout(320);

  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 110, y: 320, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 110 + i * 30, y: 320, id: 1 }],
    });
    await new Promise(resolve => setTimeout(resolve, 14));
  }
  const midSettings = await page.evaluate(() => {
    const track = document.querySelector('[data-back-track]:not([data-cross-route-stack])');
    const top = track?.querySelector('.mobile-back-top');
    const header = top?.querySelector('.mobile-header');
    const underlay = track?.querySelector('.mobile-back-underlay');
    return {
      headerLeft: header ? header.getBoundingClientRect().left : 0,
      underlayVisible: underlay ? getComputedStyle(underlay).visibility : '',
    };
  });
  assert.ok(midSettings.headerLeft > 20, `expected settings header to slide with body, got ${midSettings.headerLeft}`);
  assert.equal(midSettings.underlayVisible, 'visible');

  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForURL('**/settings');
  await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).pathname, '/settings');
  const leftover = await page.evaluate(() => {
    const track = document.querySelector('[data-back-track]:not([data-cross-route-stack])');
    return track?.getAttribute('data-back-mounted') ?? '';
  });
  assert.equal(leftover, '');
});

test('图库相册与照片详情逐级全屏右滑返回并同步 URL', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const files = await mediaFiles(t);
  const pngBase64 = (await readFile(files.png)).toString('base64');
  const asset = await invoke('asset.import', { name: '海雾灯塔.png', contentType: 'image/png', data: pngBase64 });
  const imageKey = `asset:${asset.assetId}`;
  const created = await invoke('gallery.album.create', { name: '老家' });
  await invoke('gallery.album.add', { albumId: created.album.albumId, keys: [imageKey] });

  const { page, context } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  const session = await context.newCDPSession(page);

  await page.goto('/gallery');
  const gallery = page.locator('[data-gallery-page]');
  await gallery.locator('[data-gallery-card]').first().waitFor();

  await gallery.getByRole('button', { name: /^相册(?:\s+\d+)?$/ }).tap();
  await gallery.locator('[data-gallery-albums]').waitFor();

  await gallery.getByRole('button', { name: '打开相册 老家' }).tap();
  await page.waitForURL(`**/gallery?album=${created.album.albumId}`);
  await gallery.locator('[data-album-header]').waitFor();

  await gallery.locator(`[data-gallery-card="${imageKey}"] button`).tap();
  await page.waitForURL(url => url.searchParams.get('album') === created.album.albumId && url.searchParams.get('image') === imageKey);
  await gallery.locator('[data-gallery-detail]').waitFor();
  await page.waitForTimeout(320);

  // 从照片详情全屏右滑返回相册内照片列表
  await swipeSteps(session, [100, 320], [310, 324], 8, 12);
  await page.waitForURL(url => url.searchParams.get('album') === created.album.albumId && !url.searchParams.has('image'));
  await gallery.locator('[data-album-header]').waitFor();
  await page.waitForTimeout(320);

  // 再从相册内照片列表右滑时，底层必须实时露出相册总览（无黑屏）
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 100, y: 320, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 100 + i * 32, y: 320, id: 1 }],
    });
    await new Promise(resolve => setTimeout(resolve, 14));
  }
  const midAlbum = await page.evaluate(() => {
    const albums = document.querySelector('[data-gallery-albums]');
    const underlay = albums?.closest('.mobile-back-underlay');
    return {
      hasAlbums: Boolean(albums),
      visible: underlay ? getComputedStyle(underlay).visibility : '',
    };
  });
  assert.equal(midAlbum.hasAlbums, true);
  assert.equal(midAlbum.visible, 'visible');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('album'));
  await gallery.locator('[data-gallery-albums]').waitFor();
});

test('作品列表进入作品页支持跨路由真实底层右滑返回', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  await invoke('project.create', { title: '雾港手记' });
  const { page, context } = await openContext(t, origin, mobile, { timeoutMs: 10_000 });
  const session = await context.newCDPSession(page);

  await page.goto('/books');
  await page.locator('[data-books-page]').waitFor();
  await page.getByText('雾港手记').first().tap();
  await page.waitForURL('**/projects/**');
  await page.waitForFunction(() => {
    const t = document.querySelector('[data-cross-route-stack]');
    return Boolean(t && t.getAttribute('data-back-mounted') === 'true' && t.scrollLeft >= t.clientWidth - 2);
  });

  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 100, y: 320, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 100 + i * 32, y: 320, id: 1 }],
    });
    await new Promise(resolve => setTimeout(resolve, 14));
  }
  const midBooks = await page.evaluate(() => {
    const books = document.querySelector('[data-books-page]');
    const underlay = books?.closest('.mobile-back-underlay');
    return {
      hasBooks: Boolean(books),
      visible: underlay ? getComputedStyle(underlay).visibility : '',
    };
  });
  assert.equal(midBooks.hasBooks, true);
  assert.equal(midBooks.visible, 'visible');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForURL('**/books');
  await page.locator('[data-books-page]').waitFor();
});
