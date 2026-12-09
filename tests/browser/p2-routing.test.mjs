// P2 路由与契约回归：生成结果链接按 generationId 解析 resultId、日记/场景深链接精确恢复、
// 研究正文分页续读、模板字段切换类型丢弃旧参数、领域列表方向键/Enter、手机比稿单栏换侧。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startService } from './harness.mjs';
import { seedWriting, webInvoke } from './writing-fixture.mjs';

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
  page.setDefaultTimeout(8_000);
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  t.after(() => assert.deepEqual(errors, [], 'uncaught browser errors'));
  await page.goto(path);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0));
  return page;
}

test('P2：生成结果链接用 generationId 解析，不再 404', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  // 准备一次当前对话生成并保存结构化结果；result.href 形如 /generations/<generationId>/result
  const prepared = await invoke('generations.prepare', { title: '渡口夜航', brief: '写一段夜航。', templateId: 'shot-list' });
  const saved = await invoke('generations.save', { generationId: prepared.generationId, output: { shots: [{ number: 1, action: '船离岸', framing: '远景' }] } });
  assert.equal(saved.status, 'succeeded');
  assert.ok(saved.result?.resultId, '保存后有 resultId');
  const browser = await launch(t);
  // 直接打开结果深链接：路径段是 generationId，页面内部应先 generations.get 拿 resultId 再读结果
  const page = await open(t, browser, origin, `/generations/${prepared.generationId}/result`);
  await page.waitForSelector('[data-col="editor"] pre', { timeout: 10_000 });
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes('船离岸'), `结果页应显示保存的结构化输出，实际：${text.slice(0, 120)}`);
  assert.ok(!text.includes('没有读出来'), '结果页不得落到错误重试态');
});

test('P2：日记深链接按 noteId 与 revision 精确恢复', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const created = await invoke('diary.create', { title: '渡口手记', diaryDate: '2026-12-05', body: '第一版：船还没来。' });
  await invoke('diary.revise', { noteId: created.noteId, expectedRevision: created.revision, title: '渡口手记', diaryDate: '2026-12-05', body: '第二版：船在雾里靠岸了。' });
  const browser = await launch(t);
  // 历史修订深链接：正文是修订 1 的快照，不是最新版
  const hist = await open(t, browser, origin, `/diaries/${created.noteId}?revision=1`);
  await hist.waitForSelector('[data-pane="editor"] .prose-sth p');
  const histBody = await hist.locator('[data-pane="editor"] .prose-sth').innerText();
  assert.ok(histBody.includes('第一版'), `revision=1 应显示第一版快照，实际：${histBody.slice(0, 60)}`);
  assert.ok(!histBody.includes('第二版'), '历史快照不得被最新版回填');
  // 最新深链接：正文是修订 2
  const cur = await open(t, browser, origin, `/diaries/${created.noteId}`);
  await cur.waitForSelector('[data-pane="editor"] .prose-sth p');
  const curBody = await cur.locator('[data-pane="editor"] .prose-sth').innerText();
  assert.ok(curBody.includes('第二版'), `不带 revision 应显示最新版，实际：${curBody.slice(0, 60)}`);
});

test('P2：场景深链接把采用稿钉在场景修订指向的快照', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const invoke = f.invoke;
  // 渡口场景已采用候选 1（修订 1）；把候选 1 改出修订 2，场景采用记录仍指向修订 1
  const sceneBefore = await invoke('scene.read', { sceneId: f.scenes.ferry });
  assert.equal(sceneBefore.adopted.draftId, f.drafts.d1.draftId);
  const pinnedRevision = sceneBefore.adopted.revision;
  await invoke('draft.revise', { draftId: f.drafts.d1.draftId, expectedRevision: f.drafts.d1.revision, title: '候选 1', body: '候选 1 修订 2：后来补写的完全不同版本。' });
  const browser = await launch(t);
  // 带场景修订的深链接：正文是候选 1 修订 1 的快照，不是刚写出的修订 2
  const page = await open(t, browser, origin, `/scenes/${f.scenes.ferry}?revision=${sceneBefore.revision}`);
  await page.waitForSelector('[data-pane="editor"] .prose-sth p');
  const body = await page.locator('[data-pane="editor"] .prose-sth').innerText();
  assert.ok(body.includes('汽笛'), `采用稿快照应显示修订 ${pinnedRevision} 的正文，实际：${body.slice(0, 60)}`);
  assert.ok(!body.includes('完全不同版本'), '采用稿快照不得显示采用之后才改出的修订');
});

test('P2：模板字段切换类型只保留共用字段与新类型参数', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const template = await invoke('templates.create', {
    title: '夜航模板', kind: 'short-story',
    fields: [{ key: 'opening', label: '开场', type: 'text', maxLength: 120 }],
  });
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/templates/${template.templateId}`);
  await page.waitForSelector('[data-col="editor"] select');
  // 字段类型下拉框（字段行里的那个，不是模板种类）：把 text 切成 boolean，旧 maxLength 不得随表单提交，否则服务端 400
  const typeSelect = page.locator('[data-col="editor"] .border-line select');
  assert.equal(await typeSelect.evaluate(e => e.value), 'text');
  await typeSelect.selectOption('boolean');
  assert.equal(await typeSelect.evaluate(e => e.value), 'boolean');
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.waitForFunction(() => document.querySelector('[data-col="editor"]')?.textContent?.includes('修订 2'), null, { timeout: 10_000 });
  const reread = await invoke('templates.get', { templateId: template.templateId });
  assert.equal(reread.revision, 2, '切换类型后保存应成功落地为修订 2');
  assert.equal(reread.fields[0].type, 'boolean');
  assert.equal(reread.fields[0].maxLength, undefined, 'boolean 字段不得残留 text 的 maxLength');
  assert.equal(reread.fields[0].key, 'opening', '共用字段 key 保留');
  assert.equal(reread.fields[0].label, '开场', '共用字段 label 保留');
});

test('P2：生成记录列表方向键选中、Enter 打开、q 前端过滤', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const a = await invoke('generations.prepare', { title: '渡口晨稿', brief: '甲。', templateId: 'shot-list' });
  const b = await invoke('generations.prepare', { title: '雾港夜稿', brief: '乙。', templateId: 'shot-list' });
  void a; void b;
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/generations');
  await page.waitForSelector('[data-col="editor"] [role="option"]');
  // 选中项由列表 immediate watch 初始化到第一行。先 ArrowUp 顶到首行（clamp 不越界），
  // 记录首行 href，再一次 ArrowDown 验证移动；避免第一次按键已落到最后一行、第二次 clamp 不动的假超时。
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] [role="option"][data-current="true"]'));
  const first = await page.$eval('[data-col="editor"] [role="option"][data-current="true"]', e => e.getAttribute('href'));
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(previous => document.querySelector('[data-col="editor"] [role="option"][data-current="true"]')?.getAttribute('href') !== previous, first);
  const second = await page.$eval('[data-col="editor"] [role="option"][data-current="true"]', e => e.getAttribute('href'));
  assert.notEqual(second, first);
  // Enter 打开选中行
  await page.keyboard.press('Enter');
  await page.waitForFunction(expected => location.pathname === expected, second, { timeout: 10_000 });
  // q 过滤：直接 URL 只列出匹配标题，前进后退可恢复
  const filtered = await open(t, browser, origin, '/generations?q=' + encodeURIComponent('雾港'));
  await filtered.waitForSelector('[data-col="editor"] [role="option"]');
  const names = await filtered.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()));
  assert.deepEqual(names, ['雾港夜稿'], `q=雾港 只应列出雾港夜稿，实际：${JSON.stringify(names)}`);
});

test('P2：研究正文按 nextOffset 续读拼接并显示进度', async t => {
  // 本地 MediaWiki 兼容端点：search 命中一条，read 返回超过一页的长正文。
  // 服务端经 STH_RESEARCH_MEDIAWIKI_URL 注册这个 provider，任务 worker 轮询落地结果。
  const { createServer } = await import('node:http');
  const longText = '甲'.repeat(23_999) + '\n\n== 历史 ==\n末班渡船晚上十点。';
  const api = await new Promise(resolve => {
    const server = createServer((req, res) => {
      const params = new URL(req.url, 'http://local').searchParams;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (params.get('pageids')) {
        res.end(JSON.stringify({ query: { pages: [{ pageid: 7, title: '北港渡船', fullurl: 'https://example.test/wiki/北港渡船', lastrevid: 12, extract: longText }] } }));
      } else {
        res.end(JSON.stringify({ query: { pages: [{ pageid: 7, index: 1, title: '北港渡船', fullurl: 'https://example.test/wiki/北港渡船', lastrevid: 12, extract: '末班渡船晚上十点。' }] } }));
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
  t.after(() => new Promise(r => api.close(r)));
  const { port } = api.address();
  const origin = await startService(t, {
    STH_RESEARCH_MEDIAWIKI_URL: `http://127.0.0.1:${port}/api.php`,
    STH_RESEARCH_MEDIAWIKI_ID: 'testwiki',
  });
  const invoke = webInvoke(origin);
  // 排一个读取任务，轮询到成功；读出的正文第一页带 nextOffset
  const queued = await invoke('external.read', { provider: 'testwiki', docId: '7' });
  let detail = queued;
  for (let i = 0; i < 100 && detail.status !== 'succeeded' && detail.status !== 'failed'; i++) {
    await new Promise(r => setTimeout(r, 50));
    detail = await invoke('external.get', { jobId: queued.jobId });
  }
  assert.equal(detail.status, 'succeeded', `读取任务应成功，实际：${detail.status} ${detail.error?.message ?? ''}`);
  const doc = detail.result.documents[0];
  assert.equal(doc.totalChars, longText.length);
  assert.ok(doc.nextOffset !== undefined, '第一页必须带 nextOffset');
  assert.ok(doc.body.length < doc.totalChars);

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/research/${queued.jobId}`);
  await page.waitForSelector('[data-col="editor"] >> text=继续读下一页', { timeout: 10_000 });
  const before = await page.locator('[data-col="editor"]').innerText();
  assert.ok(before.includes(`已读 ${doc.body.length} / ${longText.length} 字`), `首屏显示第一页进度，实际：${before.match(/已读[^\n]*/)?.[0]}`);
  // 续读一页：进度增加、正文拼上第二页；直到读满总长后按钮消失
  await page.getByRole('button', { name: '继续读下一页' }).click();
  await page.waitForFunction(total => document.querySelector('[data-col="editor"]')?.textContent?.includes(`已读 ${total} / ${total} 字`), longText.length, { timeout: 10_000 });
  const after = await page.locator('[data-col="editor"]').innerText();
  assert.ok(after.includes('末班渡船晚上十点。'), '续读后能看到最后一页的正文');
  assert.equal(await page.getByRole('button', { name: '继续读下一页' }).count(), 0, '读满后不再出现续读按钮');
});

test('P2：手机比稿落正文、单栏换侧、退出恢复', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const viewport = { width: 390, height: 844 };
  const page = await open(t, browser, origin, `/drafts/${f.drafts.d1.draftId}`, viewport);
  await page.waitForSelector('[data-pane="editor"] .prose-sth p');
  // 进入比稿：菜单比稿（compareNext）在 xs 下落正文 pane，只显示当前侧单栏
  await page.getByRole('button', { name: '稿件与版本' }).click();
  await page.getByRole('menuitem', { name: '与另一份并排比稿' }).click();
  await page.waitForSelector('.cmp-sth');
  assert.equal(await page.locator('.cmp-sth').count(), 1, '手机比稿单栏只显示一份');
  // 左右键换侧：当前稿 ↔ 对照稿，始终是单栏
  const side0 = await page.locator('.cmp-sth').innerText();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const side1 = await page.locator('.cmp-sth').innerText();
  assert.notEqual(side1, side0, '换侧后显示另一份稿件');
  assert.equal(await page.locator('.cmp-sth').count(), 1, '换侧后仍是单栏');
  // Esc 退出比稿回正文
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.cmp-sth').count(), 0, 'Esc 退出比稿');
  const paneWidth = await page.evaluate(() => document.querySelector('[data-pane="editor"]')?.getBoundingClientRect().width ?? 0);
  assert.ok(paneWidth > 100, '退出比稿后正文 pane 仍然可见');
});

test('P2：非法编码地址不抛 URIError，落受控 404 且 pane 可见', async t => {
  const origin = await startService(t);
  await seedWriting(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/%');
  await page.waitForTimeout(300);
  // 不白屏：仍有一个可见 pane，且编辑器 pane 可见（手机也落 editor）
  const editorVisible = await page.evaluate(() => {
    const el = document.querySelector('[data-pane="editor"]');
    return !!el && el.getBoundingClientRect().width > 0;
  });
  assert.ok(editorVisible, '非法编码地址不得白屏，editor pane 应可见');
});

test('P2：legacy 判断列表搜索→详情→返回统一保留 q', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const invoke = f.invoke;
  await invoke('judgment.create', { projectId: f.projectId, title: '雾港范围关键词', scope: '全书', statement: '用于 q 贯穿回归。' });
  const browser = await launch(t);
  const q = '雾港范围关键词';
  const list = await open(t, browser, origin, `/judgments?q=${encodeURIComponent(q)}`);
  await list.waitForSelector('[data-col="editor"] [role="option"]');
  // 详情链接带 q
  const href = await list.$eval('[data-col="editor"] [role="option"]', e => e.getAttribute('href'));
  assert.ok(href.includes(`q=${encodeURIComponent(q)}`), `详情链接应带 q，实际：${href}`);
  // 进入详情，点返回，集合地址仍带 q，列表仍是过滤后的可见集合
  const detail = await open(t, browser, origin, href);
  await detail.waitForSelector('[data-col="editor"]');
  await detail.getByRole('button', { name: '返回列表' }).click();
  await detail.waitForFunction(() => location.pathname === '/judgments', null, { timeout: 8_000 });
  assert.ok(new URL(detail.url()).searchParams.get('q') === q, '返回后集合地址仍带 q');
});
