import assert from 'node:assert/strict';
import test from 'node:test';
import { openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

const domains = [
  ['sources', 'source.create', 'source.revise', 'source.read', 'sourceId', '资料'],
  ['characters', 'character.create', 'character.revise', 'character.read', 'characterId', '角色'],
  ['templates', 'templates.create', 'templates.update', 'templates.get', 'templateId', '内容模板'],
  ['writing-requirements', 'writing.requirements.set', 'writing.requirements.set', 'writing.requirements.get', 'requirementId', '写作要求'],
  ['generation-plans', 'generation.plans.create', 'generation.plans.update', 'generation.plans.get', 'planId', '生成方案'],
];

async function open(t, path) {
  const origin = await startService(t);
  const page = await openBrowser(t, origin, { width: 1440, height: 900 });
  page.on('dialog', dialog => dialog.accept());
  await page.goto(path);
  const editor = page.locator('[data-col="editor"]');
  const button = name => editor.getByRole('button', { name, exact: true });
  return { page, editor, button, title: editor.locator('input').first(), body: editor.locator('textarea').first(), invoke: webInvoke(origin) };
}

async function journal(page) {
  return page.evaluate(() => Object.values(JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}')));
}

async function waitCleared(page, stepId) {
  await page.waitForFunction(step => !Object.values(JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}'))
    .some(entry => entry.stepId === step), stepId);
}

for (const [collection, create, revise, read, idField, label] of domains) {
  test(`${collection}: discard and New creates an independent record`, async t => {
    const { page, editor, title, body, button, invoke } = await open(t, `/${collection}/new`);
    const writes = [];
    let offline = true;
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (![create, revise].includes(request.operationId)) return route.continue();
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      writes.push({ ...request, result: (await response.json()).result });
      return offline ? route.abort('connectionreset') : route.fulfill({ response });
    });
    await page.route('**/api/web/receipt', route => offline ? route.abort('connectionreset') : route.continue());
    async function submit(name) {
      await title.fill(name);
      if (collection === 'templates') {
        await editor.getByPlaceholder('key', { exact: true }).fill('slot');
        await editor.getByPlaceholder('标签', { exact: true }).fill('字段');
      } else if (collection === 'generation-plans') {
        await editor.getByLabel('供应商别名').fill('local');
        await editor.getByLabel('模型', { exact: true }).fill('test-model');
      } else await body.fill(name);
      await button(/^(保存|创建)$/).press('Enter');
    }
    const abandoned = collection === 'sources' ? ['原始 A', '再次放弃'] : ['原始 A'];
    for (const name of abandoned) {
      await submit(name);
      await editor.getByText(/保存结果未确认/).waitFor();
      await editor.getByLabel(`返回${label}列表`).click();
      await page.getByRole('button', { name: '丢弃草稿' }).click();
      await page.getByRole('link', { name: /^新建/ }).first().click();
      await title.waitFor();
      assert.equal(await title.inputValue(), '');
    }
    assert.deepEqual((await journal(page)).map(entry => entry.stepId).sort(), writes.map(write => write.stepId).sort());
    if (collection === 'sources') {
      await page.evaluate(step => {
        const log = JSON.parse(sessionStorage.getItem('sth.pendingWrites'));
        const key = Object.keys(log).find(key => log[key].stepId === step);
        const entry = log[key];
        delete log[key];
        log['source:new'] = { ...entry, discarded: true };
        sessionStorage.setItem('sth.pendingWrites', JSON.stringify(log));
      }, writes[0].stepId);
      await page.reload();
    }
    offline = false;
    await submit('独立 B');
    await page.waitForURL(url => url.pathname !== `/${collection}/new`);
    assert.deepEqual(writes.map(write => write.operationId), [...abandoned, 'B'].map(() => create));
    assert.equal(new Set(writes.map(write => write.result[idField])).size, writes.length);
    assert.equal(new URL(page.url()).pathname, `/${collection}/${writes.at(-1).result[idField]}`);
    for (const [index, name] of [...abandoned, '独立 B'].entries()) {
      const saved = await invoke(read, { [idField]: writes[index].result[idField] });
      assert.equal(saved.revision, 1);
      assert.equal(saved.title ?? saved.name, name);
    }
    await page.reload();
    for (const { stepId } of writes) await waitCleared(page, stepId);
  });
}

for (const phase of ['receipt hit', 'receipt miss', 'dispatched response', 'automatic replay']) {
  test(`cancel before ${phase} leaves the next in-flight form and step intact`, { timeout: 25_000 }, async t => {
    const { page, editor, title, body, button, invoke } = await open(t, '/sources/new');
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    const independent = Promise.withResolvers(), finish = Promise.withResolvers();
    const attempts = [];
    let receipts = 0;
    await page.evaluate(() => {
      window.writeAttempts = [];
      const fetch = window.fetch;
      window.fetch = function(path, options) {
        if (path === '/api/web/invoke' && /"operationId":"source\.(create|revise)"/.test(options.body)) window.writeAttempts.push(JSON.parse(options.body));
        return fetch.call(this, path, options);
      };
      const json = Response.prototype.json;
      Response.prototype.json = async function() {
        const result = await json.call(this);
        if (this.headers.has('x-held-response')) setTimeout(() => { window.consumedHeldResponse = true; }, 0);
        return result;
      };
    });
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (!['source.create', 'source.revise'].includes(request.operationId)) return route.continue();
      attempts.push(request);
      if (attempts.length === 1 && ['receipt miss', 'automatic replay'].includes(phase)) return route.abort('connectionreset');
      const response = await route.fetch();
      if (attempts.length === 1 && phase === 'receipt hit') return route.abort('connectionreset');
      if (attempts.length === 1) {
        held.resolve();
        await release.promise;
        return route.fulfill({ response, headers: { ...response.headers(), 'x-held-response': '1' } });
      }
      independent.resolve();
      await finish.promise;
      return route.fulfill({ response });
    });
    await page.route('**/api/web/receipt', async route => {
      if (++receipts === 1 && phase !== 'automatic replay') return route.abort('connectionreset');
      const response = await route.fetch();
      assert.equal(response.status(), phase === 'receipt hit' ? 200 : 404);
      held.resolve();
      await release.promise;
      return route.fulfill({ response, headers: { ...response.headers(), 'x-held-response': '1' } });
    });
    try {
      await title.fill('原始 A');
      await body.fill('A 已提交');
      await button('保存').click();
      if (phase.startsWith('receipt')) {
        await editor.getByText(/保存结果未确认/).waitFor();
        await body.fill('A 已丢弃的修订');
        await button('保存').click();
      }
      await held.promise;
      await button('取消').press('Enter');
      await title.fill('独立 B');
      await body.fill('B 已提交');
      await button('保存').click();
      await independent.promise;
      await body.fill('B 尚未保存');
      const before = (await journal(page)).find(entry => entry.stepId === attempts[1].stepId);
      assert.match(before.payload, /B 尚未保存/);
      release.resolve();
      await page.waitForFunction(() => window.consumedHeldResponse);
      assert.deepEqual(await page.evaluate(() => window.writeAttempts.map(write => [write.operationId, write.input.title])),
        [['source.create', '原始 A'], ['source.create', '独立 B']]);
      assert.equal(new URL(page.url()).pathname, '/sources/new');
      assert.equal(await body.inputValue(), 'B 尚未保存');
      assert.deepEqual((await journal(page)).find(entry => entry.stepId === before.stepId), before);
      finish.resolve();
      await page.waitForURL(url => url.pathname !== '/sources/new');
      const { items } = await invoke('source.list', { limit: 10 });
      const landed = ['receipt hit', 'dispatched response'].includes(phase);
      assert.equal(items.length, landed ? 2 : 1);
      assert.equal(items.every(item => item.revision === 1), true);
      assert.equal(items.some(item => item.title === '原始 A'), landed);
      assert.equal(await body.inputValue(), 'B 尚未保存');
    } finally { release.resolve(); finish.resolve(); }
  });
}

for (const scenario of ['same body', 'different body', 'conflict']) {
  test(`rev3 edit during rev2 receipt recovery: ${scenario}`, { timeout: 25_000 }, async t => {
    const { page, editor, body, button, invoke } = await open(t, '/sources');
    const { sourceId } = await invoke('source.create', { title: '资料', kind: 'setting', body: '初稿' });
    await page.goto(`/sources/${sourceId}`);
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    const saving = Promise.withResolvers(), finish = Promise.withResolvers();
    let queries = 0;
    const writes = [];
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (request.operationId !== 'source.revise') return route.continue();
      writes.push(request);
      if (writes.length === 1) {
        assert.equal((await route.fetch()).status(), 200);
        return route.abort('connectionreset');
      }
      saving.resolve();
      await finish.promise;
      return route.continue();
    });
    await page.route('**/api/web/receipt', async route => {
      if (++queries === 1) return route.abort('connectionreset');
      const response = await route.fetch();
      assert.equal((await response.json()).result.revision, 2);
      held.resolve();
      await release.promise;
      return route.fulfill({ response });
    });
    try {
      await button('编辑').click();
      await body.fill('第二版');
      await button('保存').click();
      await editor.getByText(/保存结果未确认/).waitFor();
      await button('取消').click();
      await invoke('source.revise', { sourceId, expectedRevision: 2, body: '第三版' });
      await page.reload();
      await held.promise;
      await editor.getByText('第三版', { exact: true }).waitFor();
      await button('编辑').click();
      assert.equal(await body.inputValue(), '第三版');
      const wanted = scenario === 'different body' ? '独立正文' : '第二版';
      await body.fill(wanted);
      if (scenario === 'conflict') await invoke('source.revise', { sourceId, expectedRevision: 3, body: '外部第四版' });
      await button('保存').press('Enter');
      await saving.promise;
      release.resolve();
      await waitCleared(page, writes[0].stepId);
      assert.deepEqual((await journal(page)).map(entry => entry.stepId), [writes[1].stepId]);
      assert.equal(writes[1].input.expectedRevision, 3);
      finish.resolve();
      if (scenario === 'conflict') {
        await editor.getByRole('alert').getByText(/最新是修订 4/).waitFor();
        assert.equal(await body.inputValue(), wanted);
      } else await editor.getByText(wanted, { exact: true }).waitFor();
      const saved = await invoke('source.read', { sourceId });
      assert.equal(saved.revision, 4);
      assert.equal(saved.body, scenario === 'conflict' ? '外部第四版' : wanted);
    } finally { release.resolve(); finish.resolve(); }
  });
}

test('discard during retry remains final while the destination detail is loading', { timeout: 25_000 }, async t => {
  const { page, editor, title, body, button, invoke } = await open(t, '/sources/new');
  const other = await invoke('source.create', { kind: 'setting', title: '目标', body: '目标正文' });
  const querying = Promise.withResolvers(), release = Promise.withResolvers();
  const reading = Promise.withResolvers(), show = Promise.withResolvers();
  const writes = [];
  let queries = 0;
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request.operationId === 'source.read' && request.input.sourceId === other.sourceId) {
      reading.resolve();
      await show.promise;
    }
    if (!['source.create', 'source.revise'].includes(request.operationId)) return route.continue();
    const response = await route.fetch();
    writes.push({ request, saved: (await response.json()).result });
    return writes.length === 1 ? route.abort('connectionreset') : route.fulfill({ response });
  });
  await page.route('**/api/web/receipt', async route => {
    if (++queries === 1) return route.abort('connectionreset');
    const response = await route.fetch();
    querying.resolve();
    await release.promise;
    return route.fulfill({ response });
  });
  try {
    await title.fill('出发');
    await body.fill('原文');
    await button('保存').click();
    await editor.getByText(/保存结果未确认/).waitFor();
    await body.fill('不应发出的修订');
    await button('保存').click();
    await querying.promise;
    await page.evaluate(path => {
      history.pushState(null, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, other.href);
    await page.getByRole('button', { name: '丢弃草稿' }).press('Enter');
    await reading.promise;
    release.resolve();
    await waitCleared(page, writes[0].request.stepId);
    show.resolve();
    await editor.getByText(other.body, { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, other.href);
    assert.equal(writes.length, 1);
    assert.equal((await invoke('source.read', { sourceId: writes[0].saved.sourceId })).revision, 1);
  } finally { release.resolve(); show.resolve(); }
});

for (const kept of [false, true]) {
  test(`template startup receipt precedes editing rev3 (${kept ? 'retained draft' : 'fresh input'})`, { timeout: 25_000 }, async t => {
    const { page, editor, title, button, invoke } = await open(t, '/templates');
    const input = { kind: 'custom', title: '初稿', fields: [{ key: 'slot', label: '字段', type: 'text' }] };
    const { templateId } = await invoke('templates.create', input);
    await page.goto(`/templates/${templateId}`);
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    const writes = [];
    let queries = 0;
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (request.operationId !== 'templates.update') return route.continue();
      writes.push(request);
      if (writes.length > 1) return route.continue();
      assert.equal((await route.fetch()).status(), 200);
      return route.abort('connectionreset');
    });
    await page.route('**/api/web/receipt', async route => {
      if (++queries === 1) return route.abort('connectionreset');
      const response = await route.fetch();
      assert.equal((await response.json()).result.revision, 2);
      held.resolve();
      await release.promise;
      return route.fulfill({ response });
    });
    try {
      await title.fill('第二版');
      await button('保存修订').click();
      await editor.getByText(/保存结果未确认/).waitFor();
      if (kept) await title.fill('保留的本地草稿');
      await invoke('templates.update', { ...input, templateId, expectedRevision: 2, title: '外部第三版' });
      await page.reload();
      await held.promise;
      await editor.getByText('正在读取…').waitFor();
      assert.equal(await button('保存修订').count(), 0);
      release.resolve();
      await editor.getByText('修订 3', { exact: true }).waitFor();
      assert.equal(await title.inputValue(), kept ? '保留的本地草稿' : '外部第三版');
      if (!kept) await title.fill('第二版');
      await button('保存修订').press('Enter');
      if (kept) {
        await editor.getByRole('alert').getByText(/最新是修订 3/).waitFor();
        assert.equal(await title.inputValue(), '保留的本地草稿');
        assert.equal(writes[1].input.expectedRevision, 2);
        await button('保留我的改动').press('Enter');
      }
      await editor.getByText('修订 4', { exact: true }).waitFor();
      assert.equal(writes.at(-1).input.expectedRevision, 3);
      const saved = await invoke('templates.get', { templateId });
      assert.equal(saved.revision, 4);
      assert.equal(saved.title, kept ? '保留的本地草稿' : '第二版');
    } finally { release.resolve(); }
  });
}
