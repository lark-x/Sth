import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { assertFitsViewport, openContext, screenshot, startService } from './harness.mjs';
import { operation, pairPersonalAgent, webInvoke } from './writing-fixture.mjs';
import { body, ideas, poem, providers, quote, secret, url } from './annotation-fixture.mjs';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const mobile = { width: 390, height: 844 };
const appVersionLabel = 'v' + JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;

test('主屏速记快捷方式可用键盘直达，关闭页面后恢复正文和选项，成功后清除草稿', async t => {
  const origin = await startService(t);
  const { page, context } = await openContext(t, origin, mobile);
  await page.goto('/?quick=1');
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  assert.equal(new URL(page.url()).search, '');
  const body = composer.getByLabel('随手记一笔');
  await body.fill('雨停后去看潮汐。');
  await button(composer, '速记选项').press('Enter');
  await composer.getByPlaceholder('可选', { exact: true }).fill('手记');
  await composer.getByPlaceholder('用逗号分隔，可选').fill('海边，雨天');
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/?quick=1');
  const recovered = reopened.locator('[data-today-composer]');
  const input = recovered.getByLabel('随手记一笔');
  assert.equal(await input.inputValue(), '雨停后去看潮汐。');
  assert.match(await recovered.innerText(), /手记.*#海边.*#雨天/);
  await operation(reopened, 'diary.create', () => input.press('Control+Enter'));
  await recovered.waitFor({ state: 'detached' });
  await reopened.reload();
  await button(reopened, '补充速记信息').press('Enter');
  assert.equal(await input.inputValue(), '');
  assert.equal((await webInvoke(origin)('diary.list', {})).items.filter(item => item.title === '手记').length, 1);
});

test('作品入口支持键盘进入目录、筛选全部作品并从最近编辑的一幕继续写作', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '水上邮局' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '潮起时寄信' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '初稿', body: '邮船沿着灯光靠岸。' });
  await invoke('project.create', { title: '山谷笔记' });

  for (const viewport of [{ width: 1280, height: 800 }, { width: 320, height: 640 }]) {
    const { page } = await openContext(t, origin, viewport);
    await page.goto('/');
    const entry = button(page.locator(viewport.width < 1024 ? '[data-mobile-tabbar]' : '[data-studio-rail]'), '作品');
    const iconPaths = () => entry.locator('svg').evaluate(svg =>
      Array.from(svg.querySelectorAll('path'), path => path.getAttribute('d')).filter(Boolean));
    const inactivePaths = await iconPaths();
    assert.ok(inactivePaths.length > 0);
    await entry.press('Enter');
    await page.waitForURL('**/books');
    const books = page.locator('[data-books-page]');
    const resume = button(books, '继续写作：水上邮局');
    await resume.waitFor();
    assert.equal(await entry.getAttribute('aria-current'), 'page');
    const activePaths = await iconPaths();
    assert.ok(activePaths.length > 0);
    assert.notDeepEqual(activePaths, inactivePaths);
    assert.equal(await button(books, '打开作品：水上邮局').count(), 1);
    await button(books, '打开作品：山谷笔记').waitFor();
    const search = books.getByRole('searchbox', { name: '搜索作品' });
    await search.fill('水上');
    await resume.waitFor({ state: 'hidden' });
    assert.equal(await button(books, '打开作品：水上邮局').count(), 1);
    assert.equal(await button(books, '打开作品：山谷笔记').count(), 0);
    await search.fill('不存在的作品');
    await button(books, '清除搜索').press('Enter');
    await assertFitsViewport(page);
    await resume.press('Enter');
    await page.waitForURL('/projects/' + project.projectId + '?step=story&sceneId=' + scene.sceneId);
    assert.match(await page.getByRole('textbox', { name: '本幕正文' }).innerText(), /邮船沿着灯光靠岸/);
    await assertFitsViewport(page);
  }
});

test('空记录页可新建首条记录，手机与桌面搜索无结果时能清除并打开记录', async t => {
  const origin = await startService(t);
  const { page } = await openContext(t, origin, { width: 320, height: 640 });
  await page.goto('/diaries');
  const first = button(page, '写第一条记录');
  await first.waitFor();
  assert.equal(await page.getByRole('searchbox', { name: '筛选记录' }).count(), 0);
  await first.press('Enter');
  await page.waitForURL('**/diaries/new');
  await page.locator('#record-body').fill('钟楼朝向河岸。');
  const created = await operation(page, 'diary.create', () => button(page, '返回').press('Enter'));
  const list = page.getByRole('complementary', { name: '记录列表' });
  const row = list.getByRole('link', { name: /钟楼朝向河岸/ });
  await row.waitFor();
  await list.getByRole('searchbox', { name: '筛选记录' }).fill('不存在的段落');
  await button(list, '清除搜索').press('Enter');
  await row.waitFor();
  await assertFitsViewport(page);

  const { page: desktop } = await openContext(t, origin, { width: 1024, height: 768 });
  await desktop.goto('/diaries');
  const preview = desktop.getByRole('article', { name: '记录预览' });
  await preview.getByText('钟楼朝向河岸。', { exact: true }).waitFor();
  const search = desktop.getByRole('searchbox', { name: '筛选记录' });
  await search.fill('不存在的段落');
  await button(desktop, '清除搜索').press('Enter');
  await button(preview, '打开记录').press('Enter');
  await desktop.waitForURL('**/diaries/' + created.noteId);
  assert.equal(await desktop.locator('#record-body').inputValue(), '钟楼朝向河岸。');
  await assertFitsViewport(desktop);
});

test('窄屏记录和人物名单可用键盘快速选择、取消和查找', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '雾里' });
  await invoke('diary.create', { title: '候船室', body: '墙上挂着两只钟。' });
  await invoke('character.create', { projectId: project.projectId, name: '周宁', persona: '摆渡人。' });
  const { page } = await openContext(t, origin, { width: 320, height: 640 });
  await page.goto('/diaries');
  const list = page.getByLabel('记录列表', { exact: true });
  const select = button(list, '加入批量选择：候船室');
  await select.press('Enter');
  await button(list, '处理 1 条').waitFor();
  await list.getByRole('button', { name: /候船室/, pressed: true }).press('Enter');
  assert.equal(await button(list, '处理 0 条').isDisabled(), true);
  await button(list, '取消').press('Enter');
  await select.waitFor();
  await page.goto('/projects/' + project.projectId + '?step=cast');
  const roster = page.getByRole('complementary', { name: '作品角色与设定名单' });
  const search = roster.getByRole('searchbox', { name: '搜索角色' });
  await search.fill('周宁');
  const icon = await roster.getByRole('search').locator('svg').boundingBox();
  assert.ok(icon && icon.width > 0 && icon.width <= 24 && icon.height <= 24);
  await roster.getByRole('button', { name: /周宁/ }).press('Enter');
  await page.locator('[data-cast-mobile-readonly]').waitFor();
  await assertFitsViewport(page);
});

test('手机阅读只读取选定稿，恢复段落位置，打开版本表才读取其他稿件', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '河湾' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '夜航' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '过桥' });
  const drafts = [];
  for (let i = 1; i <= 5; i++) {
    drafts.push(await invoke('draft.create', {
      sceneId: scene.sceneId, sceneRevision: scene.revision, title: '候选' + i,
      body: Array.from({ length: 70 }, (_, index) => '版本' + i + '，远处的灯塔照亮了桥墩。第' + index + '段。').join('\n'),
    }));
  }
  await invoke('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: drafts[3].draftId, draftRevision: 1 });
  const { page } = await openContext(t, origin, { width: 320, height: 640 });
  const reads = [];
  page.on('request', req => {
    if (!req.url().endsWith('/api/web/invoke')) return;
    const op = req.postDataJSON();
    if (op.operationId === 'draft.read') reads.push(op.input.draftId);
  });
  const path = '/projects/' + project.projectId + '?step=story&sceneId=' + scene.sceneId;
  await page.goto(path);
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  assert.match(await prose.innerText(), /^版本4/);
  assert.deepEqual(reads, [drafts[3].draftId]);
  const paper = page.locator('[data-scene-paper]');
  await paper.evaluate(el => { el.scrollTop = 930; });
  await page.reload();
  await prose.waitFor();
  await page.waitForFunction(() => Math.abs(document.querySelector('[data-scene-paper]').scrollTop - 930) < 5);
  assert.equal(reads.length, 2);
  await button(page, '版本与操作').press('Enter');
  const versions = page.getByRole('group', { name: '正文版本' });
  await versions.getByRole('button', { name: '版本 5' }).waitFor();
  assert.equal(reads.length, 6);
  await assertFitsViewport(page);
  await versions.getByRole('button', { name: '版本 2' }).press('Enter');
  await versions.waitFor({ state: 'hidden' });
  assert.match(await prose.innerText(), /^版本2/);
  await page.goto(path + '&focusKind=draft&focusId=' + drafts[2].draftId);
  assert.match(await prose.innerText(), /^版本3/);
  assert.equal(reads.length, 7);
});

test('创建首稿后响应丢失，关闭标签再打开先核对回执，不重复建稿', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '候船室' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '返航' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '等候' });
  const path = '/projects/' + project.projectId + '?step=story&sceneId=' + scene.sceneId;
  const { page, context } = await openContext(t, origin, mobile, { ignoreResourceErrors: true });
  const landed = Promise.withResolvers();
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request.operationId !== 'draft.create') return route.continue();
    const response = await route.fetch();
    landed.resolve({ stepId: request.stepId, status: response.status() });
    // Simulate losing this tab after commit and before receiving the response.
    await page.waitForEvent('close');
  });
  await page.goto(path);
  await page.getByRole('textbox', { name: '本幕正文' }).fill('最后一艘渡船。');
  await button(page, '完成编辑').press('Enter');
  const write = await Promise.race([landed.promise, delay(8000, null, { ref: false })]);
  assert.equal(write?.status, 200);
  await page.close();
  const reopened = await context.newPage();
  const receipt = reopened.waitForRequest(req => req.url().endsWith('/api/web/receipt') && req.postDataJSON().stepId === write.stepId);
  await reopened.goto(path);
  await receipt;
  await reopened.getByText('已自动保存').waitFor();
  assert.equal(await reopened.getByRole('textbox', { name: '本幕正文' }).innerText(), '最后一艘渡船。');
  assert.equal((await invoke('draft.list', { sceneId: scene.sceneId })).items.length, 1);
});

async function setKeyboardHeight(page, height) {
  await page.evaluate(visibleHeight => {
    if (visibleHeight) Object.defineProperty(visualViewport, 'height', { configurable: true, value: visibleHeight });
    else delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
  }, height);
  if (height) {
    await page.waitForFunction(expected => {
      const shell = document.querySelector('[data-studio-shell]');
      return document.documentElement.dataset.mobileKeyboard === 'open'
        && document.querySelectorAll('[data-mobile-tabbar]').length === 0
        && shell
        && Math.abs(shell.getBoundingClientRect().bottom - expected) <= 1;
    }, height);
  } else {
    await page.waitForFunction(expected => {
      if (document.documentElement.dataset.mobileKeyboard) return false;
      const bar = document.querySelector('[data-mobile-tabbar]');
      if (document.documentElement.dataset.mobileTabs === 'hidden') {
        const shell = document.querySelector('[data-studio-shell]');
        return !bar && shell && Math.abs(shell.getBoundingClientRect().bottom - expected) <= 1;
      }
      return bar && Math.abs(bar.getBoundingClientRect().bottom - expected) <= 1;
    }, page.viewportSize().height);
  }
  await page.locator('[role=dialog][data-state=open]').evaluateAll(dialogs =>
    Promise.allSettled(dialogs.flatMap(dialog => dialog.getAnimations().map(animation => animation.finished))));
}

async function swipe(session, startX, endX, y) {
  for (let i = 0; i <= 12; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: i ? 'touchMove' : 'touchStart',
      touchPoints: [{ x: startX + (endX - startX) * i / 12, y }],
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function checkTabs(page, active, height = page.viewportSize().height) {
  const bar = page.locator('[data-mobile-tabbar]');
  await bar.waitFor();
  await page.waitForFunction(() => Math.abs(document.querySelector('[data-mobile-tabbar]').getBoundingClientRect().left) < 0.5);
  const items = bar.getByRole('button');
  assert.deepEqual(await items.allTextContents().then(rows => rows.map(row => row.trim())), ['今天', '记录', '作品', '图库']);
  const rect = await bar.boundingBox();
  const capsule = await bar.locator('.mobile-tabbar__items').boundingBox();
  assert.ok(capsule.x > rect.x && Math.abs((capsule.x - rect.x) - ((rect.x + rect.width) - (capsule.x + capsule.width))) < 1);
  const innerWidth = capsule.width;
  const width = innerWidth / 4;
  for (let i = 0; i < 4; i++) {
    const box = await items.nth(i).boundingBox();
    assert.ok(box.height >= 44 && Math.abs(box.x + box.width / 2 - (capsule.x + width * (i + 0.5))) < 1.5);
    assert.ok(Math.abs(box.width - width) < 1.5);
  }
  assert.ok(Math.abs(rect.y + rect.height - height) <= 1);
  assert.equal((await bar.locator('[aria-current]').innerText()).trim(), active);
  const currentBox = await bar.locator('[aria-current]').boundingBox();
  assert.ok(currentBox && currentBox.height >= 44, 'active tab must keep its touch target: ' + JSON.stringify(currentBox));
  assert.equal(await bar.locator('.mobile-tabbar__indicator').count(), 0);
  return rect;
}

async function swipeSteps(session, from, to, steps = 12, pauseMs = 12) {
  for (let i = 0; i <= steps; i++) {
    await session.send('Input.dispatchTouchEvent', {
      type: i ? 'touchMove' : 'touchStart',
      touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }],
    });
    if (i < steps && pauseMs) await delay(pauseMs);
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('手机根页底栏切换，软键盘上方可以完成上半区速记选项，返回只收起面板', async t => {
  const origin = await startService(t);
  const { page } = await openContext(t, origin, mobile);
  await page.goto('/diaries');
  const tabs = page.locator('[data-mobile-tabbar]');
  await button(tabs, '今天').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await checkTabs(page, '今天');
  assert.equal(await page.locator('[aria-label="打开导航"]').count(), 0);
  await page.locator('[data-today-composer-trigger]').tap();
  const sheet = page.locator('[data-today-composer]');
  await sheet.waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-today-composer]');
    return el && el.getAnimations().every(a => a.playState !== 'running');
  });
  const sheetBox = await sheet.boundingBox();
  assert.ok(sheetBox && sheetBox.y <= 2, `upper composer should anchor to top: ${JSON.stringify(sheetBox)}`);
  await button(sheet, '速记选项').press('Enter');
  await sheet.getByPlaceholder('可选', { exact: true }).focus();
  await setKeyboardHeight(page, 410);
  assert.equal(await tabs.count(), 0);
  const saveBtn = button(sheet, '记下');
  const saveBox = await saveBtn.boundingBox();
  assert.ok(saveBox.y > 0 && saveBox.y + saveBox.height <= 410 + 1);
  const tags = sheet.getByPlaceholder('用逗号分隔，可选');
  await tags.scrollIntoViewIfNeeded();
  await tags.fill('雨夜');
  const tagBox = await tags.boundingBox();
  assert.ok(tagBox.y > 0 && tagBox.y + tagBox.height <= 410 + 1);
  await screenshot(page, 'mobile', 'quick-options-keyboard');
  await setKeyboardHeight(page);
  await page.goBack();
  await sheet.waitFor({ state: 'detached' });
  await checkTabs(page, '今天');
  assert.equal(new URL(page.url()).pathname, '/');
});

test('手机上半区速记避开软键盘，保存后可通过全站搜索打开刚写的内容', async t => {
  const { origin, invoke } = await providers(t);
  const { page } = await openContext(t, origin, mobile);
  await page.goto('/');
  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  const input = composer.getByLabel('随手记一笔');
  await button(composer, '速记选项').press('Enter');
  await composer.getByLabel('日期').fill('2026-12-20');
  await composer.getByPlaceholder('用逗号分隔，可选').fill('渡口，雪，渡口');
  await button(composer, '速记选项').press('Enter');
  await input.fill('雪停在渡口');
  await input.focus();
  await setKeyboardHeight(page, 410);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const composerBox = await composer.boundingBox();
  assert.ok(composerBox.y >= 0 && composerBox.y + composerBox.height <= 410 + 1, `upper composer clipped by keyboard: ${JSON.stringify(composerBox)}`);
  const save = button(composer, '记下');
  await save.tap();
  await page.getByText(/^已记下：/).waitFor();
  await composer.waitFor({ state: 'detached' });
  await setKeyboardHeight(page);
  await checkTabs(page, '今天');
  await page.getByText(/^已记下：/).locator('..').getByRole('button', { name: '打开' }).tap();
  await page.waitForURL('**/diaries/*');
  assert.equal(await page.locator('#record-body').inputValue(), '雪停在渡口');
  const noteId = new URL(page.url()).pathname.split('/').at(-1);
  const saved = await invoke('diary.read', { noteId });
  assert.deepEqual(saved.tags, ['渡口', '雪']);
  assert.equal(saved.diaryDate, '2026-12-20');
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, '返回').press('Enter');
  await page.locator('[data-today-composer-trigger]').waitFor();
  await button(page, '全站搜索').press('Enter');
  const search = page.getByRole('searchbox', { name: '全站搜索关键词' });
  await search.fill('雪停在渡口');
  const result = page.locator('[data-global-search-embedded] a').filter({ hasText: '雪停在渡口' });
  await result.first().waitFor();
  await screenshot(page, 'mobile', 'search-results');
  await search.press('Enter');
  await page.locator('#record-body').waitFor();
  await button(page, '返回').tap();
  await result.first().waitFor();
  assert.equal(await search.inputValue(), '雪停在渡口');
  await search.fill('');
  const searchPanel = page.locator('[data-global-search-embedded]');
  await button(searchPanel, '管理 雪停在渡口').press('Enter');
  await page.locator('[data-action-sheet]').getByRole('button', { name: '置顶', exact: true }).press('Enter');
  await searchPanel.getByText('置顶', { exact: true }).waitFor();
  await button(searchPanel, '管理 雪停在渡口').press('Enter');
  await page.locator('[data-action-sheet]').getByRole('button', { name: '修改侧栏名称' }).press('Enter');
  await searchPanel.getByLabel('侧栏名称').fill('渡口手记');
  await searchPanel.getByLabel('侧栏名称').press('Enter');
  await search.fill('渡口手记');
  await searchPanel.locator('[data-visit]').filter({ hasText: '渡口手记' }).waitFor();
  await search.press('Escape');
  await page.locator('[data-today-composer-trigger]').waitFor();
  const tabs = page.locator('[data-mobile-tabbar]');
  await button(tabs, '作品').tap();
  await button(page, '新建第一部作品').waitFor();
  await checkTabs(page, '作品');
  await screenshot(page, 'mobile', 'books');
  await button(tabs, '图库').press('Enter');
  await page.waitForURL('**/gallery');
  await checkTabs(page, '图库');
  await button(page, '设置').tap();
  await page.waitForURL('**/settings');
  await page.waitForFunction(() => document.querySelectorAll('[data-mobile-tabbar]').length === 0);
  await page.locator('[data-mobile-layer="standalone"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs), 'hidden');
  await button(page, '关闭设置').waitFor();
  const versionText = await page.locator('section [data-app-version]').innerText();
  assert.equal(versionText.trim(), appVersionLabel);
  // Measure the three rows in one frame during the settings page transition.
  const [connectionBox, modelBox, appearanceBox] = await page.evaluate(() => [
    'a[href="/settings/connections"]', '[data-ai-models]', '[data-appearance-card]',
  ].map(selector => document.querySelector(selector).getBoundingClientRect().toJSON()));
  assert.ok(Math.abs(modelBox.x - connectionBox.x) < 1 && modelBox.y >= connectionBox.y + connectionBox.height - 1);
  assert.ok(appearanceBox.y >= modelBox.y + modelBox.height, 'appearance settings should follow the model summary');
  assert.equal(await page.locator('[data-media-status]').count(), 0);
  await page.locator('section [data-app-version]').scrollIntoViewIfNeeded();
  await screenshot(page, 'mobile', 'settings-version');
  const appearance = page.locator('[data-appearance-card]');
  assert.equal(await button(appearance, '阅读').count(), 0);
  await button(appearance, '深色').press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'night');
  assert.equal(await page.locator('[role=dialog]').count(), 0);
  await button(appearance, '大').press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-size'), 'large');
  await button(appearance, '浅色').press('Enter');
  await button(appearance, '标准').first().press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'day');
  assert.equal(await page.locator('html').getAttribute('data-size'), 'normal');
  const densityGroup = appearance.getByRole('group', { name: '界面密度' });
  await button(densityGroup, '舒展').press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-density'), 'comfortable');
  await button(densityGroup, '紧凑').press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-density'), 'compact');
  const connections = page.locator('a[href="/settings/connections"]');
  await connections.waitFor();
  await screenshot(page, 'mobile', 'settings');
  const mockChatModels = [
    { id: 'auto/deepseek-v4.1-flash', owned_by: 'magpie', modalities: { input: ['text'], output: ['text'] } },
    { id: 'auto/claude-sonnet-4', owned_by: 'magpie', modalities: { input: ['text', 'image'], output: ['text'] } },
    { id: 'anthropic/claude-haiku-4', owned_by: 'anthropic' },
    { id: 'anthropic/claude-opus-4', owned_by: 'anthropic' },
    { id: 'google/gemini-2.5-pro', owned_by: 'google' },
    { id: 'google/gemini-2.5-flash', owned_by: 'google' },
    { id: 'openai/gpt-4.1', owned_by: 'openai' },
    { id: 'openai/gpt-4.1-mini', owned_by: 'openai' },
    { id: 'qwen/qwen3-coder', owned_by: 'qwen' },
    { id: 'minimax-code/MiniMax-M2.5', owned_by: 'minimax-code' },
  ];
  const mockRouter = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/models?kind=all') {
      res.end(JSON.stringify({ data: [
        ...mockChatModels,
        { id: 'codex/gpt-image-2', owned_by: 'codex', display_name: 'GPT Image', kind: 'image', output_modalities: ['image'], supported_endpoint_types: ['image-generation'] },
        { id: 'chatflowsai/gpt-image-2.5-flare', owned_by: 'chatflowsai', display_name: 'GPT Image 2.5 Flare', kind: 'image', output_modalities: ['image'], supported_endpoint_types: ['image-generation'] },
        { id: 'minimax-code/MiniMax-Image', owned_by: 'minimax-code', display_name: 'MiniMax Image', kind: 'image', output_modalities: ['image'], supported_endpoint_types: ['image-generation', 'image-edit'] },
        { id: 'minimax-code/MiniMax-H3', owned_by: 'minimax-code', kind: 'video' },
        { id: 'minimax-code/MiniMax-Speech', owned_by: 'minimax-code', kind: 'speech' },
        { id: 'codex/codex-transcribe', owned_by: 'codex', kind: 'transcription' },
      ] }));
      return;
    }
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: mockChatModels }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise(resolve => mockRouter.listen(0, '127.0.0.1', resolve));
  t.after(() => mockRouter.close());
  const routerUrl = `http://127.0.0.1:${mockRouter.address().port}/v1`;
  await page.locator('[data-ai-models]').press('Enter');
  await page.waitForURL('**/settings/models');
  const aiPage = page.locator('[data-ai-models-page]');
  await aiPage.waitFor();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await aiPage.getByLabel('路由地址').fill(routerUrl);
  await button(aiPage, '拉取模型').press('Enter');
  await aiPage.getByText('通用 10 · 生图 3').waitFor();
  await aiPage.locator('[data-slot-general]').press('Enter');
  const generalPicker = page.getByRole('dialog', { name: '选择通用模型' });
  await generalPicker.getByRole('tab', { name: '通用模型 (10)' }).waitFor();
  await generalPicker.getByRole('searchbox', { name: '搜索模型' }).fill('deepseek');
  await generalPicker.getByRole('button', { name: /auto\/deepseek-v4\.1-flash/ }).press('Enter');
  await generalPicker.waitFor({ state: 'detached' });
  await aiPage.getByText('通用模型已设为 auto/deepseek-v4.1-flash').waitFor();
  const savedText = await invoke('generation.models.read');
  assert.equal(savedText.items.find(item => item.modelId === savedText.defaultId)?.model, 'auto/deepseek-v4.1-flash');
  await aiPage.locator('[data-slot-image]').press('Enter');
  const imagePicker = page.getByRole('dialog', { name: '选择生图模型' });
  const imageTab = imagePicker.getByRole('tab', { name: '生图模型 (3)' });
  await imageTab.waitFor();
  assert.equal(await imageTab.getAttribute('aria-selected'), 'true');
  const minimaxOption = imagePicker.getByRole('button', { name: /minimax-code\/MiniMax-Image/ });
  await minimaxOption.getByText('支持改图').waitFor();
  await minimaxOption.press('Enter');
  await imagePicker.waitFor({ state: 'detached' });
  await aiPage.getByText('生图模型已设为 minimax-code/MiniMax-Image').waitFor();
  await aiPage.getByRole('switch').press('Space');
  await aiPage.locator('[role=switch][aria-checked=true]').waitFor();
  await aiPage.getByRole('button', { name: '高级设置' }).press('Enter');
  assert.equal(await aiPage.getByRole('radiogroup', { name: '生图通道' }).count(), 0);
  assert.equal(await aiPage.getByRole('radiogroup', { name: '默认生图引擎' }).count(), 0);
  const savedArt = await invoke('art.settings.read');
  assert.equal(savedArt.promptPreview, true);
  assert.equal(savedArt.router.activeSource, 'router');
  assert.equal(savedArt.router.model, 'minimax-code/MiniMax-Image');
  await button(page, '返回').press('Enter');
  await page.waitForURL('**/settings');
  await connections.waitFor();
  // Legacy /settings/art route renders the unified AI Models page.
  await page.evaluate(() => {
    history.pushState({ sthFrom: '/settings' }, '', '/settings/art');
    window.dispatchEvent(new CustomEvent('sth:navigate'));
  });
  await page.locator('[data-ai-models-page]').waitFor();
  await button(page, '返回').press('Enter');
  await page.waitForURL('**/settings');
  await connections.waitFor();
  await connections.press('Enter');
  await page.waitForURL('**/settings/connections');
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  assert.equal(await page.locator('details').count(), 0);
  const helpToggle = page.getByRole('button', { name: '如何连接助手' });
  assert.equal(await helpToggle.getAttribute('aria-expanded'), 'false');
  await helpToggle.press('Enter');
  assert.equal(await helpToggle.getAttribute('aria-expanded'), 'true');
  await button(page, '返回').press('Enter');
  await connections.waitFor();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, '关闭设置').press('Enter');
  await page.waitForURL('**/gallery');
  await page.waitForFunction(() => document.querySelectorAll('[data-mobile-tabbar]').length === 1);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs ?? null), null);
  await page.reload();
  await button(tabs, '今天').tap();
  await button(page, '全站搜索').tap();
  await searchPanel.getByText('置顶', { exact: true }).waitFor();
  await search.fill('雪停');
  await button(searchPanel, '管理 渡口手记').tap();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '从最近访问移除' }).tap();
  await searchPanel.locator('[data-visit]').waitFor({ state: 'detached' });
  assert.equal((await invoke('diary.read', { noteId })).body, '雪停在渡口');
  await button(searchPanel, '取消').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await assertFitsViewport(page);
});

test('手机记录与正文的长标题自动折行，中文选词留在标题，回车进入正文且保存单行标题', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const title = '末班渡船抵达之前，候船室的灯忽然又亮了一次';
  const text = '船停在了岸边。\n海上起了雾。\n\n他把船票还给我。\n'.repeat(12).trimEnd();
  const note = await invoke('diary.create', { title, body: text });
  const project = await invoke('project.create', { title: '北湾旧事' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '回到北港' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title });
  const draft = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '候选', body: text });
  const { page } = await openContext(t, origin, { width: 320, height: 640 });

  async function checkTitle(field, editor) {
    await field.waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await field.inputValue(), title);
    const fits = await field.evaluate(el => el.clientHeight >= 2 * parseFloat(getComputedStyle(el).lineHeight) - 1
      && el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1);
    assert.ok(fits, '标题应完整显示至少两行，无需横向或纵向滚动');
    const aligned = await editor.evaluate(el => {
      const title = document.querySelector('.document-title textarea').getBoundingClientRect();
      const body = el.getBoundingClientRect();
      return body.top >= title.bottom && Math.abs(body.left - title.left) < 1;
    });
    assert.ok(aligned, '标题和正文左侧应对齐，正文应排在标题下方');
    await assertFitsViewport(page);
  }

  async function editTitle(field, editor) {
    await field.focus();
    await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
    assert.ok(await field.evaluate(el => document.activeElement === el));
    await field.press('Control+a');
    await page.keyboard.insertText('灯塔亮起的那天\n北港起了大雾');
    assert.equal(await field.inputValue(), '灯塔亮起的那天北港起了大雾');
    await field.press('Enter');
    assert.ok(await editor.evaluate(el => document.activeElement === el));
  }

  await page.goto('/diaries');
  const noteLink = page.locator(`a[href="/diaries/${note.noteId}"]`);
  await noteLink.waitFor();
  const segments = page.getByRole('group', { name: '筛选记录状态' }).getByRole('button');
  const hits = await segments.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect()));
  assert.equal(hits.length, 3);
  assert.ok(hits.every(box => box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= 320));
  const headline = noteLink.getByText(title, { exact: true });
  assert.ok(await headline.evaluate(el => el.clientHeight > parseFloat(getComputedStyle(el).lineHeight)
    && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
  await noteLink.press('Enter');
  const noteTitle = page.locator('#record-title');
  const noteBody = page.locator('#record-body');
  await checkTitle(noteTitle, noteBody);
  await button(page, '记录更多操作').press('Enter');
  const details = page.getByRole('dialog', { name: '记录详情' });
  const field = details.getByLabel('标题', { exact: true });
  assert.equal(await field.inputValue(), title);
  assert.ok(await field.evaluate(el => el.clientHeight > 2 * parseFloat(getComputedStyle(el).lineHeight)
    && el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1));
  await field.press('Enter');
  assert.equal(await field.inputValue(), title);
  await button(details, '关闭记录详情').press('Enter');
  await details.waitFor({ state: 'detached' });
  await editTitle(noteTitle, noteBody);
  assert.equal(await noteBody.evaluate(el => el.selectionStart), 0);
  await operation(page, 'diary.revise', () => page.keyboard.press('Control+s'));
  const savedNote = await invoke('diary.read', { noteId: note.noteId });
  assert.equal(savedNote.title, '灯塔亮起的那天北港起了大雾');
  assert.equal(savedNote.body, text);

  await page.goto('/projects/' + project.projectId + '?step=story&sceneId=' + scene.sceneId);
  const sceneTitle = page.getByLabel('本幕标题');
  const prose = page.getByRole('textbox', { name: '本幕正文' });
  await checkTitle(sceneTitle, prose);
  assert.equal(await sceneTitle.isEditable(), false);
  await button(page, '进入编辑').press('Enter');
  await page.setViewportSize(mobile);
  await checkTitle(sceneTitle, prose);
  await operation(page, 'scene.revise', () => editTitle(sceneTitle, prose));
  assert.ok(await prose.locator('p').first().evaluate(p => p.contains(getSelection().anchorNode) && getSelection().anchorOffset === 0));
  assert.equal((await invoke('scene.read', { sceneId: scene.sceneId })).title, '灯塔亮起的那天北港起了大雾');
  assert.equal((await invoke('draft.read', { draftId: draft.draftId })).body, text);
});

test('手机从阅读位置进入编辑，点按定位到对应文字，键盘弹起后光标仍可见', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '北湾旧事' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '回到北港' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '等船' });
  const lines = Array.from({ length: 80 }, (_, i) => '海上起了雾。第' + (i + 1) + '段。');
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '候选', body: lines.join('\n') });
  const { page } = await openContext(t, origin, mobile);
  await page.goto('/projects/' + project.projectId + '?step=story&sceneId=' + scene.sceneId);
  const prose = page.getByRole('textbox', { name: '本幕正文' });
  const paragraph = prose.locator('p').nth(29);
  await paragraph.evaluate(p => p.scrollIntoView({ block: 'center' }));
  const before = await paragraph.boundingBox();

  function caretVisible() {
    const selection = getSelection();
    const paper = document.querySelector('[data-scene-paper]');
    if (!selection.rangeCount || !paper.querySelector('[data-story-prose-wrap]').contains(selection.anchorNode)) return false;
    const caret = selection.getRangeAt(0).getBoundingClientRect();
    const header = paper.querySelector('.mobile-header').getBoundingClientRect();
    return caret.top >= header.bottom && caret.bottom <= paper.getBoundingClientRect().bottom;
  }

  await button(page, '进入编辑').press('Enter');
  await page.waitForFunction(caretVisible);
  assert.ok(Math.abs((await paragraph.boundingBox()).y - before.y) < 2, '进入编辑应保持阅读位置');
  await button(page, '完成编辑').press('Enter');
  await paragraph.tap({ position: { x: 35, y: 15 } });
  await button(page, '完成编辑').waitFor();
  assert.ok(Math.abs((await paragraph.boundingBox()).y - before.y) < 2, '点按段落开始编辑应保持阅读位置');
  await setKeyboardHeight(page, 410);
  await page.waitForFunction(caretVisible);
  await page.keyboard.insertText('又');
  assert.equal(await paragraph.textContent(), '海上又起了雾。第30段。');
  assert.equal(await prose.locator('p').first().textContent(), lines[0]);
  await setKeyboardHeight(page);
  await button(page, '完成编辑').press('Enter');
});

test('手机无标题记录直接显示正文，详情和单条注释按需展开，收起后保留结果', async t => {
  const { origin, invoke, models } = await providers(t);
  const { noteId } = await invoke('diary.create', { body });
  const { page } = await openContext(t, origin, mobile);
  await page.addInitScript(() => localStorage.setItem('sth.reader.v1', JSON.stringify({ theme: 'book' })));
  await page.goto('/diaries/' + noteId);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'day');
  const editor = page.locator('#record-body');
  await editor.waitFor();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const top = (await editor.boundingBox()).y;
  assert.ok(top < 120, '正文应紧跟单行顶栏');
  assert.equal(await page.locator('#record-title').count(), 0);
  assert.equal(await page.getByRole('banner', { name: '工作台顶栏' }).count(), 0);
  await screenshot(page, 'mobile', 'record-editor');
  const findButton = await button(page, '找注释').boundingBox();
  assert.ok(findButton.y > mobile.height - 95 && findButton.y + findButton.height <= mobile.height + 1, JSON.stringify(findButton));
  await editor.tap();
  await setKeyboardHeight(page, 454);
  const toolbar = page.locator('[data-annotation-toolbar]');
  const bounds = await toolbar.boundingBox();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  assert.ok(bounds.y + bounds.height <= 454 + 1 && bounds.y > 454 - 95);
  await setKeyboardHeight(page);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, '记录更多操作').press('Enter');
  const details = page.getByRole('dialog', { name: '记录详情' });
  await details.getByLabel('标题', { exact: true }).fill('夜归');
  await setKeyboardHeight(page, 410);
  const sheet = await details.boundingBox();
  assert.ok(sheet.y >= 0 && sheet.y + sheet.height <= 410 + 1, `sheet bounds exceeded keyboard: ${JSON.stringify(sheet)}`);
  await screenshot(page, 'mobile', 'record-details-keyboard');
  await setKeyboardHeight(page);
  await details.getByLabel('日期', { exact: true }).fill('2026-12-21');
  await details.getByText('还没编入故事。').waitFor();
  await screenshot(page, 'mobile', 'record-options');
  await page.keyboard.press('Escape');
  await details.waitFor({ state: 'detached' });
  await button(page, '保存').tap();
  const status = page.locator('[data-record-status]').filter({ hasText: '已保存' });
  await status.waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.ok(await status.evaluate(el => el.clientWidth > 20 && el.scrollWidth <= el.clientWidth));
  await screenshot(page, 'narrow', 'record-saved');
  await page.setViewportSize(mobile);
  const saved = await invoke('diary.read', { noteId });
  assert.equal(saved.title, '夜归');
  assert.equal(saved.diaryDate, '2026-12-21');
  await button(page, '返回条数，当前 2 条').tap();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '1 条', exact: true }).tap();
  await button(page, '找注释').tap();
  const result = page.locator('[data-annotation-candidate]');
  await button(page, '收起').tap();
  await button(page, '查看结果').waitFor();
  assert.equal(await result.count(), 0);
  await button(page, '查看结果').tap();
  await result.waitFor();
  assert.equal(await result.getByRole('checkbox').count(), 0);
  await assertFitsViewport(page);
  await screenshot(page, 'mobile', 'record-single');
  await button(page, '收起').tap();
  await button(page, '查看结果').press('Enter');
  await button(page, '加入注释').press('Enter');
  await page.locator('[data-annotation-detail]').waitFor();
  assert.equal(models.length, 2);
  assert.equal((await invoke('diary.annotations.read', { noteId })).items.length, 1);
  await button(page, '返回').tap();
  await page.locator('aside[aria-label="记录列表"] a').filter({ hasText: '夜归' }).waitFor();
  await page.locator('[data-mobile-toolbar]').waitFor();
  await checkTabs(page, '记录');
  await screenshot(page, 'mobile', 'record-list');
  await page.setViewportSize({ width: 320, height: 640 });
  await checkTabs(page, '记录');
  const filters = button(page, '筛选条件');
  const filterPosition = await filters.evaluate(element => element.offsetLeft);
  await filters.press('Enter');
  const filterSheet = page.getByRole('dialog', { name: '筛选记录' });
  await filterSheet.locator('section[aria-label="按归属作品筛选"]').waitFor();
  await screenshot(page, 'narrow', 'record-filters');
  await button(filterSheet, '完成').tap();
  await filterSheet.waitFor({ state: 'detached' });
  assert.equal(await filters.evaluate(element => element.offsetLeft), filterPosition);
  await button(page, '记录列表更多操作').press('Enter');
  const actionSheet = page.locator('[data-action-sheet]');
  await actionSheet.getByRole('button', { name: /多选/ }).press('Enter');
  await actionSheet.waitFor({ state: 'detached' });
  await button(page.getByLabel('记录列表'), '取消').tap();
  await assertFitsViewport(page);
  await button(page, '新建记录').tap();
  const draft = page.getByPlaceholder('写点什么…');
  await draft.waitFor();
  await page.waitForURL('**/diaries/new');
  await assertFitsViewport(page);
  await draft.fill('自动保存的段落');
  // Leaving a non-empty new record auto-flushes seamlessly instead of popping a discard modal.
  await operation(page, 'diary.create', () => button(page, '返回').press('Enter'));
  await page.waitForURL('**/diaries');
  await button(page, '新建记录').waitFor();
  await page.getByText('自动保存的段落').first().waitFor();
});

async function addModel(root, baseUrl, name, key = '', waitDone = true) {
  await root.getByLabel('服务地址', { exact: true }).fill(baseUrl);
  await root.getByLabel('模型名', { exact: true }).fill(name);
  if (key) await root.locator('form input[type=password]').first().fill(key);
  await root.getByRole('checkbox', { name: /自托管推理/ }).press('Space');
  await button(root, '保存模型').press('Enter');
  if (waitDone) await button(root, '完成').waitFor();
  else await root.locator('form').waitFor({ state: 'detached' });
}

async function addBoth(page) {
  const results = page.locator('[data-annotation-results]');
  for (const item of ideas) {
    const input = results.getByRole('checkbox', { name: '选择 ' + item.title });
    if (!(await input.isChecked())) await input.press('Space');
  }
  await button(page, '加入所选 2 条').press('Enter');
  await page.locator('[data-annotation-detail]').waitFor();
}

async function menu(page, name) {
  await button(page, '注释更多操作').click();
  const container = page.locator('[data-action-sheet], [role="menu"]').first();
  await container.waitFor();
  if (await container.getAttribute('data-action-sheet') !== null) {
    await container.getByRole('button', { name, exact: true }).click();
  } else {
    await container.getByRole('menuitem', { name, exact: true }).click();
  }
}

test('无模型时从随手记配置，设置页切换默认模型，密钥不回显也不进入网页持久存储', async t => {
  const { origin, baseUrl, invoke, models, search } = await providers(t, false);
  const { noteId } = await invoke('diary.create', { body });
  const { page } = await openContext(t, origin);
  await page.goto('/diaries/' + noteId);
  await button(page, '找注释').click();
  await button(page, '配置通用模型').press('Enter');
  const dialog = page.getByRole('dialog').last();
  await button(dialog, 'OpenRouter 免费模型').click();
  assert.equal(await dialog.getByLabel('模型名', { exact: true }).inputValue(), 'openrouter/free');
  await button(dialog, '自托管').click();
  await addModel(dialog, baseUrl, 'first');
  await button(dialog, '完成').click();
  await page.locator('[data-annotation-results]').waitFor({ state: 'detached' });
  assert.equal(models.length, 0);
  await page.goto('/settings');
  await page.locator('[data-ai-models]').click();
  await page.waitForURL('**/settings/models');
  const modelsPage = page.locator('[data-ai-models-page]');
  await modelsPage.waitFor();
  await button(modelsPage, '高级设置').click();
  await button(modelsPage, '添加自定义连接').click();
  await addModel(modelsPage, baseUrl, 'second', secret, false);
  await button(modelsPage, '设为默认').click();
  await modelsPage.getByText(/second/).filter({ hasText: '默认' }).first().waitFor();
  await screenshot(page, 'desktop', 'annotation-models');
  await button(modelsPage, '编辑').last().click();
  assert.equal(await modelsPage.locator('form input[type=password]').inputValue(), '');
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage])), new RegExp(secret));
  const settings = await invoke('generation.models.read');
  assert.equal(settings.items.find(item => item.modelId === settings.defaultId).model, 'second');
  assert.ok(!JSON.stringify(settings).includes(secret));
  await button(modelsPage, '取消').click();
  await page.goto('/diaries/' + noteId);
  await button(page, '找注释').click();
  await page.locator('[data-annotation-candidate]').last().waitFor();
  assert.deepEqual(models.map(m => m.name), ['second', 'second']);
  assert.ok(models.every(m => m.key === 'Bearer ' + secret));
  assert.equal(search.length, 3);
  assert.ok(search.every(m => !m.key));
  await button(page, '关闭查询结果').click();
  assert.equal((await invoke('diary.read', { noteId })).revision, 1);
});

test('全文查询先引后述，批量加入只写一次，键盘读注、复制、全站搜索、手机与历史深链', async t => {
  const { origin, invoke, models, search } = await providers(t);
  const { noteId } = await invoke('diary.create', { title: '那天的雪', body });
  const { page } = await openContext(t, origin, undefined, {
    permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true,
  });
  const changes = [], receipts = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/web/receipt')) receipts.push(request.postDataJSON().stepId);
  });
  await page.route('**/api/web/invoke', async route => {
    const request = route.request().postDataJSON();
    if (request.operationId !== 'diary.annotations.change') return route.continue();
    changes.push(request.stepId);
    const response = await route.fetch();
    await route.fulfill({ response, body: '{' });
  });
  await page.goto('/diaries/' + noteId);
  await button(page, '返回条数，当前 2 条').waitFor();
  assert.equal(models.length, 0);
  await button(page, '找注释').press('Enter');
  const candidates = page.locator('[data-annotation-candidate]');
  await candidates.nth(1).waitFor();
  assert.deepEqual(models[0].input, { scope: 'note', text: body, count: 2 });
  assert.equal(models[1].input.text, body);
  assert.equal(search[0].data.params.arguments.query, '乘兴而行 雪夜访戴');
  assert.ok(!JSON.stringify(search).includes('老朋友'));
  assert.equal(await candidates.count(), 2);
  const first = await candidates.first().innerText();
  assert.ok(first.includes(quote) && first.indexOf(quote) < first.indexOf(ideas[0].note));
  assert.equal(await candidates.nth(1).locator('blockquote').count(), 0);
  assert.equal(await candidates.first().getByRole('link').getAttribute('href'), url);
  assert.deepEqual((await invoke('diary.annotations.read', { noteId })).items, []);
  await screenshot(page, 'desktop', 'annotation-candidates');
  await addBoth(page);
  assert.equal(changes.length, 1);
  assert.deepEqual(receipts, changes);
  const read = await invoke('diary.read', { noteId });
  assert.equal(read.revision, 2);
  assert.equal(read.body, body);
  assert.equal((await invoke('diary.list')).items.length, 1);
  const markers = page.locator('#record-body [data-annotation-id]');
  assert.deepEqual(await markers.allTextContents(), ['①', '②']);
  await screenshot(page, 'desktop', 'annotation-reading');
  await page.keyboard.press('Escape');
  assert.ok(await markers.first().evaluate(e => e === document.activeElement));
  await markers.nth(1).press('Enter');
  await page.locator('[data-annotation-detail]').getByText(ideas[1].note).waitFor();
  assert.equal(await page.locator('[data-annotation-detail]').count(), 1);
  await button(page, '复制并附出处').click();
  await button(page, '已复制').waitFor();
  assert.deepEqual((await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/),
    [ideas[1].title, ideas[1].note, '丘为《寻西山隐者不遇》赏析', poem]);
  await button(page, '收起注释').click();
  const editor = page.locator('#record-body');
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), body);
  await button(page, '复制给 AI 的指令').click();
  await page.getByRole('button', { name: '复制给 AI 的指令' }).getByText('已复制').waitFor();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(prompt.includes(noteId));
  assert.doesNotMatch(prompt, /①|②|雪夜访戴|松声/);
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, '导出 Markdown').click()]);
  const markdown = await readFile(await download.path(), 'utf8');
  assert.match(markdown, /这一趟没白走/);
  assert.doesNotMatch(markdown, /①|②|雪夜访戴|松声/);
  const id = await markers.nth(1).getAttribute('data-annotation-id');
  await page.goto('/');
  await page.locator('[data-today-page]').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /雪夜访戴|寻西山隐者不遇|①|②/);
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.locator('[data-global-search-dialog]');
  await dialog.getByRole('searchbox').fill('松声');
  await dialog.locator(`a[href$="?annotation=${id}"]`).filter({ hasText: '那天的雪' }).waitFor();
  await dialog.getByRole('searchbox').press('Enter');
  await page.locator('[data-annotation-detail]').getByText(ideas[1].note).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('annotation'), id);
  await button(page, '收起注释').click();
  assert.equal(new URL(page.url()).searchParams.has('annotation'), false);
  const { page: phone } = await openContext(t, origin, mobile);
  await phone.goto('/diaries/' + noteId);
  await phone.locator('#record-body [data-annotation-id]').first().tap();
  await phone.getByText(quote, { exact: true }).waitFor();
  await assertFitsViewport(phone);
  await screenshot(phone, 'mobile', 'annotation-reading');
  await button(phone, '编辑注释').tap();
  await phone.getByLabel('说明', { exact: true }).fill('手机上的一条修改');
  await button(phone, '保存注释').tap();
  await phone.getByText('手机上的一条修改').waitFor();
  await page.goto('/diaries/' + noteId + '?revision=2');
  await page.locator('#record-body [data-annotation-id]').first().click();
  await page.getByText(ideas[0].note).waitFor();
  assert.equal(await button(page, '编辑注释').count(), 0);
  assert.equal(await button(page, '找注释').count(), 0);
  assert.equal(await page.locator('#record-body').getAttribute('contenteditable'), 'false');
});

test('新记录只查询第二处选段，选区失焦仍然保留，两个编号同处，改文、编辑和删除可恢复', async t => {
  const { origin, invoke, models } = await providers(t);
  const { page } = await openContext(t, origin, { width: 768, height: 1024 });
  const text = '第一次，没敲门就折返了。\n🌙 第二次，没敲门就折返了。';
  const phrase = ideas[0].anchor;
  const start = text.lastIndexOf(phrase);
  await page.goto('/diaries/new');
  const editor = page.locator('#record-body');
  await editor.fill(text);
  await editor.evaluate((area, range) => {
    area.setSelectionRange(range.start, range.end);
    area.dispatchEvent(new Event('select'));
  }, { start, end: start + phrase.length });
  await button(page, '给选段找注释').waitFor();
  await button(page, '返回条数，当前 2 条').press('Enter');
  await page.locator('[data-action-sheet]').getByRole('button', { name: '3 条', exact: true }).press('Enter');
  await button(page, '给选段找注释').click();
  await page.locator('[data-annotation-candidate]').nth(1).waitFor();
  const created = (await invoke('diary.list')).items;
  assert.equal(created.length, 1);
  const { noteId } = created[0];
  assert.equal(new URL(page.url()).pathname, '/diaries/' + noteId);
  assert.deepEqual(models[0].input, { scope: 'selection', text: phrase, count: 3 });
  assert.equal(models[1].input.text, phrase);
  const selected = page.getByRole('checkbox', { name: '选择 ' + ideas[0].title });
  await selected.press('Space');
  await page.reload();
  await page.locator('[data-annotation-candidate]').nth(1).waitFor();
  assert.equal(await selected.isChecked(), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('sth.annotation-count')), '3');
  await addBoth(page);
  assert.equal(models.length, 2);
  const read = async () => (await invoke('diary.annotations.read', { noteId })).items;
  const initial = await read();
  assert.deepEqual(initial.map(a => a.range), [1, 2].map(() => ({ start, end: start + phrase.length })));
  const pins = editor.locator('[data-annotation-id]');
  assert.deepEqual(await pins.allTextContents(), ['①', '②']);
  assert.equal(await editor.locator('p').first().locator('button').count(), 0);
  await assertFitsViewport(page);
  await screenshot(page, 'tablet', 'annotation-twins');
  await button(page, '编辑注释').click();
  await page.getByLabel('引文（可选）').fill('自己的改写');
  await button(page, '保存注释').click();
  await page.getByText('引文已编辑').waitFor();
  await button(page, '查看采集版本').click();
  await button(page, '恢复采集版本').click();
  await button(page, '查看采集版本').waitFor({ state: 'detached' });
  assert.equal((await read())[0].quote, quote);
  await menu(page, '删除注释');
  await button(page, '已删除 1').waitFor();
  assert.deepEqual(await pins.allTextContents(), ['①']);
  assert.equal(await pins.first().getAttribute('data-annotation-id'), initial[1].annotationId);
  await button(page, '已删除 1').click();
  await button(page, '恢复注释').click();
  await page.locator('[data-annotation-detail]').getByText(ideas[0].note).waitFor();
  await menu(page, '解除标记，保留在文末');
  const tail = page.locator('[data-annotation-tail] button');
  await tail.waitFor();
  assert.equal(await tail.textContent(), '②');
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await button(page, '给选段找注释').waitFor();
  await menu(page, '标到选段');
  await tail.waitFor({ state: 'detached' });
  assert.deepEqual((await read())[0].range, { start: 0, end: 2 });
  await button(page, '收起注释').click();
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+Home');
  const prefix = '往事。';
  const saved = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON().operationId === 'diary.revise');
  await page.keyboard.insertText(prefix);
  await saved;
  assert.equal((await invoke('diary.read', { noteId })).body, prefix + text);
  assert.deepEqual((await read()).map(item => item.range.start), [prefix.length, start + prefix.length]);
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.down('Shift');
  for (let i = 0; i < prefix.length; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await button(page, '返回条数，当前 3 条').click();
  await page.locator('[data-action-sheet]').getByRole('button', { name: '1 条', exact: true }).click();
  await button(page, '给选段找注释').click();
  await page.locator('[data-annotation-candidate]').first().waitFor();
  assert.equal(await page.locator('[data-annotation-candidate]').count(), 1);
  assert.deepEqual(models[2].input, { scope: 'selection', count: 1, text: prefix });
  await button(page, '关闭查询结果').click();
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('这次，我留在门前。');
  await page.keyboard.press('ControlOrMeta+s');
  await page.locator('[data-record-status]').filter({ hasText: '已保存' }).waitFor();
  assert.deepEqual(await tail.allTextContents(), ['①', '②']);
  assert.deepEqual((await read()).map(a => a.range), [null, null]);
  assert.equal(await pins.count(), 0);
});

test('窄屏单条保存，另一台设备的改动不覆盖注释草稿，冲突后对照再保存', async t => {
  const { origin, invoke, models } = await providers(t);
  const { noteId } = await invoke('diary.create', { body, title: '旧时雪夜' });
  const { page } = await openContext(t, origin, { width: 320, height: 640 }, { allow409: true });
  await page.addInitScript(() => localStorage.setItem('sth.reader.v1', JSON.stringify({ theme: 'night' })));
  await page.goto('/diaries/' + noteId);
  await button(page, '找注释').tap();
  await page.locator('[data-annotation-candidate]').nth(1).waitFor();
  await assertFitsViewport(page);
  await screenshot(page, 'narrow', 'annotation-candidates');
  await page.getByRole('checkbox', { name: '选择 ' + ideas[0].title }).tap();
  await button(page, '加入所选 1 条').tap();
  await page.locator('[data-annotation-detail]').waitFor();
  await assertFitsViewport(page);
  assert.equal(await page.locator('[data-annotation-id]').count(), 1);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'night');
  await screenshot(page, 'narrow', 'annotation-reading');
  const detail = page.locator('[data-annotation-detail]');
  await button(detail, '编辑注释').tap();
  const draft = '想起我在雪里多走的那段路。';
  const field = page.getByLabel('说明', { exact: true });
  await field.fill(draft);
  const { items: [item] } = await invoke('diary.annotations.read', { noteId });
  const other = '另一台设备的笔记';
  await invoke('diary.annotations.change', {
    noteId, expectedRevision: 2,
    change: { action: 'edit', annotationId: item.annotationId, content: { ...item.original, note: other } },
  });
  await button(detail, '保存注释').tap();
  await button(page, '读取最新版本').tap();
  await detail.getByText(other, { exact: true }).waitFor();
  assert.equal(await field.inputValue(), draft);
  await screenshot(page, 'narrow', 'annotation-conflict');
  await button(detail, '用我的修改保存').tap();
  await detail.getByText(draft, { exact: true }).waitFor();
  assert.equal((await invoke('diary.annotations.read', { noteId, revision: 3 })).items[0].note, other);
  assert.equal((await invoke('diary.annotations.read', { noteId })).items[0].note, draft);
  assert.equal((await invoke('diary.read', { noteId })).body, body);
  assert.equal(models.length, 2);
});

test('混合换行选段边界精确，配对端写入在网页可见，长记读注后回到原位置', async t => {
  const { origin, models } = await providers(t);
  const client = await pairPersonalAgent(origin);
  const phrase = ideas[0].anchor;
  const text = '私密开头\r\n前一段\n' + phrase + '！结尾\n' + '一段远处的松声。\n'.repeat(60);
  const note = await client.invoke('diary.create', { title: '冬日随记', body: text });
  const { page } = await openContext(t, origin, { width: 1440, height: 900 });
  await page.goto(note.href);
  const editor = page.locator('#record-body');
  await editor.focus();
  await editor.evaluate((field, sample) => {
    const start = field.value.indexOf(sample);
    field.setSelectionRange(start, start + sample.length);
    field.dispatchEvent(new Event('select'));
  }, phrase);
  await button(page, '给选段找注释').click();
  await page.locator('[data-annotation-candidate]').first().waitFor();
  assert.deepEqual(models.map(m => m.input.text), [phrase, phrase]);
  await button(page, '关闭查询结果').click();
  const job = await client.invoke('diary.annotations.find', { noteId: note.noteId, expectedRevision: 1, count: 1 });
  const deadline = AbortSignal.timeout(10_000);
  let result = job;
  while (result.status === 'queued' || result.status === 'running') {
    await delay(100, undefined, { signal: deadline });
    result = await client.invoke('diary.annotations.get', { jobId: job.jobId });
  }
  assert.equal(result.status, 'succeeded');
  await client.invoke('diary.annotations.change', {
    noteId: note.noteId, expectedRevision: 1, change: { action: 'add', jobId: job.jobId, indexes: [0] },
  });
  const pin = editor.locator('button');
  await pin.waitFor();
  const preview = page.getByRole('complementary', { name: '记录列表' })
    .getByRole('link', { name: /冬日随记/ })
    .getByText('私密开头', { exact: true });
  assert.ok(await preview.evaluate(el => el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1));
  const offset = () => page.locator('main[aria-label="记录内容"]').evaluate(el => el.scrollTop);
  const before = await offset();
  await pin.press('Enter');
  await page.locator('[data-annotation-detail]').getByText(quote).waitFor();
  assert.ok(await offset() > before + 300);
  await screenshot(page, 'wide', 'annotation-long');
  await page.keyboard.press('Escape');
  await page.locator('[data-annotation-detail]').waitFor({ state: 'detached' });
  assert.ok(Math.abs((await offset()) - before) <= 1);
  assert.equal(await pin.evaluate(e => document.activeElement === e), true);
  const { page: phone } = await openContext(t, origin, mobile);
  await phone.goto(note.href);
  const phonePin = phone.locator('#record-body [data-annotation-id]').first();
  await phonePin.waitFor();
  const paper = phone.getByRole('main', { name: '记录内容' });
  const position = await paper.evaluate(el => el.scrollTop);
  await phonePin.tap();
  const detail = phone.locator('[data-annotation-detail]');
  await detail.getByText(quote).waitFor();
  const mark = await phonePin.boundingBox();
  const footnote = await detail.boundingBox();
  assert.ok(mark.y >= 50 && mark.y + mark.height < footnote.y);
  assert.equal(await phone.locator('[data-mobile-tabbar]').count(), 0);
  assert.ok(Math.abs(footnote.y + footnote.height - mobile.height) <= 2, JSON.stringify(footnote));
  assert.equal(await paper.evaluate(el => el.scrollTop), position);
  await screenshot(phone, 'mobile', 'long-reading');
  await button(phone, '收起注释').tap();
  assert.equal(await paper.evaluate(el => el.scrollTop), position);
  assert.equal((await client.invoke('diary.read', { noteId: note.noteId })).body, text);
});

test('AI 实验室仅在桌面网页设置显示，手机和 Android 直达回到设置', async t => {
  const { origin, invoke } = await providers(t);
  const { page } = await openContext(t, origin);
  await page.goto('/settings');
  const link = page.locator('a[href="/settings/lab"]');
  await link.press('Enter');
  await page.waitForURL('**/settings/lab');
  await page.locator('[data-lab-host]').waitFor();
  await page.getByRole('button', { name: /绘图 · 构思对话/ }).press('Enter');
  const system = page.getByLabel('系统指令', { exact: true });
  await page.locator('#prompt-heading').filter({ hasText: '绘图 · 构思对话' }).waitFor();
  await system.fill('保留作者已经选定的构图。');
  await button(page, '保存为新版本').press('Enter');
  const activate = button(page, '启用第 2 版');
  await activate.waitFor();
  const read = () => invoke('lab.prompts.get', { promptId: 'art_chat' });
  assert.equal((await read()).activeVersion, 1);
  await activate.press('Enter');
  await button(page, '回退').waitFor();
  assert.equal((await read()).activeVersion, 2);
  await button(page, '回退').press('Enter');
  await activate.waitFor();
  assert.equal((await read()).activeVersion, 1);
  await button(page, '返回设置').press('Enter');
  await link.press('Enter');
  await page.locator('[data-ai-lab]').waitFor();
  await page.setViewportSize(mobile);
  await page.waitForURL('**/settings');
  await page.locator('[data-text-models]').waitFor();
  assert.equal(await link.count(), 0);
  await page.goto('/settings/lab');
  await page.waitForURL('**/settings');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('simulateAndroidHost')) window.SthFiles = { postMessage() {} };
    else Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Mobile' });
  });
  await page.goto('/settings/lab');
  await page.waitForURL('**/settings');
  await page.locator('[data-text-models]').waitFor();
  assert.equal(await link.count(), 0);
  await page.evaluate(() => sessionStorage.setItem('simulateAndroidHost', '1'));
  await page.goto('/settings/lab');
  await page.waitForURL('**/settings');
  await page.locator('[data-text-models]').waitFor();
  assert.equal(await link.count(), 0);
  assert.equal(await page.locator('[data-lab-host]').count(), 0);
});

test('手机长记录切回后恢复位置，专注写作保留正在读的段落', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const body = Array.from({ length: 100 }, (_, index) => `第${index}段，远处一盏灯。`).join('\n\n');
  const note = await invoke('diary.create', { body });
  const { page } = await openContext(t, origin, mobile);
  const tabs = page.locator('[data-mobile-tabbar]');
  await page.goto(note.href);
  await page.locator('#record-body').waitFor();
  await page.locator('.mobile-record-detail').evaluate(el => { el.scrollTop = 1200; });
  await button(page, '返回').tap();
  await page.waitForURL('**/diaries');
  await button(tabs, '今天').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await button(page, '全站搜索').tap();
  await page.locator(`[data-global-search-embedded] [data-visit="diary:${note.noteId}"]`).tap();
  await page.waitForURL('**/diaries/' + note.noteId);
  await page.locator('#record-body').waitFor();
  await page.waitForFunction(() => Math.abs(document.querySelector('.mobile-record-detail').scrollTop - 1200) < 2);
  const project = await invoke('project.create', { title: '海边' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '归来' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '码头' });
  const draft = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, body, title: '船灯' });
  await page.goto('/drafts/' + draft.draftId);
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  await prose.waitFor();
  const paper = page.locator('[data-scene-paper]');
  await paper.evaluate(el => { el.scrollTop = 1730; });
  const paragraph = prose.getByText('第28段，远处一盏灯。', { exact: true });
  const before = await paragraph.boundingBox();
  assert.ok(before.y > 60 && before.y < 600);
  for (const label of ['专注写作', '退出专注']) {
    await button(page, label).press('Enter');
    const toggle = button(page, label === '专注写作' ? '退出专注' : '专注写作');
    await toggle.waitFor();
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    assert.ok(Math.abs((await paragraph.boundingBox()).y - before.y) < 2);
  }
  await screenshot(page, 'mobile', 'focus-return');
});

test('构思草稿发生冲突后切回再离开，另一端的版本仍然保留', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const { branch } = await invoke('art.branch.open', {});
  const branchId = branch.branchId;
  const { page } = await openContext(t, origin, mobile, { allow409: true });
  const tabs = page.locator('[data-mobile-tabbar]');
  await page.goto('/gallery?compose=&branch=' + branchId);
  const field = page.locator('#art-composer:enabled');
  await field.waitFor();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const remote = await invoke('art.draft.save', { branchId, expectedRevision: 0, text: '另一端新稿' });
  const conflict = page.waitForResponse(res => res.status() === 409 && res.url().endsWith('/api/web/invoke'));
  await field.fill('本机旧稿');
  await conflict;
  await button(page, '返回上一级').first().press('Enter');
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('compose'));
  await button(tabs, '今天').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await button(page, '全站搜索').tap();
  await page.locator('[data-global-search-embedded] [data-visit^="art:"]').first().tap();
  await field.waitFor();
  assert.equal(await field.inputValue(), '本机旧稿');
  await screenshot(page, 'mobile', 'draft-conflict');
  await button(page, '返回上一级').first().press('Enter');
  await page.locator('[data-today-composer-trigger]').waitFor();
  await page.locator('[data-art-page]').waitFor({ state: 'detached' });
  const { draft } = await invoke('art.branch.read', { branchId });
  assert.deepEqual(draft, remote);
  await button(page, '全站搜索').tap();
  await page.locator('[data-global-search-embedded] [data-visit^="art:"]').first().tap();
  await button(page, '改用服务器稿').press('Enter');
  await page.getByText('已改用最新草稿。').waitFor();
  assert.equal(await field.inputValue(), remote.text);
  await page.evaluate(id => localStorage.setItem('sth.art.draft.' + id, '旧版草稿'), branchId);
  await page.reload();
  await button(page, '用本机稿覆盖').waitFor();
  assert.equal(await field.inputValue(), '旧版草稿');
  assert.deepEqual((await invoke('art.branch.read', { branchId })).draft, remote);
  await button(page, '用本机稿覆盖').press('Enter');
  await page.getByText('已保存本机草稿。').waitFor();
  const resolved = await invoke('art.branch.read', { branchId });
  assert.equal(resolved.draft.text, '旧版草稿');
  assert.equal(resolved.draft.revision, remote.revision + 1);
});

test('手机构思按启用版本整理并出图，原图编辑保留同内容的两个版本，详情和对比逐级返回', async t => {
  const requests = [];
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = Buffer.concat(chunks);
    requests.push({ url: req.url, data });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url.endsWith('chat/completions')
      ? { choices: [{ message: { content: '空渡口，船篷上残留薄雪。' } }] }
      : { data: [{ b64_json: image }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  const origin = await startService(t, { STH_GPT_IMAGE_API_KEY: 'test', STH_GPT_IMAGE_BASE_URL: baseUrl });
  const invoke = webInvoke(origin);
  await invoke('generation.models.change', {
    expectedRevision: 0, change: { action: 'save', baseUrl, model: 'local', selfHosted: true },
  });
  const { page } = await openContext(t, origin, mobile, { timeoutMs: 15000, acceptDownloads: true });
  const promptId = 'art_prompt';
  const candidate = await invoke('lab.prompts.save', {
    promptId, expectedRevision: 1, title: '绘图 · 整理提示词', system: '保留天气', template: '画面 {{input}}', variables: ['input'],
  });
  assert.equal(candidate.activeVersion, 1);
  await invoke('lab.prompts.activate', { promptId, version: candidate.version, expectedRevision: candidate.revision });
  await page.goto('/gallery');
  await button(page, '新建构思').press('Enter');
  const field = page.locator('#art-composer');
  await field.fill('渡口薄雪');
  await setKeyboardHeight(page, 365);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const generate = await button(page, '生成').boundingBox();
  const messages = await page.locator('[data-art-page] [aria-live="polite"]').last().boundingBox();
  assert.ok(messages.height >= 50 && generate.y + generate.height <= 365 + 1);
  await screenshot(page, 'mobile', 'art-keyboard');
  await setKeyboardHeight(page);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  await button(page, /AI 整理 · 1 张/).press('Enter');
  const artOptions = page.getByRole('dialog', { name: '创作选项' });
  await artOptions.getByText('候选数量').waitFor();
  assert.equal(await artOptions.getByText('生图通道').count(), 0);
  await button(artOptions, '关闭创作选项').press('Enter');
  await artOptions.waitFor({ state: 'detached' });
  await button(page, '生成').press('Enter');
  const result = page.getByRole('button', { name: '查看生成图片 1' });
  await result.waitFor();
  const branch = page.url();
  assert.ok(new URL(branch).searchParams.get('branch'));
  assert.deepEqual(JSON.parse(requests[0].data).messages.map(item => item.content), ['保留天气', '画面 渡口薄雪']);
  assert.equal(JSON.parse(requests[1].data).prompt, '空渡口，船篷上残留薄雪。');
  await result.press('Enter');
  const create = button(page.locator('[data-gallery-detail]'), '继续创作');
  await create.waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-gallery-detail]');
    return el && el.closest('[style]')?.getAnimations().every(a => a.playState !== 'running') !== false
      && Math.abs(el.getBoundingClientRect().left) < 1;
  });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const createBox = await create.boundingBox();
  assert.ok(createBox && createBox.y > 700 && createBox.y + createBox.height <= 845, '继续创作位于底部单层操作栏，实际位置 ' + JSON.stringify(createBox));
  await screenshot(page, 'mobile', 'gallery-detail');
  await button(page, '详细信息').press('Enter');
  await button(page, '存入提示词库').press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('名称', { exact: true }).fill('雪夜画面');
  await dialog.locator('button[type=submit]').press('Enter');
  await dialog.getByText('已存入「雪夜画面」').waitFor();
  await button(dialog, '完成').press('Enter');
  const download = page.waitForEvent('download');
  await button(page, '下载原图').press('Enter');
  assert.ok((await download).suggestedFilename().endsWith('.png'));
  await button(page, '返回上一级').press('Enter');
  await page.waitForURL(branch);
  await button(page, '原图修改').waitFor();
  await invoke('art.settings.change', { expectedRevision: 0, promptPreview: true });
  await page.reload();
  await field.fill('把雪改成雨');
  await button(page, '查看提示词').press('Enter');
  const preview = page.locator('#art-preview-prompt');
  await preview.fill('渡口细雨');
  const editBranch = page.url();
  assert.notEqual(editBranch, branch);
  const tabs = page.locator('[data-mobile-tabbar]');
  await button(page, '返回上一级').first().press('Enter');
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('compose'));
  await button(tabs, '今天').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await button(page, '全站搜索').tap();
  const history = page.locator('[data-global-search-embedded] [data-visit^="art:"]');
  await history.first().waitFor();
  assert.equal(await history.count(), 1);
  await screenshot(page, 'mobile', 'art-history');
  await history.first().tap();
  await page.waitForURL(editBranch);
  await preview.waitFor();
  assert.equal(await preview.inputValue(), '渡口细雨');
  await page.goBack();
  await page.locator('[data-today-composer-trigger]').waitFor();
  await page.goForward();
  await page.waitForURL(editBranch);
  await preview.waitFor();
  assert.equal(await preview.inputValue(), '渡口细雨');
  await button(page, '查看参考图').press('Enter');
  await button(page, '详细信息').waitFor();
  await page.goBack();
  await page.waitForURL(editBranch);
  await preview.waitFor();
  assert.equal(await preview.inputValue(), '渡口细雨');
  assert.equal(requests.length, 3);
  await button(page, '生成').press('Enter');
  await result.waitFor();
  await result.press('Enter');
  await button(page, '对比').press('Enter');
  await button(page, '分割线').press('Enter');
  await page.getByLabel('分割线位置').press('ArrowRight');
  await button(page, '退出对比').press('Enter');
  await button(page, '详细信息').press('Enter');
  await page.locator('[data-gallery-detail]').getByText('渡口细雨', { exact: true }).last().waitFor();
  assert.deepEqual(requests.map(request => request.url), [
    '/v1/chat/completions', '/v1/images/generations', '/v1/chat/completions', '/v1/images/edits',
  ]);
  assert.ok(requests[3].data.includes(Buffer.from(image, 'base64')));
  assert.ok(requests[3].data.includes('渡口细雨'));
  const { items } = await invoke('gallery.list');
  assert.equal(items.length, 2);
  assert.equal(items[0].assetId, items[1].assetId);
  assert.notEqual(items[0].key, items[1].key);
  assert.equal(items[0].parentKey, items[1].key);
  const original = await invoke('gallery.read', { key: items[1].key });
  assert.equal(original.item.prompt, '空渡口，船篷上残留薄雪。');
  assert.equal(original.derived.length, 1);
  assert.equal(original.versions.length, 2);
  await page.goBack();
  await field.waitFor();
  await button(page, '返回上一级').first().press('Enter');
  await page.locator('[data-today-composer-trigger]').waitFor();
  await button(tabs, '图库').tap();
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('compose'));
  await page.locator('[data-gallery-card]').nth(1).waitFor();
  await checkTabs(page, '图库');
  await assertFitsViewport(page);
});

test('iOS PWA 禁缩放元信息、系统边缘手势不劫持及刷新后面板可正常关闭', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  await invoke('diary.create', { title: '手势验证', body: '确认不劫持单指边缘手势且刷新后收起面板。' });
  // Seed enough records to make the mobile records list scrollable for tap-active-tab scroll-to-top.
  for (let i = 1; i <= 14; i++) {
    await invoke('diary.create', { title: `滚动条目 ${i}`, body: `用于校验再点当前底栏返回顶部的测试记录 ${i}。` });
  }
  const { page, context } = await openContext(t, origin, mobile);
  const session = await context.newCDPSession(page);
  await page.goto('/');
  await page.locator('[data-today-composer-trigger]').waitFor();

  const bootCheck = await page.evaluate(async () => {
    const scriptRes = await fetch('/assets/boot-theme.js');
    const manifestLink = document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? '/manifest.webmanifest';
    const manifest = await (await fetch(manifestLink)).json();
    return { scriptStatus: scriptRes.status, bg: manifest.background_color, theme: manifest.theme_color };
  });
  assert.equal(bootCheck.scriptStatus, 200);
  assert.equal(bootCheck.bg, '#f5f4ee');
  assert.equal(bootCheck.theme, '#f5f4ee');

  // Verify pre-paint night theme boot on grouped mobile surface (/settings), then restore day theme.
  await page.evaluate(() => {
    localStorage.setItem('sth.reader.v1', JSON.stringify({ theme: 'night' }));
  });
  await page.goto('/settings');
  const bootNight = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    surface: document.documentElement.dataset.mobileSurface,
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
  }));
  assert.deepEqual(bootNight, { theme: 'night', surface: 'grouped', themeColor: '#1c1b18' });
  await page.evaluate(() => {
    localStorage.setItem('sth.reader.v1', JSON.stringify({ theme: 'day' }));
  });
  await page.goto('/');
  await page.locator('[data-today-composer-trigger]').waitFor();

  const meta = await page.evaluate(() => ({
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
    format: document.querySelector('meta[name="format-detection"]')?.getAttribute('content') ?? '',
  }));
  assert.match(meta.viewport, /maximum-scale=1/);
  assert.match(meta.viewport, /minimum-scale=1/);
  assert.match(meta.viewport, /user-scalable=no/);
  assert.match(meta.viewport, /viewport-fit=cover/);
  assert.match(meta.format, /telephone=no/);

  const prevented = await page.evaluate(() => {
    const gesture = new Event('gesturestart', { cancelable: true, bubbles: true });
    document.dispatchEvent(gesture);
    const makeTouch = (id, x = 50 + id * 40, target = document.body) => new Touch({ identifier: id, target, clientX: x, clientY: 200 });
    const twoFinger = new TouchEvent('touchstart', { cancelable: true, bubbles: true, touches: [makeTouch(1), makeTouch(2)] });
    document.dispatchEvent(twoFinger);
    const oneFinger = new TouchEvent('touchstart', { cancelable: true, bubbles: true, touches: [makeTouch(1, 90)] });
    document.dispatchEvent(oneFinger);
    const leftEdge = new TouchEvent('touchstart', { cancelable: true, bubbles: true, touches: [makeTouch(3, 10)] });
    document.body.dispatchEvent(leftEdge);
    const rightEdge = new TouchEvent('touchstart', { cancelable: true, bubbles: true, touches: [makeTouch(4, 380)] });
    document.body.dispatchEvent(rightEdge);
    const btn = document.querySelector('button');
    const edgeButton = new TouchEvent('touchstart', { cancelable: true, bubbles: true, touches: [makeTouch(5, 18, btn)] });
    btn.dispatchEvent(edgeButton);
    return {
      gesture: gesture.defaultPrevented,
      twoFinger: twoFinger.defaultPrevented,
      oneFinger: oneFinger.defaultPrevented,
      leftEdge: leftEdge.defaultPrevented,
      rightEdge: rightEdge.defaultPrevented,
      edgeButton: edgeButton.defaultPrevented,
    };
  });
  assert.deepEqual(prevented, {
    gesture: true,
    twoFinger: true,
    oneFinger: false,
    leftEdge: false,
    rightEdge: false,
    edgeButton: false,
  });

  // Switching between primary tabs uses replaceState so browser history does not grow unboundedly.
  const initialHistoryLen = await page.evaluate(() => history.length);
  const tabBar = page.locator('[data-mobile-tabbar]');
  await button(tabBar, '记录').tap();
  await page.locator('[data-records-page]').waitFor();
  await page.locator('[data-records-page]').getByText('滚动条目 14').waitFor();
  // Tapping the already-active root tab scrolls the records list back to top.
  const scrolledDown = await page.evaluate(() => {
    const scroller = Array.from(document.querySelectorAll('[data-records-page] .scroll-sth'))
      .find(el => el.scrollHeight > el.clientHeight + 20 && !el.closest('[inert], [data-stack-inactive="true"]'));
    if (!scroller) return -1;
    scroller.scrollTop = 260;
    return scroller.scrollTop;
  });
  assert.ok(scrolledDown > 0, `expected scrollable records list, got ${scrolledDown}`);
  await button(tabBar, '记录').tap();
  await page.waitForFunction(() => {
    const scroller = Array.from(document.querySelectorAll('[data-records-page] .scroll-sth'))
      .find(el => el.scrollHeight > el.clientHeight + 20 && !el.closest('[inert], [data-stack-inactive="true"]'));
    return scroller && scroller.scrollTop === 0;
  });
  await button(tabBar, '作品').tap();
  await page.locator('[data-books-page]').waitFor();
  await button(tabBar, '图库').tap();
  await page.waitForURL('**/gallery');
  await button(tabBar, '今天').tap();
  await page.locator('[data-today-composer-trigger]').waitFor();
  assert.equal(await page.evaluate(() => history.length), initialHistoryLen);

  // Refresh while a mobile panel is recorded in history.state; closing must still dismiss it cleanly.
  await page.locator('[data-today-composer-trigger]').tap();
  const composer = page.locator('[data-today-composer]');
  await composer.waitFor();
  await page.reload();
  await composer.waitFor();
  await button(composer, '取消').tap();
  await composer.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => history.state?.sthPanel ?? null), null);

  // Pull-down gesture on an Action Sheet handle: tiny drag stays open, long drag closes.
  await button(tabBar, '记录').tap();
  await button(page, '记录列表更多操作').tap();
  const options = page.locator('[data-action-sheet]');
  await options.waitFor();
  await page.waitForTimeout(360);
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-action-sheet]');
    return el && el.getAnimations().every(a => a.playState !== 'running');
  });
  const handleBox = await options.locator('[data-sheet-handle]').boundingBox();
  assert.ok(handleBox);
  const hx = handleBox.x + handleBox.width / 2;
  const hy = handleBox.y + 12;
  await swipeSteps(session, [hx, hy], [hx, hy + 28], 6, 40);
  await page.waitForTimeout(300);
  assert.equal(await options.isVisible(), true);
  await button(options, '取消').tap();
  await options.waitFor({ state: 'detached' });
  await button(page, '记录列表更多操作').tap();
  await options.waitFor();
  await page.waitForTimeout(360);
  const reopenedHandle = await options.locator('[data-sheet-handle]').boundingBox();
  assert.ok(reopenedHandle);
  const reopenedX = reopenedHandle.x + reopenedHandle.width / 2;
  const reopenedY = reopenedHandle.y + 12;
  await swipeSteps(session, [reopenedX, reopenedY], [reopenedX, reopenedY + 180], 6, 18);
  await options.waitFor({ state: 'detached' });
});
