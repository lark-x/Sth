// 轮次五 P1/P2 修复回归：pending 日志跨域不覆盖、历史快照三层只读、takeTheirs 原子更新基线、
// 对照稿重试不重复建批、新建定义不确定后不重复创建、旧页面键盘 Enter/Esc 保留 scope/q、非法地址加载前 404。
import test from 'node:test';
import assert from 'node:assert/strict';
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
  t.after(() => assert.deepEqual(errors, [], `页面出现错误：${path}`));
  await page.goto(path);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0), null, { timeout: 15_000 });
  return page;
}

const ev = (page, fn, arg) => page.evaluate(fn, arg);
const firstP = page => ev(page, () => document.querySelector('.prose-sth p')?.textContent ?? '');
const editable = page => ev(page, () => document.querySelector('.prose-sth')?.getAttribute('contenteditable') === 'true');
const unsavedDot = page => ev(page, () => !!document.querySelector('[data-col="editor"] h1 [role="status"]'));
const row = (page, name) => page.locator('[data-col="list"] [role="option"]', { hasText: name }).first();
async function edit(page, text, nth = 0) {
  await page.locator('.prose-sth p').filter({ hasText: /\S/ }).nth(nth).click();
  await page.keyboard.type(text);
}
async function saved(page) { await page.waitForFunction(() => !document.querySelector('[data-col="editor"] h1 [role="status"]'), null, { timeout: 8_000 }); }

test('轮次五：写作保存不清掉其他领域的未确认请求（P1-1）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  // 模拟另一个领域（生成定义）留在日志里的未确认写请求（与 invoke.ts PendingLogEntry 同构）
  await ev(page, () => sessionStorage.setItem('sth.pendingWrites', JSON.stringify({
    'generation:template:new': { operationId: 'templates.create', stepId: 'cross-domain-step', input: '{"title":"别的域"}' },
  })));
  // 写作域完成一次真实保存：成功落地后只应清自己的条目，不动角色/定义域的
  await row(page, '十点。船没来').click();
  await edit(page, '甲');
  await saved(page);
  const log = JSON.parse(await ev(page, () => sessionStorage.getItem('sth.pendingWrites')) ?? '{}');
  assert.ok(log['generation:template:new'], `写作域保存不得删除其他领域的 pending，实际：${JSON.stringify(log)}`);
  assert.equal(log['generation:template:new'].stepId, 'cross-domain-step');
});

test('轮次五：历史快照三层只读，编辑被拦、不产生修订（P1-6）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const before = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  const page = await open(t, browser, origin, `/drafts/${f.drafts.d3.draftId}?revision=1`);
  // 快照已读出（正文是修订 1 的内容）
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent.length > 0, null, { timeout: 8000 });
  // 先把逻辑焦点落到正文 pane（阅读态正文是 data-nav 的可聚焦 article），再按 Enter
  await page.locator('article[data-nav][aria-label="正文"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await editable(page), false, '历史快照不得经 Enter 进入编辑态');
  // 点击正文也不得开始编辑
  await page.locator('.prose-sth p').first().click().catch(() => {});
  await page.waitForTimeout(300);
  assert.equal(await editable(page), false, '点击快照正文不得开始编辑');
  // 服务端没有产生任何新修订、内容未被改动
  const after = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(after.revision, before.revision, '只读快照不得产生修订');
  assert.equal(after.body, before.body, '快照内容不得改动服务端正文');
});

test('轮次五：takeTheirs 之后丢弃草稿回退到服务端版本（P1-8）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  await row(page, '十点。船没来').click();
  // 别处先改一版，制造 409
  await f.invoke('draft.revise', { draftId: f.drafts.d3.draftId, expectedRevision: 1, body: '别处的新版本甲。' });
  await edit(page, '我的改动');
  const alert = page.getByRole('alert');
  await alert.waitFor({ timeout: 8000 });
  await page.keyboard.press('Escape');
  // 改用最新版本：正文换成别处的版本，基线必须一起换（P1-8）
  await page.getByRole('button', { name: '改用最新版本' }).click();
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent === '别处的新版本甲。');
  // P1-7 丢弃语义：把下一次 draft.revise 卡在「已发出、未回包」的在途态（ deterministic，不靠防抖时序）。
  // 确认丢弃 = 取消未发出的防抖任务 + 单独等在途请求对账，绝不主动发送还在防抖窗口里的输入。
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (body?.operationId === 'draft.revise') { await gate; await route.continue(); return; }
    await route.continue();
  });
  await edit(page, '要丢弃的字');
  // 等防抖(1100ms)把请求发出去并卡在 gate 上：此时服务端正文仍是「别处的新版本甲。」（请求未放行）
  await page.waitForTimeout(1400);
  // 导航触发守卫；确认丢弃会 awaitInflight() 等在途请求，在 release() 前先不 resolve
  await ev(page, () => { history.pushState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.getByRole('button', { name: '丢弃草稿' }).waitFor({ timeout: 8000 });
  const clicked = page.getByRole('button', { name: '丢弃草稿' }).click(); // awaitInflight 挂起，先不 await
  await page.waitForTimeout(200);
  release(); // 放行在途请求：已发送内容照常落库对账（receipt/别名/pending），迟到 UI 回调由代次检查隔离
  await clicked;
  await page.waitForTimeout(400);
  const after = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(after.body, '别处的新版本甲。要丢弃的字', '丢弃不主动发送，但在途已发出的请求对账后照常落库（P1-7）');
  // 丢弃后不再弹守卫、无未保存标记
  await ev(page, () => { history.pushState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole('button', { name: '丢弃草稿' }).count(), 0, '丢弃完成后不得再弹离页守卫');
});
test('轮次五：对照稿结果不明后重试不重复建批（P1-4）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  await f.invoke('generation.plans.create', { title: '长文 · 稳定', executor: 'openai-compatible', provider: 'none', model: 'test-model', parameters: {} });
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  await row(page, '阿舟站在栈桥边').click();
  const panel = page.locator('[data-col="panel"]');
  await panel.getByRole('tab', { name: '对照稿' }).click();
  // 第一次批次创建：请求送到后端但响应丢失。invoke 的 recover 会立即查回执，
  // 此时批次已落地（replayed:true），第一次提交即静默恢复成功——这正是「不重复建批」的核心：
  // 整个会话无论点几次「生成」，后端只能有这一个批次（同一 stepId 重发被服务端回执拦截）。
  let droppedBatch = 0;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (body?.operationId === 'generation.batches.create' && droppedBatch === 0) {
      droppedBatch++;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  await panel.getByRole('button', { name: '生成' }).click();
  // recover 核回执拿到已落地批次，直接复用并提示已提交（绝不新建第二批）
  await page.getByText('已提交对照稿任务').waitFor({ timeout: 8000 });
  // 再点一次：这是同一动作的重发（同 stepId），服务端凭回执重放，不产生新批次
  await panel.getByRole('button', { name: '生成' }).click();
  await page.waitForTimeout(1500); // 等第二次点击的回执/提交走完
  const { items } = await f.invoke('generation.batches.list', { limit: 10 });
  const mine = items.filter(x => x.title.includes('渡口 · 对照稿'));
  assert.equal(mine.length, 1, `响应丢失后重试点生成不得重复建批，实际 ${mine.length} 个对照稿批次`);
  assert.equal(droppedBatch, 1, '第一次批次请求的响应确实被丢弃过');
});

test('轮次五：新建定义响应丢失后改内容再保存不重复创建（P1-9）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/templates');
  await page.getByRole('link', { name: '新建' }).click(); // DefinitionList 的「新建」是 <Button as="a">，渲染为链接
  await page.waitForURL('**/templates/new');
  await page.fill('input[placeholder="未命名"]', '不确定模板');
  await page.fill('input[placeholder="key"]', 'uncertain');
  await page.fill('input[placeholder="标签"]', '镜头');
  // 第一次创建：请求落地但响应丢失
  let droppedCreate = 0;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (body?.operationId === 'templates.create' && droppedCreate === 0) {
      droppedCreate++;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: '创建' }).click();
  // 响应丢失但回执可恢复：invoke 静默恢复，创建成功后直达导航到真实 ID（P1-9 实测路径）
  await page.waitForURL(u => /^\/templates\/[^/]+$/.test(new URL(u).pathname) && !new URL(u).pathname.endsWith('/new'), { timeout: 10_000 });
  // 在真实条目里继续改内容，再保存：必须走修订，不得再次创建。保存成功无 toast，以「有未保存的改动」消失为完成信号
  await page.fill('input[placeholder="未命名"]', '不确定模板·改');
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.getByText('有未保存的改动').waitFor({ state: 'detached', timeout: 8000 });
  const list = await invoke('templates.list', { limit: 50 });
  const mine = list.items.filter(x => x.title.startsWith('不确定模板'));
  assert.equal(mine.length, 1, `响应丢失后改内容再保存不得重复创建，实际 ${mine.length} 个同名模板`);
  assert.equal(mine[0].title, '不确定模板·改', '第二次输入必须以修订写进同一个定义');
  const detail = await invoke('templates.get', { templateId: mine[0].templateId });
  assert.equal(detail.title, '不确定模板·改');
  assert.ok(detail.revision >= 2, `真实 ID 下应累计修订（创建+修订），实际 revision=${detail.revision}`);
  assert.equal(droppedCreate, 1);
  // 身份迁移是直达导航：不得弹出离页守卫
  assert.equal(await page.getByRole('button', { name: '丢弃草稿' }).count(), 0, '创建成功的身份迁移不得触发离页守卫');
});

test('轮次五：旧页面键盘 Enter/Esc 保留 scope 与搜索词（P2-2）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const scene = await invoke('scene.create', { title: '渡口' });
  const narrative = await invoke('narrative.save', {
    title: '渡口夜色', sceneId: scene.sceneId, sceneRevision: scene.revision,
    eventOrder: [], viewpoint: { kind: 'omniscient' }, knownEvents: [],
  });
  const scope = `?sceneId=${encodeURIComponent(scene.sceneId)}&q=${encodeURIComponent('渡口')}`;
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/narratives${scope}`);
  // 列表按 q 过滤出这条讲述，且自动选中第一行
  await page.waitForSelector('[data-col="editor"] [role="option"]');
  const options = await page.locator('[data-col="editor"] [role="option"]').allInnerTexts();
  assert.ok(options.some(v => v.includes('渡口夜色')), `集合应含过滤结果，实际：${options.join('|')}`);
  // 键盘 Enter 进详情：地址必须保留 sceneId 与 q（P2-2 修复前键盘丢参）
  await page.keyboard.press('Enter');
  await page.waitForURL(u => new URL(u).pathname === `/narratives/${narrative.narrativeId}`, { timeout: 8000 });
  const detailUrl = new URL(page.url());
  assert.equal(detailUrl.searchParams.get('sceneId'), scene.sceneId, 'Enter 进详情必须保留 sceneId');
  assert.equal(detailUrl.searchParams.get('q'), '渡口', 'Enter 进详情必须保留搜索词 q');
  // Esc 回集合：地址同样保留 scope 与 q
  await page.keyboard.press('Escape');
  await page.waitForURL(u => new URL(u).pathname === '/narratives', { timeout: 8000 });
  const listUrl = new URL(page.url());
  assert.equal(listUrl.searchParams.get('sceneId'), scene.sceneId, 'Esc 回集合必须保留 sceneId');
  assert.equal(listUrl.searchParams.get('q'), '渡口', 'Esc 回集合必须保留搜索词 q');
});

test('轮次五：非法地址在数据加载前 404，手机档焦点落正文可见（P2-3）', async t => {
  const origin = await startService(t);
  await seedWriting(origin);
  const browser = await launch(t);
  // 手机档（390×844）单 pane：404 必须在正文 pane 可见，不能被隐藏栏吞掉
  const page = await open(t, browser, origin, '/diaries/不存在的编号?revision=abc', { width: 390, height: 844 });
  await page.getByText('不是 Sth 的页面').waitFor({ timeout: 8000 });
  // 404 文案带来源地址
  const body = await page.locator('[data-col="editor"]').innerText();
  assert.ok(body.includes('不存在的编号'), '404 文案要带来源地址');
  // 焦点落正文 pane：404 所在 pane 没有被 inert / 宽度归零
  const editorHidden = await ev(page, () => {
    const pane = document.querySelector('[data-pane="editor"]');
    return !pane || pane.inert || pane.classList.contains('w-0') || pane.getBoundingClientRect().width === 0;
  });
  assert.equal(editorHidden, false, '手机档 404 必须显示在可见正文 pane');
  // 已知头的非法形状不得触发后端读取（数据加载前已拦截）
  const requests = [];
  page.on('request', r => { if (r.url().includes('/api/web/invoke')) requests.push(r.postData() ?? ''); });
  await page.goto(`/diaries/${encodeURIComponent('也不存在')}/extra`);
  await page.getByText('不是 Sth 的页面').waitFor({ timeout: 8000 });
  assert.equal(requests.filter(b => b.includes('diary.read')).length, 0, '非法形状不得发出 diary.read');
});
