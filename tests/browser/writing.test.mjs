// 读写页浏览器回归：真实服务 + 隔离数据库，用真实键盘和指针事件验证交互与后端写入。
// 覆盖原型回归（.pai/temp/flow3.mjs）的全部路径，外加保存冲突、结果不明后查回执、采用时场景修订冲突。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertFitsViewport, screenshot, startService } from './harness.mjs';
import { seedWriting, webInvoke } from './writing-fixture.mjs';

for (const width of [1280, 390]) test(`作品页采用稿：修订、重开、另存与冲突保护 ${width}`, async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '第三声以后' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId, title: '雾港' });
  const { sceneId } = scene;
  const { noteId, revision } = await invoke('diary.create', { body: '渡口的灯亮了。' });
  const draft = await invoke('draft.create', { sceneId, sceneRevision: scene.revision, title: '雾港', body: '渡口的灯亮了。', records: [{ noteId, revision }] });
  const adopted = await invoke('scene.adopt', { sceneId, expectedRevision: scene.revision, draftId: draft.draftId, draftRevision: draft.revision });
  const browser = await launch(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width, height: 844 } });
  page.setDefaultTimeout(8000);
  await page.goto(`/projects/${projectId}?step=story&focusKind=scene&focusId=${sceneId}`);
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  const status = page.locator('[data-story-revision]');
  const edit = async (text, op) => {
    const response = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === op);
    await prose.press('Control+a');
    await page.keyboard.insertText(text);
    await prose.press('Tab');
    return (await (await response).json()).result;
  };
  await status.getByText('采用稿 · 修订 1').waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  await button('专注写作').press('Enter');
  await button('退出专注').waitFor();
  assert.equal(await page.locator('[data-workbench] > nav').isVisible(), false);
  assert.equal(await page.locator('[data-project-identity]').isVisible(), false);
  await button('主题与排版').click();
  await button('深色').click();
  await button('大').click();
  await button('舒展').click();
  await button('窄').click();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(await prose.locator('p').first().evaluate(p => getComputedStyle(p).fontSize), '20px');
  await assertFitsViewport(page);
  await screenshot(page, String(width), 'focus-night');
  await prose.press('Escape');
  await button('专注写作').waitFor();
  const revised = await edit('船靠岸了。', 'draft.revise');
  assert.equal(revised.revision, 2);
  await status.getByText('候选稿 · 修订 2').waitFor();
  await button('修订与审阅').click();
  await page.getByRole('dialog').getByText('修订 1', { exact: true }).waitFor();
  await page.getByLabel('审阅意见').fill('请保留渡口的灯。');
  await button('退回修改').click();
  await page.getByText('已退回待讨论，定稿未变。').waitFor();
  const review = await invoke('provenance.activity.list', { resourceKind: 'draft', resourceId: draft.draftId });
  assert.equal(review.states[0].reviewStatus, 'discuss');
  assert.equal(review.states[0].reviewNote, '请保留渡口的灯。');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.goto('/');
  await page.locator('[data-today-section="review"] a[href*="focusKind=draft"]').first().click();
  await status.getByText('候选稿 · 修订 2').waitFor();
  assert.equal(await prose.innerText(), '船靠岸了。');
  await page.goto('/');
  await page.getByRole('button', { name: '继续阅读：第三声以后' }).click();
  await status.getByText('采用稿 · 修订 1').waitFor();
  await page.reload();
  await status.getByText('采用稿 · 修订 1').waitFor();
  await status.locator('[data-last-editor]').waitFor();
  assert.equal(await prose.innerText(), draft.body);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'night');
  await button('主题与排版').click();
  await button('阅读').click();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await assertFitsViewport(page);
  await screenshot(page, String(width), 'adopted-prose');
  const fork = await edit('她提着灯走向渡口。', 'draft.create');
  assert.notEqual(fork.draftId, draft.draftId);
  assert.equal(fork.records[0].noteId, noteId);
  assert.equal((await invoke('draft.read', { draftId: draft.draftId })).body, revised.body);
  assert.deepEqual((await invoke('scene.read', { sceneId })).adopted, adopted.adopted);
  await invoke('draft.revise', { draftId: fork.draftId, expectedRevision: fork.revision, body: '另一端的修改。' });
  await edit('本地改动。', 'draft.revise');
  await page.getByLabel('最新正文，只读').waitFor();
  assert.equal(await prose.innerText(), '本地改动。');
  await page.getByRole('button', { name: '改用最新版本' }).press('Enter');
  assert.equal(await prose.innerText(), '另一端的修改。');
});
import { readFile } from 'node:fs/promises';
import { freeLanPort, lanAddress } from '../lan-fixture.mjs';

test('Readable export: keyboard menu downloads draft and diary and restores editor focus', async t => {
  const origin = await startService(t), f = await seedWriting(origin), browser = await launch(t);
  const diaries = (await f.invoke('diary.list', {})).items;
  const { page } = await open(t, browser, origin, `/drafts/${f.drafts.d1.draftId}?revision=1`);
  for (const path of [`/drafts/${f.drafts.d1.draftId}?revision=1`, `/diaries/${diaries[0].noteId}`]) {
    await page.goto(path);
    await page.getByRole('button', { name: '稿件与版本', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: '导出 Markdown', exact: true }).focus();
    const pending = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const file = await pending;
    assert.equal(await file.failure(), null);
    assert.match(await readFile(await file.path(), 'utf8'), /修订 1/);
    await page.waitForFunction(() => document.activeElement?.closest('[data-col="editor"]'));
    assert.equal(new URL(page.url()).pathname, new URL(path, origin).pathname);
  }
});

test('LAN HTTP: two browser sessions share revisions, keyboard save and selectable copy fallback', async t => {
  const ip = lanAddress();
  if (!ip) return t.skip('No private IPv4 interface for the non-loopback browser test');
  const port = await freeLanPort(), origin = `http://${ip}:${port}`, password = 'lan-browser-fixture';
  await startService(t, { STH_PORT: String(port), STH_LAN_ORIGIN: origin, STH_WEB_PASSWORD: password });
  const auth = 'Basic ' + Buffer.from('sth:' + password).toString('base64');
  async function op(operationId, input) {
    const response = await fetch(origin + '/api/web/invoke', { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth, origin },
      body: JSON.stringify({ operationId, input, stepId: crypto.randomUUID() }) });
    const value = await response.json(); assert.equal(response.status, 200, JSON.stringify(value)); return value.result;
  }
  const diary = await op('diary.create', { title: '局域网日记', diaryDate: '2026-12-08', body: '第一台电脑的初稿。' });
  const project = await op('project.create', { title: '局域网共同作品' });
  await op('character.create', { projectId: project.projectId, name: '林舟', persona: '守灯人' });
  const browser = await chromium.launch({ channel: 'msedge', args: ['--no-proxy-server'] });
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } })));
  t.after(() => browser.close());
  const pages = await Promise.all(contexts.map(context => context.newPage())), errors = [];
  for (const page of pages) { page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(10000); }
  const [a, b] = pages;
  await Promise.all(pages.map(async page => {
    await page.goto(`/diaries/${diary.noteId}`);
    await page.getByLabel('工作区密码').fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.locator('.prose-sth').waitFor();
  }));
  assert.deepEqual(await a.evaluate(() => [isSecureContext, typeof crypto.randomUUID, typeof crypto.getRandomValues, typeof navigator.clipboard]), [false, 'undefined', 'function', 'undefined']);
  const editor = a.locator('.prose-sth');
  await editor.locator('p').first().click(); await a.keyboard.press('Control+End');
  await Promise.all([
    a.waitForResponse(response => response.url().endsWith('/api/web/invoke') && response.request().postDataJSON()?.operationId === 'diary.revise' && response.status() === 200),
    a.keyboard.type('局域网键盘续写。'),
  ]);
  assert.match((await op('diary.read', { noteId: diary.noteId })).body, /局域网键盘续写/);
  // B retains revision 1. Its save must keep the draft instead of overwriting A.
  await b.locator('.prose-sth p').first().click(); await b.keyboard.press('Control+End');
  await Promise.all([
    b.waitForResponse(response => response.url().endsWith('/api/web/invoke') && response.status() === 409),
    b.keyboard.type('另一台电脑尚未刷新的草稿。'),
  ]);
  assert.match(await b.locator('.prose-sth').innerText(), /尚未刷新的草稿/);
  assert.doesNotMatch((await op('diary.read', { noteId: diary.noteId })).body, /尚未刷新的草稿/);
  await a.goto(`/vault/${project.projectId}`);
  await a.getByRole('button', { name: /林舟/ }).first().click();
  const inspector = a.locator('[data-vault-inspector]');
  await inspector.getByRole('button', { name: '复制给 Harness', exact: true }).focus();
  await a.keyboard.press('Enter');
  const fallback = inspector.getByLabel('给 Harness 的提示词');
  await fallback.waitFor();
  assert.match(await fallback.inputValue(), /林舟/);
  assert.equal(await fallback.evaluate(el => document.activeElement === el && el.selectionEnd === el.value.length && el.selectionStart === 0), true);
  await screenshot(a, '1280', 'lan-http-copy-fallback');
  assert.deepEqual(errors, []);
});

test('Wave V3：从旧写作页用键盘返回 Vault，搜索与浮层按键不被旧外壳接管', async t => {
  const origin = await startService(t);
  await seedWriting(origin);
  const browser = await launch(t);
  const { page } = await open(t, browser, origin, '/recent');
  await page.getByRole('link', { name: '← 返回工作台' }).focus();
  await page.keyboard.press('Enter');
  // 先回到首页「今天」，再用键盘从「我的作品」打开资产馆。
  await page.locator('[data-today-page]').waitFor();
  await page.getByRole('button', { name: '打开资产馆：第三声以后', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-vault-page]').waitFor();
  await page.getByRole('button', { name: '新增', exact: true }).waitFor();
  // 等作品真正载入：切换作品时资产馆会清空搜索框，过早输入会被清掉。
  await page.getByRole('main', { name: '资产展区' }).getByRole('button', { name: '第三声以后', exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-vault-page] main [aria-busy="true"]'));
  const search = page.locator('[data-vault-search]');
  await page.keyboard.press('/');
  assert.equal(await search.evaluate(el => el === document.activeElement), true);
  await search.fill('雾港来信');
  await search.press('ArrowLeft');
  assert.equal(await search.inputValue(), '雾港来信');
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Control+k');
  assert.equal(await search.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.locator('[data-pane]').count(), 0);
  assert.equal(new URL(page.url()).pathname, '/');
});

test('M4：从读写页进入实体集合再用键盘返回写作', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const { page } = await open(t, browser, origin, '/recent');
  await page.getByRole('treeitem', { name: '角色', exact: true }).click();
  await page.getByRole('link', { name: '实体', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/entities');
  await page.locator('[data-col="editor"]').getByRole('heading', { name: '设定实体', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.closest('[data-col]')?.getAttribute('data-col') === 'lib');
  // 资料库采用 roving tabindex，方向键同时更新逻辑选择与实际焦点；
  // 直接 focus 一个 tabindex=-1 的旧项会被当前选择的焦点同步纠正，不是真实键盘路径。
  for (let i = 0; i < 10 && new URL(page.url()).pathname !== '/diaries'; i++) {
    const selected = await page.locator('[data-col="lib"] [data-current="true"]').textContent();
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(previous => document.querySelector('[data-col="lib"] [data-current="true"]')?.textContent !== previous, selected);
  }
  await page.waitForURL('**/diaries');
  await page.locator('[data-col="list"] [role="option"]').first().waitFor();
  assert.ok((await f.invoke('diary.list', {})).items.length > 0);
});

test('Wave 3：作品总览与独立浏览入口保持键盘导航和精确选中', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const empty = await f.invoke('project.create', { title: '尚无章节的新作品' });
  await f.invoke('entity.create', { projectId: empty.projectId, name: '键盘可达的灯塔', kind: 'location' });
  const browser = await launch(t);
  const { page } = await open(t, browser, origin, '/recent');
  await page.goto(`/settings/projects?projectId=${empty.projectId}`);
  const lib = page.locator('[data-col="lib"]');
  await page.getByRole('heading', { name: '创作就绪清单', exact: true }).waitFor();
  assert.equal(await lib.locator('[aria-current="page"]').textContent(), '设置');
  await page.getByRole('tab', { name: '概览与章节', exact: true }).focus();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/recent');
  await page.locator('[data-col="list"] [role="option"]').first().waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.closest('[data-col]')?.getAttribute('data-col') === 'lib');
  await lib.getByRole('button', { name: '新建第一章', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();
  assert.match(await page.getByRole('dialog').textContent(), /尚无章节的新作品/);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.textContent === '新建第一章');
  await lib.getByRole('treeitem', { name: '角色', exact: true }).click();
  await page.waitForURL('**/characters');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.closest('[data-col]')?.getAttribute('data-col') === 'lib');
  for (const [path, label] of [['/sources', '资料'], ['/entities', '设定实体'], ['/research', '研究']]) {
    await page.keyboard.press('ArrowDown');
    await page.waitForURL(`**${path}`);
    await page.waitForFunction(label => document.activeElement?.textContent === label, label);
    assert.equal(await lib.locator('[aria-current="page"]').textContent(), label);
    assert.equal(await lib.locator('[aria-selected="true"]').count(), 1);
  }
  await page.keyboard.press('ArrowUp');
  await page.waitForURL('**/entities');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('[data-col]')?.getAttribute('data-col') === 'editor');
});

async function launch(t) {
  for (const options of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      const browser = await chromium.launch(options);
      t.after(() => browser.close());
      return browser;
    } catch { /* 换下一个浏览器 */ }
  }
  throw new Error('No Chromium browser is available');
}

async function open(t, browser, origin, path, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ baseURL: origin, viewport });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  const violations = [];
  const network = [];
  const startedAt = Date.now();
  page.on('request', r => {
    let operationId;
    try { operationId = r.postDataJSON()?.operationId; } catch { /* 非 JSON 请求 */ }
    network.push({ at: Date.now() - startedAt, event: 'request', method: r.method(), url: r.url(), operationId });
  });
  page.on('response', r => network.push({ at: Date.now() - startedAt, event: 'response', status: r.status(), url: r.url() }));
  page.on('requestfailed', r => network.push({ at: Date.now() - startedAt, event: 'failed', url: r.url(), error: r.failure()?.errorText }));
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.exposeFunction('__recordCspViolation', detail => violations.push(detail));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => {
      void window.__recordCspViolation({ sourceFile: e.sourceFile, line: e.lineNumber, column: e.columnNumber,
        directive: e.violatedDirective, blockedURI: e.blockedURI, sample: e.sample });
    });
  });
  t.after(() => assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'uncaught browser errors and CSP violations'));
  try {
    await page.goto(path);
    // 手机和平板深链接可能只显示正文或资料库，不能要求被裁掉的列表元素“可见”
    if (await page.evaluate(() => matchMedia('(width < 64rem)').matches)) {
      await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0));
    }
    else await page.locator('[data-col="list"] [role="option"]').first().waitFor();
    return helpers(page);
  } catch (error) {
    // ready 失败必须留下现场：不能只凭 timeout 推断是慢、CSP、导航还是接口问题
    const state = await page.evaluate(() => ({
      readyState: document.readyState,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      activeElement: document.activeElement?.outerHTML,
      dom: document.documentElement.outerHTML,
    })).catch(evaluationError => ({ evaluationError: String(evaluationError) }));
    throw new Error(`Page ready failed: ${path}\n${JSON.stringify({ url: page.url(), viewport: page.viewportSize(), state, errors, violations, network }, null, 2)}`, { cause: error });
  }
}

function helpers(page) {
  const ev = fn => page.evaluate(fn);
  const h = {
    page,
    wait: ms => page.waitForTimeout(ms),
    ev,
    h1: () => ev(() => document.querySelector('[data-col="editor"] h1')?.textContent?.trim()),
    firstP: () => ev(() => document.querySelector('.prose-sth p')?.textContent ?? ''),
    editable: () => ev(() => document.querySelector('.prose-sth')?.getAttribute('contenteditable') === 'true'),
    selTitle: () => ev(() => document.querySelector('[data-col="list"] [data-current="true"] h3')?.textContent?.trim()),
    active: () => ev(() => {
      const a = document.activeElement;
      return { col: a?.closest('[data-col]')?.dataset.col, tag: a?.tagName, label: a?.getAttribute('aria-label') || a?.textContent?.trim().slice(0, 16) };
    }),
    row: name => page.locator('[data-col="list"] [role="option"]', { hasText: name }).first(),
    lib: name => page.locator('[data-col="lib"] [role="treeitem"]', { hasText: name }).first(),
    unsavedDot: () => ev(() => !!document.querySelector('[data-col="editor"] h1 [role="status"]')),
    tags: () => ev(() => [...document.querySelectorAll('[data-col="list"] [role="option"]')].map(r => `${r.querySelector('h3')?.textContent.trim()}:${r.querySelector('span.inline-block')?.textContent ?? ''}`)),
    async menu(item) {
      await page.getByRole('button', { name: '稿件与版本' }).click();
      await page.waitForTimeout(200);
      if (item) await page.getByRole('menuitem', { name: item }).click();
    },
    /** 第 n 个有字的行（空行不算） */
    line: n => page.locator('.prose-sth p').filter({ hasText: /\S/ }).nth(n),
    async edit(text, nth = 0) {
      await h.line(nth).click();
      await page.keyboard.type(text);
    },
    /** 等这份稿件的保存落地：标题旁的未保存小点消失 */
    async saved() { await page.waitForFunction(() => !document.querySelector('[data-col="editor"] h1 [role="status"]'), null, { timeout: 6000 }); },
  };
  return h;
}

test('读写页：键盘、编辑保存、采用、比稿、首稿、浮层焦点', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const api = f.invoke;
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page, wait, active, row } = x;
  await screenshot(page, 'desktop', 'writing-chapter');

  await t.test('打开章节：列表按场景分组，正文显示第一份候选', async () => {
    assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '渡口');
    assert.deepEqual(await x.ev(() => [...document.querySelectorAll('[data-col="list"] [role="group"]')].map(g => g.getAttribute('aria-label'))), ['栈桥', '渡口', '售票亭', '素材']);
    assert.equal(await x.h1(), '栈桥');
    assert.ok((await x.firstP()).startsWith('栈桥是新修的'));
  });

  await t.test('键盘移动与实际焦点同步', async () => {
    await row('候选 1').click(); // 栈桥 · 候选 1
    await row('阿舟站在栈桥边').click();
    await page.keyboard.press('ArrowDown');
    assert.equal((await active()).col, 'list');
    assert.equal(await x.selTitle(), '候选 2');
    await page.keyboard.press('Enter');
    assert.equal((await active()).col, 'editor');
    await page.keyboard.press('ArrowRight');
    assert.equal((await active()).col, 'panel');
    await page.keyboard.press('ArrowDown');
    assert.equal(await x.ev(() => document.querySelector('[data-col="panel"] [role="tab"][data-state="active"]')?.getAttribute('aria-label')), '依据', '面板 ↓ 只切一格');
    await page.keyboard.press('ArrowLeft');
    assert.equal((await active()).col, 'editor');
  });

  await t.test('编辑中换稿：正文跟着换，编辑结束，旧稿已提交', async () => {
    await x.edit('甲');
    assert.ok(await x.editable());
    await row('十点。船没来').click();
    await wait(150);
    assert.ok((await x.firstP()).startsWith('十点。船没来'));
    assert.ok(!(await x.editable()));
    await x.edit('');
    assert.ok(await x.editable(), '新稿可以编辑');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-col="list"] [role="option"] .text-brand'), null, { timeout: 6000 });
    const d2 = await api('draft.read', { draftId: f.drafts.d2.draftId });
    assert.equal(d2.revision, 2);
    assert.ok(d2.body.includes('甲'));
    assert.ok(d2.body.includes('\n\n'), '保存时保留原来的段落分隔');
  });

  await t.test('1.1 秒内连续编辑两稿：两稿各自保存', async () => {
    await row('末班船要到十点').click();
    await x.edit('乙');
    await row('十点。船没来').click();
    await x.edit('丙');
    assert.ok(await x.unsavedDot(), '未保存时标题旁出现小点');
    await screenshot(page, 'desktop', 'writing-editing');
    await x.saved();
    await page.keyboard.press('Escape');
    const [d2, d3] = await Promise.all([api('draft.read', { draftId: f.drafts.d2.draftId }), api('draft.read', { draftId: f.drafts.d3.draftId })]);
    assert.equal(d2.revision, 3);
    assert.ok(d2.body.includes('乙'));
    assert.equal(d3.revision, 2);
    assert.ok(d3.body.includes('丙'));
    await page.getByRole('tab', { name: '概览' }).click();
    await row('十点。船没来').click();
    assert.ok((await x.ev(() => [...document.querySelectorAll('[data-col="panel"] dl div')].find(d => d.textContent.includes('修订'))?.textContent))?.includes('2'));
  });

  await t.test('焦点在按钮上按 Enter 交给按钮', async () => {
    await page.getByRole('button', { name: '快速打开' }).focus();
    await page.keyboard.press('Enter');
    await wait(250);
    assert.ok(await x.ev(() => !!document.querySelector('[role="dialog"] input')));
    await page.keyboard.press('Escape');
    await wait(300);
  });

  await t.test('采用：确认框写明前后修订，确认后写入场景', async () => {
    await row('末班船要到十点').click();
    await x.menu('采用此稿…');
    await page.getByRole('alertdialog').waitFor();
    const dlg = await x.ev(() => document.querySelector('[role="alertdialog"]')?.textContent);
    assert.ok(dlg.includes('候选 1 · 修订 1') && dlg.includes('候选 2 · 修订 3'), dlg);
    await screenshot(page, 'desktop', 'writing-adopt');
    await wait(100);
    assert.equal((await active()).label, '采用', '确认框默认聚焦主操作');
    await page.keyboard.press('Enter');
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    const scene = await api('scene.read', { sceneId: f.scenes.ferry });
    assert.deepEqual([scene.adopted.draftId, scene.adopted.revision], [f.drafts.d2.draftId, 3]);
    const tags = await x.tags();
    assert.ok(tags.includes('候选 2:采用稿') && tags.includes('候选 1:'), JSON.stringify(tags));
  });

  await t.test('比稿：Shift+↓ 并排，Esc 退出', async () => {
    await row('末班船要到十点').click();
    await page.keyboard.press('Shift+ArrowDown');
    await wait(200);
    assert.equal(await x.ev(() => document.querySelectorAll('.cmp-sth').length), 2);
    await screenshot(page, 'desktop', 'writing-compare');
    await page.keyboard.press('Escape');
    assert.equal(await x.ev(() => document.querySelectorAll('.cmp-sth').length), 0);
  });

  await t.test('专注模式：隐藏的三栏 inert；→ 退出专注并进面板', async () => {
    await page.locator('[data-col="editor"] article').click({ position: { x: 30, y: 30 } });
    await page.getByRole('button', { name: '专注' }).click();
    await wait(300);
    assert.equal(await x.ev(() => document.querySelectorAll('[inert]').length), 3);
    await page.locator('[data-col="editor"] article').focus();
    await page.keyboard.press('ArrowRight');
    await wait(300);
    assert.ok(await x.ev(() => document.querySelector('[data-col="panel"]').getBoundingClientRect().width > 100));
    assert.equal((await active()).col, 'panel');
  });

  await t.test('空场景首稿：只替换占位，输入后在后端建稿', async () => {
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await row('开始写第一稿').click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await wait(250);
    assert.ok(await x.editable(), '空场景 ↩ 直接落笔');
    await page.keyboard.type('售票亭的窗是绿色的。');
    await x.saved();
    await page.keyboard.press('Escape');
    const rows = await x.ev(() => document.querySelector('[data-col="list"] [role="group"][aria-label="售票亭"]')?.querySelectorAll('[role="option"]').length);
    assert.equal(rows, 1);
    assert.ok((await x.firstP()).includes('售票亭的窗是绿色的'));
    const { items } = await api('draft.list', { sceneId: f.scenes.booth });
    assert.equal(items.length, 1);
    assert.equal((await api('draft.read', { draftId: items[0].draftId })).body, '售票亭的窗是绿色的。');
    // 建稿后继续写，改的是同一份稿件
    await x.edit('窗台上有灰。');
    await x.saved();
    await page.keyboard.press('Escape');
    const after = await api('draft.list', { sceneId: f.scenes.booth });
    assert.equal(after.items.length, 1);
    assert.equal(after.items[0].revision, 2);
  });

  await t.test('采用稿改出新修订后可以再次采用', async () => {
    await row('末班船要到十点').click();
    await x.edit('丁');
    await page.keyboard.press('Escape');
    await x.saved();
    await x.menu();
    const label = await x.ev(() => [...document.querySelectorAll('[role="menuitem"]')].find(m => m.textContent.includes('采用'))?.textContent.trim());
    assert.equal(label, '采用修订 4…');
    await page.getByRole('menuitem', { name: '采用修订 4…' }).click();
    await page.getByRole('alertdialog').waitFor();
    const dlg = await x.ev(() => document.querySelector('[role="alertdialog"]')?.textContent);
    assert.ok(dlg.includes('候选 2 · 修订 3') && dlg.includes('候选 2 · 修订 4'), dlg);
    await page.keyboard.press('Control+k');
    await wait(250);
    assert.ok(!(await x.ev(() => !!document.querySelector('[role="dialog"] input'))), '确认框打开时 Ctrl K 无效');
    await page.keyboard.press('Enter');
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    assert.equal((await api('scene.read', { sceneId: f.scenes.ferry })).adopted.revision, 4);
    assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '渡口');
    assert.equal(await x.h1(), '渡口');
  });

  await t.test('编辑中焦点离开正文会结束编辑；Tab 到列表行后 ↩ 进入正文', async () => {
    await page.locator('.prose-sth p').first().click();
    assert.ok(await x.editable());
    await page.getByRole('tab', { name: '判断' }).focus();
    await wait(150);
    assert.ok(!(await x.editable()));
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
    await wait(150);
    assert.equal((await active()).col, 'lib');
    await row('十点。船没来').focus();
    await wait(150);
    await page.keyboard.press('Enter');
    await wait(150);
    assert.equal((await active()).col, 'editor');
  });

  await t.test('「查看修订与字数」后焦点在面板；正文焦点可见', async () => {
    await x.menu('查看修订与字数');
    await wait(300);
    assert.equal((await active()).col, 'panel');
    await page.keyboard.press('ArrowLeft');
    await wait(300);
    const ring = await x.ev(() => getComputedStyle(document.querySelector('[data-col="editor"] article')).boxShadow);
    assert.ok(ring && ring !== 'none', ring);
  });

  await t.test('采用确认框取消或确认后焦点不在 body', async () => {
    await row('十点。船没来').click();
    for (const act of ['取消', '采用']) {
      await x.menu(/采用/);
      await page.getByRole('alertdialog').waitFor();
      await page.getByRole('button', { name: act, exact: true }).click();
      await wait(450);
      const a = await active();
      assert.ok(a.tag !== 'BODY' && a.col, `${act}: ${JSON.stringify(a)}`);
    }
  });

  await t.test('Ctrl K 打开素材后焦点在正文；Esc 取消回到原处', async () => {
    for (let i = 0; i < 4; i++) {
      const from = i % 2 ? '[data-col="panel"] [role="tab"][data-state="active"]' : '[data-col="lib"] [data-current="true"]';
      await page.locator(from).focus();
      await wait(120);
      await page.keyboard.press('Control+k');
      await wait(250);
      await page.keyboard.type('北港');
      await wait(100);
      await page.keyboard.press('Enter');
      await wait(500);
      assert.equal((await active()).col, 'editor', `第 ${i + 1} 次`);
      assert.equal(await x.h1(), '北港渡船');
    }
    await page.locator('[data-col="lib"] [data-current="true"]').focus();
    await wait(120);
    await page.keyboard.press('Control+k');
    await wait(250);
    await page.keyboard.press('Escape');
    await wait(450);
    assert.equal((await active()).col, 'lib');
  });

  await t.test('长列表：滚到底直接点底部行，不被拉回', async () => {
    await x.lib('渡口').click();
    await wait(300);
    await row('栈桥是新修的').click();
    await page.keyboard.press('Enter');
    await wait(200);
    await page.setViewportSize({ width: 1440, height: 560 });
    await wait(300);
    const vp = page.locator('[data-col="list"] [data-slot="scroll-area"]').first();
    await vp.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await wait(200);
    const before = await vp.evaluate(el => el.scrollTop);
    const box = await row('渡轮时刻表 1987').boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    await wait(80);
    const mid = await vp.evaluate(el => el.scrollTop);
    await page.mouse.up();
    await wait(250);
    assert.ok(before > 0 && Math.abs(mid - before) < 2, `before=${before} mid=${mid}`);
    assert.equal(await x.h1(), '渡轮时刻表 1987');
    await page.setViewportSize({ width: 1440, height: 900 });
    await wait(300);
  });

  await t.test('阅读态拖选：保留选区不进入编辑；再单击选区内部进入编辑', async () => {
    await row('十点。船没来').click();
    await wait(150);
    const p0 = await page.locator('.prose-sth p').first().boundingBox();
    await page.mouse.move(p0.x + 4, p0.y + 10);
    await page.mouse.down();
    await page.mouse.move(p0.x + 120, p0.y + 10, { steps: 6 });
    await page.mouse.up();
    await wait(200);
    assert.ok(!(await x.editable()));
    assert.ok((await x.ev(() => getSelection()?.toString() ?? '')).length > 0);
    await page.mouse.click(p0.x + 60, p0.y + 10);
    await wait(200);
    assert.ok(await x.editable());
    await page.keyboard.type('戊');
    assert.ok((await x.firstP()).includes('戊'));
    await page.keyboard.press('Escape');
    await wait(150);
    const p1 = await x.line(1).boundingBox();
    await page.mouse.move(p0.x + 4, p0.y + 10);
    await page.mouse.down();
    await page.mouse.move(p1.x + 80, p1.y + 10, { steps: 6 });
    await page.mouse.up();
    await wait(200);
    assert.ok(!(await x.editable()) && (await x.ev(() => getSelection()?.toString().length ?? 0)) > 0, '跨段拖选');
    await page.mouse.click(p0.x + 30, p0.y + 10);
    await wait(200);
    assert.ok(await x.editable());
    await page.keyboard.press('Escape');
    await x.saved();
  });

  await t.test('连续两次 Ctrl K：焦点落在第二次的目的地', async () => {
    await page.locator('[data-col="lib"] [data-current="true"]').focus();
    await wait(120);
    for (const q of ['北港', '时刻表']) {
      await page.keyboard.press('Control+k');
      await wait(150);
      await page.keyboard.type(q);
      await wait(80);
      await page.keyboard.press('Enter');
      await wait(120);
    }
    await wait(500);
    assert.equal((await active()).col, 'editor');
    assert.equal(await x.h1(), '渡轮时刻表 1987');
  });

  await t.test('矮窗口：资料库键盘移动后当前项在可视区内', async () => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await wait(300);
    await x.lib('最近写过').click();
    await wait(300);
    // 资料库顺序：最近写过 → 日记 → 作品总览 → 雾港 → 渡口 → 回声。
    // 总览是独立导航项；4 次 ↓ 仍验证渡口的实际焦点和滚动可见性。
    for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowDown'); await wait(80); }
    await wait(400);
    const vis = await x.ev(() => {
      const el = document.querySelector('[data-col="lib"] [data-current="true"]');
      const vp = el.closest('[data-slot="scroll-area"]') ?? el.parentElement;
      const a = el.getBoundingClientRect(); const b = vp.getBoundingClientRect();
      return { label: el.textContent.trim(), inside: a.top >= b.top - 1 && a.bottom <= b.bottom + 1 };
    });
    assert.equal(vis.label.replace(/\s+/g, ''), '渡口3幕', '键盘移动落在渡口');
    assert.ok(vis.inside, JSON.stringify(vis));
    assert.equal((await active()).col, 'lib');
    await page.setViewportSize({ width: 1440, height: 900 });
    await wait(300);
  });

  await t.test('? 打开键盘说明；资料库 ↑ 焦点跟随', async () => {
    await x.lib('渡口').click();
    await wait(300);
    await page.locator('[data-col="editor"] article').focus();
    await page.mouse.move(700, 600);
    await page.keyboard.press('?');
    await wait(250);
    assert.ok(await x.ev(() => document.querySelector('[role="dialog"]')?.textContent.includes('键盘操作')));
    await page.keyboard.press('Escape');
    await wait(300);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await wait(150);
    assert.equal((await active()).col, 'lib', '← ← 后逻辑与实际焦点都在资料库');
    await page.keyboard.press('ArrowUp');
    await wait(200);
    const cur = await x.ev(() => document.querySelector('[data-col="lib"] [data-current="true"]')?.textContent?.trim());
    assert.equal((cur ?? '').replace(/\s+/g, ''), '雾港1幕', '↑ 选中了上一项');
    assert.equal((await active()).col, 'lib', '↑ 焦点跟随选中项');
  });
});

test('资料库创建菜单：不改变 data-nav 顺序，键盘打开、取消与提交后焦点可继续写作', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const { page } = await open(t, browser, origin, '/recent');
  const lib = page.locator('[data-col="lib"]');
  const before = await lib.locator('[data-nav]').allTextContents();
  const trigger = lib.getByRole('button', { name: '新建作品或章节' });
  assert.equal(await trigger.getAttribute('data-nav'), null);
  assert.equal(await trigger.evaluate(el => !!el.closest('[role="tree"]')), false);
  await lib.getByRole('treeitem', { name: '最近写过', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  await page.waitForURL('**/diaries');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.querySelector('[data-col="lib"] [data-current="true"]')?.textContent === '作品总览');
  await page.keyboard.press('ArrowDown');
  await page.waitForURL(`**/chapters/${f.chapters.fog}`);
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: '新建作品', exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '新建作品', exact: true });
  await dialog.getByLabel('作品名称').fill('不提交');
  await page.keyboard.press('Control+k');
  assert.equal(await page.getByRole('dialog').count(), 1, 'creation blocks global command palette');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '新建作品或章节');
  assert.deepEqual(await lib.locator('[data-nav]').allTextContents(), before);

  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: '新建章节', exact: true }).focus();
  await page.keyboard.press('Enter');
  const title = page.getByRole('dialog').getByLabel('章节名称');
  await title.fill('键盘新章节');
  await title.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  assert.equal((await f.invoke('chapter.list', { projectId: f.projectId })).items.length, 3, 'IME confirmation is not a submit');
  const response = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'chapter.create');
  await title.press('Enter');
  const chapter = (await (await response).json()).result;
  await page.waitForURL(`**/chapters/${chapter.chapterId}`);
  await page.waitForFunction(() => document.activeElement?.closest('[data-col="list"]'));
  // 样板作品已有全书素材，新章默认焦点在第一条素材；Shift+Tab 回到章工具栏。
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').getAttribute('aria-label'), '在这一章新建一幕');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/scenes/*');
  await page.getByRole('group', { name: '新的一幕' }).waitFor();
  assert.equal((await f.invoke('chapter.read', { chapterId: chapter.chapterId })).sceneCount, 1);
});

test('读写页：本稿面板读真实数据，对照稿提交任务', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const plan = await f.invoke('generation.plans.create', { title: '长文 · 稳定', executor: 'openai-compatible', provider: 'none', model: 'test-model', parameters: {} });
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('阿舟站在栈桥边').click();
  const panel = page.locator('[data-col="panel"]');

  await page.getByRole('tab', { name: '依据' }).click();
  await panel.getByText('北港末班渡船是晚上十点。').waitFor();
  await page.getByRole('tab', { name: '角色' }).click();
  await panel.getByText('阿舟').first().waitFor();
  await page.getByRole('tab', { name: '判断' }).click();
  await panel.getByText('“十点”是心理时限，不是航运时刻。').waitFor();
  assert.ok(await panel.getByText('末班，二十二时。').isVisible(), '判断列出相反出处');
  await screenshot(page, 'desktop', 'writing-judgments');

  await page.getByRole('tab', { name: '依据' }).click();
  await panel.getByRole('button', { name: '打开' }).first().click();
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] h1')?.textContent?.trim() === '北港渡船');

  await x.lib('渡口').click();
  await x.row('阿舟站在栈桥边').click();
  await page.getByRole('tab', { name: '对照稿' }).click();
  await panel.getByText(plan.title).waitFor();
  await panel.getByRole('button', { name: '生成' }).click();
  await panel.getByText('本幕任务').waitFor();
  const { items } = await f.invoke('generation.batches.list', { limit: 10 });
  assert.equal(items.length, 1, '提交了一个批次');
  const evidence = await f.invoke('generations.evidence.list', { sceneId: f.scenes.ferry, sceneRevision: (await f.invoke('scene.read', { sceneId: f.scenes.ferry })).revision });
  // 准备记录一条，按方案执行的委托记录一条，都指向这一幕；面板只列执行的那条
  assert.deepEqual(evidence.items.map(e => e.generation.mode).sort(), ['current-chat', 'delegation']);
  await page.waitForFunction(() => document.querySelectorAll('[data-col="panel"] li').length === 1, null, { timeout: 5000 })
    .catch(() => assert.fail('委托执行记录列在本幕任务里'));
  await page.waitForTimeout(300);
  assert.equal(await panel.locator('li').count(), 1, '已被委托的准备记录不单列');
  assert.equal((await f.invoke('draft.list', { sceneId: f.scenes.ferry })).items.length, 3, '提交对照稿不改动已有候选');
});

test('读写页：保存冲突保留草稿，作者选择后继续', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('十点。船没来').click();
  // 别处先改了一版
  await f.invoke('draft.revise', { draftId: f.drafts.d3.draftId, expectedRevision: 1, body: '十点。船来了。' });
  await x.edit('己');
  const alert = page.getByRole('alert');
  await alert.waitFor({ timeout: 6000 });
  assert.ok((await alert.textContent()).includes('最新是修订 2'));
  assert.ok((await x.firstP()).includes('己'), '本地草稿还在');
  assert.ok((await x.tags()).some(s => s.endsWith(':冲突')));
  await screenshot(page, 'desktop', 'writing-conflict');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '保留我的改动' }).click();
  await x.saved();
  const d3 = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(d3.revision, 3);
  assert.ok(d3.body.includes('己'));

  // 改用最新版本：丢弃本地改动，正文换成别处的版本
  await f.invoke('draft.revise', { draftId: f.drafts.d3.draftId, expectedRevision: 3, body: '十点。雾很大。' });
  await x.edit('庚');
  await alert.waitFor({ timeout: 6000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '改用最新版本' }).click();
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent === '十点。雾很大。');
  assert.ok(!(await x.unsavedDot()));
  assert.equal((await f.invoke('draft.read', { draftId: f.drafts.d3.draftId })).revision, 4);
});

test('读写页：保存响应丢失后先查回执，不重复建修订', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  // 第一次 draft.revise 请求送到后端，但响应在回程丢失
  let dropped = 0;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (body.operationId === 'draft.revise' && dropped === 0) {
      dropped++;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  const receipts = [];
  page.on('request', r => { if (r.url().endsWith('/api/web/receipt')) receipts.push(r.postDataJSON()); });
  await x.row('十点。船没来').click();
  await x.edit('辛');
  await x.saved();
  assert.equal(dropped, 1);
  assert.equal(receipts.length, 1, '响应丢失后先查回执');
  assert.equal(receipts[0].operationId, 'draft.revise');
  const d3 = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(d3.revision, 2, '只产生一个新修订');
  assert.ok(d3.body.includes('辛'));
  // 下一次保存以回执里的修订号为基础，不会误报冲突
  await x.edit('壬');
  await x.saved();
  assert.equal((await f.invoke('draft.read', { draftId: f.drafts.d3.draftId })).revision, 3);
  assert.equal(await page.getByRole('alert').count(), 0);
});

test('读写页：采用时场景已在别处更新，确认框刷新后再确认', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('十点。船没来').click();
  await x.menu('采用此稿…');
  await page.getByRole('alertdialog').waitFor();
  // 确认框打开期间，别处采用了候选 2
  const scene = await f.invoke('scene.read', { sceneId: f.scenes.ferry });
  await f.invoke('scene.adopt', { sceneId: f.scenes.ferry, expectedRevision: scene.revision, draftId: f.drafts.d2.draftId, draftRevision: 1 });
  await page.getByRole('button', { name: '采用', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('alert').waitFor();
  assert.ok((await dialog.textContent()).includes('候选 2 · 修订 1'), '确认框显示最新的采用记录');
  assert.equal((await f.invoke('scene.read', { sceneId: f.scenes.ferry })).adopted.draftId, f.drafts.d2.draftId, '冲突时没有覆盖');
  await page.getByRole('button', { name: '采用', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await f.invoke('scene.read', { sceneId: f.scenes.ferry })).adopted.draftId, f.drafts.d3.draftId);
});

test('读写页：最近写过、日记与深链接', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, '/recent');
  const { page } = x;
  assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '最近写过');
  assert.ok((await x.tags()).some(s => s.startsWith('渡口 · 候选 1')));
  await x.lib('日记').click();
  await page.waitForURL('**/diaries');
  await x.row('11 月 28 日').click();
  await x.edit('还是留着。');
  await x.saved();
  const diaries = await f.invoke('diary.list', {});
  assert.ok(diaries.items.find(n => n.title === '11 月 28 日').body.includes('还是留着。'));
  await page.goto(`/drafts/${f.drafts.d3.draftId}`);
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent.startsWith('十点。船没来'));
  assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '渡口');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('[data-col="list"] h2')?.textContent === '日记');
  await page.locator('[data-col="lib"] button', { hasText: '任务' }).click();
  // 阶段四 C 批次已把任务页接回真实列表：/jobs 显示真实任务页而非占位
  await page.waitForFunction(() => location.pathname === '/jobs');
  await page.locator('[data-col="editor"] .page-title', { hasText: /^任务$/ }).waitFor();
});

// ---- 复审补充：保存一致性、导航竞争、分页、段落分隔、空场景对照稿 ----
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isOp = (r, op) => r.url().endsWith('/api/web/invoke') && r.postDataJSON()?.operationId === op;

test('读写页：结果不明后又改，等回执时再改又撤回，最终与后端一致', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  // 前两次 draft.revise 都没送到后端：首发和恢复时的重发各丢一次，界面进入「结果不明」
  let lose = 2;
  let slowReceipt = false;
  let slowSend = false;
  await page.route('**/api/web/invoke', async route => {
    if (route.request().postDataJSON().operationId === 'draft.revise') {
      if (lose > 0) { lose--; await route.abort('connectionreset'); return; }
      if (slowSend) { slowSend = false; await sleep(1000); }
    }
    await route.continue();
  });
  await page.route('**/api/web/receipt', async route => {
    if (slowReceipt) { slowReceipt = false; await sleep(1500); }
    await route.continue();
  });
  await x.row('十点。船没来').click();
  await x.edit('甲');
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] h1 [role="status"]')?.getAttribute('aria-label') === '保存结果未确认，稍后再试', null, { timeout: 8000 });
  // 改成 B：先查上一次的回执，回执慢；等待期间改成 C
  slowReceipt = true;
  const receiptSent = page.waitForRequest(r => r.url().endsWith('/api/web/receipt'));
  await page.keyboard.type('乙');
  await receiptSent;
  slowSend = true;
  const cSent = page.waitForRequest(r => isOp(r, 'draft.revise') && r.postDataJSON().input.body.includes('丙'));
  await page.keyboard.type('丙');
  await cSent;
  // C 在路上时撤回成 B
  await page.keyboard.press('Backspace');
  await x.saved();
  const local = await x.firstP();
  const d3 = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.ok(local.includes('甲乙') && !local.includes('丙'), local);
  assert.equal(d3.body.split('\n\n')[0], local, '后端正文与本地一致');
});

test('读写页：首稿成功响应被截断，先查回执，只建一份', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  let cut = 0;
  await page.route('**/api/web/invoke', async route => {
    if (route.request().postDataJSON().operationId === 'draft.create' && cut === 0) {
      cut++;
      const text = await (await route.fetch()).text();
      await route.fulfill({ status: 200, contentType: 'application/json', body: text.slice(0, Math.floor(text.length / 2)) });
      return;
    }
    await route.continue();
  });
  const receipts = [];
  page.on('request', r => { if (r.url().endsWith('/api/web/receipt')) receipts.push(r.postDataJSON()); });
  await x.row('开始写第一稿').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await x.wait(250);
  await page.keyboard.type('售票亭的窗是绿色的。');
  await x.saved();
  assert.equal(cut, 1);
  assert.ok(receipts.some(r => r.operationId === 'draft.create'), '截断后查了回执');
  assert.equal((await f.invoke('draft.list', { sceneId: f.scenes.booth })).items.length, 1);
  // 后续改动修订同一份稿件
  await page.keyboard.type('又');
  await x.saved();
  const { items } = await f.invoke('draft.list', { sceneId: f.scenes.booth });
  assert.equal(items.length, 1);
  assert.ok((await f.invoke('draft.read', { draftId: items[0].draftId })).body.endsWith('又'));
});

test('读写页：冲突后读取最新版本失败，可以重新读取再处理', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('十点。船没来').click();
  await f.invoke('draft.revise', { draftId: f.drafts.d3.draftId, expectedRevision: 1, body: '十点。船来了。' });
  let failRead = true;
  await page.route('**/api/web/invoke', async route => {
    if (failRead && route.request().postDataJSON().operationId === 'draft.read') { failRead = false; await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await x.edit('己');
  await page.getByRole('alert').waitFor({ timeout: 6000 });
  const retry = page.getByRole('button', { name: '重新读取' });
  await retry.waitFor();
  assert.equal(await page.getByRole('button', { name: '保留我的改动' }).count(), 0, '读取失败时不显示无法使用的按钮');
  await page.keyboard.press('Escape');
  await retry.click();
  await page.getByRole('alert').getByText('最新是修订 2').waitFor();
  const keep = page.getByRole('button', { name: '保留我的改动' });
  assert.ok(await keep.isEnabled());
  await keep.click();
  await x.saved();
  const d3 = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(d3.revision, 3);
  assert.ok(d3.body.includes('己'));
});

test('读写页：准备采用期间不能编辑，采用的修订包含全部已保存内容', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('十点。船没来').click();
  await x.edit('丁');
  let slowScene = false;
  await page.route('**/api/web/invoke', async route => {
    if (slowScene && route.request().postDataJSON().operationId === 'scene.read') { slowScene = false; await sleep(1500); }
    await route.continue();
  });
  slowScene = true;
  const sceneRead = page.waitForRequest(r => isOp(r, 'scene.read'));
  await x.menu('采用此稿…');
  await sceneRead;
  // 采用前重读场景还没回来，这时点正文打字
  await page.locator('.prose-sth p').first().click();
  await page.keyboard.type('戊');
  assert.ok(!(await x.editable()), '准备采用期间不进入编辑');
  assert.ok(!(await x.firstP()).includes('戊'));
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('button', { name: '采用', exact: true }).click();
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  const scene = await f.invoke('scene.read', { sceneId: f.scenes.ferry });
  const d3 = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(scene.adopted.draftId, f.drafts.d3.draftId);
  assert.equal(scene.adopted.revision, d3.revision, '采用的是最新修订');
  assert.ok(d3.body.includes('丁') && !d3.body.includes('戊'));
});

test('读写页：Ctrl K 打开未加载章节的稿件，读取期间点日记，结果留在日记', async t => {
  const origin = await startService(t);
  await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, '/recent');
  const { page } = x;
  let slowChapter = true;
  await page.route('**/api/web/invoke', async route => {
    if (slowChapter && route.request().postDataJSON().operationId === 'chapter.read') { slowChapter = false; await sleep(1500); }
    await route.continue();
  });
  const chapterRead = page.waitForRequest(r => isOp(r, 'chapter.read'));
  await page.keyboard.press('Control+k');
  await x.wait(250);
  await page.keyboard.type('克制版');
  await x.wait(100);
  await page.keyboard.press('Enter');
  await chapterRead;
  await x.lib('日记').click();
  await x.wait(2200);
  assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '日记');
  assert.ok(page.url().endsWith('/diaries'));
  assert.match(await x.h1(), /^11 月/);
});

test('读写页：超过一页的章节和幕都能读全', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  // 作品下共 54 章，最后一章 51 幕：章列表和幕列表都要翻页
  for (let i = 1; i <= 50; i++) await f.invoke('chapter.create', { projectId: f.projectId, title: `附章 ${i}` });
  const long = await f.invoke('chapter.create', { projectId: f.projectId, title: '长章' });
  const ids = [];
  for (let i = 1; i <= 51; i++) ids.push((await f.invoke('scene.create', { title: `第 ${i} 幕` })).sceneId);
  await f.invoke('chapter.arrange', { chapterId: long.chapterId, expectedRevision: long.revision, sceneIds: ids });
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${long.chapterId}`);
  assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '长章');
  assert.equal(await x.lib('长章').count(), 1, '资料库列出第 54 章');
  const groups = (await x.ev(() => [...document.querySelectorAll('[data-col="list"] [role="group"]')].map(g => g.getAttribute('aria-label')))).filter(g => g !== '素材');
  assert.equal(groups.length, 51);
  assert.equal(groups.at(-1), '第 51 幕');
});

test('读写页：手机直接 URL、单 pane 触摸导航与编辑保存', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const viewport = { width: 390, height: 844 };

  async function expectPane(page, wanted) {
    await page.waitForFunction(wanted => {
      const panes = [...document.querySelectorAll('[data-pane]')];
      return panes.length === 4 && panes.every(p => {
        const width = p.getBoundingClientRect().width;
        return p.dataset.pane === wanted
          ? !p.inert && Math.abs(width - window.innerWidth) <= 1
          : p.inert && width <= 1;
      });
    }, wanted);
    await assertFitsViewport(page);
  }
  async function expectFocus(page, wanted) {
    await page.waitForFunction(wanted => document.activeElement?.closest(`[data-col="${wanted}"]`), wanted);
  }
  async function assertTouchTargets(page, pane) {
    const small = await page.evaluate(pane => {
      const root = document.querySelector(`[data-pane="${pane}"]`);
      return [...root.querySelectorAll('button, [role="option"], [role="treeitem"], [role="tab"]')].flatMap(el => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (!r.width || !r.height || style.display === 'none' || style.visibility === 'hidden' || (r.width >= 44 && r.height >= 44)) return [];
        return [{ label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20), width: r.width, height: r.height }];
      });
    }, pane);
    assert.deepEqual(small, [], `${pane} 的手机触控目标都至少 44px`);
  }

  await t.test('最近、日记、章落到列表，稿件和场景落到正文', async st => {
    const urls = [
      ['/recent', 'list', '最近写过'],
      ['/diaries', 'list', '日记'],
      [`/chapters/${f.chapters.ferry}`, 'list', '渡口'],
      [`/drafts/${f.drafts.d2.draftId}`, 'editor', '渡口'],
      [`/scenes/${f.scenes.ferry}`, 'editor', '渡口'],
    ];
    for (const [path, pane, title] of urls) {
      const x = await open(st, browser, origin, path, viewport);
      await x.page.locator(`[data-pane="${pane}"] ${pane === 'list' ? 'h2' : 'h1'}`).filter({ hasText: title }).waitFor();
      await expectPane(x.page, pane);
      await x.page.close();
    }
  });

  await t.test('真实点击逐级进出，保留焦点、44px 目标并保存正文', async st => {
    const x = await open(st, browser, origin, '/recent', viewport);
    const { page } = x;
    await page.locator('[data-pane="list"] h2').filter({ hasText: '最近写过' }).waitFor();
    await expectPane(page, 'list');
    await expectFocus(page, 'list');
    await assertTouchTargets(page, 'list');

    await page.getByRole('button', { name: '返回资料库' }).click();
    await expectPane(page, 'lib');
    await expectFocus(page, 'lib');
    await assertTouchTargets(page, 'lib');

    await x.lib('渡口').click();
    await expectPane(page, 'list');
    await expectFocus(page, 'list');
    assert.equal(await x.ev(() => document.querySelector('[data-col="list"] h2')?.textContent), '渡口');
    await assertTouchTargets(page, 'list');

    await x.row('候选 2').click();
    await expectPane(page, 'editor');
    await expectFocus(page, 'editor');
    await assertTouchTargets(page, 'editor');

    await page.getByRole('button', { name: '本稿面板' }).click();
    await expectPane(page, 'panel');
    await expectFocus(page, 'panel');
    await assertTouchTargets(page, 'panel');
    await page.getByRole('button', { name: '返回正文' }).click();
    await expectPane(page, 'editor');
    await expectFocus(page, 'editor');

    const before = await f.invoke('draft.read', { draftId: f.drafts.d2.draftId });
    await page.locator('.prose-sth p').first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('手机');
    await x.saved();
    const after = await f.invoke('draft.read', { draftId: f.drafts.d2.draftId });
    assert.equal(after.body, before.body + '手机');
    assert.equal(after.revision, before.revision + 1);

    await page.getByRole('button', { name: '返回列表' }).click();
    await expectPane(page, 'list');
    await expectFocus(page, 'list');
    await page.getByRole('button', { name: '返回资料库' }).click();
    await expectPane(page, 'lib');
    await expectFocus(page, 'lib');
  });
});

// 所见即所存：编辑区每行一个 <p>，空行是空的 <p>。下面的「第几行」把空行也算在内
const paste = (p, text) => p.evaluate(text => {
  const dt = new DataTransfer();
  dt.setData('text/plain', text);
  document.querySelector('.prose-sth').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);

test('读写页：正文所见即所存，换行、空行、首尾空白按实际编辑保存', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const cases = [
    // [说明, 原文, 第几行, 操作, 期望保存的正文]
    ['只在末尾加字，其余换行不变', '第一行\n\n第二行\n第三行', 3, async k => { await k.press('End'); await k.type('末'); }, '第一行\n\n第二行\n第三行末'],
    ['删空一行，空行保留', '甲\n乙\n\n丙', 1, async k => { await k.press('End'); await k.press('Shift+Home'); await k.press('Backspace'); }, '甲\n\n\n丙'],
    ['回车两次留下空行', '甲\n乙', 0, async k => { await k.press('End'); await k.press('Enter'); await k.press('Enter'); await k.type('丙'); }, '甲\n\n丙\n乙'],
    ['Shift+Enter 也是换一行', '甲', 0, async k => { await k.press('End'); await k.press('Shift+Enter'); await k.type('乙'); await k.press('Shift+Enter'); await k.type('丙'); }, '甲\n乙\n丙'],
    ['全选删除后输入', '\n\n甲\n\n', 2, async k => { await k.press('Control+a'); await k.press('Backspace'); await k.type('全文替换'); }, '全文替换'],
    ['全选后直接输入', '\n\n甲\n\n', 2, async k => { await k.press('Control+a'); await k.type('全文替换'); }, '全文替换'],
    ['全选后逐字输入与原文重合', '\n\n甲\n\n', 2, async k => { await k.press('Control+a'); await k.type('甲'); await k.type('方'); }, '甲方'],
    ['全选粘贴单换行正文', '甲\n\n乙', 0, async (k, p) => { await k.press('Control+a'); await paste(p, '甲\n乙'); }, '甲\n乙'],
    ['全选粘贴与原首段重合的正文', '\n\n首段\n\n尾段\n', 2, async (k, p) => { await k.press('Control+a'); await paste(p, '首段\n全新尾段'); }, '首段\n全新尾段'],
    ['全选删除后撤销，原文原样恢复', '\n\n甲\n乙\n\n丙\n', 2, async k => { await k.press('Control+a'); await k.press('Backspace'); await k.type('Z'); await k.press('Control+z'); await k.press('Control+z'); await k.press('Control+End'); await k.type('X'); }, '\n\n甲\n乙\n\n丙\nX'],
    ['同一次编辑改两处，中间的空行不变', '甲\n乙\n\n丙\n丁', 0, async (k, p) => { await k.press('End'); await k.type('X'); await p.locator('.prose-sth p').nth(4).click(); await k.press('End'); await k.type('Y'); }, '甲X\n乙\n\n丙\n丁Y'],
    ['删掉甲后的换行和整行乙', '甲\n\n乙\n丙\n丁', 0, async k => { await k.press('End'); await k.press('Shift+ArrowDown'); await k.press('Shift+ArrowDown'); await k.press('Shift+End'); await k.press('Backspace'); }, '甲\n丙\n丁'],
    ['从乙行首删到丙行首', '甲\n\n乙\n丙\n丁', 2, async k => { await k.press('Home'); await k.press('Shift+ArrowDown'); await k.press('Backspace'); }, '甲\n\n丙\n丁'],
    ['拆行后再改相邻行', '甲\n\n乙\n丙\n丁', 0, async (k, p) => { await k.press('End'); await k.type('X'); await k.press('Enter'); await k.type('新'); await p.locator('.prose-sth p').nth(3).click(); await k.press('End'); await k.type('Y'); }, '甲X\n新\n\n乙Y\n丙\n丁'],
    ['行尾删除合行', '甲\n乙\n丙', 0, async k => { await k.press('End'); await k.press('Delete'); }, '甲乙\n丙'],
    ['删掉空行', '甲\n\n乙', 1, async k => { await k.press('Delete'); }, '甲\n乙'],
    ['行首退格合行，接着在接缝处打字', '甲\n乙\n丙', 1, async k => { await k.press('Home'); await k.press('Backspace'); await k.type('X'); }, '甲X乙\n丙'],
    ['合行后 Ctrl Z 撤回', '甲\n乙\n丙', 0, async k => { await k.press('End'); await k.type('A'); await k.press('Delete'); await k.press('Control+z'); }, '甲A\n乙\n丙'],
    ['跨行选中后打字', '甲一\n乙\n丙二', 0, async k => { await k.press('End'); await k.press('ArrowLeft'); await k.press('Shift+ArrowDown'); await k.press('Shift+ArrowDown'); await k.type('X'); }, '甲X二'],
    ['跨行选中后粘贴多行', '甲\n乙\n丙', 0, async (k, p) => { await k.press('End'); await k.press('Shift+ArrowDown'); await paste(p, '一\n\n二'); }, '甲一\n\n二\n丙'],
    ['原文是 CRLF，保存仍用 CRLF', '甲\r\n\r\n乙', 2, async k => { await k.press('End'); await k.type('丙'); }, '甲\r\n\r\n乙丙'],
    ['保留纯空格行和行内首尾空白', '  甲  \n   \n乙', 2, async k => { await k.press('End'); await k.type('丙'); }, '  甲  \n   \n乙丙'],
    ['保留作者输入的不换行空格', '甲\u00A0乙\n丙', 1, async k => { await k.press('End'); await k.type('丁'); }, '甲\u00A0乙\n丙丁'],
  ];
  for (const [name, body, nth, act, want] of cases) {
    await t.test(name, async st => {
      const booth = await f.invoke('scene.read', { sceneId: f.scenes.booth });
      const d = await f.invoke('draft.create', { sceneId: f.scenes.booth, sceneRevision: booth.revision, title: name, body });
      const x = await open(st, browser, origin, `/drafts/${d.draftId}`);
      const { page } = x;
      await page.waitForFunction(n => document.querySelectorAll('.prose-sth p').length > n, nth);
      assert.equal(await page.locator('.prose-sth p').count(), body.split(/\r?\n/).length, '每行一个段落');
      await page.locator('.prose-sth p').nth(nth).click();
      await x.wait(150);
      await act(page.keyboard, page);
      await x.saved();
      const saved = (await f.invoke('draft.read', { draftId: d.draftId })).body;
      if (typeof want === 'function') assert.ok(want(saved), JSON.stringify(saved));
      else assert.equal(saved, want);
    });
  }
});

test('读写页：资料打开还没读完时用方向键换稿，留在新选的稿件', async t => {
  const origin = await startService(t);
  await seedWriting(origin);
  const browser = await launch(t);
  const x = await open(t, browser, origin, '/recent');
  const { page } = x;
  await x.row('渡口 · 候选 1').click();
  await page.getByRole('tab', { name: '依据' }).click();
  const panel = page.locator('[data-col="panel"]');
  await panel.getByText('北港末班渡船是晚上十点。').waitFor();
  let slowSource = true;
  await page.route('**/api/web/invoke', async route => {
    if (slowSource && route.request().postDataJSON().operationId === 'source.read') { slowSource = false; await sleep(1500); }
    await route.continue();
  });
  const sourceRead = page.waitForRequest(r => isOp(r, 'source.read'));
  await panel.getByRole('button', { name: '打开' }).first().click();
  await sourceRead;
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  const picked = await x.h1();
  assert.notEqual(picked, '北港渡船');
  await x.wait(2000);
  assert.equal(await x.h1(), picked, '迟到的资料读取没有覆盖方向键选的稿件');
  assert.ok(await x.selTitle(), '列表仍有选中项');
  assert.equal(new URL(page.url()).pathname, '/recent');
});

test('读写页：空场景打开对照稿能列出方案', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const plan = await f.invoke('generation.plans.create', { title: '长文 · 稳定', executor: 'openai-compatible', provider: 'none', model: 'test-model', parameters: {} });
  const browser = await launch(t);
  const x = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  const { page } = x;
  await x.row('开始写第一稿').click();
  await page.getByRole('tab', { name: '对照稿' }).click();
  const panel = page.locator('[data-col="panel"]');
  await panel.getByText(plan.title).waitFor();
  assert.ok(await panel.getByRole('button', { name: '生成' }).isVisible());
});

test('读写页：丢弃时冻结后续保存，只核对已经发出的版本', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const h = await open(t, browser, origin, '/chapters/' + f.chapters.ferry);
  const { page } = h;
  await h.row('十点。船没来').click();
  const draftId = f.drafts.d3.draftId;
  let unblock;
  const held = new Promise(resolve => { unblock = resolve; });
  const sent = page.waitForRequest(request => request.postDataJSON()?.operationId === 'draft.revise');
  const writes = [];
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request?.operationId !== 'draft.revise') return route.continue();
    writes.push(request.input.body);
    const response = await route.fetch();
    if (writes.length === 1) await held;
    await route.fulfill({ response });
  });
  try {
    await h.edit('已发送的正文');
    await sent;
    await page.keyboard.type('应该丢弃的输入');
    await page.waitForFunction(() => document.querySelector('.prose-sth')?.textContent.includes('应该丢弃的输入'));
    await h.ev(() => {
      history.pushState(null, '', '/characters');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.getByRole('button', { name: '丢弃草稿' }).click();
    await page.waitForTimeout(1300);
    unblock();
    await page.locator('[data-col="editor"]').getByRole('heading', { name: '角色', exact: true }).waitFor();
    const saved = await f.invoke('draft.read', { draftId });
    assert.equal(writes.length, 1);
    assert.equal(saved.revision, 2);
    assert.match(saved.body, /已发送的正文/);
    assert.doesNotMatch(saved.body, /应该丢弃的输入/);
  } finally { unblock(); }
});

test('读写页：章内新幕后刷新，回执定位到已归章的同一幕', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const chapterId = f.chapters.ferry;
  const browser = await launch(t);
  const { page } = await open(t, browser, origin, '/chapters/' + chapterId);
  const before = await f.invoke('chapter.read', { chapterId });
  let dropping = true;
  const created = [];
  await page.route('**/api/web/invoke', async route => {
    if (route.request().postDataJSON()?.operationId !== 'chapter.scene.create') return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    created.push((await response.json()).result);
    if (dropping) return route.abort('connectionreset');
    return route.fulfill({ response });
  });
  await page.route('**/api/web/receipt', route =>
    dropping && route.request().postDataJSON()?.operationId === 'chapter.scene.create'
      ? route.abort('connectionreset') : route.continue());
  await page.getByRole('button', { name: '在这一章新建一幕' }).click();
  await page.getByText('新建结果未确认', { exact: true }).waitFor();
  assert.equal(created.length, 1);
  const [scene] = created;
  dropping = false;
  await page.reload();
  await page.waitForURL(url => url.pathname === scene.href);
  await page.getByRole('group', { name: '新的一幕' }).getByRole('option', { name: '开始写第一稿', selected: true }).waitFor();
  const after = await f.invoke('chapter.read', { chapterId });
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.sceneCount, before.sceneCount + 1);
  assert.equal(after.scenes.at(-1).sceneId, scene.sceneId);
  assert.equal(created.length, 1);
});
