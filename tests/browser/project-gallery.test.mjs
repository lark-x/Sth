// 作品页标签按创作顺序排列，「素材画廊」承接资产馆的视觉画廊（PRODUCT.md 网页结构）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`作品页：${size} 六个标签按创作顺序，素材画廊可直接打开`, async t => {
    const origin = await startService(t), invoke = webInvoke(origin);
    const project = await invoke('project.create', { title: '雾港来信' });
    const page = await openBrowser(t, origin, viewport);
    await page.goto(`/projects/${encodeURIComponent(project.projectId)}?step=gallery`);
    const nav = page.getByRole('navigation', { name: '作品审阅流程' });
    await nav.locator('[aria-current="step"]').filter({ hasText: '素材画廊' }).waitFor();
    const labels = (await nav.getByRole('button').allTextContents()).map(text => text.replace(/\d+$/, '').trim());
    assert.deepEqual(labels, ['① 世界与画风', '② 人物与地点', '③ 章节与正文', '④ 拍板与事实', '⑤ 素材画廊', '⑥ 导出']);
    const gallery = page.locator('[data-gallery-step]');
    await gallery.getByRole('heading', { name: '素材画廊', exact: true }).waitFor();
    await gallery.locator('[aria-label="筛选媒体类型"]').first().waitFor({ state: 'attached' });
    await assertFitsViewport(page);

    await nav.getByRole('button', { name: /导出/ }).click();
    await page.waitForURL(url => url.searchParams.get('step') === 'export');
    assert.equal(await page.locator('[data-gallery-step]').count(), 0);
    await page.goBack();
    await gallery.getByRole('heading', { name: '素材画廊', exact: true }).waitFor();
  });
}
