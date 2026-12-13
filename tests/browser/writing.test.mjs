// 作品页「章节与正文」及跨端写作回归：采用稿直改、专注模式、审阅退回、冲突恢复与局域网协作。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { freeLanPort, lanAddress } from '../lan-fixture.mjs';
import { assertFitsViewport, launchChromium, screenshot, startService } from './harness.mjs';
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
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width, height: 844 } });
  page.setDefaultTimeout(8000);
  await page.goto(`/projects/${projectId}?step=story&focusKind=scene&focusId=${sceneId}`);
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  const status = page.locator('[data-story-revision]');
  const edit = async (text, op) => {
    const response = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === op);
    await prose.press('ControlOrMeta+a');
    await page.keyboard.insertText(text);
    await prose.press('Tab');
    return (await (await response).json()).result;
  };
  await status.getByText('采用稿 · 修订 1').waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  await button('专注写作').press('Enter');
  await button('退出专注').waitFor();
  assert.equal(await page.locator('[data-studio-sidebar]').count(), 0);
  assert.equal(await page.locator('header[aria-label="工作台顶栏"]').isVisible(), false);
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

test('Readable export: downloads scene draft and diary Markdown cleanly', async t => {
  const origin = await startService(t), f = await seedWriting(origin), browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  t.after(() => page.close());
  const diaries = (await f.invoke('diary.list', {})).items;
  for (const path of [`/projects/${f.projectId}?step=story&focusKind=draft&focusId=${f.drafts.d1.draftId}`, `/diaries/${diaries[0].noteId}`]) {
    await page.goto(path);
    const btn = page.getByRole('button', { name: '导出 Markdown', exact: true });
    await btn.focus();
    const pending = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const file = await pending;
    assert.equal(await file.failure(), null);
    assert.match(await readFile(await file.path(), 'utf8'), /修订 1/);
  }
});

test('LAN HTTP: two browser sessions share revisions, keyboard save and copy fallback', async t => {
  const ip = lanAddress();
  if (!ip) return t.skip('No private IPv4 interface for the non-loopback browser test');
  const port = await freeLanPort(), origin = `http://${ip}:${port}`, password = 'lan-browser-fixture';
  await startService(t, { STH_PORT: String(port), STH_LAN_ORIGIN: origin, STH_WEB_PASSWORD: password });
  const auth = 'Basic ' + Buffer.from('sth:' + password).toString('base64');
  async function op(operationId, input) {
    const response = await fetch(origin + '/api/web/invoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: auth, origin },
      body: JSON.stringify({ operationId, input, stepId: crypto.randomUUID() }),
    });
    const value = await response.json();
    assert.equal(response.status, 200, JSON.stringify(value));
    return value.result;
  }
  const diary = await op('diary.create', { title: '局域网日记', diaryDate: '2026-12-08', body: '第一台电脑的初稿。' });
  const browser = await launchChromium(t, ['--no-proxy-server']);
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } })));
  const pages = await Promise.all(contexts.map(context => context.newPage())), errors = [];
  for (const page of pages) {
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
  }
  const [a, b] = pages;
  await Promise.all(pages.map(async page => {
    await page.goto(`/diaries/${diary.noteId}`);
    await page.getByLabel('工作区密码').fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByLabel('记录正文').waitFor();
  }));
  assert.deepEqual(
    await a.evaluate(() => [isSecureContext, typeof crypto.randomUUID, typeof crypto.getRandomValues, typeof navigator.clipboard]),
    [false, 'undefined', 'function', 'undefined'],
  );
  const editorA = a.getByLabel('记录正文');
  await editorA.fill('第一台电脑的初稿。局域网键盘续写。');
  await Promise.all([
    a.waitForResponse(response => response.url().endsWith('/api/web/invoke') && response.request().postDataJSON()?.operationId === 'diary.revise' && response.status() === 200),
    a.getByRole('button', { name: '保存', exact: true }).click(),
  ]);
  assert.match((await op('diary.read', { noteId: diary.noteId })).body, /局域网键盘续写/);

  // B retains revision 1. Its save must keep the draft instead of overwriting A.
  const editorB = b.getByLabel('记录正文');
  await editorB.fill('另一台电脑尚未刷新的草稿。');
  await Promise.all([
    b.waitForResponse(response => response.url().endsWith('/api/web/invoke') && response.status() === 409),
    b.getByRole('button', { name: '保存', exact: true }).click(),
  ]);
  await b.getByLabel('最新正文，只读').waitFor();
  assert.match(await editorB.inputValue(), /尚未刷新的草稿/);
  assert.doesNotMatch((await op('diary.read', { noteId: diary.noteId })).body, /尚未刷新的草稿/);

  // Non-secure HTTP clipboard unavailable -> copy fallback displays selectable instructions
  await a.getByRole('button', { name: '复制给 AI 的指令', exact: true }).click();
  await a.getByText('无法写入剪贴板，请手动复制：').waitFor();
  await screenshot(a, '1280', 'lan-http-copy-fallback');
  assert.deepEqual(errors, []);
});

test('记录列表：跨页检索、键盘筛选、迟到的响应和失败重试', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '夜航' });
  const first = await invoke('diary.create', { projectId, title: '船头的灯', body: '最早的记录' });
  await invoke('diary.cluster.create', { title: '最早的故事团', noteIds: [first.noteId] });
  for (let i = 0; i < 50; i++) {
    await invoke('diary.create', { body: '片段 ' + i });
    await invoke('diary.cluster.create', { title: '故事团 ' + i });
  }
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.goto('/diaries');
  const list = page.getByRole('complementary', { name: '记录列表' });
  const search = list.getByRole('searchbox');
  const links = list.getByRole('link');
  const lamp = list.getByRole('link', { name: /船头的灯/ });
  await lamp.waitFor();
  assert.equal(await links.count(), 51);
  await search.fill('最早的记录');
  assert.equal(await links.count(), 1);
  await search.clear();
  const cluster = list.getByRole('button', { name: /最早的故事团/ });
  await cluster.press('Enter');
  await list.locator('a').filter({ hasText: '片段 0' }).waitFor({ state: 'detached' });
  await lamp.waitFor();
  assert.equal(await links.count(), 1);
  await cluster.press('Enter');
  await links.nth(50).waitFor();

  const gate = Promise.withResolvers(), requested = Promise.withResolvers();
  let failOnce = true;
  await page.route('**/api/web/invoke', async route => {
    const { operationId, input } = route.request().postDataJSON();
    if (operationId === 'diary.list' && input.usedOnly) {
      requested.resolve();
      await gate.promise;
    }
    if (operationId === 'diary.list' && input.unusedOnly && failOnce) {
      failOnce = false;
      return route.fulfill({ status: 503, json: { code: 'unavailable' } });
    }
    await route.continue();
  });
  const used = list.getByRole('button', { name: '已入篇' });
  const unused = list.getByRole('button', { name: '还没编入' });
  const slow = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON().input?.usedOnly);
  try {
    await used.press('Enter');
    await requested.promise;
    await list.getByText('正在读取记录…').waitFor();
    assert.equal(await links.count(), 0);
    await unused.press('Enter');
    await list.getByRole('button', { name: '重试', exact: true }).press('Enter');
    await lamp.waitFor();
    assert.equal(await links.count(), 51, '作品归属不等于已编入');
  } finally {
    gate.resolve();
  }
  await (await slow).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await links.count(), 51);
  await lamp.press('Enter');
  await page.waitForURL('**/diaries/' + first.noteId);
});

test('Android 工作台：链接保留历史修订和锚点，速记与记录草稿受离开保护，保存取消可重试', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const body = '北港的灯。'.repeat(3000);
  const note = await invoke('diary.create', { title: '北港', body });
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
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
  const draft = page.getByLabel('随手记一笔');
  await draft.fill('还没有保存的灵感');
  assert.equal(await page.evaluate(() => window.sthWorkspace.back()), 'dirty');
  const toolbar = page.locator('[data-mobile-toolbar]');
  await page.evaluate(() => window.sthWorkspace.keyboard(true));
  await toolbar.waitFor({ state: 'hidden' });
  await page.evaluate(() => window.sthWorkspace.keyboard(false));
  await toolbar.waitFor();
  const open = path => page.evaluate(value => window.sthWorkspace.open(value), path);
  const url = origin + '/diaries/' + note.noteId + '?revision=1#灯塔';
  assert.equal(await open('https://outside.invalid/diaries/a'), false);
  assert.equal(await open(origin + '/api/web/session'), false);
  assert.equal(await open(url), true);
  await page.getByRole('button', { name: '继续编辑' }).press('Enter');
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  assert.equal(await draft.inputValue(), '还没有保存的灵感');
  await draft.press('Control+Enter');
  await page.getByText(/^已记下：/).waitFor();
  await open(url);
  const editor = page.getByLabel('记录正文');
  await editor.waitFor();
  assert.equal(await editor.getAttribute('readonly'), '');
  assert.equal(decodeURIComponent(page.url()), url);
  assert.equal(await editor.inputValue(), body);
  const download = page.getByRole('button', { name: '导出 Markdown' });
  await page.evaluate(() => { window.cancelSave = true; });
  await download.press('Enter');
  await page.waitForFunction(() => window.transfers.at(-1)?.type === 'save');
  await page.evaluate(() => { window.cancelSave = false; window.transfers = []; });
  await download.press('Enter');
  await page.waitForFunction(() => window.transfers.at(-1)?.type === 'save');
  const packets = await page.evaluate(() => window.transfers);
  assert.equal(packets[0].type, 'start');
  assert.ok(packets.length >= 4, '长记录分块传输');
  assert.ok(packets.every((p, index) => p.id === packets[0].id && p.seq === index));
  const data = Buffer.concat(packets.slice(1, -1).map(packet => Buffer.from(packet.data, 'base64')));
  assert.equal(data.length, packets[0].size);
  assert.ok(data.toString().includes(body));
  assert.equal((await import('node:crypto')).createHash('sha256').update(data).digest('hex'), packets[0].digest);

  await open(origin + '/diaries/new');
  await page.waitForURL('**/diaries/new');
  await editor.fill('待恢复的新记录');
  await page.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), '待恢复的新记录');
  await open(url);
  await page.getByRole('button', { name: '丢弃草稿' }).press('Enter');
  await page.getByText(/正在查看历史修订/).waitFor();
  await open(origin + '/diaries/new');
  await page.waitForURL('**/diaries/new');
  assert.equal(await editor.inputValue(), '');
});

for (const width of [1280, 320]) test(`多选记录、归属、故事团、指定场景和采用追溯 ${width}`, async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '听潮' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '风信' });
  const { sceneId } = await invoke('chapter.scene.create', { chapterId, title: '码头' });
  const { clusterId } = await invoke('diary.cluster.create', { title: '返航' });
  const a = await invoke('diary.create', { title: '航标', body: '红塔。', tags: ['天气'] });
  const b = await invoke('diary.create', { title: '鱼群', body: '水面有光。' });
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width, height: width === 320 ? 640 : 800 } });
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text } } }));
  await page.goto('/diaries');
  const press = name => page.getByRole('button', { name, exact: true }).press('Enter');
  const choose = async (label, name) => {
    await press(label);
    await page.getByRole('menuitemradio', { name, exact: true }).press('Enter');
  };
  const select = async () => {
    await press('多选');
    await press(/航标/);
    await press(/鱼群/);
    await press('处理 2 条');
    await page.getByRole('dialog').waitFor();
  };
  const done = async () => {
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('link', { name: /航标/ }).waitFor();
  };
  await select();
  await press('交给 AI');
  await press('复制助手指令');
  await page.getByText('已复制助手指令', { exact: true }).waitFor();
  const prompt = await page.evaluate(() => window.copied);
  assert.ok(prompt.includes(origin + '/diaries/' + a.noteId + '?revision=1') && prompt.indexOf(a.noteId) < prompt.indexOf(b.noteId));
  assert.ok(!prompt.includes(a.body));
  await press('整理');
  await choose('选择归属', '听潮');
  await page.getByLabel('追加标签').fill('海上');
  await press('保存整理');
  await done();
  await page.getByRole('link', { name: /航标.*海上/ }).waitFor();
  assert.deepEqual((await invoke('diary.read', { noteId: a.noteId })).tags, ['天气', '海上']);
  await select();
  await press('故事团');
  await choose('选择故事团', '返航');
  await press('加入故事团');
  await done();
  assert.equal((await invoke('diary.cluster.read', { clusterId })).items.length, 2);
  await select();
  await press('编入场景');
  await choose('选择作品', '听潮');
  await choose('选择章节', '风信');
  await choose('选择场景', '码头');
  await assertFitsViewport(page);
  await screenshot(page, String(width), 'batch');
  await press('确认编入');
  await done();
  const scene = await invoke('scene.read', { sceneId });
  const records = scene.records.map(({ noteId, revision }) => ({ noteId, revision }));
  assert.deepEqual(records, [a, b].map(n => ({ noteId: n.noteId, revision: 1 })));
  const { draftId } = await invoke('draft.create', { sceneId, sceneRevision: scene.revision, title: '夜航', body: '光芒浮动。', records });
  await invoke('draft.revise', { draftId, expectedRevision: 1, body: '塔下浮动着点点银光。' });
  await invoke('scene.adopt', { sceneId, expectedRevision: scene.revision, draftId, draftRevision: 2 });
  await page.getByRole('link', { name: /航标/ }).press('Enter');
  const links = page.locator('[data-record-backlinks]');
  await links.getByText(/当前采用稿 · 修订 2 · 引用记录第 1 版/).waitFor();
  await links.getByRole('link', { name: '查看《听潮》导出' }).press('Enter');
  await page.waitForURL('**/projects/' + projectId + '?step=export');
});

test('Android 可选速记只在查过回执后补交，重启未确认的队列不重复写入', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const calls = [];
  page.on('request', r => {
    if (!/\/api\/web\/(receipt|invoke)$/.test(r.url())) return;
    if (r.postDataJSON().stepId === 'mobile-fixture') calls.push(r.url().split('/').at(-1));
  });
  await page.addInitScript(() => {
    let enabled = false;
    window.acks = [];
    window.SthMobile = {
      postMessage(data) {
        const packet = JSON.parse(data);
        if (packet.type === 'ack') { window.acks.push(packet.stepId); return }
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
  await screenshot(page, '390', 'mobile-tasks');
});

test('记录编入保护既有摘录和旧修订，历史引用可翻到第二页', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '旧港' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '雾夜' });
  const { sceneId } = await invoke('chapter.scene.create', { chapterId, title: '灯标' });
  const { noteId } = await invoke('diary.create', { title: '旧灯', body: '船尾的红灯。' });
  const records = [{ noteId, revision: 1, excerpt: '红灯' }];
  let scene = await invoke('scene.revise', { sceneId, expectedRevision: 1, records });
  for (let i = 0; i < 20; i++) {
    scene = await invoke('scene.revise', { sceneId, expectedRevision: scene.revision, title: '灯标' + i });
  }
  await invoke('diary.revise', { noteId, expectedRevision: 1, body: '船尾的蓝灯。' });
  const browser = await launchChromium(t);
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.goto('/diaries/' + noteId);
  const press = name => page.getByRole('button', { name, exact: true }).press('Enter');
  await press('更多引用');
  const links = page.locator('[data-record-backlinks] li');
  await links.nth(20).waitFor();
  assert.match(await links.last().textContent(), /红灯/);
  await press('多选');
  await press(/旧灯.*蓝灯/);
  await press('处理 1 条');
  await press('编入场景');
  for (const [label, name] of [['选择作品', '旧港'], ['选择章节', '雾夜'], ['选择场景', '灯标19']]) {
    await press(label);
    await page.getByRole('menuitemradio', { name, exact: true }).press('Enter');
  }
  await press('确认编入');
  await page.getByText(/已引用其中一条记录的其他版本/).waitFor();
  const unchanged = await invoke('scene.read', { sceneId });
  assert.equal(unchanged.revision, scene.revision);
  assert.equal(unchanged.records[0].excerpt, '红灯');
});
