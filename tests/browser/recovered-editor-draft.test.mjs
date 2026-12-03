import assert from 'node:assert/strict';
import test from 'node:test';
import { openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

test('a recovered create keeps later edits under the real ID across another refresh', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const page = await openBrowser(t, origin, { width: 1440, height: 900 });
  page.on('dialog', dialog => dialog.accept());
  const writes = [];
  let allowReceipt = false;
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (!['source.create', 'source.revise'].includes(request.operationId)) return route.continue();
    writes.push(request);
    if (writes.length !== 1) return route.continue();
    assert.equal((await route.fetch()).status(), 200);
    return route.abort('connectionreset');
  });
  await page.route('**/api/web/receipt', route => allowReceipt ? route.continue() : route.abort('connectionreset'));
  await page.goto('/sources/new');
  const editor = page.locator('[data-col="editor"]');
  const body = editor.locator('textarea').first();
  const save = editor.getByRole('button', { name: '保存', exact: true });
  await editor.locator('input').first().fill('Recovered source');
  await body.fill('Committed create');
  await save.press('Enter');
  await editor.getByText(/保存结果未确认/).waitFor();
  await body.fill('Unsent before reconciliation');

  const { items: [source] } = await invoke('source.list', { limit: 1 });
  const { sourceId } = source;
  allowReceipt = true;
  await page.reload();
  await page.waitForURL(url => url.pathname === `/sources/${sourceId}`);
  assert.equal(await body.inputValue(), 'Unsent before reconciliation');
  await body.fill('Unsent after reconciliation');
  const external = await invoke('source.revise', { sourceId, expectedRevision: 1, body: 'External change' });

  allowReceipt = false;
  await page.reload();
  assert.equal(await body.inputValue(), 'Unsent after reconciliation');
  const conflict = page.waitForResponse(response => response.url().endsWith('/invoke')
    && response.request().postDataJSON().operationId === 'source.revise');
  await save.press('Enter');
  assert.equal((await conflict).status(), 409);
  await editor.getByText(/这份资料在别处改过了/).waitFor();
  assert.equal(await body.inputValue(), 'Unsent after reconciliation');
  assert.deepEqual(writes.map(write => write.operationId), ['source.create', 'source.revise']);
  assert.notEqual(writes[1].stepId, writes[0].stepId);
  assert.equal(writes[1].input.sourceId, sourceId);
  assert.equal(writes[1].input.expectedRevision, 1);
  assert.deepEqual(await invoke('source.read', { sourceId }), external);
});
