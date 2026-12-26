import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { devices, webkit } from 'playwright';
import { assertFitsViewport, startService } from '../browser/harness.mjs';
import { operation, pairPersonalAgent } from '../browser/writing-fixture.mjs';

test('WebKit opens the paired diary link, edits it and reopens the original revision', { timeout: 75_000 }, async t => {
  const origin = await startService(t);
  const agent = await pairPersonalAgent(origin, 'Mobile WebKit');
  const first = await agent.invoke('diary.create', { title: '码头便笺', body: '风从桥洞里过。', diaryDate: '2026-11-27' });
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ ...devices['iPhone 13'], baseURL: origin, locale: 'zh-CN' });
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const page = await context.newPage();
  await page.goto(first.href);
  const body = page.locator('#record-body');
  await body.waitFor();
  assert.equal(await body.inputValue(), first.body);
  await assertFitsViewport(page);
  const paragraphs = '风从桥洞里过。\n'.repeat(35);
  const continuation = `桥下有一艘船。\n船头站着一个人。\n远处有一盏灯。${randomUUID().slice(0, 8)}`;
  const ending = paragraphs + continuation;
  await body.fill(paragraphs);
  await body.evaluate(el => {
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollIntoView({ block: 'end' });
  });
  await page.keyboard.insertText(continuation);
  await page.waitForFunction(() => {
    const field = document.querySelector('#record-body').getBoundingClientRect();
    const toolbar = document.querySelector('[data-annotation-toolbar]').getBoundingClientRect();
    return field.bottom > 0 && field.bottom <= toolbar.top + 1;
  });
  const saved = await operation(page, 'diary.revise', () =>
    page.getByRole('button', { name: '保存', exact: true }).click());
  assert.equal(saved.body, ending);
  await page.close();

  const reopened = await context.newPage();
  const historical = `${first.href}?revision=1`;
  await reopened.goto(historical);
  const historicalBody = reopened.locator('#record-body');
  await historicalBody.waitFor();
  assert.equal(await historicalBody.inputValue(), first.body);
  assert.equal(await historicalBody.getAttribute('readonly'), '');
  await reopened.getByRole('button', { name: '查看最新版', exact: true }).click();
  await historicalBody.waitFor();
  assert.equal(await historicalBody.inputValue(), ending);
  await reopened.goBack();
  await historicalBody.waitFor();
  assert.equal(await historicalBody.inputValue(), first.body);
  assert.equal(new URL(reopened.url()).searchParams.get('revision'), '1');
  const current = await agent.invoke('diary.read', { noteId: first.noteId });
  assert.deepEqual([current.revision, current.body], [2, ending]);
  assert.deepEqual(errors, []);
});
