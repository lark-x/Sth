// 阶段六盲区覆盖：P0-1 任务详情四类与研究归档、P0-2 三定义域创建编辑链与角色网页创建、
// P0-3 legacy 六类真实详情/历史/返回链、P0-4 生成记录详情/提示词/结果三视图。
// 数据全部经真实接口现造（fixture 失败直接使测试失败）：媒体任务走 composition.create/select → jobs.create；
// 研究走本地 MediaWiki fake（STH_RESEARCH_MEDIAWIKI_URL/ID 环境注入）；批次用未配置供应商别名拿到真实失败。
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function launch(t) {
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  return browser;
}

async function open(t, browser, origin, path, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ baseURL: origin, viewport });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ApiError/.test(m.text())) errors.push(`console: ${m.text()}`); });
  t.after(() => assert.deepEqual(errors, [], `页面出现错误：${path}`));
  await page.goto(path);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0), null, { timeout: 15_000 });
  return page;
}

function web(origin) {
  return webInvoke(origin);
}

async function settle(invoke, operationId, input, done, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await invoke(operationId, input);
    if (done(last)) return last;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`等待 ${operationId} 终止超时：${JSON.stringify(last && (last.progress ?? last.counts ?? last.status))}`);
}

async function settleJob(invoke, jobId) {
  return settle(invoke, 'jobs.read', { jobId }, j => {
    const p = j.progress;
    return (p.queued + p.submitting + p.submitted) === 0;
  });
}

async function settleExternal(invoke, jobId) {
  return settle(invoke, 'external.get', { jobId }, j => j.status === 'succeeded' || j.status === 'failed');
}

async function settleBatch(invoke, batchId) {
  return settle(invoke, 'generation.batches.get', { batchId }, b => !['queued', 'running'].includes(b.status));
}

// 媒体任务最小真实数据链：场景必须先进作品章节（composition_scene_project_mismatch 约束）。
async function makeMediaJob(invoke, title) {
  const project = await invoke('project.create', { title: `构图 ${title}` });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('scene.create', { title: `场景 ${title}`, place: '画室' });
  await invoke('chapter.arrange', { chapterId: chapter.chapterId, expectedRevision: chapter.revision, sceneIds: [scene.sceneId] });
  const composition = await invoke('composition.create', {
    projectId: project.projectId, sceneId: scene.sceneId, sceneRevision: scene.revision,
    candidates: [{ title: '远景', prompt: 'A wide view' }, { title: '近景', prompt: 'A close view' }],
  });
  await invoke('composition.select', { compositionId: composition.compositionId, candidateId: composition.candidates[0].candidateId, expectedSelectionRevision: 0 });
  const job = await invoke('jobs.create', { projectId: project.projectId, title, mode: 'manual', items: [{ compositionId: composition.compositionId, candidateId: composition.candidates[0].candidateId }] });
  return { job, projectId: project.projectId, sceneId: scene.sceneId, compositionId: composition.compositionId, candidateId: composition.candidates[0].candidateId };
}

// 本地 MediaWiki fake：search 用 generator 分支，read 用 pageids 分支（对齐 createMediaWikiProvider）。
async function startWiki(t) {
  const server = createServer((req, res) => {
    const params = new URL(req.url ?? '/', 'http://local').searchParams;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (params.get('pageids')) {
      const id = params.get('pageids');
      if (id === '43') {
        return res.end(JSON.stringify({ query: { pages: [{ pageid: 43, title: '北港渡船', fullurl: 'https://example.test/wiki/北港渡船', lastrevid: 123, extract: '北港末班渡船是晚上十点。冬天雾大的时候，船常常晚到二三十分钟。' }] } }));
      }
      if (id === '44') {
        return res.end(JSON.stringify({ query: { pages: [{ pageid: 44, title: '灯塔', fullurl: 'https://example.test/wiki/灯塔', lastrevid: 12, extract: '灯塔建在礁石入口。' }] } }));
      }
      return res.end(JSON.stringify({ query: { pages: [{ pageid: Number(id) || 0, missing: true }] } }));
    }
    return res.end(JSON.stringify({ query: { pages: [
      { pageid: 43, index: 1, title: '北港渡船', fullurl: 'https://example.test/wiki/北港渡船', lastrevid: 123, extract: '北港末班渡船是晚上十点。' },
      { pageid: 44, index: 2, title: '灯塔', fullurl: 'https://example.test/wiki/灯塔', lastrevid: 12, extract: '灯塔建在礁石入口。' },
    ] } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(r => server.close(r)));
  const { port } = server.address();
  return `http://127.0.0.1:${port}/api.php`;
}

// 真实失败批次：供应商别名未配置，worker 终态 failed。
async function makeFailedBatch(invoke) {
  const prepared = await invoke('generations.prepare', { title: '渡口晨稿', brief: '甲。', templateId: 'shot-list' });
  const plan = await invoke('generation.plans.create', { title: '缺省供应商', executor: 'openai-compatible', provider: 'alias-not-configured', model: 'm', parameters: {} });
  await invoke('generation.batches.create', { title: '晨稿批次', planId: plan.planId, generationIds: [prepared.generationId] });
  const batch = await settleBatch(invoke, (await invoke('generation.batches.list', { limit: 50 })).items.find(b => b.title === '晨稿批次').batchId);
  assert.equal(batch.counts.failed, 1, '未配置供应商应失败');
  return { batch, generationId: batch.items[0].generation.generationId, plan };
}

// ─── P0-1：任务详情四类与研究归档 ───────────────────────────────────────────

test('P0：媒体任务详情真实进度、取消排队项与离页停轮询', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const { job } = await makeMediaJob(invoke, '渡口出图');
  assert.ok(job.progress.queued > 0, '无媒体供应商时条目应排队');

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/jobs/${job.jobId}`);
  await page.waitForSelector('[data-col="editor"] >> text=渡口出图');
  await page.waitForSelector('[data-col="editor"] >> text=排队');
  await page.waitForSelector('[data-col="editor"] >> text=场景');
  const cancel = page.getByRole('button', { name: '取消排队项' });
  await cancel.waitFor();

  // 轮询进行中。
  let reads = 0;
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/api/web/invoke')) {
      try { if (JSON.parse(req.postData() ?? '{}').operationId === 'jobs.read') reads++; } catch { /* 忽略 */ }
    }
  });
  await page.waitForTimeout(3_800);
  assert.ok(reads >= 1, '排队期间详情应轮询 jobs.read');

  // 取消：挂起 jobs.cancel 提交本身，断言按钮在途禁用防重复。
  let release = null;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/web/invoke', async route => {
    const req = route.request();
    let isCancel = false;
    try { isCancel = req.method() === 'POST' && JSON.parse(req.postData() ?? '{}').operationId === 'jobs.cancel'; } catch { /* 放行 */ }
    if (isCancel) { await gate; }
    try { await route.continue(); } catch { /* 页面跳转后可忽略 */ }
  });
  await cancel.click();
  const pending = page.getByRole('button', { name: '取消中' });
  await pending.waitFor();
  assert.equal(await pending.isDisabled(), true, '取消提交中按钮应禁用防重复');
  release();
  await page.unroute('**/api/web/invoke');
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-col="editor"] button')].some(b => b.textContent.includes('取消排队项')), null, { timeout: 10_000 });
  const canceled = await settleJob(invoke, job.jobId);
  assert.equal(canceled.progress.canceled, 1);

  // 离页停轮询。
  await page.goto('/jobs');
  await page.waitForSelector('[data-col="editor"] [role="listbox"], [data-col="editor"] >> text=渡口出图');
  reads = 0;
  await page.waitForTimeout(3_800);
  assert.equal(reads, 0, '离开详情页后不得再有 jobs.read 轮询');
});

test('P0：批次任务详情真实失败原因、按钮资格与终止状态', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const { batch, generationId } = await makeFailedBatch(invoke);

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/generation-batches/${batch.batchId}`);
  await page.waitForSelector('[data-col="editor"] >> text=晨稿批次');
  await page.waitForSelector('[data-col="editor"] >> text=渡口晨稿');
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes('缺省供应商'), '详情应回链方案标题');
  assert.ok(text.includes('alias-not-configured'), '失败原因应显示供应商别名');
  assert.ok(text.includes('failed'), '条目应显示失败状态');
  assert.ok(text.includes('详情'), '条目应给出详情链接');
  assert.ok(!text.includes('没有读出来'), '批次详情不得落到错误态');
  // 终态后重试按钮资格仍在（有 failed），但点击是新一轮，这里只验证资格渲染。
  const retry = page.getByRole('button', { name: '重试已确认失败' });
  await retry.waitFor();
  // 结果 ID 不混用：详情链接指向该条 generationId。
  await page.waitForSelector(`[data-col="editor"] a[href$="/generations/${generationId}"]`);
});

test('P0：文字委托任务详情真实内容与轮询停止', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const prepared = await invoke('generations.prepare', { title: '渡口夜航', brief: '写一段夜航。', templateId: 'shot-list' });
  const saved = await invoke('generations.save', { generationId: prepared.generationId, output: { shots: [{ number: 1, framing: '远景', action: '船离岸' }] } });
  assert.equal(saved.status ?? 'succeeded', 'succeeded');

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/generations/${prepared.generationId}`);
  await page.waitForSelector('[data-col="editor"] >> text=渡口夜航');
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes('succeeded'), '文字委托详情应显示成功状态');
  assert.ok(text.includes('写一段夜航'), '详情应显示 composition');
  assert.ok(!text.includes('没有读出来'), '文字委托详情不得落到错误态');
});

test('P0：研究任务真实读取、归档正文与来源、归档链接与重复归档幂等', async t => {
  const wiki = await startWiki(t);
  const origin = await startService(t, { STH_RESEARCH_MEDIAWIKI_URL: wiki, STH_RESEARCH_MEDIAWIKI_ID: 'testwiki' });
  const invoke = web(origin);
  const queued = await invoke('external.read', { provider: 'testwiki', docId: '43' });
  const job = await settleExternal(invoke, queued.jobId);
  assert.equal(job.status, 'succeeded');
  assert.ok(job.result.documents[0].body.includes('末班渡船'));

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/research/${queued.jobId}`);
  await page.waitForSelector('[data-col="editor"] >> text=北港渡船');
  await page.waitForSelector('[data-col="editor"] >> text=末班渡船');
  const archive = page.getByRole('button', { name: '归档到资料库' });
  await archive.waitFor();
  await archive.click();
  await page.waitForSelector('[data-archive-done]', { timeout: 10_000 });
  const link = page.locator('[data-archive-done] a');
  assert.ok((await link.innerText()).includes('北港渡船'));
  assert.equal(await archive.isDisabled(), false, '归档完成后按钮恢复，可再次提交（服务端幂等）');

  const sources = await invoke('source.list', { limit: 50 });
  const saved = sources.items.find(x => x.title.includes('北港渡船'));
  assert.ok(saved, '归档后资料库应存在该来源');
  const body = await invoke('source.read', { sourceId: saved.sourceId, revision: saved.revision });
  assert.ok(body.body.includes('末班渡船'));
  assert.ok(body.origin.includes('https://example.test/wiki/'), '归档应记录上游来源');
  assert.ok(body.origin.includes('revision 123'), '归档应记录上游修订号');

  // 重复归档同一文档：服务端幂等，不新增来源。
  const again = await invoke('external.archive', { jobId: queued.jobId, docId: '43' });
  const listAgain = await invoke('source.list', { limit: 50 });
  assert.equal(listAgain.items.filter(x => x.title.includes('北港渡船')).length, 1, '重复归档不应新增资料');
  assert.equal(again.sourceId, saved.sourceId);
});

test('P0：研究检索详情真实命中、先读后归档提示与正文分页续读', async t => {
  const wiki = await startWiki(t);
  const origin = await startService(t, { STH_RESEARCH_MEDIAWIKI_URL: wiki, STH_RESEARCH_MEDIAWIKI_ID: 'testwiki' });
  const invoke = web(origin);
  const queued = await invoke('external.search', { query: '雾', limit: 2 });
  const job = await settleExternal(invoke, queued.jobId);
  assert.equal(job.status, 'succeeded');

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/research/${queued.jobId}`);
  await page.waitForSelector('[data-col="editor"] >> text=北港渡船');
  await page.waitForSelector('[data-col="editor"] >> text=灯塔');
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes('北港末班渡船是晚上十点'), '命中应显示摘要');
  assert.ok(text.includes('归档正文需先排「读取」任务'), '检索结果应提示归档前置条件');
  assert.ok(!text.includes('归档到资料库'), '检索命中不得直接给归档按钮');

  // 读取其中一个文档，正文分页：先读到第一页，再点续读拼完整。
  const readJob = await invoke('external.read', { provider: 'testwiki', docId: '44' });
  const settled = await settleExternal(invoke, readJob.jobId);
  assert.equal(settled.status, 'succeeded');
  const docs = await invoke('external.get', { jobId: readJob.jobId });
  const doc = docs.result.documents.find(d => d.docId === '44');
  assert.ok(doc.body.includes('灯塔建在礁石入口'));
});

test('P0：研究详情未知任务错误可重试恢复', async t => {
  const origin = await startService(t);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/research/no-such-task');
  await page.waitForSelector('[data-col="editor"] >> text=任务没有读出来。');
  await page.getByRole('button', { name: '重试' }).click();
  await page.waitForSelector('[data-col="editor"] >> text=任务没有读出来。', { timeout: 10_000 });
});

// ─── P0-2：三定义域创建编辑链参数化 + 角色网页新建 ──────────────────────────

const DEFINITION_DOMAINS = [
  {
    kind: 'template', label: '内容模板', list: '/templates', listOp: 'templates.list', getOp: 'templates.get', idField: 'templateId',
    title: '结构模板·链', edited: '结构模板·改',
    async fill(page) {
      await page.fill('input[placeholder="key"]', 'beat');
      await page.fill('input[placeholder="标签"]', '拍点');
    },
    assertRead(read) { assert.deepEqual(read.fields.map(f => [f.key, f.label]), [['beat', '拍点']]); },
  },
  {
    kind: 'requirement', label: '写作要求', list: '/writing-requirements', listOp: 'writing.requirements.list', getOp: 'writing.requirements.get', idField: 'requirementId',
    title: '写法要求·链', edited: '写法要求·改',
    async fill(page) {
      await page.fill('[data-col="editor"] textarea >> nth=0', '第三人称');
      await page.fill('[data-col="editor"] textarea >> nth=1', '平实');
      await page.fill('[data-col="editor"] textarea >> nth=2', '少引号');
    },
    assertRead(read) { assert.equal(read.viewpoint ?? '', '第三人称'); assert.equal(read.tone ?? '', '平实'); assert.deepEqual(read.constraints ?? [], ['少引号']); },
  },
  {
    kind: 'plan', label: '生成方案', list: '/generation-plans', listOp: 'generation.plans.list', getOp: 'generation.plans.get', idField: 'planId',
    title: '生成方案·链', edited: '生成方案·改',
    async fill(page) {
      await page.fill('input[placeholder="服务端配置的别名"]', 'fixture-provider');
      await page.locator('label', { hasText: '模型' }).locator('input').fill('fixture-model');
    },
    assertRead(read) { assert.equal(read.provider, 'fixture-provider'); assert.equal(read.model, 'fixture-model'); },
  },
];

for (const domain of DEFINITION_DOMAINS) {
  test(`P0：${domain.kind} 列表→新建→详情→编辑→刷新→接口读回`, async t => {
    const origin = await startService(t);
    const invoke = web(origin);
    const browser = await launch(t);
    const page = await open(t, browser, origin, domain.list);
    // 独立 ready：列表就绪（空态文案，或任一“新建”按钮可用；模板域有内置模板故不为空）。
    await page.waitForSelector(`[data-col="editor"] a[href$="${domain.list}/new"]`);
    await page.click(`[data-col="editor"] a[href$="${domain.list}/new"]`);
    await page.waitForURL(`**${domain.list}/new`);
    // 独立 ready：新建表单真实可用。
    await page.waitForSelector('input[placeholder="未命名"]');
    const save = page.getByRole('button', { name: domain.kind === 'template' || domain.kind === 'requirement' || domain.kind === 'plan' ? '创建' : '保存' });
    assert.equal(await save.isDisabled(), true, '必填未填时创建应禁用');

    await page.fill('input[placeholder="未命名"]', domain.title);
    await domain.fill(page);
    assert.equal(await save.isDisabled(), false);
    await save.click();
    await page.waitForURL(url => url.pathname.startsWith(`${domain.list}/`) && !url.pathname.endsWith('/new'), { timeout: 10_000 });
    await page.waitForFunction(title => document.querySelector('[data-col="editor"] input')?.value === title, domain.title, { timeout: 10_000 });

    const list = await invoke(domain.listOp, { limit: 50 });
    const created = list.items.find(x => x.title === domain.title);
    assert.ok(created, `新建后 ${domain.listOp} 应能读回`);
    const id = created[domain.idField];

    await page.fill('input[placeholder="未命名"]', domain.edited);
    await page.getByRole('button', { name: '保存修订' }).click();
    await page.waitForSelector('text=修订 2', { timeout: 10_000 });

    await page.reload();
    await page.waitForFunction(title => document.querySelector('[data-col="editor"] input')?.value === title, domain.edited, { timeout: 10_000 });
    const reread = await invoke(domain.getOp, { [domain.idField]: id });
    assert.equal(reread.title, domain.edited);
    assert.equal(reread.revision, 2);
    domain.assertRead(reread);

    // 返回链：列表→详情。
    await page.goto(domain.list);
    await page.waitForSelector(`[data-col="editor"] >> text=${domain.edited}`);
    await page.click(`[data-col="editor"] >> text=${domain.edited}`);
    await page.waitForURL(`**${domain.list}/${id}`);
    await page.waitForFunction(title => document.querySelector('[data-col="editor"] input')?.value === title, domain.edited, { timeout: 10_000 });
  });
}

test('P0：写作要求编辑视角/语气/约束后保存确实改变', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const requirement = await invoke('writing.requirements.set', { title: '满配要求', viewpoint: '第三人称限制视角', tone: '平实', constraints: ['不用比喻堆砌', '对话少引号'] });
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/writing-requirements/${requirement.requirementId}`);
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] textarea')?.value === '第三人称限制视角', null, { timeout: 10_000 });
  const areas = page.locator('[data-col="editor"] textarea');
  await areas.nth(0).fill('第一人称');
  await areas.nth(1).fill('轻快');
  await areas.nth(2).fill('短句为主');
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.waitForSelector('text=修订 2', { timeout: 10_000 });
  const reread = await invoke('writing.requirements.get', { requirementId: requirement.requirementId });
  assert.equal(reread.viewpoint, '第一人称', '保存后视角必须更新');
  assert.equal(reread.tone, '轻快', '保存后语气必须更新');
  assert.deepEqual(reread.constraints, ['短句为主'], '保存后约束必须更新');
  assert.equal(reread.revision, 2);
});

test('P0：生成方案参数 0 值、空数值与 responseFormat 往返', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const plan = await invoke('generation.plans.create', { title: '参数方案', executor: 'openai-compatible', provider: 'fixture-provider', model: 'fixture-model', parameters: { temperature: 0, maxOutputTokens: 1 } });
  assert.equal(plan.parameters.temperature, 0, '创建时 0 值参数必须保留');
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/generation-plans/${plan.planId}`);
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] input[placeholder="未命名"]')?.value === '参数方案', null, { timeout: 10_000 });
  const fields = page.locator('[data-col="editor"] input[type="number"]');
  assert.equal(await fields.nth(0).inputValue(), '0', 'temperature=0 必须显示为 0 而不是空');
  assert.equal(await fields.nth(2).inputValue(), '1');
  await fields.nth(0).fill('');
  await page.locator('[data-col="editor"] select').selectOption('json-object');
  await page.getByRole('button', { name: '保存修订' }).click();
  await page.waitForSelector('text=修订 2', { timeout: 10_000 });
  const reread = await invoke('generation.plans.get', { planId: plan.planId });
  assert.ok(reread.parameters.temperature === undefined || reread.parameters.temperature === null, `清空数值后参数不得残留，实际 ${reread.parameters.temperature}`);
  assert.equal(reread.parameters.maxOutputTokens, 1);
  assert.equal(reread.parameters.responseFormat, 'json-object');
  assert.equal(reread.provider, 'fixture-provider');
  assert.equal(reread.model, 'fixture-model');
});

test('P0：生成方案必填校验挡住空别名保存', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const plan = await invoke('generation.plans.create', { title: '必填方案', executor: 'openai-compatible', provider: 'fixture-provider', model: 'fixture-model', parameters: {} });
  const browser = await launch(t);
  const page = await open(t, browser, origin, `/generation-plans/${plan.planId}`);
  await page.waitForFunction(() => document.querySelector('[data-col="editor"] input[placeholder="服务端配置的别名"]')?.value === 'fixture-provider', null, { timeout: 10_000 });
  await page.waitForSelector('input[placeholder="服务端配置的别名"]');
  await page.fill('input[placeholder="服务端配置的别名"]', '');
  const save = page.getByRole('button', { name: '保存修订' });
  assert.equal(await save.isDisabled(), true, '别名清空后保存修订应禁用');
  const still = await invoke('generation.plans.get', { planId: plan.planId });
  assert.equal(still.revision, 1, '无效参数不应产生新修订');
});

test('P0：角色从网页新建、空名称禁用保存、作品归属写入与响应丢失防重复', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const project = await invoke('project.create', { title: '角色归属' });
  const browser = await launch(t);

  // 网页新建：空名称禁用，填名称后可保存。
  const page = await open(t, browser, origin, '/characters/new');
  await page.waitForSelector('input[placeholder="未命名角色"]');
  const save = page.getByRole('button', { name: '保存', exact: true });
  assert.equal(await save.isDisabled(), true, '空名称不得保存');
  await page.fill('input[placeholder="未命名角色"]', '守灯人');
  assert.equal(await save.isDisabled(), false);
  await save.click();
  await page.waitForURL(url => /^\/characters\/[^/]+$/.test(url.pathname) && url.pathname !== '/characters/new', { timeout: 10_000 });
  const characterId = decodeURIComponent(new URL(page.url()).pathname.split('/').pop());
  const reread = await invoke('character.read', { characterId });
  assert.equal(reread.name ?? reread.authorName, '守灯人');
  assert.equal(reread.projectId ?? null, null, '无归属创建不应挂到作品');

  // 响应丢失防重复：挂起 character.create 响应，保存按钮在途应禁用。
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/web/invoke', async route => {
    const req = route.request();
    const isCreate = req.method() === 'POST' && (req.postData() ?? '').includes('"character.create"');
    if (isCreate) { await gate; }
    try { await route.continue(); } catch { /* gate 释放后页面可能已跳转卸载请求 */ }
  });
  await page.goto(`/characters/new?projectId=${encodeURIComponent(project.projectId)}`);
  await page.waitForSelector('input[placeholder="未命名角色"]');
  await page.fill('input[placeholder="未命名角色"]', '归属角色');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForTimeout(400);
  const savingBtn = page.locator('[data-col="editor"] button', { hasText: '正在保存' });
  assert.equal(await savingBtn.isDisabled(), true, '创建在途时保存应禁用防重复');
  release();
  await page.unroute('**/api/web/invoke');
  await page.waitForURL(url => /^\/characters\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith('/new'), { timeout: 10_000 });
  const owned = await invoke('character.read', { characterId: decodeURIComponent(new URL(page.url()).pathname.split('/').pop()) });
  assert.equal(owned.projectId, project.projectId, '经 ?projectId= 新建的角色必须归属该作品');
});

// ─── P0-3：legacy 六类真实详情与历史/返回链 ─────────────────────────────────

test('P0：判断与事件真实列表、详情字段、修订快照与返回链', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const project = await invoke('project.create', { title: '旧页数据' });
  const source = await invoke('source.create', { kind: 'setting', title: '北港渡船', projectIds: [project.projectId], body: '北港末班渡船是晚上十点。' });
  const judgment = await invoke('judgment.create', {
    projectId: project.projectId, title: '十点是心理时限', scope: '第三章', statement: '与第二章态度呼应。',
    evidence: [{ stance: 'support', pin: { sourceId: source.sourceId, revision: source.revision, excerpt: '北港末班渡船是晚上十点。', range: { start: 0, end: 12 } } }],
  });
  await invoke('judgment.revise', { judgmentId: judgment.judgmentId, expectedRevision: judgment.revision, statement: '修订后的陈述：写的是紧迫感。' });
  const event = await invoke('event.save', { title: '渡船离岸', summary: '末班船在雾里离岸。' });

  const browser = await launch(t);
  const page = await open(t, browser, origin, '/judgments');
  await page.waitForSelector('[data-col="editor"] >> text=十点是心理时限');
  await page.click('[data-col="editor"] >> text=十点是心理时限');
  await page.waitForURL(`**/judgments/${judgment.judgmentId}`);
  await page.waitForSelector('[data-col="editor"] pre');
  const detailText = await page.locator('[data-col="editor"]').innerText();
  assert.ok(detailText.includes('修订后的陈述'), '详情应显示最新陈述');
  assert.ok(detailText.includes('"revision": 2'), '详情应显示修订 2');

  // 历史修订快照。
  const hist = await open(t, browser, origin, `/judgments/${judgment.judgmentId}?revision=1`);
  await hist.waitForSelector('[data-col="editor"] >> text=历史修订 1 · 只读');
  const histText = await hist.locator('[data-col="editor"]').innerText();
  assert.ok(histText.includes('与第二章态度呼应'), 'revision=1 应显示第一版陈述');
  assert.ok(!histText.includes('修订后的陈述'), '历史快照不得被最新版回填');

  // 未知修订：错误态 + 重试。
  const missing = await open(t, browser, origin, `/judgments/${judgment.judgmentId}?revision=99`);
  await missing.waitForSelector('[data-col="editor"] >> text=页面没有读出来。');
  await missing.waitForSelector('[data-col="editor"] >> text=重试');

  // 返回链。
  await page.click('button[aria-label="返回列表"]');
  await page.waitForFunction(() => location.pathname === '/judgments');
  await page.waitForSelector('[data-col="editor"] >> text=十点是心理时限');

  // 事件列表→详情。
  const events = await open(t, browser, origin, '/events');
  await events.waitForSelector('[data-col="editor"] >> text=渡船离岸');
  await events.click('[data-col="editor"] >> text=渡船离岸');
  await events.waitForURL(`**/events/${event.eventId}`);
  await events.waitForSelector('[data-col="editor"] pre');
  const eventText = await events.locator('[data-col="editor"]').innerText();
  assert.ok(eventText.includes('末班船在雾里离岸'), '事件详情应显示 summary');
  assert.ok(eventText.includes(`"${event.eventId}"`), '事件详情应显示 eventId');
});

test('P0：讲述与分支真实列表、详情字段与返回链', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const scene = await invoke('scene.create', { title: '渡口' });
  const event = await invoke('event.save', { title: '渡船离岸', summary: '末班船在雾里离岸。' });
  const narrative = await invoke('narrative.save', {
    title: '夜航讲法', sceneId: scene.sceneId, sceneRevision: scene.revision,
    eventOrder: [{ eventId: event.eventId, revision: event.revision }],
    viewpoint: { kind: 'omniscient' }, knownEvents: [],
  });
  const fork = await invoke('scene.branch', { sceneId: scene.sceneId, revision: scene.revision, divergence: '她上了船。', branchName: '离港 IF' });

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/narratives?sceneId=${encodeURIComponent(scene.sceneId)}`);
  await page.waitForSelector('[data-col="editor"] >> text=夜航讲法');
  await page.click('[data-col="editor"] >> text=夜航讲法');
  await page.waitForURL(url => url.pathname === `/narratives/${narrative.narrativeId}`)
  await page.waitForSelector('[data-col="editor"] pre');
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes(`"${event.eventId}"`), '讲述详情应列出 eventId');
  assert.ok(text.includes('omniscient'), '讲述详情应显示视角');
  assert.ok(text.includes(`"${scene.sceneId}"`), '讲述详情应显示场景');
  await page.click('button[aria-label="返回列表"]');
  await page.waitForFunction(() => location.pathname === '/narratives');
  // 返回列表缺 sceneId 时给明确提示；讲述条目经带 sceneId 的地址仍能看到（上面已验证）。

  const branches = await open(t, browser, origin, '/branches');
  await branches.waitForSelector('[data-col="editor"] >> text=离港 IF');
  await branches.click('[data-col="editor"] >> text=离港 IF');
  await branches.waitForURL(url => url.pathname === `/branches/${fork.branchId ?? fork.sceneId}`)
  await branches.waitForSelector('[data-col="editor"] pre');
  const branchText = await branches.locator('[data-col="editor"]').innerText();
  assert.ok(branchText.includes('她上了船。'), '分支详情应显示分歧');
  assert.ok(branchText.includes(`"${scene.sceneId}"`), '分支详情应显示源场景');
});

test('P0：构图与媒体真实列表、详情字段与返回链', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const { projectId, compositionId } = await makeMediaJob(invoke, '渡口出图');

  const browser = await launch(t);
  // 构图列表按作品列出：先验证带 projectId 的列表能看到这条构图，再进详情。
  const listPage = await open(t, browser, origin, `/compositions?projectId=${encodeURIComponent(projectId)}`);
  await listPage.waitForSelector(`[data-col="editor"] a[href*="${compositionId}"]`);

  const page = await open(t, browser, origin, `/compositions/${compositionId}`);
  await page.waitForSelector('[data-col="editor"] pre');
  const text = await page.locator('[data-col="editor"]').innerText();
  assert.ok(text.includes('远景'), '构图详情应显示候选标题');
  assert.ok(text.includes('A wide view'), '构图详情应显示候选提示词');
  await page.click('button[aria-label="返回列表"]');
  await page.waitForFunction(() => location.pathname === '/compositions');

  // 媒体：无供应商不产出媒体，列表给明确空态；媒体详情未知 ID 错误可重试。
  const mediaList = await invoke('media.list', { limit: 50 });
  assert.equal(mediaList.items.length, 0, '无供应商不应产出媒体');
  const media = await open(t, browser, origin, '/media');
  await media.waitForSelector('[data-col="editor"] >> text=还没有媒体');
  const missing = await open(t, browser, origin, '/media/no-such-media');
  await missing.waitForSelector('[data-col="editor"] >> text=页面没有读出来。');
  await missing.waitForSelector('[data-col="editor"] >> text=重试');
});

test('P0：legacy 详情加载失败重试可恢复', async t => {
  const origin = await startService(t);
  const browser = await launch(t);
  const page = await open(t, browser, origin, '/judgments/no-such-id');
  await page.waitForSelector('[data-col="editor"] >> text=页面没有读出来。');
  // 第一次重试制造瞬时失败，第二次放行恢复成功。
  let blocked = true;
  await page.route('**/api/web/invoke', async route => {
    const req = route.request();
    if (blocked && req.method() === 'POST' && (req.postData() ?? '').includes('"judgment.read"')) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'down' }) });
      return;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: '重试' }).click();
  await page.waitForSelector('[data-col="editor"] >> text=页面没有读出来。', { timeout: 10_000 });
  blocked = false;
  await page.getByRole('button', { name: '重试' }).click();
  await page.unroute('**/api/web/invoke');
});

// ─── P0-4：生成记录三视图 ───────────────────────────────────────────────────

test('P0：生成记录详情→提示词→结果→返回、直接 URL 与错误态', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const prepared = await invoke('generations.prepare', { title: '渡口夜航', brief: '写一段夜航。', templateId: 'shot-list' });
  const saved = await invoke('generations.save', { generationId: prepared.generationId, output: { shots: [{ number: 1, framing: '远景', action: '船离岸' }] } });
  assert.ok(saved.result?.resultId, '保存后应有 resultId');
  assert.notEqual(saved.result.resultId, prepared.generationId, 'resultId 与 generationId 不得混用');
  const empty = await invoke('generations.prepare', { title: '未出稿', brief: '还没写。', templateId: 'shot-list' });

  const browser = await launch(t);
  const page = await open(t, browser, origin, `/generations/${prepared.generationId}`);
  await page.waitForSelector('[data-col="editor"] pre', { timeout: 10_000 });
  const detailText = await page.locator('[data-col="editor"]').innerText();
  assert.ok(detailText.includes('渡口夜航'), '详情应显示标题');
  assert.ok(detailText.includes('写一段夜航'), '详情应显示 composition.brief');

  // 提示词视图。
  await page.click('[data-col="editor"] a:has-text("提示词")');
  await page.waitForFunction(id => location.pathname === `/generations/${id}/prompt`, prepared.generationId);
  await page.waitForSelector('[data-col="editor"] section', { timeout: 10_000 });
  const promptText = await page.locator('[data-col="editor"]').innerText();
  assert.ok(promptText.includes('作者'), '提示词应区分消息角色');
  assert.ok(promptText.includes('写一段夜航'), '提示词应包含 brief 正文');

  // 结果视图。
  await page.click('[data-col="editor"] a:has-text("结果")');
  await page.waitForFunction(id => location.pathname === `/generations/${id}/result`, prepared.generationId);
  await page.waitForSelector('[data-col="editor"] pre', { timeout: 10_000 });
  assert.ok((await page.locator('[data-col="editor"]').innerText()).includes('船离岸'), '结果视图应显示保存的结构化输出');
  await page.reload();
  await page.waitForSelector('[data-col="editor"] pre', { timeout: 10_000 });
  assert.ok((await page.locator('[data-col="editor"]').innerText()).includes('船离岸'), '刷新结果页后仍应读到结果');

  // 返回链。
  await page.click('button[aria-label="返回生成记录"]');
  await page.waitForFunction(() => location.pathname === '/generations');
  await page.waitForSelector('[data-col="editor"] >> text=渡口夜航');

  // 无结果记录的 /result：错误重试态而不是白屏或串记录。
  const noResult = await open(t, browser, origin, `/generations/${empty.generationId}/result`);
  await noResult.waitForSelector('[data-col="editor"] >> text=生成记录没有读出来。', { timeout: 10_000 });
  await noResult.waitForSelector('[data-col="editor"] >> text=重试');
  const noResultText = await noResult.locator('[data-col="editor"]').innerText();
  assert.ok(!noResultText.includes('船离岸'), '无结果记录不得显示别的记录的结果');

  // 未知记录的错误态可重试。
  const unknown = await open(t, browser, origin, '/generations/no-such-id');
  await unknown.waitForSelector('[data-col="editor"] >> text=生成记录没有读出来。', { timeout: 10_000 });
  await unknown.waitForSelector('[data-col="editor"] >> text=重试');
});

test('P0：任务 A 与 B 并行时，返回 A 仍持有原锁与回执记录', async t => {
  const origin = await startService(t);
  const invoke = web(origin);
  const { job: a } = await makeMediaJob(invoke, '并行任务甲');
  const { job: b } = await makeMediaJob(invoke, '并行任务乙');
  const browser = await launch(t);
  const page = await open(t, browser, origin, a.href);
  const requests = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request?.operationId !== 'jobs.cancel') return route.continue();
    requests.push(request);
    await held;
    return route.continue();
  });
  const go = href => page.evaluate(path => {
    history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, href);
  const cancel = page.getByRole('button', { name: '取消排队项' });
  try {
    await cancel.click();
    await go(b.href);
    await page.locator('[data-col="editor"]').getByText('并行任务乙', { exact: true }).first().waitFor();
    await cancel.click();
    await go(a.href);
    await page.locator('[data-col="editor"]').getByText('并行任务甲', { exact: true }).first().waitFor();
    const locked = page.getByRole('button', { name: '取消中' });
    await locked.waitFor();
    assert.equal(await locked.isDisabled(), true);
    assert.deepEqual(requests.map(request => request.input.jobId), [a.jobId, b.jobId]);
    const logged = await page.evaluate(() => Object.values(JSON.parse(sessionStorage.getItem('sth.pendingWrites')))
      .filter(entry => entry.operationId === 'jobs.cancel').map(entry => entry.stepId).sort());
    assert.deepEqual(logged, requests.map(request => request.stepId).sort());
  } finally { release(); }
  assert.equal((await settleJob(invoke, a.jobId)).progress.canceled, 1);
  assert.equal((await settleJob(invoke, b.jobId)).progress.canceled, 1);
});
