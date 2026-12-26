// Android 宿主桥接契约：离线速记查回执补交、分块导出与离开草稿保护。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

test('Android 工作台：链接保留历史修订、草稿离开保护、分块导出取消可重试', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const body = '北港的灯。'.repeat(3000);
  const note = await invoke('diary.create', { title: '北港', body });
  const { page } = await openContext(t, origin, { width: 390, height: 844 }, { timeoutMs: 8_000, ignoreResourceErrors: true });

  await page.addInitScript(() => {
    window.transfers = [];
    window.SthFiles = {
      postMessage(data) {
        const packet = JSON.parse(data);
        const status = packet.type === 'save' && window.cancelSave ? 'cancel' : 'ok';
        window.transfers.push(packet);
        queueMicrotask(() => this.onmessage({ data: JSON.stringify({ ...packet, status }) }));
      },
    };
  });
  await page.goto('/');
  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  const draft = composer.getByLabel('随手记一笔');
  await draft.waitFor();
  await draft.fill('还没有保存的灵感');
  assert.equal(await page.evaluate(() => window.sthWorkspace.back()), 'handled');
  await page.locator('[data-today-composer]').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.sthWorkspace.back()), 'dirty');
  const toolbar = page.locator('[data-mobile-tabbar]');
  await page.evaluate(() => window.sthWorkspace.keyboard(true));
  await toolbar.waitFor({ state: 'visible' });
  assert.equal(await toolbar.getByRole('button').count(), 4);
  await page.evaluate(() => window.sthWorkspace.keyboard(false));
  await toolbar.waitFor();

  const open = (path) => page.evaluate((value) => window.sthWorkspace.open(value), path);
  const url = `${origin}/diaries/${note.noteId}?revision=1#灯塔`;
  assert.equal(await open('https://outside.invalid/diaries/a'), false);
  assert.equal(await open(`${origin}/api/web/session`), false);
  assert.equal(await open(url), true);
  await page.getByRole('button', { name: '继续编辑' }).press('Enter');
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  await page.locator('[data-today-composer-trigger]').tap();
  await draft.waitFor();
  assert.equal(await draft.inputValue(), '还没有保存的灵感');
  await draft.press('Control+Enter');
  await page.getByText(/^已记下：/).waitFor();

  await open(url);
  const editor = page.getByLabel('记录正文');
  await editor.waitFor();
  assert.equal(await editor.getAttribute('readonly'), '');
  assert.equal(decodeURIComponent(page.url()), url);
  assert.equal(await editor.inputValue(), body);

  await page.getByRole('button', { name: '记录更多操作' }).press('Enter');
  const downloadBtn = page.getByRole('button', { name: /导出 Markdown/ });
  await page.evaluate(() => { window.cancelSave = true; });
  await downloadBtn.press('Enter');
  await page.waitForFunction(() => window.transfers.at(-1)?.type === 'save');
  await page.evaluate(() => { window.cancelSave = false; window.transfers = []; });
  await downloadBtn.press('Enter');
  await page.waitForFunction(() => window.transfers.at(-1)?.type === 'save');
  const packets = await page.evaluate(() => window.transfers);
  assert.equal(packets[0].type, 'start');
  assert.ok(packets.length >= 4, '长记录分块传输');
  const data = Buffer.concat(packets.slice(1, -1).map((packet) => Buffer.from(packet.data, 'base64')));
  assert.equal(data.length, packets[0].size);
  assert.ok(data.toString().includes(body));
});

test('Android 可选速记只在查过回执后补交，重启未确认的队列不重复写入', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const { page } = await openContext(t, origin, { width: 390, height: 844 }, { timeoutMs: 8_000, ignoreResourceErrors: true });

  const calls = [];
  page.on('request', (r) => {
    if (!/\/api\/web\/(receipt|invoke)$/.test(r.url())) return;
    if (r.postDataJSON().stepId === 'mobile-fixture') calls.push(r.url().split('/').at(-1));
  });
  await page.addInitScript(() => {
    let enabled = false;
    window.acks = [];
    window.SthMobile = {
      postMessage(data) {
        const packet = JSON.parse(data);
        if (packet.type === 'ack') { window.acks.push(packet.stepId); return; }
        if (packet.type === 'toggle') enabled = !enabled;
        const reply = { notifications: enabled, ...(window.acks.length ? {} : { stepId: 'mobile-fixture', body: '北港离线，\n末班船。' }) };
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(reply) }));
      },
    };
  });

  await page.goto('/jobs');
  await page.waitForFunction(() => window.acks.length === 1);
  assert.deepEqual(calls, ['receipt', 'invoke']);
  await page.reload();
  await page.waitForFunction(() => window.acks.length === 1);
  assert.deepEqual(calls, ['receipt', 'invoke', 'receipt']);
  const notes = (await invoke('diary.list', {})).items;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].body, '北港离线，\n末班船。');
  await page.getByRole('button', { name: '开启任务提醒' }).press('Enter');
  await page.getByRole('button', { name: '关闭任务提醒' }).waitFor();
  await assertFitsViewport(page);
});
