// 轮次五 P1/P2 修复回归：pending 日志跨域不覆盖、历史快照三层只读、takeTheirs 原子更新基线、
// 对照稿重试不重复建批、新建定义不确定后不重复创建、旧页面键盘 Enter/Esc 保留 scope/q、非法地址加载前 404。
// 轮次六测试质量复审：P1-4/P1-9 原用例的 receipt 一路畅通（静默恢复），从没真正进入「未确认」分支，
// 现拆成「响应丢失静默恢复」与「落地但 receipt 失败的真未确认」两类；P1-8 补确定性丢弃断言；P2-3 导航前监听。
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
  await ev(page, () => { history.pushState(null, '', '/recent'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.getByRole('button', { name: '丢弃草稿' }).waitFor({ timeout: 8000 });
  const clicked = page.getByRole('button', { name: '丢弃草稿' }).click(); // awaitInflight 挂起，先不 await
  await page.waitForTimeout(200);
  release(); // 放行在途请求：已发送内容照常落库对账（receipt/别名/pending），迟到 UI 回调由代次检查隔离
  await clicked;
  await page.waitForTimeout(400);
  const after = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(after.body, '别处的新版本甲。要丢弃的字', '丢弃不主动发送，但在途已发出的请求对账后照常落库（P1-7）');
  // 丢弃后不再弹守卫、无未保存标记
  await ev(page, () => { history.pushState(null, '', '/recent'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole('button', { name: '丢弃草稿' }).count(), 0, '丢弃完成后不得再弹离页守卫');
});

// 轮次六：takeTheirs 后的「丢弃回退基线」必须真的执行丢弃，且中途没有任何成功保存覆盖基线（P1-8 弱断言修复）。
// 去掉 takeTheirs 里的 baseline: c.body（store.ts）或丢弃改用 d.rev 回退时，本用例必须失败：
// 修订 1 基线 + 修订 2 正文会导致「丢弃后」的下次自动保存把旧正文配新修订号写回（正文不回退、修订推进）。
test('轮次六：takeTheirs 后输入未保存内容再丢弃，正文回退到服务端最新版本（P1-8）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  await row(page, '十点。船没来').click();
  // 别处推进到修订 2，制造 409
  await f.invoke('draft.revise', { draftId: f.drafts.d3.draftId, expectedRevision: 1, body: '别处的新版本甲。' });
  await edit(page, '我的改动');
  await page.getByRole('alert').waitFor({ timeout: 8000 });
  await page.keyboard.press('Escape');
  // 改用最新版本：正文与已落盘基线一起换到修订 2（P1-8）
  await page.getByRole('button', { name: '改用最新版本' }).click();
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent === '别处的新版本甲。');
  // 再输入一段并停在防抖窗口里（绝不等到自动保存成功覆盖基线），然后离页并确认丢弃
  await edit(page, '又一段未落盘');
  await ev(page, () => { history.pushState(null, '', '/recent'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.getByRole('button', { name: '丢弃草稿' }).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: '丢弃草稿' }).click();
  // 丢弃完成 = 确认框真的关闭；正文此时已回退到基线（修订 2 的原文），未落盘输入消失
  await page.getByRole('alertdialog').waitFor({ state: 'detached', timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('.prose-sth p')?.textContent === '别处的新版本甲。', null, { timeout: 8000 });
  // 停留超过一个防抖周期：若基线没被 takeTheirs 更新，这里会把修订 1 的旧正文配修订 2 静默保存回去
  await page.waitForTimeout(1600);
  const after = await f.invoke('draft.read', { draftId: f.drafts.d3.draftId });
  assert.equal(after.body, '别处的新版本甲。', '丢弃后服务端不得出现旧正文回写或未落盘输入');
  assert.equal(after.revision, 2, `丢弃后修订号不得退回也不得推进，实际 revision=${after.revision}`);
  assert.equal(await unsavedDot(page), false, '丢弃完成后不得残留未保存标记');
});

test('轮次五：对照稿结果不明后重试不重复建批（P1-4，响应丢失但回执静默恢复）', async t => {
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
  // 再点一次：同一 action 已确认 batchId，走 batchId 短路（不再发出任何建批请求）
  await panel.getByRole('button', { name: '生成' }).click();
  // 等第二次动作明确结束：成功 toast 送达才算，不再用固定 1500ms 猜测
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-sonner-toast]')].filter(x => x.offsetParent !== null).length >= 2,
    null, { timeout: 8000 },
  );
  const { items } = await f.invoke('generation.batches.list', { limit: 10 });
  const mine = items.filter(x => x.title.includes('渡口 · 对照稿'));
  assert.equal(mine.length, 1, `响应丢失后重试点生成不得重复建批，实际 ${mine.length} 个对照稿批次`);
  assert.equal(droppedBatch, 1, '第一次批次请求的响应确实被丢弃过');
});

// 轮次六新增（P1-4 弱断言修复）：批次请求已落地、但首次回执查询也失败 → 真正进入「未确认」分支（panel.ts 的 pending.batch 路径）。
// 断言链：界面先进入未确认态 → 恢复网络后再点 → 面板以「同一个 stepId」重发，服务端凭回执去重 → 最终只有一批。
test('轮次六：对照稿已落地但回执失败进入未确认，重试沿用原 stepId 不重复建批（P1-4）', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  await f.invoke('generation.plans.create', { title: '长文 · 稳定', executor: 'openai-compatible', provider: 'none', model: 'test-model', parameters: {} });
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/chapters/${f.chapters.ferry}`);
  await row(page, '阿舟站在栈桥边').click();
  const panel = page.locator('[data-col="panel"]');
  await panel.getByRole('tab', { name: '对照稿' }).click();
  // 断网只断第一批次的「响应 + 首次回执」：请求已在服务端落地，但 invoke/recover 两步都拿不到结果 → uncertain
  let dropping = true;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (dropping && body?.operationId === 'generation.batches.create') { await route.fetch(); await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await page.route('**/api/web/receipt', async route => {
    const body = route.request().postDataJSON();
    if (dropping && body?.operationId === 'generation.batches.create') { await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await panel.getByRole('button', { name: '生成' }).click();
  // 界面确实进入未确认态：uncertain toast 出现，且 pending 以原始 stepId 落进会话日志
  await page.getByText('对照稿任务结果未确认').waitFor({ timeout: 8000 });
  const first = await ev(page, () => {
    const log = JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}');
    const entry = Object.entries(log).find(([k]) => k.startsWith('panel:draft:batch:'));
    return entry ? { key: entry[0], stepId: entry[1].stepId } : null;
  });
  assert.ok(first?.stepId, '未确认后 pending 必须以原 stepId 写入会话日志');
  // 服务端这一批其实已经落地（只是前端没拿到确认）
  const landed = await f.invoke('generation.batches.list', { limit: 10 });
  const mineBefore = landed.items.filter(x => x.title.includes('渡口 · 对照稿'));
  assert.equal(mineBefore.length, 1, '前置：第一批已落地，只是确认失败');
  // 恢复网络重试：面板先核回执，拿到已落地批次直接用（同 stepId，绝不新建）
  dropping = false;
  await panel.getByRole('button', { name: '生成' }).click();
  await page.getByText('已提交对照稿任务').waitFor({ timeout: 8000 });
  const { items } = await f.invoke('generation.batches.list', { limit: 10 });
  const mine = items.filter(x => x.title.includes('渡口 · 对照稿'));
  assert.equal(mine.length, 1, `未确认后重试不得重复建批，实际 ${mine.length} 个对照稿批次`);
  assert.equal(mine[0].batchId, mineBefore[0].batchId, '重试必须复用第一次已落地的批次');
  // 对账完成后日志清掉这一条；万一这次重试又发请求，stepId 也只能是原来的
  const after = await ev(page, key => {
    const log = JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}');
    return log[key] ?? null;
  }, first.key);
  assert.equal(after?.stepId ?? first.stepId, first.stepId, '重试不得换掉原 stepId');
});

test('轮次五：新建定义响应丢失后改内容再保存不重复创建（P1-9，响应丢失但回执静默恢复）', async t => {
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

// 轮次六新增（P1-9 弱断言修复）：创建已落地但首次回执失败 → 真进「未确认」态；改内容再保存必须先核回执、
// 以真实 ID 走修订（store.ts createDefinition 的 pending 对账分支），绝不退回盲创建；随后修订也失去确认时走身份迁移。
test('轮次六：创建落地但回执失败进入未确认，改内容再保存对账为修订不重复创建（P1-9）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/templates');
  await page.getByRole('link', { name: '新建' }).click();
  await page.waitForURL('**/templates/new');
  await page.fill('input[placeholder="未命名"]', '对账模板');
  await page.fill('input[placeholder="key"]', 'recon');
  await page.fill('input[placeholder="标签"]', '镜头');
  // 创建请求落地，但响应与首次回执都失败 → createDefinition 走 uncertain 分支，创建 pending 留在 new 键下
  let dropping = true;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (dropping && body?.operationId === 'templates.create') { await route.fetch(); await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await page.route('**/api/web/receipt', async route => {
    const body = route.request().postDataJSON();
    if (dropping && body?.operationId === 'templates.create') { await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await page.getByRole('button', { name: '创建' }).click();
  // 界面确实进入未确认态：未确认提示出现、仍在 /templates/new、创建 pending 以原 stepId 落日志
  await page.getByText('保存结果未确认').waitFor({ timeout: 8000 });
  assert.ok(new URL(page.url()).pathname.endsWith('/templates/new'), '创建未确认时身份不得迁移，仍停在新建页');
  const first = await ev(page, () => {
    const log = JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}');
    return log['generation:template:new'] ?? null;
  });
  assert.ok(first?.stepId, '创建未确认后 pending 必须以原 stepId 写入会话日志');
  // 改内容再保存：恢复网络，store 先核回执拿到已落地定义，再以真实 ID 提交修订（不是再次创建）
  dropping = false;
  await page.fill('input[placeholder="未命名"]', '对账模板·改');
  await page.getByRole('button', { name: '创建' }).click(); // 仍是新建页，按钮还是「创建」，但 store 内部应改走修订
  await page.waitForURL(u => /^\/templates\/[^/]+$/.test(new URL(u).pathname) && !new URL(u).pathname.endsWith('/new'), { timeout: 10_000 });
  const list = await invoke('templates.list', { limit: 50 });
  const mine = list.items.filter(x => x.title.startsWith('对账模板'));
  assert.equal(mine.length, 1, `创建落地后对账再保存不得重复创建，实际 ${mine.length} 个同名模板`);
  const detail = await invoke('templates.get', { templateId: mine[0].templateId });
  assert.equal(detail.title, '对账模板·改', '第二次输入必须以修订写进同一个定义');
  assert.ok(detail.revision >= 2, `真实 ID 下应累计修订（创建+修订），实际 revision=${detail.revision}`);
  // 随后修订也失去确认：请求落地但响应与首次回执都失败 → 身份迁移到真实 ID、界面保持未确认态
  let dropping2 = true;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (dropping2 && body?.operationId === 'templates.update') { await route.fetch(); await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await page.route('**/api/web/receipt', async route => {
    const body = route.request().postDataJSON();
    if (dropping2 && body?.operationId === 'templates.update') { await route.abort('connectionreset'); return; }
    await route.continue();
  });
  await page.fill('input[placeholder="未命名"]', '对账模板·再改');
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.getByText('保存结果未确认').waitFor({ timeout: 8000 });
  const pending2 = await ev(page, id => {
    const log = JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}');
    return log[`generation:template:${id}`] ?? null;
  }, mine[0].templateId);
  assert.ok(pending2?.stepId, '修订未确认必须以原 stepId 落在真实 ID 名下');
  assert.notEqual(pending2.stepId, first.stepId, '第二次动作必须是新的 stepId（新动作不与创建共用）');
  assert.ok(!new URL(page.url()).pathname.endsWith('/new'), '创建已确认，身份必须已在真实条目下');
  // 恢复网络再保存：同一输入沿用原 stepId 重发，后端按 stepId 去重，修订号只推进一次
  dropping2 = false;
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.getByText('有未保存的改动').waitFor({ state: 'detached', timeout: 8000 });
  const finalDetail = await invoke('templates.get', { templateId: mine[0].templateId });
  assert.equal(finalDetail.title, '对账模板·再改', '未确认后重试的输入必须原样落地');
  assert.equal(finalDetail.revision, detail.revision + 1, `同一 stepId 重发不得重复推进修订，实际 revision=${finalDetail.revision}`);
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
  // 已知头的非法形状不得触发后端读取（数据加载前已拦截）。
  // 轮次六修复：监听必须在导航「之前」装好，且等启动与路由处理链走完（404 文案是同步渲染，不代表 loadLibrary/applyPath 结束）再计数。
  const requests = [];
  page.on('request', r => { if (r.url().includes('/api/web/invoke')) requests.push(r.postData() ?? ''); });
  await page.goto(`/diaries/${encodeURIComponent('也不存在')}/extra`);
  await page.getByText('不是 Sth 的页面').waitFor({ timeout: 8000 });
  // 404 出现后短停，覆盖 start()（loadLibrary → applyPath）仍在收尾的窗口；链上任何 diary.read 都已被计数
  await page.waitForTimeout(400);
  assert.equal(requests.filter(b => b.includes('diary.read')).length, 0, '非法形状不得发出 diary.read');
});

for (const entry of [
  { collection: 'characters', create: 'character.create', list: 'character.list', id: 'characterId' },
  { collection: 'sources', create: 'source.create', list: 'source.list', id: 'sourceId' },
  { collection: 'templates', create: 'templates.create', list: 'templates.list', id: 'templateId' },
]) {
  test('刷新后用创建回执打开真实条目 ' + entry.collection, async t => {
    const origin = await startService(t);
    const invoke = webInvoke(origin);
    const { projectId } = await invoke('project.create', { title: '待恢复的作品' });
    const browser = await launch(t);
    const page = await open(t, browser, origin, '/' + entry.collection + '/new?projectId=' + projectId);
    page.on('dialog', dialog => dialog.accept());
    const title = '待恢复的条目';
    const editor = page.locator('[data-col="editor"]');
    if (entry.collection === 'templates') {
      await page.fill('input[placeholder="未命名"]', title);
      await page.fill('input[placeholder="key"]', 'audit');
      await page.fill('input[placeholder="标签"]', '核对');
    } else {
      await editor.locator('input').first().fill(title);
      await editor.locator('textarea').first().fill('确认创建的原文');
    }
    let dropping = true;
    const steps = [];
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (request?.operationId !== entry.create) return route.continue();
      steps.push(request.stepId);
      if (!dropping) return route.continue();
      const result = await route.fetch();
      assert.equal(result.status(), 200);
      return route.abort('connectionreset');
    });
    await page.route('**/api/web/receipt', route =>
      dropping && route.request().postDataJSON()?.operationId === entry.create
        ? route.abort('connectionreset') : route.continue());
    await editor.getByRole('button', { name: /^(创建|保存|创建角色|创建资料)$/ }).click();
    await page.getByText(/结果未确认/).first().waitFor();
    const matching = async () => (await invoke(entry.list, { limit: 50 })).items.filter(row =>
      row.title === title || row.name === title || row.authorName === title);
    const original = (await matching())[0];
    assert.ok(original);
    dropping = false;
    await page.reload();
    await page.waitForURL(url => url.pathname === '/' + entry.collection + '/' + original[entry.id]);
    assert.equal(new URL(page.url()).searchParams.get('projectId'), projectId);
    await editor.getByText(title, { exact: true }).first().waitFor();
    assert.equal((await matching()).length, 1);
    assert.equal(steps.length, 1);
  });
}

test('恢复新建资料后遇到版本冲突，保留内容并可继续保存', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/sources/new');
  const editor = page.locator('[data-col="editor"]');
  const body = editor.locator('textarea').first();
  const create = editor.getByRole('button', { name: '保存', exact: true });
  let dropping = true;
  const reads = [];
  await page.route('**/api/web/invoke', async route => {
    const { operationId, input } = route.request().postDataJSON();
    if (operationId === 'source.read') reads.push(input.sourceId);
    if (operationId !== 'source.create' || !dropping) return route.continue();
    assert.equal((await route.fetch()).status(), 200);
    return route.abort('connectionreset');
  });
  await page.route('**/api/web/receipt', route =>
    dropping && route.request().postDataJSON()?.operationId === 'source.create'
      ? route.abort('connectionreset') : route.continue());
  await editor.locator('input').first().fill('资料冲突回归');
  await body.fill('创建时的正文');
  await create.click();
  await page.getByText(/结果未确认/).first().waitFor();
  const { items: [original] } = await invoke('source.list', { limit: 10 });
  await invoke('source.revise', { sourceId: original.sourceId, expectedRevision: 1, body: '其他客户端已修改' });
  dropping = false;
  await body.fill('只有浏览器里的正文');
  await create.click();
  await page.waitForURL(url => url.pathname === '/sources/' + original.sourceId);
  const keepMine = editor.getByRole('button', { name: '保留我的改动' });
  await keepMine.click();
  assert.equal(await body.inputValue(), '只有浏览器里的正文');
  const revised = page.waitForResponse(response => response.ok() && response.url().endsWith('/api/web/invoke')
    && response.request().postDataJSON()?.operationId === 'source.revise');
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  await revised;
  const saved = await invoke('source.read', { sourceId: original.sourceId });
  assert.equal(saved.revision, 3);
  assert.equal(saved.body, '只有浏览器里的正文');
  assert.ok(reads.includes(original.sourceId));
  assert.ok(!reads.includes('new'));
  assert.equal((await invoke('source.list', { limit: 10 })).items.length, 1);
});

test('批次已入库但响应挂起时刷新，只恢复原批次', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  await f.invoke('generation.plans.create', { title: '刷新验收', executor: 'openai-compatible', provider: 'none', model: 'test-model', parameters: {} });
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/chapters/' + f.chapters.ferry);
  const choose = async () => {
    await row(page, '阿舟站在栈桥边').click();
    const panel = page.locator('[data-col="panel"]');
    await panel.getByRole('tab', { name: '对照稿' }).click();
    return panel.getByRole('button', { name: '生成' });
  };
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let signalLanded;
  const landed = new Promise(resolve => { signalLanded = resolve; });
  const steps = [];
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request?.operationId !== 'generation.batches.create') return route.continue();
    steps.push(request.stepId);
    if (steps.length > 1) return route.continue();
    const result = await route.fetch();
    signalLanded((await result.json()).result.batchId);
    await held;
    await route.abort('connectionreset').catch(() => {});
  });
  try {
    await (await choose()).click();
    const originalId = await landed;
    const receipt = page.waitForResponse(response => response.url().endsWith('/api/web/receipt')
      && response.request().postDataJSON()?.operationId === 'generation.batches.create');
    const refreshed = page.waitForEvent('framenavigated');
    const reload = page.reload();
    await refreshed;
    release();
    await reload;
    assert.equal((await receipt).status(), 200);
    await (await choose()).click();
    await page.getByText('已提交对照稿任务').waitFor();
    const { items } = await f.invoke('generation.batches.list', { limit: 10 });
    assert.deepEqual(items.map(item => item.batchId), [originalId]);
    assert.equal(steps.length, 1);
  } finally { release(); }
});

const badGateway = { status: 502, contentType: 'text/plain', body: 'Bad Gateway' };
const logEntry = (page, key) => page.evaluate(key => JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}')[key], key);

for (const target of ['source', 'batch']) {
  test(`masked 502 recovers one committed ${target} with its original step`, async t => {
    const origin = await startService(t);
    const invoke = webInvoke(origin);
    const browser = await launch(t);
    const operationId = target === 'source' ? 'source.create' : 'generation.batches.create';
    let page, submit;
    if (target === 'source') {
      page = await open(t, browser, origin, '/sources/new');
      const editor = page.locator('[data-col="editor"]');
      await editor.locator('input').first().fill('网关回归');
      await editor.locator('textarea').first().fill('已提交的正文');
      submit = editor.getByRole('button', { name: '保存' });
    } else {
      const fixture = await seedWriting(origin);
      await invoke('generation.plans.create', { title: '网关回归', executor: 'openai-compatible', provider: 'none', model: 'synthetic-only', parameters: {} });
      page = await open(t, browser, origin, '/chapters/' + fixture.chapters.ferry);
      await row(page, '阿舟站在栈桥边').click();
      const panel = page.locator('[data-col="panel"]');
      await panel.getByRole('tab', { name: '对照稿' }).click();
      submit = panel.getByRole('button', { name: '生成' });
    }
    const steps = [], receipts = [];
    let id;
    await page.route('**/api/web/invoke', async route => {
      const request = route.request().postDataJSON();
      if (request.operationId !== operationId) return route.continue();
      steps.push(request.stepId);
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      id = (await response.json()).result[target + 'Id'];
      return route.fulfill(badGateway);
    });
    await page.route('**/api/web/receipt', route => {
      const request = route.request().postDataJSON();
      if (request.operationId === operationId) {
        receipts.push(request.stepId);
        if (target === 'batch' && receipts.length === 1) return route.fulfill(badGateway);
      }
      return route.continue();
    });
    await submit.press('Enter');
    if (target === 'source') {
      await page.waitForURL(url => url.pathname === '/sources/' + id);
    } else {
      await page.getByText('对照稿任务结果未确认', { exact: true }).waitFor();
      await submit.click();
      await page.getByText('已提交对照稿任务', { exact: true }).waitFor();
    }
    assert.equal(steps.length, 1);
    assert.deepEqual(receipts, target === 'source' ? steps : [steps[0], steps[0]]);
    const { items } = await invoke(target === 'source' ? 'source.list' : 'generation.batches.list', { limit: 10 });
    assert.deepEqual(items.map(item => item[target + 'Id']), [id]);
  });
}

test('refresh a known source on /new before its revision lands', { timeout: 30_000 }, async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const page = await open(t, await launch(t), origin, '/sources/new');
  page.on('dialog', dialog => dialog.accept());
  const editor = page.locator('[data-col="editor"]');
  const body = editor.locator('textarea').first();
  const save = editor.getByRole('button', { name: '保存', exact: true });
  const creates = [], revisions = [], receipts = [];
  const held = Promise.withResolvers(), sent = Promise.withResolvers();
  let sourceId;
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request.operationId === 'source.create') {
      creates.push(request.stepId);
      const response = await route.fetch();
      sourceId = (await response.json()).result.sourceId;
      return route.fulfill(badGateway);
    }
    if (request.operationId === 'source.revise') {
      revisions.push(request);
      if (revisions.length === 1) {
        sent.resolve();
        await held.promise;
        return route.abort().catch(() => {});
      }
    }
    return route.continue();
  });
  await page.route('**/api/web/receipt', route => {
    const request = route.request().postDataJSON();
    receipts.push(request);
    return receipts.length === 1 ? route.fulfill(badGateway) : route.continue();
  });
  try {
    await editor.locator('input').first().fill('刷新回归');
    await body.fill('原文');
    await save.click();
    await editor.getByText(/保存结果未确认/).waitFor();
    await body.fill('待送达的修订');
    await save.click();
    await sent.promise;
    assert.equal(new URL(page.url()).pathname, '/sources/new');
    const entry = await logEntry(page, 'source:new');
    assert.equal(entry.stepId, revisions[0].stepId);
    assert.deepEqual(JSON.parse(entry.input), revisions[0].input);
    await body.fill('请求发出后又改的正文');
    const missing = page.waitForResponse(r => r.url().endsWith('/api/web/receipt') && r.request().postDataJSON().stepId === entry.stepId);
    const navigated = page.waitForEvent('framenavigated');
    const reload = page.reload();
    await navigated;
    held.resolve();
    await reload;
    assert.equal((await missing).status(), 404);
    await page.waitForURL(url => url.pathname === '/sources/' + sourceId);
    await body.waitFor();
    assert.equal(await body.inputValue(), '请求发出后又改的正文');
    assert.equal((await logEntry(page, 'source:' + sourceId)).stepId, entry.stepId);
    await save.click();
    await editor.getByText('请求发出后又改的正文', { exact: true }).waitFor();
    assert.equal(creates.length, 1);
    assert.deepEqual(receipts.slice(0, 2).map(r => r.stepId), [creates[0], creates[0]]);
    assert.equal(revisions.length, 3);
    assert.deepEqual(revisions[1], revisions[0]);
    assert.notEqual(revisions[2].stepId, entry.stepId);
    assert.equal(revisions[2].input.expectedRevision, 2);
    const { items } = await invoke('source.list', { limit: 10 });
    assert.deepEqual(items.map(item => item.sourceId), [sourceId]);
    const saved = await invoke('source.read', { sourceId });
    assert.equal(saved.revision, 3);
    assert.equal(saved.body, '请求发出后又改的正文');
  } finally { held.resolve(); }
});

test('late source create settles without replacing the pinned source after Back', { timeout: 30_000 }, async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const pinned = await invoke('source.create', { title: '资料 B', kind: 'setting', body: '资料 B 的原文' });
  const page = await open(t, await launch(t), origin, pinned.href);
  const editor = page.locator('[data-col="editor"]');
  await page.evaluate(() => {
    history.pushState(null, '', '/sources/new');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  const committed = Promise.withResolvers(), held = Promise.withResolvers();
  let stepId;
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request.operationId !== 'source.create') return route.continue();
    stepId = request.stepId;
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    committed.resolve((await response.json()).result);
    await held.promise;
    return route.fulfill({ response });
  });
  try {
    await editor.locator('input').first().fill('资料 A');
    await editor.locator('textarea').first().fill('资料 A 的原文');
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    const created = await committed.promise;
    assert.equal((await logEntry(page, 'source:new')).stepId, stepId);
    await page.goBack();
    await page.getByRole('button', { name: '丢弃草稿', exact: true }).click();
    await editor.getByRole('heading', { name: pinned.title }).waitFor();
    held.resolve();
    await page.waitForFunction(() => !JSON.parse(sessionStorage.getItem('sth.pendingWrites') ?? '{}')['source:new']);
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, pinned.href);
    assert.equal(await editor.getByRole('heading').first().innerText(), pinned.title);
    await editor.getByText(pinned.body, { exact: true }).waitFor();
    assert.deepEqual((await invoke('source.list', { limit: 10 })).items.map(item => item.sourceId).sort(), [pinned.sourceId, created.sourceId].sort());
  } finally { held.resolve(); }
});
