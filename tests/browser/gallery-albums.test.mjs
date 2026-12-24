// 图库相册页回归：桌面与手机点击「相册」进入页面内相册封面网格而非新建弹层，支持钻取、新建、重命名与删除。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { imagesLoaded, mediaFiles, webInvoke } from './writing-fixture.mjs';

const CAPTURE_DIR = 'C:/Users/12938/.gemini/antigravity/brain/c56c7cb6-0082-4de8-aeb3-fb052be9eae7/scratch';

async function capture(page, file) {
  if (process.env.STH_CAPTURE_SCREENSHOTS !== '1') return;
  await page.screenshot({ path: join(CAPTURE_DIR, file), fullPage: false });
}

for (const [size, viewport] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
  test(`图库相册页（${size}）：有相册时展示封面网格，支持新建、进入、返回、重命名与删除`, async t => {
    const origin = await startService(t);
    const invoke = webInvoke(origin);
    const files = await mediaFiles(t);
    const pngBase64 = (await readFile(files.png)).toString('base64');
    const asset = await invoke('asset.import', { name: '老家院子.png', contentType: 'image/png', data: pngBase64 });
    const imageKey = `asset:${asset.assetId}`;
    const created = await invoke('gallery.album.create', { name: '老家' });
    await invoke('gallery.album.add', { albumId: created.album.albumId, keys: [imageKey] });

    const { page } = await openContext(t, origin, viewport, { timeoutMs: 10_000 });
    const activate = locator => (size === 'mobile' ? locator.tap() : locator.click());

    await page.goto('/gallery');
    const gallery = page.locator('[data-gallery-page]');
    await gallery.locator('[data-gallery-card]').first().waitFor();

    // 切换到相册：不应弹出新建/管理弹窗，而是在页面内展示相册封面网格
    await activate(gallery.getByRole('button', { name: /^相册(?:\s+\d+)?$/ }));
    const albumsGrid = gallery.locator('[data-gallery-albums]');
    await albumsGrid.waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);

    const card = albumsGrid.locator(`[data-album-card="${created.album.albumId}"]`);
    await card.waitFor();
    assert.match(await card.textContent(), /老家/);
    assert.match(await card.textContent(), /1 张/);
    await imagesLoaded(card.locator('img'));
    await assertFitsViewport(page);
    await capture(page, `gallery-albums-${size}.png`);

    // 点击相册进入详情照片网格
    await activate(card.getByRole('button', { name: '打开相册 老家' }));
    const header = gallery.locator('[data-album-header]');
    await header.waitFor();
    assert.match(await header.textContent(), /老家/);
    await gallery.locator(`[data-gallery-card="${imageKey}"]`).waitFor();
    await assertFitsViewport(page);
    if (size === 'mobile') await capture(page, 'gallery-album-detail-mobile.png');

    // 返回全部相册
    await activate(header.getByRole('button', { name: '返回全部相册' }));
    await albumsGrid.waitFor();
    await header.waitFor({ state: 'detached' });

    // 新建相册「旅途」
    await activate(gallery.getByRole('button', { name: '新建相册' }));
    const createDialog = page.getByRole('dialog', { name: '新建相册' });
    await createDialog.waitFor();
    await createDialog.getByLabel('新相册名称').fill('旅途');
    await activate(createDialog.getByRole('button', { name: '创建', exact: true }));
    await createDialog.waitFor({ state: 'detached' });
    const tripCard = albumsGrid.locator('[data-album-card]').filter({ hasText: '旅途' });
    await tripCard.waitFor();

    // 重命名「旅途」→「海边」
    await activate(tripCard.getByRole('button', { name: '管理相册 旅途' }));
    await activate(page.getByRole('menuitem', { name: '重命名' }));
    const renameDialog = page.getByRole('dialog', { name: '重命名相册' });
    await renameDialog.waitFor();
    const renameInput = renameDialog.getByLabel('相册名称');
    assert.equal(await renameInput.inputValue(), '旅途');
    await renameInput.fill('海边');
    await activate(renameDialog.getByRole('button', { name: '保存', exact: true }));
    await renameDialog.waitFor({ state: 'detached' });
    const beachCard = albumsGrid.locator('[data-album-card]').filter({ hasText: '海边' });
    await beachCard.waitFor();

    // 删除「海边」，确认图片仍保留在「全部」
    await activate(beachCard.getByRole('button', { name: '管理相册 海边' }));
    await activate(page.getByRole('menuitem', { name: '删除相册' }));
    const deleteAlert = page.getByRole('alertdialog', { name: '删除相册？' });
    await deleteAlert.waitFor();
    await activate(deleteAlert.getByRole('button', { name: '删除相册', exact: true }));
    await deleteAlert.waitFor({ state: 'detached' });
    await beachCard.waitFor({ state: 'detached' });

    await activate(gallery.getByRole('button', { name: '全部', exact: true }));
    await gallery.locator(`[data-gallery-card="${imageKey}"]`).waitFor();
  });
}
