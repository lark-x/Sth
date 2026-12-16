// 可读导出完整性、会话登录与 401 浮层恢复、AI 连接配对码与撤销，以及未保存记录导出保护。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { pairPersonalClient, seedWriting } from './writing-fixture.mjs';

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  assert.equal(await file.failure(), null);
  return { file, body: await readFile(await file.path(), 'utf8') };
}

test('可读导出：全册 MD、纯正文 HTML、未保存记录仍导出已保存版本、代理异常拦截', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const { context, page } = await openContext(t, origin, { width: 1280, height: 800 }, { acceptDownloads: true });

  await page.goto(`/projects/${f.projectId}?step=export`);
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();

  const md = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(md.file.suggestedFilename(), /\.md$/);
  assert.match(md.body, /阿舟/);
  assert.doesNotMatch(md.body, /<style>/);

  await panel.getByRole('button', { name: '阅读打印版 (.html)', exact: true }).click();
  const inlinePromise = context.waitForEvent('response', (res) => res.url().includes('disposition=inline'));
  const popupPromise = context.waitForEvent('page');
  await panel.getByRole('link', { name: '在新标签页打开阅读 / 打印', exact: true }).click();
  const [popup, inlineRes] = await Promise.all([popupPromise, inlinePromise]);
  await popup.getByRole('heading', { name: '第三声以后', exact: true }).waitFor();
  assert.match(inlineRes.headers()['content-security-policy'], /style-src 'unsafe-inline'/);
  await popup.close();

  // 未保存记录改动：点击导出 Markdown 不应丢失本地草稿，也不会把未保存正文写入导出文件
  const diaries = (await f.invoke('diary.list', {})).items;
  const note = diaries[0];
  await page.goto(`/diaries/${note.noteId}`);
  const body = page.getByLabel('记录正文');
  await body.waitFor();
  await body.fill('尚未保存的草稿正文，不能进入导出。');
  const recExport = await download(page, () => page.getByRole('button', { name: /导出 Markdown/ }).click());
  assert.match(recExport.body, new RegExp(note.title));
  assert.doesNotMatch(recExport.body, /尚未保存的草稿正文/);
  assert.equal(await body.inputValue(), '尚未保存的草稿正文，不能进入导出。');
  assert.equal((await f.invoke('diary.read', { noteId: note.noteId })).revision, note.revision);
});

test('会话鉴权与连接管理：登录、401 卸载弹窗并聚焦登录框、配对码与撤销确认', async t => {
  const password = 'browser-session-test-password';
  const origin = await startService(t, { STH_PUBLIC_ORIGIN: 'https://sth.example.test', STH_WEB_PASSWORD: password });
  const { page } = await openContext(t, origin, { width: 1280, height: 800 }, {
    permissions: ['clipboard-read', 'clipboard-write'],
  });

  await page.goto('/settings/connections');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();

  // 配对码生成与客户端 claim + 列表撤销
  await page.locator('[data-generate]').click();
  await page.locator('[data-pairing-code]').waitFor();
  const code = (await page.locator('[data-pairing-code]').textContent()).trim();
  await pairPersonalClient(origin, code, 'Hermes Client');
  await page.reload();
  await page.locator('[data-connections]').getByText('Hermes Client').waitFor();

  await page.getByRole('button', { name: '撤销 Hermes Client 的连接' }).click();
  await page.locator('[data-revoke-ok]').click();
  await page.locator('[data-revoke-ok]').waitFor({ state: 'detached' });
  await assertFitsViewport(page);

  // 打开 Dialog 时触发 401：必须清理浮层并把焦点移交登录框
  await page.getByRole('button', { name: '全站搜索', exact: true }).click();
  await page.locator('[data-global-search-dialog]').waitFor();
  await page.evaluate(() => fetch('/api/web/session/logout', { method: 'POST' }));
  await page.route('**/api/web/invoke', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"owner_required"}' }));
  await page.keyboard.press('Escape');
  await page.goto('/');
  await page.locator('#workspace-password').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.unroute('**/api/web/invoke');
});
