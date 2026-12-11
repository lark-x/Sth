// 首页「今天」：速记、待我过目、还没编入的记录、我的作品（PRODUCT.md）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openBrowser, screenshot, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`今天：${size} 速记、未编入记录、作品进度与入口`, async t => {
    const origin = await startService(t), invoke = webInvoke(origin);
    const project = await invoke('project.create', { title: '雾港来信' });
    await invoke('diary.create', { title: '码头的雾', body: '退潮前，码头上起了很浓的雾。' });
    const page = await openBrowser(t, origin, viewport);
    await page.goto('/');
    const today = page.locator('[data-today-page]');
    await today.getByRole('heading', { name: '今天', level: 1 }).waitFor();
    assert.equal(await page.locator('[data-vault-page]').count(), 0, '/ 不再是资产馆');

    await today.locator('[data-today-section="review"]').getByText('没有新的改动', { exact: false }).waitFor();
    const records = today.locator('[data-today-section="records"]');
    await records.getByText('码头的雾', { exact: true }).waitFor();
    assert.equal(await records.getByRole('listitem').count(), 1);
    const projects = today.locator('[data-today-section="projects"]');
    await projects.getByText(/已采用 0\/0 幕/).waitFor();
    await assertFitsViewport(page);
    const brand = await page.getByRole('link', { name: 'Sth 首页' }).boundingBox();
    const connection = await page.getByRole('button', { name: /未连接 AI/ }).boundingBox();
    assert.ok(brand.y + brand.height <= connection.y || brand.x + brand.width <= connection.x);
    await screenshot(page, size, 'today');

    // 速记：只写正文，记下后清空输入并出现在「还没编入的记录」。
    const note = today.getByLabel('随手记一笔');
    await note.fill('今天在码头听见了第三声汽笛');
    await today.getByRole('button', { name: '记下', exact: true }).click();
    await today.getByRole('status').getByText(/^已记下：/).waitFor();
    assert.equal(await note.inputValue(), '');
    await records.getByRole('listitem').nth(1).waitFor();

    await records.getByRole('button', { name: '复制给 AI 的指令' }).first().click();
    await records.getByText(/已复制|无法写入剪贴板/).first().waitFor();

    // 「打开作品」进入作品页；「资产馆」仍可打开资产馆。
    await projects.getByRole('button', { name: '打开作品：雾港来信', exact: true }).click();
    await page.waitForURL(url => url.pathname === `/projects/${project.projectId}`);
    await page.locator('[data-workbench]').waitFor();
    await page.goBack();
    await today.getByRole('heading', { name: '今天', level: 1 }).waitFor();
    await projects.getByRole('button', { name: '打开资产馆：雾港来信', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('projectId') === project.projectId);
    await page.locator('[data-vault-page]').waitFor();
    await page.goBack();
    await today.getByRole('heading', { name: '今天', level: 1 }).waitFor();
  });
}
