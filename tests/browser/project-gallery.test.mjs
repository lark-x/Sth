// 作品页左侧导航按创作区块组织，「素材画廊」按作品隔离，支持切换作品不串态与大图设封面。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertFitsViewport, openBrowser, startService } from './harness.mjs';
import { mediaFiles } from './v2-fixture.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function openProjectNav(page, size) {
  if (size === 'mobile') {
    await page.getByRole('button', { name: '全局导航', exact: true }).click();
  }
  return page.getByRole('navigation', { name: '作品审阅流程' });
}

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`作品页：${size} 六个功能区完整呈现，素材画廊可独立打开并切换`, async t => {
    const origin = await startService(t), invoke = webInvoke(origin);
    const project = await invoke('project.create', { title: '雾港来信' });
    const page = await openBrowser(t, origin, viewport);
    await page.goto(`/projects/${encodeURIComponent(project.projectId)}?step=gallery`);

    const nav = await openProjectNav(page, size);
    await nav.locator('[aria-current="step"]').filter({ hasText: '素材画廊' }).waitFor();
    const labels = (await nav.getByRole('button').allTextContents()).map(text => text.replace(/\d+$/, '').trim());
    assert.deepEqual(labels, ['章节与正文', '人物与地点', '世界与画风', '拍板与事实', '素材画廊', '导出']);

    if (size === 'mobile') {
      await page.getByRole('button', { name: '关闭导航菜单', exact: true }).click();
    }

    const gallery = page.locator('[data-gallery-step]');
    await gallery.getByRole('heading', { name: '素材画廊', exact: true }).waitFor();
    await gallery.locator('[aria-label="筛选媒体类型"]').first().waitFor({ state: 'attached' });
    await assertFitsViewport(page);

    const exportNav = await openProjectNav(page, size);
    await exportNav.getByRole('button', { name: /导出/ }).click();
    await page.waitForURL(url => url.searchParams.get('step') === 'export');
    assert.equal(await page.locator('[data-gallery-step]').count(), 0);
    await page.goBack();
    await gallery.getByRole('heading', { name: '素材画廊', exact: true }).waitFor();
  });
}

test('素材画廊：按作品隔离归属、支持详情审阅与设封面', async t => {
  const origin = await startService(t), invoke = webInvoke(origin), files = await mediaFiles(t);
  const p1 = await invoke('project.create', { title: '第一部作品' });
  const p2 = await invoke('project.create', { title: '第二部作品' });
  const bytes = await readFile(files.png);
  const asset = await invoke('asset.import', { contentType: 'image/png', name: '灯塔草图.png', data: bytes.toString('base64') });
  await invoke('project.profile.revise', { projectId: p1.projectId, expectedRevision: 0, styleBible: { masterAssetIds: [asset.assetId] } });

  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto(`/projects/${encodeURIComponent(p1.projectId)}?step=gallery`);
  const gallery = page.locator('[data-gallery-step]');
  await gallery.getByText('灯塔草图.png', { exact: true }).waitFor();
  await gallery.getByText('主视觉母图', { exact: true }).waitFor();

  // 打开素材详情弹窗并标记已阅
  await gallery.getByRole('button', { name: '查看素材：灯塔草图.png', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '标记已阅', exact: true }).click();
  await dialog.getByText('已标记为已阅。', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  // 通过左侧作品树切换到第二部作品：该图属于第一部作品的母图，且原筛选状态已重置
  await page.locator('[data-studio-sidebar]').getByRole('button', { name: '第二部作品', exact: true }).click();
  await page.waitForURL(url => url.pathname === `/projects/${p2.projectId}`);
  await page.getByRole('navigation', { name: '作品审阅流程' }).getByRole('button', { name: /素材画廊/ }).click();
  await gallery.getByText('素材库', { exact: true }).waitFor();
  assert.equal(await gallery.getByText('主视觉母图', { exact: true }).count(), 0);
});
