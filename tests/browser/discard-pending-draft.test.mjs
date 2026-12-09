import assert from 'node:assert/strict';
import test from 'node:test';
import { openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

test('cancel drops UI edits but retains the original write when reload finds no receipt', async t => {
  const origin = await startService(t);
  const source = await webInvoke(origin)('source.create', { kind: 'setting', title: 'Source', body: 'Baseline' });
  const page = await openBrowser(t, origin, { width: 1440, height: 900 });
  const editor = page.locator('[data-col="editor"]');
  const journal = () => page.evaluate(id => Object.values(JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}'))
    .find(entry => JSON.parse(entry.input).sourceId === id), source.sourceId);
  const isRevision = request => request.postDataJSON()?.operationId === 'source.revise';
  const isReceipt = request => request.url().endsWith('/receipt') && isRevision(request);
  const release = Promise.withResolvers();
  await page.route('**/api/web/invoke', async route => {
    if (!isRevision(route.request())) return route.continue();
    await release.promise;
    return route.abort('connectionreset');
  });
  await page.route('**/api/web/receipt', route => route.abort('connectionreset'), { times: 1 });

  try {
    await page.goto(`/sources/${source.sourceId}`);
    await editor.getByRole('button', { name: '编辑', exact: true }).click();
    const body = editor.locator('textarea').first();
    await body.fill('Submitted');
    const sent = page.waitForRequest(request => request.url().endsWith('/invoke') && isRevision(request));
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    const { operationId, stepId, input } = (await sent).postDataJSON();
    const before = await journal();
    await body.fill(source.body);
    assert.deepEqual(await journal(), before, 'watcher cleanup must not discard the pending write');
    await body.fill('Unsent');
    assert.match((await journal()).payload, /Unsent/);
    await editor.getByRole('button', { name: '取消', exact: true }).press('Enter');
    const cancelled = await journal();
    assert.equal(cancelled.operationId, operationId);
    assert.equal(cancelled.stepId, stepId);
    assert.deepEqual(JSON.parse(cancelled.input), input);
    assert.equal(cancelled.payload, undefined);
    assert.ok(!cancelled.edited);

    const failed = page.waitForEvent('requestfailed', isReceipt);
    release.resolve();
    await failed;
    const checked = page.waitForResponse(response => isReceipt(response.request()));
    await page.reload();
    const response = await checked;
    assert.equal(response.status(), 404);
    assert.equal(response.request().postDataJSON().stepId, stepId);
    await editor.getByRole('button', { name: '编辑', exact: true }).click();
    assert.equal(await body.inputValue(), source.body);
    assert.deepEqual(await journal(), cancelled);
  } finally { release.resolve(); }
});
