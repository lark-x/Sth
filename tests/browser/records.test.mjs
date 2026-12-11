// 记录的编入情况：日记页列出引用它的场景，首页「今天」只列还没编入的记录。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

test('记录：日记页显示编入情况，引用链接打开场景', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const cited = await invoke('diary.create', { title: '码头的雾', body: '退潮前，码头上起了很浓的雾。' });
  const loose = await invoke('diary.create', { title: '没用上的一笔', body: '售票亭的窗是绿色的。' });
  const scene = await invoke('scene.create', { title: '雾起', records: [{ noteId: cited.noteId, revision: cited.revision, excerpt: '码头上起了很浓的雾' }] });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  const section = page.locator('[data-record-backlinks]');

  await page.goto(`/diaries/${encodeURIComponent(loose.noteId)}`);
  await section.getByText('还没编入故事', { exact: false }).waitFor();

  await page.goto(`/diaries/${encodeURIComponent(cited.noteId)}`);
  await section.getByText(/^已编入故事/).waitFor();
  // 编辑归属：网页写入记为「我」。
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
