// M4：真实接口 + harness 创建的系统临时库；不读取运行中的工作区。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertFitsViewport, screenshot, startService } from './harness.mjs';

const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };

async function open(t, browser, origin, path, viewport = desktop) {
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: viewport.width === 390 });
  const page = await context.newPage();
  page.setDefaultTimeout(7_000);
  const errors = [], violations = [], conflicts = [];
  page.on('pageerror', e => errors.push(e.message));
  // 409 是本组故意制造并逐次断言的领域响应，Chromium 也会打印资源诊断；其他控制台错误一律失败。
  page.on('console', m => {
    if (m.type() === 'error' && !/^Failed to load resource: the server responded with a status of 409\b/.test(m.text())) errors.push(`${m.text()} (${m.location().url})`);
  });
  page.on('response', r => { if (r.status() === 409) conflicts.push(r); });
  await page.exposeFunction('__recordM4Csp', detail => violations.push(detail));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => {
    void window.__recordM4Csp({ directive: e.violatedDirective, blockedURI: e.blockedURI, source: e.sourceFile });
  }));
  t.after(async () => {
    try {
      assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero unexpected console errors and zero CSP violations');
      for (const response of conflicts) assert.match((await response.json()).code, /^(entity_revision_conflict|character_revision_conflict|project_profile_revision_conflict)$/);
    } finally { await context.close(); }
  });
  await page.goto(path);
  return page;
}

function client(origin) {
  return async (operationId, input = {}) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, input, stepId: `m4:${crypto.randomUUID()}` }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${JSON.stringify(body)}`);
    return body.result;
  };
}

async function submit(page, name, operation, status = 200) {
  const received = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === operation);
  await page.getByRole('button', { name, exact: true }).click();
  const response = await received;
  assert.equal(response.status(), status);
  return (await response.json()).result;
}

async function blocked(page) {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

async function pane(page, name = 'editor') {
  await page.waitForFunction(name => [...document.querySelectorAll('[data-pane]')].every(el => {
    const width = el.getBoundingClientRect().width;
    return el.dataset.pane === name ? !el.inert && Math.abs(width - innerWidth) <= 1 : el.inert && width <= 1;
  }), name);
  await assertFitsViewport(page);
}

async function touchTargets(page) {
  const small = await page.locator('[data-col="editor"] button, [data-col="editor"] a, [data-col="editor"] input, [data-col="editor"] select, [data-col="editor"] textarea').evaluateAll(elements => elements.flatMap(el => {
    const r = el.getBoundingClientRect();
    return r.width && r.height && (r.width < 44 || r.height < 44) ? [{ text: el.textContent, width: r.width, height: r.height }] : [];
  }));
  assert.deepEqual(small, [], 'mobile controls are at least 44px');
}

for (const [size, viewport] of [['desktop', desktop], ['phone', phone]]) {
  test(`Empty workspace creation: ${size} project → settings → chapter → first scene`, async t => {
    const origin = await startService(t);
    const invoke = client(origin);
    const browser = await chromium.launch({ channel: 'msedge' });
    t.after(() => browser.close());
    assert.deepEqual((await invoke('project.list')).items, []);
    const page = await open(t, browser, origin, '/settings/projects', viewport);
    const editor = page.locator('[data-col="editor"]'), lib = page.locator('[data-col="lib"]');
    const activate = locator => size === 'phone' ? locator.tap() : locator.click();
    const dialog = page.getByRole('dialog');
    const writes = [];
    page.on('request', request => {
      if (!request.url().endsWith('/api/web/invoke')) return;
      const body = request.postDataJSON();
      if (['project.create', 'chapter.create'].includes(body.operationId)) writes.push(body);
    });
    await editor.getByRole('button', { name: '新建作品', exact: true }).waitFor();
    await screenshot(page, size, 'creation-empty-settings');
    if (size === 'phone') { await pane(page); await touchTargets(page); }
    await activate(editor.getByRole('button', { name: '新建作品', exact: true }));
    await dialog.getByLabel('作品名称', { exact: true }).fill('取消的作品');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.textContent === '新建作品');
    assert.deepEqual((await invoke('project.list')).items, []);

    await page.goto('/recent');
    if (size === 'phone') { await activate(page.getByRole('button', { name: '返回资料库' })); await pane(page, 'lib'); }
    await lib.getByRole('button', { name: '新建作品', exact: true }).waitFor();
    assert.equal(await lib.locator('[role="tree"] button:not([data-nav])').count(), 0);
    assert.deepEqual(await lib.locator('[data-nav]').allTextContents(), ['最近写过', '日记', '角色', '资料', '设定实体', '研究', '插画与媒体', '任务', '设置']);
    await activate(lib.getByRole('button', { name: '新建作品或章节' }));
    await page.getByRole('menuitem', { name: '新建作品', exact: true }).waitFor();
    assert.equal(await page.getByRole('menuitem', { name: '新建章节', exact: true }).count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached' });
    await screenshot(page, size, 'creation-empty-library');
    await activate(lib.getByRole('button', { name: '新建作品', exact: true }));
    await dialog.getByLabel('作品名称', { exact: true }).fill('初次写作');
    await screenshot(page, size, 'creation-project-dialog');
    await assertFitsViewport(page);
    const createdProject = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON().operationId === 'project.create');
    await page.keyboard.press('Enter');
    const project = (await (await createdProject).json()).result;
    await page.waitForURL(`**/projects/${project.projectId}?step=world`);
    await page.goto(`/settings/projects?projectId=${project.projectId}`);
    await page.getByRole('heading', { name: '初次写作 · 作品概览', exact: true }).waitFor();
    assert.equal(await lib.getByRole('button', { name: '设置', exact: true }).getAttribute('aria-current'), 'page');
    assert.match(await lib.textContent(), /初次写作/);
    await page.getByLabel('作品简介', { exact: true }).fill('从空工作区开始写作。');
    await submit(page, '保存设定', 'project.profile.revise');
    await page.getByText('已保存 · 修订 1', { exact: true }).waitFor();
    await page.getByRole('tab', { name: '概览与章节' }).scrollIntoViewIfNeeded();
    await screenshot(page, size, 'creation-project-settings');
    assert.equal((await invoke('project.profile.read', { projectId: project.projectId })).summary, '从空工作区开始写作。');
    await activate(page.getByRole('button', { name: '新建章节', exact: true }));
    await dialog.getByLabel('章节名称', { exact: true }).fill('第一章');
    assert.equal(await dialog.getByRole('button', { name: /所属作品/ }).count(), 0, 'single project is automatic');
    assert.match(await dialog.textContent(), /初次写作/);
    await screenshot(page, size, 'creation-chapter-dialog');
    const chapter = await submit(page, '创建', 'chapter.create');
    await page.waitForURL(`**/chapters/${chapter.chapterId}`);
    await page.getByRole('button', { name: '在这一章新建一幕', exact: true }).waitFor();
    if (size === 'phone') await pane(page, 'list');
    await page.waitForFunction(() => document.activeElement?.closest('[data-col="list"]'));
    assert.match(await lib.textContent(), /第一章/);
    assert.equal(chapter.projectId, project.projectId);
    const scene = await submit(page, '在这一章新建一幕', 'chapter.scene.create');
    await page.waitForURL(`**/scenes/${scene.sceneId}`);
    if (size === 'desktop') await activate(page.getByRole('option', { name: '开始写第一稿', exact: true }));
    await page.locator('[data-col="editor"] article').focus();
    await page.keyboard.press('Enter');
    const prose = page.locator('.prose-sth[contenteditable="true"]');
    await prose.fill('第一幕，从这里开始。');
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] h1 [role="status"]'));
    const drafts = (await invoke('draft.list', { sceneId: scene.sceneId })).items;
    assert.equal(drafts.length, 1);
    assert.equal((await invoke('draft.read', { draftId: drafts[0].draftId })).body, '第一幕，从这里开始。');
    assert.equal((await invoke('chapter.read', { chapterId: chapter.chapterId })).scenes[0].sceneId, scene.sceneId);
    await screenshot(page, size, 'creation-first-scene');
    await assertFitsViewport(page);

    // 再从设置的非空入口建作品；多作品章节选择器仍允许选择原作品。
    await page.goto(`/settings/projects?projectId=${project.projectId}`);
    await page.getByRole('link', { name: '第一章', exact: true }).waitFor();
    await activate(editor.getByRole('button', { name: '新建作品', exact: true }));
    await dialog.getByLabel('作品名称', { exact: true }).fill('第二部作品');
    const second = await submit(page, '创建', 'project.create');
    await page.waitForURL(`**/projects/${second.projectId}?step=world`);
    await page.goto(`/settings/projects?projectId=${second.projectId}`);
    await page.getByRole('button', { name: '新建章节', exact: true }).waitFor();
    assert.equal(await page.getByLabel('作品', { exact: true }).inputValue(), second.projectId);
    await activate(page.getByRole('button', { name: '新建章节', exact: true }));
    await activate(dialog.getByRole('button', { name: '所属作品 第二部作品' }));
    await screenshot(page, size, 'creation-project-selector');
    await activate(page.getByRole('menuitemradio', { name: '初次写作', exact: true }));
    await dialog.getByLabel('章节名称', { exact: true }).fill('第二章');
    const secondChapter = await submit(page, '创建', 'chapter.create');
    await page.waitForURL(`**/chapters/${secondChapter.chapterId}`);
    assert.equal(secondChapter.projectId, project.projectId);
    if (size === 'phone') {
      await activate(page.getByRole('button', { name: '返回资料库' }));
      await pane(page, 'lib');
    }
    await lib.getByRole('treeitem', { name: '第二章', exact: true }).waitFor();
    await screenshot(page, size, 'creation-populated-library');
    assert.equal(writes.length, 4);
    assert.equal(new Set(writes.map(w => w.stepId)).size, 4, 'each new create has a fresh stepId');
    assert.ok(writes.every(w => !w.transient), 'writes retain recoverable receipts');
    await page.close();
  });
}

test('Creation recovery: uncertain responses, reload and list refresh failure never duplicate writes', async t => {
  const origin = await startService(t);
  const invoke = client(origin);
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const page = await open(t, browser, origin, '/settings/projects');
  const writes = [], receipts = [];
  let recover = false, failRefresh = false;
  await page.route('**/api/web/invoke', async route => {
    const body = route.request().postDataJSON();
    if (failRefresh && body.operationId === 'project.list') {
      failRefresh = false;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
    }
    if (!['project.create', 'chapter.create'].includes(body.operationId)) return route.continue();
    writes.push(body);
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
  });
  await page.route('**/api/web/receipt', route => {
    receipts.push(route.request().postDataJSON());
    return recover ? route.continue() : route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
  });
  await page.locator('[data-col="editor"]').getByRole('button', { name: '新建作品', exact: true }).click();
  await page.getByLabel('作品名称').fill('回执里的作品');
  await page.getByRole('button', { name: '创建', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '创建结果未确认' }).waitFor();
  assert.equal(await page.getByLabel('作品名称').getAttribute('readonly'), '');
  await page.reload();
  await page.locator('[data-col="editor"]').getByRole('button', { name: '新建作品', exact: true }).click();
  assert.equal(await page.getByLabel('作品名称').inputValue(), '回执里的作品');
  recover = true; failRefresh = true;
  await page.getByRole('dialog').getByRole('button', { name: '重试', exact: true }).click();
  const projects = (await invoke('project.list')).items;
  assert.equal(projects.length, 1);
  await page.waitForURL(`**/projects/${projects[0].projectId}?step=world`);
  // Return to the retained settings surface to continue its original recovery checks.
  await page.evaluate(path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, `/settings/projects?projectId=${projects[0].projectId}`);
  // WorldStep retries the failed library refresh on mount; verify the recovered project.
  await page.getByLabel('作品', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('作品', { exact: true }).inputValue(), projects[0].projectId);
  await page.getByRole('button', { name: '新建章节', exact: true }).click();
  await page.getByLabel('章节名称').fill('回执里的章节');
  recover = false;
  await page.getByRole('button', { name: '创建', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '创建结果未确认' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: '新建章节', exact: true }).click();
  assert.equal(await page.getByLabel('章节名称').inputValue(), '回执里的章节');
  recover = true;
  await page.getByRole('dialog').getByRole('button', { name: '重试', exact: true }).click();
  const chapters = (await invoke('chapter.list', { projectId: projects[0].projectId })).items;
  assert.equal(chapters.length, 1);
  await page.waitForURL(`**/chapters/${chapters[0].chapterId}`);
  await page.getByRole('button', { name: '在这一章新建一幕', exact: true }).waitFor();
  assert.equal(writes.length, 2);
  assert.equal(new Set(writes.map(w => w.stepId)).size, 2);
  for (const write of writes) assert.ok(receipts.filter(r => r.stepId === write.stepId).length >= 2);
  await page.close();
});

test('Creation cancellation: an in-flight response refreshes the library without late navigation', async t => {
  const origin = await startService(t);
  const invoke = client(origin);
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const page = await open(t, browser, origin, '/settings/projects');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let writes = 0;
  await page.route('**/api/web/invoke', async route => {
    if (route.request().postDataJSON().operationId !== 'project.create') return route.continue();
    writes++;
    const response = await route.fetch();
    await held;
    return route.fulfill({ response });
  });
  try {
    await page.locator('[data-col="editor"]').getByRole('button', { name: '新建作品', exact: true }).click();
    await page.getByLabel('作品名称').fill('稍后建好的作品');
    const sent = page.waitForRequest(r => r.url().endsWith('/api/web/invoke') && r.postDataJSON().operationId === 'project.create');
    await page.getByRole('button', { name: '创建', exact: true }).click();
    await sent;
    assert.equal(await page.getByRole('button', { name: '正在创建…', exact: true }).isDisabled(), true);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByRole('treeitem', { name: '日记', exact: true }).click();
    await page.waitForURL('**/diaries');
    release();
    await page.locator('[data-col="lib"]').getByText('稍后建好的作品', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/diaries');
    assert.equal(writes, 1);
    assert.equal((await invoke('project.list')).items.length, 1);
    await page.close();
  } finally { release(); }
});

test('M4 restrained entity and Story Pack integration', async t => {
  const origin = await startService(t);
  const invoke = client(origin);
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const project = await invoke('project.create', { title: '北港来信' });
  const parent = await invoke('project.create', { title: '海岸世界' });
  await invoke('project.profile.revise', { projectId: parent.projectId, expectedRevision: 0, kind: 'universe', slug: 'coast', styleBible: { aesthetic: '克制的水彩', lightingMood: '暮色', paletteKeywords: ['暖灰'] } });
  const neighbor = await invoke('entity.create', { projectId: project.projectId, name: '北港', kind: 'world', slug: 'north-harbor' });
  const character = await invoke('character.create', { projectId: project.projectId, name: '阿舟', persona: '守着旧灯塔。', entries: [{ label: '外貌', blocks: [{ type: 'text', text: '穿旧雨衣。' }] }] });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '渡口' });
  await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '等船' });

  await t.test('entity discovery, create, typed attributes, semantic entries, reload, revision and relations', async st => {
    const page = await open(st, browser, origin, '/characters');
    await page.getByRole('option', { name: /阿舟/ }).waitFor();
    await page.getByRole('link', { name: '实体', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL('**/entities');
    assert.match(await page.locator('[data-col="lib"] [data-current="true"]').textContent(), /设定实体/);
    await page.getByRole('link', { name: '新建实体' }).click();
    await page.waitForURL('**/entities/new');
    await page.getByLabel('名称', { exact: true }).fill('旧灯塔');
    await page.getByLabel('类型', { exact: true }).selectOption('location');
    await page.getByLabel('所属作品').selectOption(project.projectId);
    await page.locator('summary', { hasText: '更多设置' }).click();
    await page.getByLabel('导出代号（可选）').fill('old-lighthouse');
    await page.getByLabel('简介', { exact: true }).fill('海雾里的旧灯塔，石阶通向码头。');
    await page.getByLabel('父实体').selectOption(neighbor.entityId);
    for (const [key, type, value] of [['material', 'string', '石与木'], ['height', 'number', '32.5'], ['active', 'boolean', 'true'], ['tags', 'array', '海岸\n灯塔']]) {
      await page.getByRole('button', { name: '添加属性', exact: true }).click();
      const row = page.locator('[data-attribute]').last();
      await row.getByLabel('属性键').fill(key);
      await row.getByLabel('值类型').selectOption(type);
      if (type === 'boolean') await row.getByLabel('属性值').selectOption(value);
      else await row.getByLabel('属性值').fill(value);
    }
    for (const [label, role, text] of [['外观', 'appearance_spec', '灰白石墙，低饱和屋顶。'], ['待定', 'wip', '曾考虑拆掉灯室。']]) {
      await page.getByRole('button', { name: '添加条目', exact: true }).click();
      const entry = page.locator('[data-entry]').last();
      await entry.getByLabel('条目标签').fill(label);
      await entry.getByLabel('语义角色').selectOption(role);
      await entry.getByLabel('文本', { exact: true }).fill(text);
    }
    const entity = await submit(page, '保存', 'entity.create');
    await page.waitForURL(`**/entities/${entity.entityId}`);
    await page.getByRole('button', { name: '编辑', exact: true }).waitFor();
    assert.equal(await blocked(page), false);
    const saved = await invoke('entity.read', { entityId: entity.entityId });
    assert.deepEqual(saved.attributes, { material: '石与木', height: 32.5, active: true, tags: ['海岸', '灯塔'] });
    assert.equal(saved.slug, 'old-lighthouse');
    assert.equal(saved.kind, 'location');
    assert.deepEqual(saved.entries.map(e => e.role), ['appearance_spec', 'wip']);
    await page.reload();
    await page.getByText('海雾里的旧灯塔，石阶通向码头。', { exact: true }).waitFor();
    assert.match(await page.locator('[data-col="editor"]').textContent(), /外貌约束/);
    await screenshot(page, 'desktop', 'm4-entity-read');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true);
    await page.getByLabel('简介', { exact: true }).fill('旧灯塔在黄昏亮起。');
    await submit(page, '保存', 'entity.revise');
    await page.getByRole('button', { name: '编辑', exact: true }).waitFor();
    await page.getByLabel('目标实体').selectOption(neighbor.entityId);
    await page.getByLabel('关系类型').selectOption('located_in');
    await page.getByLabel('关系说明').fill('面向北港航道。');
    const added = await submit(page, '添加关系', 'entity.relation.add');
    await page.locator('[data-relation]', { hasText: '位于' }).waitFor();
    const relations = await invoke('entity.relation.list', { entityId: entity.entityId });
    assert.equal(relations.items[0].relation, 'located_in');
    assert.equal(added.entity.revision, entity.revision + 2);
    const removed = await submit(page, '移除关系', 'entity.relation.remove');
    await page.locator('[data-relation]').waitFor({ state: 'detached' });
    assert.equal(removed.entity.revision, added.entity.revision + 1);
    assert.deepEqual((await invoke('entity.relation.list', { entityId: entity.entityId })).items, []);
    await page.goto(`/entities/${entity.entityId}?revision=1`);
    await page.getByText('历史修订 1 · 只读').waitFor();
    assert.equal(await page.getByRole('button', { name: '编辑', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: '添加关系', exact: true }).count(), 0);
    await page.getByText('海雾里的旧灯塔，石阶通向码头。', { exact: true }).waitFor();
    await assertFitsViewport(page);
  });

  await t.test('entity 409 preserves semantic draft through reload; keep mine and take latest both work', async st => {
    const e = await invoke('entity.create', { name: '冲突实体', kind: 'item', summary: '原稿', entries: [{ label: '外貌', role: 'note', blocks: [{ type: 'text', text: '铜灯' }] }] });
    const page = await open(st, browser, origin, `/entities/${e.entityId}`);
    page.on('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByLabel('简介', { exact: true }).fill('本地草稿');
    await page.getByLabel('语义角色').selectOption('appearance_spec');
    await page.getByLabel('导出策略').selectOption('exclude');
    assert.equal(await blocked(page), true);
    await invoke('entity.revise', { entityId: e.entityId, expectedRevision: e.revision, summary: '另一处修改' });
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await page.getByLabel('简介', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('简介', { exact: true }).inputValue(), '本地草稿');
      assert.equal(await page.getByLabel('语义角色').inputValue(), 'appearance_spec');
    }
    await submit(page, '保存', 'entity.revise', 409);
    await page.getByRole('button', { name: '保留我的改动' }).click();
    assert.equal(await page.getByLabel('导出策略').inputValue(), 'exclude');
    const mine = await submit(page, '保存', 'entity.revise');
    assert.equal(mine.summary, '本地草稿');
    assert.equal(mine.entries[0].role, 'appearance_spec');
    assert.equal(mine.entries[0].exportPolicy, 'exclude');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByLabel('简介', { exact: true }).fill('这一稿放弃');
    await invoke('entity.revise', { entityId: e.entityId, expectedRevision: mine.revision, summary: '服务器最新稿' });
    await submit(page, '保存', 'entity.revise', 409);
    await page.getByRole('button', { name: '改用最新版本' }).click();
    await page.getByText('服务器最新稿', { exact: true }).waitFor();
    assert.equal(await blocked(page), false);
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true);
    await page.getByLabel('简介', { exact: true }).fill('离页前草稿');
    await page.getByRole('link', { name: '返回实体列表' }).click();
    await page.getByRole('alertdialog').waitFor();
    await page.getByRole('button', { name: '继续编辑' }).click();
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    assert.equal(await page.getByLabel('简介', { exact: true }).inputValue(), '离页前草稿');
    await page.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(await blocked(page), false);
  });

  await t.test('an uncertain relation is reconciled before a different relation is submitted', async st => {
    const e = await invoke('entity.create', { name: '关系回执测试', kind: 'item' });
    const other = await invoke('entity.create', { name: '第二个关系目标', kind: 'location' });
    const page = await open(st, browser, origin, `/entities/${e.entityId}`);
    let recover = false, writes = 0;
    await page.route('**/api/web/invoke', async route => {
      if (route.request().postDataJSON().operationId !== 'entity.relation.add') return route.continue();
      writes++;
      if (writes !== 1) return route.continue();
      assert.equal((await route.fetch()).status(), 200);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
    });
    await page.route('**/api/web/receipt', route => recover ? route.continue()
      : route.fulfill({ status: 200, contentType: 'application/json', body: '{' }));
    await page.getByLabel('目标实体', { exact: true }).selectOption(neighbor.entityId);
    await page.getByRole('button', { name: '添加关系', exact: true }).click();
    await page.getByText('操作结果未确认，请重试以核对回执', { exact: true }).waitFor();
    recover = true;
    await page.getByLabel('目标实体', { exact: true }).selectOption(other.entityId);
    await page.getByRole('button', { name: '添加关系', exact: true }).click();
    await page.getByText('上次关系操作已确认。本次选择还未提交，请核对后再次操作。', { exact: true }).waitFor();
    assert.equal(writes, 1);
    assert.equal(await page.getByLabel('目标实体', { exact: true }).inputValue(), other.entityId);
    await submit(page, '添加关系', 'entity.relation.add');
    const relations = (await invoke('entity.relation.list', { entityId: e.entityId })).items;
    assert.deepEqual(relations.map(r => r.toEntityId).sort(), [neighbor.entityId, other.entityId].sort());
    assert.equal(writes, 2);
  });

  await t.test('character role and export policy: unchanged detection, reload, conflict and entry preservation', async st => {
    const page = await open(st, browser, origin, `/characters/${character.characterId}`);
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const role = page.getByLabel('语义角色'), policy = page.getByLabel('导出策略');
    assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true);
    await role.selectOption('appearance_spec');
    await policy.selectOption('exclude');
    assert.equal(await blocked(page), true);
    const saved = await submit(page, '保存', 'character.revise');
    await page.locator('[data-entry-semantics]', { hasText: '外貌约束' }).waitFor();
    await page.reload();
    await page.locator('[data-entry-semantics]', { hasText: '不导出' }).waitFor();
    await screenshot(page, 'desktop', 'm4-character-semantic');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    assert.equal(await role.inputValue(), 'appearance_spec');
    assert.equal(await policy.inputValue(), 'exclude');
    await role.selectOption('wip');
    await policy.selectOption('include');
    await invoke('character.revise', { characterId: character.characterId, expectedRevision: saved.revision, persona: '另一处修改的 persona。' });
    await submit(page, '保存', 'character.revise', 409);
    assert.equal(await role.inputValue(), 'wip');
    assert.equal(await policy.inputValue(), 'include');
    await page.getByRole('button', { name: '保留我的改动' }).click();
    const merged = await submit(page, '保存', 'character.revise');
    assert.equal(merged.entries[0].role, 'wip');
    assert.equal(merged.entries[0].exportPolicy, 'include');
    assert.equal(merged.entries[0].entryId, saved.entries[0].entryId);
    assert.deepEqual(merged.entries[0].blocks, saved.entries[0].blocks);
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await role.selectOption('note');
    await role.selectOption('wip');
    assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true);
    assert.equal(await blocked(page), false);
    await page.getByRole('button', { name: '取消', exact: true }).click();
  });

  await t.test('project settings route, profile inheritance, snapshot counts, digest, diagnostics and copy', async st => {
    const page = await open(st, browser, origin, '/settings');
    const settingsLinks = await page.locator('[data-col="editor"] a').allTextContents();
    assert.match(settingsLinks[0], /连接/);
    assert.match(settingsLinks[1], /作品设定与导出/);
    await page.getByRole('link', { name: /作品设定与导出/ }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL('**/settings/projects');
    await page.getByLabel('作品', { exact: true }).selectOption(parent.projectId);
    await page.getByLabel('作品', { exact: true }).selectOption(project.projectId);
    await page.waitForURL(url => url.pathname === '/settings/projects' && url.searchParams.get('projectId') === project.projectId);
    await page.getByLabel('作品类型').selectOption('world');
    await page.getByLabel('导出代号（可选）').fill('north-letters');
    await page.getByLabel('上级作品').selectOption(parent.projectId);
    await page.getByLabel('作品简介', { exact: true }).fill('海雾中的来信与归人。');
    assert.equal(await page.getByRole('tablist', { name: '作品内容' }).getByRole('tab').count(), 4);
    await page.getByRole('tab', { name: '视觉圣经', exact: true }).click();
    await page.getByLabel('时代与文化', { exact: true }).fill('二十世纪的海岸小镇');
    await page.getByLabel('色板关键词', { exact: true }).fill('灰蓝，米白');
    await page.getByLabel('建筑与环境材质', { exact: true }).fill('木材\n旧石');
    await page.getByLabel('构图规则', { exact: true }).fill('保留宽阔的天空。');
    await page.getByLabel('禁止项', { exact: true }).fill('霓虹\n金属镜面');
    await page.getByRole('tab', { name: '导出故事包', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '检查导出包' }).isDisabled(), true);
    await page.getByRole('tab', { name: '视觉圣经', exact: true }).click();
    const saved = await submit(page, '保存设定', 'project.profile.revise');
    await page.getByText(`已保存 · 修订 ${saved.revision}`).waitFor();
    assert.equal(await blocked(page), false);
    await page.reload();
    await page.getByRole('tab', { name: '概览与章节', exact: true }).click();
    await page.getByLabel('作品简介', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('作品简介', { exact: true }).inputValue(), '海雾中的来信与归人。');
    assert.equal(await page.getByLabel('作品类型').inputValue(), 'world');
    assert.equal(await page.getByLabel('导出代号（可选）').inputValue(), 'north-letters');
    await page.getByRole('tab', { name: '视觉圣经', exact: true }).click();
    await page.locator('[data-resolved-bible]', { hasText: '克制的水彩' }).waitFor();
    const profile = await invoke('project.profile.read', { projectId: project.projectId, resolveInheritance: true });
    assert.deepEqual(profile.styleBible.paletteKeywords, ['灰蓝', '米白']);
    assert.equal(profile.resolvedStyleBible.lightingMood, '暮色');
    await page.getByRole('tab', { name: '导出故事包', exact: true }).click();
    const pack = await submit(page, '检查导出包', 'export.pack.snapshot');
    await page.locator('[data-content-sha]').waitFor();
    assert.match(await page.locator('[data-content-sha]').textContent(), /^[a-f0-9]{64}$/);
    assert.equal(await page.locator('[data-content-sha]').textContent(), pack.contentSha256);
    const currentPack = await invoke('export.pack.snapshot', { projectId: project.projectId });
    assert.equal(currentPack.contentSha256, pack.contentSha256);
    for (const [key, value] of Object.entries(pack.counts)) assert.equal(Number(await page.locator(`[data-pack-count="${key}"] dd`).textContent()), value);
    assert.ok(pack.counts.entities >= 2);
    assert.ok(pack.validation.warnings.some(w => w.code === 'scene_missing_adopted_draft'));
    const diagnosticTitles = {
      scene_missing_adopted_draft: '场景还没有采用稿',
      character_missing_visual_ref: '角色缺少视觉母图',
      character_missing_appearance_spec: '角色缺少外貌约束',
    };
    for (const kind of ['errors', 'warnings']) {
      const diagnostics = page.locator(`[data-diagnostics="${kind}"] li`);
      assert.equal(await diagnostics.count(), pack.validation[kind].length);
      for (const [index, diagnostic] of pack.validation[kind].entries()) {
        const item = diagnostics.nth(index);
        assert.equal(await item.locator('h4').textContent(), diagnosticTitles[diagnostic.code], `localized ${diagnostic.code}`);
        assert.match(await item.locator('p').textContent(), /[\u4e00-\u9fff]/);
        assert.equal(await item.getByRole('link', { name: /^去补充/ }).count(), 1);
      }
    }
    assert.deepEqual(pack.validation.errors, []);
    assert.match(await page.locator('[data-export-command]').textContent(), /^docker compose exec -T web/);
    await page.getByRole('button', { name: '本机源码', exact: true }).click();
    const command = await page.locator('[data-export-command]').textContent();
    assert.equal(command, `npm run export:pack -- --project "${project.projectId}" --out "./story-pack" --strict --deterministic`);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: '复制命令' }).click();
    await page.getByText('命令已复制', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), command);
    await page.locator('[data-pack-result]').scrollIntoViewIfNeeded();
    await screenshot(page, 'desktop', 'm4-pack-check');
    await assertFitsViewport(page);
  });

  await t.test('project draft reload and 409 resolution do not overwrite local style fields', async st => {
    const page = await open(st, browser, origin, `/settings/projects?projectId=${project.projectId}`);
    page.on('dialog', d => d.accept());
    await page.getByRole('tab', { name: '视觉圣经', exact: true }).click();
    await page.getByLabel('审美基调', { exact: true }).fill('本地审美');
    await page.reload();
    await page.getByLabel('审美基调', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('审美基调', { exact: true }).inputValue(), '本地审美');
    const current = await invoke('project.profile.read', { projectId: project.projectId });
    await invoke('project.profile.revise', { projectId: project.projectId, expectedRevision: current.revision, summary: '远端简介' });
    await submit(page, '保存设定', 'project.profile.revise', 409);
    assert.equal(await page.getByLabel('审美基调', { exact: true }).inputValue(), '本地审美');
    await page.getByRole('button', { name: '保留我的改动' }).click();
    const mine = await submit(page, '保存设定', 'project.profile.revise');
    await page.getByText(`已保存 · 修订 ${mine.revision}`).waitFor();
    assert.equal(mine.styleBible.aesthetic, '本地审美');
    await page.getByLabel('审美基调', { exact: true }).fill('不保留这一稿');
    await invoke('project.profile.revise', { projectId: project.projectId, expectedRevision: mine.revision, styleBible: { aesthetic: '最新审美' } });
    await submit(page, '保存设定', 'project.profile.revise', 409);
    await page.getByRole('button', { name: '改用最新版本' }).click();
    assert.equal(await page.getByLabel('审美基调', { exact: true }).inputValue(), '最新审美');
    assert.equal(await blocked(page), false);
  });

  await t.test('entity keyboard navigation preserves filters and handles malformed deep links', async st => {
    await invoke('entity.create', { projectId: project.projectId, name: '北港码头', kind: 'location' });
    const path = `/entities?projectId=${project.projectId}&kind=location&q=灯塔`;
    const page = await open(st, browser, origin, path);
    const row = page.getByRole('option', { name: /旧灯塔/ });
    await row.waitFor();
    await row.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '编辑', exact: true }).waitFor();
    assert.equal(new URL(page.url()).search, new URL(path, origin).search);
    await page.keyboard.press('Escape');
    await page.waitForURL(url => url.pathname === '/entities' && url.searchParams.get('q') === '灯塔' && url.searchParams.get('kind') === 'location' && url.searchParams.get('projectId') === project.projectId);
    await row.waitFor();
    await page.getByLabel('搜索名称').fill('北港');
    await page.getByLabel('搜索名称').press('Tab');
    await page.getByRole('option', { name: /北港码头/ }).waitFor();
    assert.equal(await page.getByRole('listbox', { name: '设定实体' }).getByRole('option').count(), 1);
    for (const invalid of ['/entities/new?revision=1', '/entities?revision=1', '/entities/x/extra', '/entities/%E0%A4%A', '/entities/x?revision=bad']) {
      await page.goto(invalid);
      await page.locator('[data-col="editor"]').filter({ hasText: /没有这个页面|这个页面不存在/ }).waitFor();
      assert.equal(await page.getByRole('button', { name: '保存', exact: true }).count(), 0);
    }
  });

  for (const domain of ['entity', 'character', 'profile']) {
    await t.test(`${domain}: truncated save receipt restores later edits across two reloads without duplicate revision`, async st => {
      const isProfile = domain === 'profile';
      const created = isProfile ? await invoke('project.create', { title: '回执恢复作品' })
        : await invoke(`${domain}.create`, { name: '回执恢复', ...(domain === 'entity' ? { kind: 'item' } : {}), entries: [{ label: '外貌', role: 'note', blocks: [{ type: 'text', text: '旧铜灯' }] }] });
      const idField = isProfile ? 'projectId' : `${domain}Id`;
      const id = created[idField];
      const operation = isProfile ? 'project.profile.revise' : `${domain}.revise`;
      const readOperation = isProfile ? 'project.profile.read' : `${domain}.read`;
      const path = isProfile ? `/settings/projects?projectId=${id}` : `/${domain === 'entity' ? 'entities' : 'characters'}/${id}`;
      const page = await open(st, browser, origin, path);
      page.on('dialog', d => d.accept());
      let allowReceipt = false;
      const writes = [];
      await page.route('**/api/web/invoke', async route => {
        const request = route.request().postDataJSON();
        if (request.operationId !== operation) return route.continue();
        writes.push(request);
        if (writes.length !== 1) return route.continue();
        assert.equal((await route.fetch()).status(), 200);
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
      });
      await page.route('**/api/web/receipt', route => allowReceipt ? route.continue()
        : route.fulfill({ status: 200, contentType: 'application/json', body: '{' }));
      if (!isProfile) await page.getByRole('button', { name: '编辑', exact: true }).click();
      else await page.getByRole('tab', { name: '视觉圣经', exact: true }).click();
      const field = page.getByLabel(isProfile ? '审美基调' : '语义角色', { exact: true });
      if (isProfile) await field.fill('已发出的审美');
      else { await field.selectOption('appearance_spec'); await page.getByLabel('导出策略', { exact: true }).selectOption('include'); }
      await page.getByRole('button', { name: isProfile ? '保存设定' : '保存', exact: true }).click();
      await page.getByText(/保存结果未确认/).waitFor();
      if (isProfile) await field.fill('回执之后仍需保留的审美');
      else { await field.selectOption('wip'); await page.getByLabel('导出策略', { exact: true }).selectOption('exclude'); }
      const committed = await invoke(readOperation, { [idField]: id });
      assert.equal(committed.revision, isProfile ? 1 : 2);
      allowReceipt = true;
      await page.reload();
      await field.waitFor();
      assert.equal(await field.inputValue(), isProfile ? '回执之后仍需保留的审美' : 'wip');
      await invoke(operation, { [idField]: id, expectedRevision: committed.revision, ...(domain === 'character' ? { persona: '外部修改' } : { summary: '外部修改' }) });
      await page.reload();
      await field.waitFor();
      assert.equal(await field.inputValue(), isProfile ? '回执之后仍需保留的审美' : 'wip');
      if (!isProfile) assert.equal(await page.getByLabel('导出策略', { exact: true }).inputValue(), 'exclude');
      await submit(page, isProfile ? '保存设定' : '保存', operation, 409);
      assert.equal(writes[1].input.expectedRevision, committed.revision);
      await page.getByRole('button', { name: '保留我的改动' }).click();
      const merged = await submit(page, isProfile ? '保存设定' : '保存', operation);
      assert.equal(merged.revision, committed.revision + 2);
      assert.equal(isProfile ? merged.styleBible.aesthetic : merged.entries[0].role, isProfile ? '回执之后仍需保留的审美' : 'wip');
      assert.equal(writes.length, 3, 'one original write, one true conflict and one explicit merge');
      assert.equal(new Set(writes.map(w => w.stepId)).size, 3);
    });
  }

  await t.test('390×844: touch create, semantic selectors, single pane, back navigation and export', async st => {
    const page = await open(st, browser, origin, '/characters', phone);
    await page.getByRole('link', { name: '实体', exact: true }).tap();
    await page.getByRole('link', { name: '新建实体' }).waitFor();
    await pane(page);
    await touchTargets(page);
    await page.getByRole('link', { name: '新建实体' }).tap();
    await page.getByLabel('名称', { exact: true }).fill('手机上的海螺');
    const kind = page.getByLabel('类型', { exact: true });
    await kind.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    assert.equal(await kind.inputValue(), 'item', 'native select owns its keyboard events');
    assert.equal(new URL(page.url()).pathname, '/entities/new');
    await page.getByRole('button', { name: '添加条目', exact: true }).tap();
    await page.getByLabel('条目标签').fill('外貌');
    await page.getByLabel('语义角色').selectOption('appearance_spec');
    await page.getByLabel('文本', { exact: true }).fill('浅色螺壳。');
    await touchTargets(page);
    await screenshot(page, 'mobile', 'm4-entity-edit');
    const entity = await submit(page, '保存', 'entity.create');
    await page.waitForURL(`**/entities/${entity.entityId}`);
    await page.getByRole('button', { name: '编辑', exact: true }).waitFor();
    await pane(page);
    await page.getByRole('link', { name: '返回实体列表' }).tap();
    await page.waitForURL('**/entities');
    await pane(page);
    await page.locator('[data-col="editor"]').getByRole('button', { name: '返回资料库' }).tap();
    await pane(page, 'lib');
    await page.getByRole('button', { name: '设置', exact: true }).tap();
    await page.getByRole('link', { name: /作品设定与导出/ }).tap();
    await page.getByLabel('作品', { exact: true }).selectOption(project.projectId);
    await page.getByLabel('作品简介', { exact: true }).waitFor();
    await pane(page);
    await touchTargets(page);
    await page.getByLabel('作品简介', { exact: true }).fill('手机编辑的设定。');
    await submit(page, '保存设定', 'project.profile.revise');
    await page.getByRole('tab', { name: '导出故事包', exact: true }).tap();
    await page.getByRole('button', { name: '检查导出包' }).waitFor({ state: 'visible' });
    await submit(page, '检查导出包', 'export.pack.snapshot');
    await page.locator('[data-pack-result]').scrollIntoViewIfNeeded();
    await assertFitsViewport(page);
    await screenshot(page, 'mobile', 'm4-pack-check');
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
    await page.getByRole('button', { name: '复制命令' }).tap();
    await page.getByText('剪贴板不可用，请选择命令手动复制。', { exact: true }).waitFor();
    await page.getByRole('link', { name: '返回设置' }).tap();
    await page.waitForURL('**/settings');
    await pane(page);
    await page.goto(`/characters/${character.characterId}`);
    await page.getByRole('button', { name: '编辑', exact: true }).tap();
    await page.getByLabel('语义角色', { exact: true }).selectOption('appearance_spec');
    await page.getByLabel('导出策略', { exact: true }).selectOption('include');
    await pane(page);
    await touchTargets(page);
    await screenshot(page, 'mobile', 'm4-character-semantic');
    await submit(page, '保存', 'character.revise');
    await page.reload();
    await page.locator('[data-entry-semantics]', { hasText: '外貌约束' }).waitFor();
    assert.match(await page.locator('[data-entry-semantics]').textContent(), /包含在导出包/);
    await page.getByRole('link', { name: '返回角色列表' }).tap();
    await page.waitForURL('**/characters');
    await pane(page);
  });
});
