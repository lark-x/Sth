// 记录页与编入情况：新建、编辑保存、历史只读修订、引用场景跳转、首页「今天」只列还没编入的记录。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openBrowser, screenshot, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

test('记录：新建保存、历史只读、编入情况与引用跳转', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const cited = await invoke('diary.create', { title: '码头的雾', body: '退潮前，码头上起了很浓的雾。' });
  const loose = await invoke('diary.create', { title: '没用上的一笔', body: '售票亭的窗是绿色的。' });
  const scene = await invoke('scene.create', {
    title: '雾起',
    records: [{ noteId: cited.noteId, revision: cited.revision, excerpt: '码头上起了很浓的雾' }],
  });

  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  const section = page.locator('[data-record-backlinks]');

  await page.goto(`/diaries/${encodeURIComponent(loose.noteId)}`);
  await page.locator('[data-records-page]').waitFor();
  await section.getByText('还没编入故事', { exact: false }).waitFor();

  // 编辑保存产生修订 2，查看修订 1 为只读
  await page.getByLabel('记录正文').fill('售票亭的窗是绿色的，窗台有铜铃。');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('[data-record-status]').getByText('已保存', { exact: true }).waitFor();
  await page.goto(`/diaries/${encodeURIComponent(loose.noteId)}?revision=1`);
  await page.getByText('正在查看历史修订 1（只读）', { exact: false }).waitFor();
  assert.equal(await page.getByLabel('记录正文').getAttribute('readonly'), '');

  // 在网页新建记录并保存
  await page.goto('/diaries/new');
  await page.getByLabel('记录标题（可选）').fill('夜航船灯');
  await page.getByLabel('记录正文').fill('甲板上的煤油灯晃了两下。');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForURL(url => /^\/diaries\/.+/.test(url.pathname) && url.pathname !== '/diaries/new');
  await screenshot(page, 'desktop', 'records');

  // 已编入记录显示编入情况与最后编辑者，并可打开引用场景
  await page.goto(`/diaries/${encodeURIComponent(cited.noteId)}`);
  await section.getByText(/^已编入故事/).waitFor();
  await page.locator('[data-last-editor]').getByText(/^最后编辑：我 · /).waitFor();
  const link = section.getByRole('link', { name: '雾起', exact: true });
  await link.waitFor();
  assert.equal(await section.getByText('「码头上起了很浓的雾」', { exact: true }).count(), 1);
  await assertFitsViewport(page);
  await link.click();
  await page.waitForURL(url => url.pathname === `/scenes/${scene.sceneId}`);

  await page.goto('/');
  const records = page.locator('[data-today-section="records"]');
  await records.getByText('没用上的一笔', { exact: true }).waitFor();
  assert.equal(await records.getByText('码头的雾', { exact: true }).count(), 0);
});
