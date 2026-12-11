import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer, request as httpRequest } from 'node:http';
import { chromium } from 'playwright';
import { startService, assertFitsViewport, screenshot } from './harness.mjs';
import { seedWriting } from './writing-fixture.mjs';

const artifacts = join(import.meta.dirname, '.artifacts');
async function open(t, origin, viewport = { width: 1280, height: 800 }, expectedConflict = false) {
  const browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: viewport.width < 640, acceptDownloads: true });
  const errors = [], violations = [];
  await context.exposeFunction('__readableCsp', value => violations.push(value));
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', event => void window.__readableCsp(event.violatedDirective)));
  const track = page => {
    page.setDefaultTimeout(12_000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !(expectedConflict && /^Failed to load resource: the server responded with a status of 409\b/.test(message.text()))) errors.push(message.text());
    });
  };
  context.on('page', track);
  const page = await context.newPage();
  t.after(async () => {
    try { assert.deepEqual({ errors, violations }, { errors: [], violations: [] }); }
    finally { await context.close(); await browser.close(); }
  });
  return { page, context };
}
async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  assert.equal(await file.failure(), null);
  return { file, body: await readFile(await file.path(), 'utf8') };
}

test('Readable project export: presets, MD/HTML downloads, offline reading/print and four viewports', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page, context } = await open(t, origin);
  await page.goto(`/projects/${f.projectId}?step=export`);
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();
  assert.equal(await panel.getByRole('button', { name: '作品全册·文字版', exact: true }).getAttribute('aria-pressed'), 'true');
  const md = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(md.file.suggestedFilename(), /\.md$/); assert.match(md.body, /角色设定/); assert.match(md.body, /阿舟/);
  assert.match(md.body, /IF 分支概览/); assert.doesNotMatch(md.body, /<style>/);
  // Keyboard selection is a real activation, not a store-only assertion.
  await panel.getByRole('button', { name: '纯正文书稿', exact: true }).focus(); await page.keyboard.press('Enter');
  await panel.getByText(/还有 1 场未采用正文/).waitFor();
  await panel.getByRole('button', { name: /在文末附带未采用场景清单/ }).click();
  const manuscript = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(manuscript.body, /未采用场景清单/); assert.match(manuscript.body, /售票亭/); assert.doesNotMatch(manuscript.body, /角色设定/);
  await panel.getByRole('button', { name: '阅读打印版 (.html)', exact: true }).click();
  const html = await download(page, () => panel.getByRole('button', { name: '下载阅读打印版 HTML', exact: true }).click());
  assert.match(html.file.suggestedFilename(), /\.html$/); assert.match(html.body, /@media print/);
  const offline = await context.newPage(), network = [], offlineErrors = [];
  offline.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
  offline.on('pageerror', error => offlineErrors.push(error.message));
  await mkdir(artifacts, { recursive: true });
  const offlinePath = join(artifacts, 'readable-offline.html');
  await html.file.saveAs(offlinePath);
  await offline.goto(pathToFileURL(offlinePath).href);
  await offline.getByRole('heading', { name: '第三声以后', exact: true }).waitFor();
  const contents = offline.getByRole('navigation', { name: '目录' });
  await contents.getByRole('link', { name: '渡口', exact: true }).click();
  assert.match(offline.url(), /#s-/);
  await offline.screenshot({ path: join(artifacts, 'readable-offline-reading.png'), fullPage: true });
  await offline.emulateMedia({ media: 'print' });
  assert.equal(await offline.locator('.chapter').first().evaluate(el => getComputedStyle(el).breakBefore), 'page');
  await offline.screenshot({ path: join(artifacts, 'readable-offline-print.png') });
  assert.deepEqual(network, []); assert.deepEqual(offlineErrors, []); await offline.close();
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport); await panel.scrollIntoViewIfNeeded(); await assertFitsViewport(page);
    if (viewport.width < 640) {
      const heights = await panel.getByRole('button').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().height));
      assert.ok(heights.every(height => height >= 44));
    }
    await page.screenshot({ path: join(artifacts, `readable-project-${viewport.width}.png`) });
  }
  await page.reload(); await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();
  assert.equal(await panel.getByRole('button', { name: '纯正文书稿', exact: true }).getAttribute('aria-pressed'), 'true', 'last preset persists');
});

test('Vault uses the same readable controls and keeps machine-pack commands', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin);
  await page.goto(`/?projectId=${f.projectId}`);
  await page.getByRole('button', { name: '导出故事包', exact: true }).click();
  const modal = page.locator('[data-vault-export-modal]');
  const result = await download(page, () => modal.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(result.body, /作品全册/);
  assert.match(await modal.locator('[data-export-command]').textContent(), /scripts\/export-pack.ts/);
  await modal.getByRole('button', { name: '本机源码目录', exact: true }).click();
  assert.match(await modal.locator('[data-export-command]').textContent(), /npm run export:pack/);
  await modal.getByRole('button', { name: '关闭', exact: true }).click();
  await modal.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement !== document.body);
});

test('Source, judgment and scene toolbars download exact saved Markdown', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin, { width: 390, height: 844 });
  const judgments = (await f.invoke('judgment.list', { projectId: f.projectId })).items;
  for (const [path, expected] of [[`/sources/${f.sources.ferry.sourceId}?revision=1`, '北港末班渡船'], [`/judgments/${judgments[0].judgmentId}`, judgments[0].title],
    [`/projects/${f.projectId}?step=story&focusKind=scene&focusId=${f.scenes.ferry}`, '阿舟']]) {
    await page.goto(path);
    const result = await download(page, () => page.getByRole('button', { name: '导出 Markdown', exact: true }).click())
      .catch(async error => { throw new Error(`${path}: ${await page.locator('body').innerText()}`, { cause: error }); });
    assert.ok(result.body.includes(expected), path); assert.match(result.body, /修订 1/);
    await assertFitsViewport(page);
  }
});

test('Download failures remain in the workbench, never save JSON, and refresh recovers', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin);
  await page.goto(`/projects/${f.projectId}?step=export`);
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();
  let downloads = 0; page.on('download', () => downloads++);
  // A proxy returning JSON with HTTP 200 must still never be saved as .md.
  await page.route('**/api/web/exports/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"error":"failed"}' }));
  await panel.getByRole('button', { name: '下载 Markdown', exact: true }).click();
  await panel.getByRole('alert').waitFor(); assert.equal(downloads, 0);
  assert.match(page.url(), /step=export/);
  await page.unroute('**/api/web/exports/**');
  await panel.getByRole('button', { name: '刷新导出预览', exact: true }).click();
  const result = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(result.body, /第三声以后/);
});

test('Cloudflare-style missing and compressed lengths download, while a changed digest is rejected', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin);
  await page.goto(`/projects/${f.projectId}?step=export`);
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();

  await page.route('**/api/web/exports/**', async route => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    delete headers['content-length'];
    await route.fulfill({ response, headers, body: await response.body() });
  });
  const noLength = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(noLength.body, /第三声以后/);
  await page.unroute('**/api/web/exports/**');

  await panel.getByRole('button', { name: '阅读打印版 (.html)', exact: true }).click();
  const proxy = createServer((req, res) => {
    const target = new URL(req.url ?? '/', origin);
    const upstream = httpRequest(target, { method: req.method, headers: { ...req.headers, host: new URL(origin).host, origin } }, upstreamResponse => {
      const parts = [];
      upstreamResponse.on('data', part => parts.push(Buffer.from(part)));
      upstreamResponse.on('end', () => {
        const body = Buffer.concat(parts), headers = { ...upstreamResponse.headers };
        delete headers['content-length']; delete headers['transfer-encoding']; delete headers['content-encoding'];
        if (target.pathname.startsWith('/api/web/exports/') && upstreamResponse.statusCode === 200) {
          const compressed = gzipSync(body);
          headers['content-encoding'] = 'gzip';
          headers['content-length'] = String(compressed.byteLength);
          res.writeHead(upstreamResponse.statusCode, headers);
          res.end(compressed);
        } else { res.writeHead(upstreamResponse.statusCode, headers); res.end(body); }
      });
    });
    upstream.on('error', error => { res.destroy(error); });
    req.pipe(upstream);
  });
  proxy.listen(0, '127.0.0.1');
  await new Promise(resolve => proxy.once('listening', resolve));
  t.after(() => new Promise(resolve => { proxy.close(() => resolve()); proxy.closeAllConnections(); }));
  const proxyOrigin = `http://127.0.0.1:${proxy.address().port}`;
  await page.route('**/api/web/exports/**', route => {
    const requested = new URL(route.request().url());
    return route.continue({ url: proxyOrigin + requested.pathname + requested.search });
  });
  const compressed = await download(page, () => panel.getByRole('button', { name: '下载阅读打印版 HTML', exact: true }).click());
  assert.match(compressed.body, /@media print/);
  await page.unroute('**/api/web/exports/**');

  await panel.getByRole('button', { name: 'Markdown (.md)', exact: true }).click();
  let downloads = 0; page.on('download', () => downloads++);
  await page.route('**/api/web/exports/**', async route => {
    const response = await route.fetch(), bytes = Buffer.from(await response.body());
    bytes[0] ^= 1;
    await route.fulfill({ response, body: bytes });
  });
  await panel.getByRole('button', { name: '下载 Markdown', exact: true }).click();
  await panel.getByRole('alert').waitFor();
  assert.equal(downloads, 0, 'modified bytes are not saved');
  assert.match(await panel.getByRole('alert').textContent(), /下载未完成/);
});

test('Session login preserves read/write, exports and opens inline HTML before logout', async t => {
  const password = 'browser-session-test-password';
  const origin = await startService(t, { STH_PUBLIC_ORIGIN: 'https://sth.example.test', STH_WEB_PASSWORD: password });
  const authorization = 'Basic ' + Buffer.from('sth:' + password).toString('base64');
  const f = await seedWriting(origin, { authorization });
  const { page, context } = await open(t, origin);
  await page.goto(`/projects/${f.projectId}?step=export`);
  await page.getByLabel('工作区密码').waitFor();
  await screenshot(page, 'desktop', 'workspace-login');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();

  const diaries = (await f.invoke('diary.list', {})).items;
  await page.goto(`/diaries/${diaries[0].noteId}`);
  const editor = page.locator('.prose-sth');
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+End');
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/web/invoke')
      && response.request().postDataJSON()?.operationId === 'diary.revise' && response.status() === 200),
    page.keyboard.type('登录会话下保存的修改。'),
  ]);
  assert.match((await f.invoke('diary.read', { noteId: diaries[0].noteId })).body, /登录会话下保存的修改/);

  await page.goto(`/projects/${f.projectId}?step=export`);
  const exportPanel = page.locator('[data-readable-export]');
  await exportPanel.getByText(/3 章 · 3 场已采用正文/).waitFor();
  await exportPanel.getByRole('button', { name: '阅读打印版 (.html)', exact: true }).click();
  const result = await download(page, () => exportPanel.getByRole('button', { name: '下载阅读打印版 HTML', exact: true }).click());
  assert.match(result.body, /@media print/);
  const inlineResponse = context.waitForEvent('response', response => response.url().includes('disposition=inline'));
  const popupEvent = context.waitForEvent('page');
  await exportPanel.getByRole('link', { name: '在新标签页打开阅读 / 打印', exact: true }).click();
  const [popup, response] = await Promise.all([popupEvent, inlineResponse]);
  await popup.getByRole('heading', { name: '第三声以后', exact: true }).waitFor();
  assert.equal(response.headers()['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.equal(await popup.evaluate(() => window.opener), null);

  await page.goto('/settings');
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await page.getByLabel('工作区密码').waitFor();
  assert.deepEqual(await page.evaluate(async () => fetch('/api/web/session').then(response => response.json())),
    { authRequired: true, authenticated: false, mode: 'none' });
});

test('Real fingerprint conflict shows refresh and never starts a broken download', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin, undefined, true);
  await page.goto(`/projects/${f.projectId}?step=export`);
  const panel = page.locator('[data-readable-export]');
  await panel.getByText(/3 章 · 3 场已采用正文/).waitFor();
  await f.invoke('project.profile.revise', { projectId: f.projectId, expectedRevision: 0, summary: '准备之后的改动' });
  let count = 0; page.on('download', () => count++);
  const conflict = page.waitForResponse(response => response.url().includes('/api/web/exports/') && response.status() === 409);
  await panel.getByRole('button', { name: '下载 Markdown', exact: true }).click();
  assert.equal((await (await conflict).json()).code, 'readable_changed');
  await panel.getByText('内容已更新，请刷新导出预览后重新下载。', { exact: true }).waitFor();
  assert.equal(count, 0);
  await panel.getByRole('button', { name: '刷新导出预览', exact: true }).click();
  const result = await download(page, () => panel.getByRole('button', { name: '下载 Markdown', exact: true }).click());
  assert.match(result.body, /准备之后的改动/);
});

test('Unsaved source edits clearly export the saved revision and preserve the local draft', async t => {
  const origin = await startService(t), f = await seedWriting(origin), { page } = await open(t, origin);
  await page.goto(`/sources/${f.sources.ferry.sourceId}`);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const body = page.locator('textarea');
  await body.fill('尚未保存的本地正文，不能进入导出。');
  const result = await download(page, () => page.getByRole('button', { name: /导出 Markdown/ }).click());
  await page.getByText('仅导出已保存的内容', { exact: true }).waitFor();
  assert.match(result.body, /北港末班渡船/); assert.doesNotMatch(result.body, /尚未保存的本地正文/);
  assert.equal(await body.inputValue(), '尚未保存的本地正文，不能进入导出。');
  assert.equal((await f.invoke('source.read', { sourceId: f.sources.ferry.sourceId })).revision, 1);
});
