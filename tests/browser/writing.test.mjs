import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { assertFitsViewport, openContext, screenshot, startService } from './harness.mjs';
import { pairPersonalAgent, webInvoke } from './writing-fixture.mjs';
import { body, ideas, poem, providers, quote, secret, url } from './annotation-fixture.mjs';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const mobile = { width: 390, height: 844 };
const appVersionLabel = 'v' + JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;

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
  const capsule = await bar.locator('.mobile-tabbar__capsule').boundingBox();
  assert.ok(capsule.x > rect.x && Math.abs((capsule.x - rect.x) - ((rect.x + rect.width) - (capsule.x + capsule.width))) < 1);
  const innerWidth = capsule.width - 10;
  const width = innerWidth / 4;
  for (let i = 0; i < 4; i++) {
    const box = await items.nth(i).boundingBox();
    assert.ok(box.height >= 44 && Math.abs(box.x + box.width / 2 - (capsule.x + 5 + width * (i + 0.5))) < 1.5);
    assert.ok(Math.abs(box.width - width) < 1.5);
  }
  assert.ok(Math.abs(rect.y + rect.height - height) <= 1);
  assert.equal((await bar.locator('[aria-current]').innerText()).trim(), active);
  const currentBox = await bar.locator('[aria-current]').boundingBox();
  const indicator = bar.locator('.mobile-tabbar__indicator');
  await indicator.waitFor();
  await page.waitForFunction(() => {
    const ind = document.querySelector('.mobile-tabbar__indicator')?.getBoundingClientRect();
    const cur = document.querySelector('[data-mobile-tabbar] [aria-current]')?.getBoundingClientRect();
    return ind && cur && Math.abs(ind.x - cur.x) <= 1.5 && Math.abs(ind.width - cur.width) <= 1.5;
  });
  const indBox = await indicator.boundingBox();
  assert.ok(Math.abs(indBox.x - currentBox.x) <= 1.5 && Math.abs(indBox.width - currentBox.width) <= 1.5);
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

test('手机边缘滑动开关侧栏，软键盘上方可以完成速记选项，返回只收起面板', async t => {
  const origin = await startService(t);
  const { page, context } = await openContext(t, origin, mobile);
  const session = await context.newCDPSession(page);
  await page.goto('/diaries');
  const tabs = page.locator('[data-mobile-tabbar]');
  await button(tabs, '今天').tap();
  await page.locator('#today-note-input').waitFor();
  await checkTabs(page, '今天');
  await swipe(session, 6, 268, 290);
  const drawer = page.getByRole('dialog', { name: 'Sth 最近访问' });
  await drawer.waitFor();
  await page.waitForFunction(() => Math.abs(document.querySelector('.mobile-library')?.getBoundingClientRect().left) < 1);
  const panelBox = await page.locator('.mobile-library').boundingBox();
  assert.ok(Math.abs(panelBox.width - 312) < 1, `drawer width ${panelBox.width}`);
  await drawer.locator('[data-app-version]').waitFor();
  assert.equal((await drawer.locator('[data-app-version]').innerText()).trim(), appVersionLabel);
  await screenshot(page, 'mobile', 'swipe-drawer');
  await swipeSteps(session, [240, 330], [110, 338]);
  await drawer.waitFor({ state: 'detached' });
  await checkTabs(page, '今天');
  await swipeSteps(session, [6, 290], [268, 292]);
  await drawer.waitFor();
  await page.waitForFunction(() => Math.abs(document.querySelector('.mobile-library')?.getBoundingClientRect().left) < 1);
  // Short fast left flick (< 22% of 312px) must close the drawer via velocity.
  // Use 2 steps with no delay so Windows timer granularity doesn't flatten dt to ~46ms (< 0.45 px/ms).
  await swipeSteps(session, [240, 330], [190, 332], 2, 0);
  await drawer.waitFor({ state: 'detached' });
  await swipeSteps(session, [6, 290], [56, 298], 6, 35);
  await page.waitForTimeout(350);
  await drawer.waitFor({ state: 'detached' });
  await button(page, '速记选项').press('Enter');
  const sheet = page.getByRole('dialog', { name: '速记选项' });
  await sheet.getByPlaceholder('可选', { exact: true }).focus();
  await setKeyboardHeight(page, 410);
  assert.equal(await tabs.count(), 0);
  const done = await button(sheet, '完成').boundingBox();
  assert.ok(done.y > 0 && done.y + done.height <= 410 + 1);
  const tags = sheet.getByPlaceholder('用逗号分隔，可选');
  await tags.scrollIntoViewIfNeeded();
  await tags.fill('雨夜');
  const tagBox = await tags.boundingBox();
  assert.ok(tagBox.y > 0 && tagBox.y + tagBox.height <= done.y);
  await screenshot(page, 'mobile', 'quick-options-keyboard');
  await setKeyboardHeight(page);
  await page.goBack();
  await sheet.waitFor({ state: 'detached' });
  await checkTabs(page, '今天');
  assert.equal(new URL(page.url()).pathname, '/');
});

test('手机速记随键盘上移，左侧导航可直接找回刚写的内容', async t => {
  const { origin, invoke } = await providers(t);
  const { page } = await openContext(t, origin, mobile);
  await page.goto('/');
  const input = page.getByLabel('随手记一笔');
  await button(page, '速记选项').press('Enter');
  const options = page.getByRole('dialog', { name: '速记选项' });
  await options.getByLabel('日期').fill('2026-12-20');
  await options.getByPlaceholder('用逗号分隔，可选').fill('渡口，雪，渡口');
  await button(options, '完成').press('Enter');
  await input.fill('如果\n你觉得好吗？\n我觉得还行吧\n换行\n雪停在渡口');
  await input.focus();
  await setKeyboardHeight(page, 410);
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  const headerBox = await page.locator('.workspace-sheet .mobile-header').boundingBox();
  assert.ok(headerBox.y >= 0 && headerBox.y < 20, `header shifted off top: ${JSON.stringify(headerBox)}`);
  const inputBox = await input.boundingBox();
  assert.ok(inputBox.width >= 300, `expected full-width composer textarea, got ${inputBox.width}`);
  const save = button(page, '记下');
  await page.waitForFunction(() => document.querySelector('#today-note-input').getBoundingClientRect().bottom <= 410);
  const box = await save.boundingBox();
  assert.ok(box.y + box.height <= 410 + 1 && 410 - (box.y + box.height) <= 30, `save not anchored above keyboard: ${JSON.stringify(box)}`);
  // Tap blank spacer to dismiss focus when keyboard is open.
  await page.locator('[data-today-page] .scroll-sth').click({ position: { x: 40, y: 12 } });
  assert.equal(await input.evaluate(el => el === document.activeElement), false);
  await input.fill('雪停在渡口');
  await save.tap();
  await page.getByText(/^已记下：/).waitFor();
  await setKeyboardHeight(page);
  await checkTabs(page, '今天');
  await button(page, '打开导航').press('Enter');
  const nav = page.getByRole('dialog', { name: 'Sth' });
  const recent = nav.locator('[data-visit]').filter({ hasText: '雪停在渡口' });
  await recent.waitFor();
  await page.waitForFunction(() => document.querySelector('.mobile-library')?.getBoundingClientRect().left === 0);
  const panel = await nav.boundingBox();
  await page.waitForFunction(() => {
    const tabs = document.querySelector('[data-mobile-tabbar]');
    const sidebar = document.querySelector('.mobile-library');
    return tabs && sidebar && Math.abs(tabs.getBoundingClientRect().left) < 1 && Math.abs(sidebar.getBoundingClientRect().left) < 1;
  });
  await page.waitForFunction(() => {
    const tabs = document.querySelector('[data-mobile-tabbar]');
    const footer = document.querySelector('.mobile-library-footer');
    return tabs && footer && Math.abs(footer.getBoundingClientRect().top - tabs.getBoundingClientRect().top) < 1;
  });
  assert.ok(Math.abs(panel.y + panel.height - mobile.height) <= 1);
  assert.equal(await page.locator('[data-mobile-tabbar]').evaluate(el => !!el.closest('[inert]')), true);
  assert.ok(panel.width < mobile.width);
  await recent.press('Enter');
  await page.waitForURL('**/diaries/*');
  assert.equal(await page.locator('#record-body').inputValue(), '雪停在渡口');
  const noteId = new URL(page.url()).pathname.split('/').at(-1);
  const saved = await invoke('diary.read', { noteId });
  assert.deepEqual(saved.tags, ['渡口', '雪']);
  assert.equal(saved.diaryDate, '2026-12-20');
  await checkTabs(page, '记录');
  await button(page, '返回').press('Enter');
  await input.waitFor();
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
  await search.press('Escape');
  await input.waitFor();
  await button(page.locator('[data-mobile-tabbar]'), '记录').tap();
  await button(page, '打开导航').tap();
  await button(nav, '管理 雪停在渡口').press('Enter');
  await page.getByRole('menuitem', { name: '置顶', exact: true }).press('Enter');
  await nav.getByRole('heading', { name: '置顶' }).waitFor();
  await button(nav, '管理 雪停在渡口').press('Enter');
  await page.getByRole('menuitem', { name: '修改侧栏名称' }).press('Enter');
  await nav.getByLabel('侧栏名称').fill('渡口手记');
  await nav.getByLabel('侧栏名称').press('Enter');
  await button(nav, '展开搜索').press('Enter');
  await nav.getByLabel('搜索最近访问').fill('渡口手记');
  await nav.locator('[data-visit]').filter({ hasText: '渡口手记' }).waitFor();
  const tabs = page.locator('[data-mobile-tabbar]');
  await button(nav, '关闭导航').press('Enter');
  await button(tabs, '作品').tap();
  await nav.waitFor({ state: 'detached' });
  await page.getByLabel('搜索作品').waitFor();
  await checkTabs(page, '作品');
  await screenshot(page, 'mobile', 'books');
  await button(tabs, '图库').press('Enter');
  await page.waitForURL('**/gallery');
  await checkTabs(page, '图库');
  await button(page, '打开导航').tap();
  await button(nav, '设置').press('Enter');
  await page.waitForURL('**/settings');
  await page.waitForFunction(() => document.querySelectorAll('[data-mobile-tabbar]').length === 0);
  await page.locator('[data-mobile-layer="standalone"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs), 'hidden');
  await button(page, '关闭设置').waitFor();
  const versionText = await page.locator('section [data-app-version]').innerText();
  assert.equal(versionText.trim(), appVersionLabel);
  const settingRows = [
    page.locator('a[href="/settings/connections"]'),
    page.locator('[data-ai-models]'),
    page.locator('[data-appearance-card]'),
  ];
  const rowBoxes = await Promise.all(settingRows.map(row => row.boundingBox()));
  for (const box of rowBoxes) {
    assert.ok(Math.abs(box.x - rowBoxes[0].x) < 2, `settings row left edge mismatch: ${box.x} vs ${rowBoxes[0].x}`);
  }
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
  await nav.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[data-mobile-tabbar]').length === 1);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mobileTabs ?? null), null);
  await button(nav, '关闭导航').tap();
  await nav.waitFor({ state: 'detached' });
  await page.waitForURL('**/gallery');
  await page.reload();
  await button(page, '打开导航').tap();
  await nav.getByRole('heading', { name: '置顶' }).waitFor();
  await button(nav, '展开搜索').press('Enter');
  await nav.getByLabel('搜索最近访问').fill('雪停');
  await button(nav, '管理 渡口手记').tap();
  await page.getByRole('menuitem', { name: '从最近访问移除' }).tap();
  await nav.getByText('没有匹配的内容').waitFor();
  assert.equal((await invoke('diary.read', { noteId })).body, '雪停在渡口');
  await button(nav, '关闭导航').tap();
  await button(tabs, '今天').tap();
  await input.waitFor();
  await assertFitsViewport(page);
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
  const bar = await checkTabs(page, '记录');
  const top = (await editor.boundingBox()).y;
  assert.ok(top < 120, '正文应紧跟单行顶栏');
  assert.equal(await page.locator('#record-title').count(), 0);
  assert.equal(await page.getByRole('banner', { name: '工作台顶栏' }).count(), 0);
  await screenshot(page, 'mobile', 'record-editor');
  const findButton = await button(page, '找注释').boundingBox();
  assert.ok(findButton.y > bar.y - 95 && findButton.y + findButton.height <= bar.y, JSON.stringify(findButton));
  await editor.tap();
  await setKeyboardHeight(page, 454);
  const toolbar = page.locator('[data-annotation-toolbar]');
  const bounds = await toolbar.boundingBox();
  assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
  assert.ok(bounds.y + bounds.height <= 454 + 1 && bounds.y > 454 - 95);
  await setKeyboardHeight(page);
  await checkTabs(page, '记录');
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
  await page.getByRole('menuitemradio', { name: '1 条', exact: true }).tap();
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
  await page.waitForFunction(() => document.querySelector('[data-mobile-toolbar]').getBoundingClientRect().bottom <= innerHeight + 1);
  await screenshot(page, 'mobile', 'record-list');
  await page.setViewportSize({ width: 320, height: 640 });
  await checkTabs(page, '记录');
  const filters = button(page, '筛选条件');
  // Compare layout coordinates independently of the returning list's slide animation.
  const filterPosition = await filters.evaluate(button => button.offsetLeft);
  await filters.press('Enter');
  await button(page, '按归属范围筛选').waitFor();
  assert.equal(await filters.evaluate(button => button.offsetLeft), filterPosition);
  await screenshot(page, 'narrow', 'record-filters');
  await filters.tap();
  await button(page, '记录列表更多操作').press('Enter');
  await page.getByRole('menuitem', { name: '多选' }).press('Enter');
  await button(page, '取消').tap();
  await assertFitsViewport(page);
  await button(page, '新建记录').tap();
  const draft = page.getByPlaceholder('写点什么…');
  await draft.waitFor();
  await page.waitForURL('**/diaries/new');
  await assertFitsViewport(page);
  await draft.fill('未保存的段落');
  await button(page, '返回').press('Enter');
  await button(page, '继续编辑').press('Enter');
  await page.waitForURL('**/diaries/new');
  assert.equal(await draft.inputValue(), '未保存的段落');
  await page.goBack();
  await button(page, '丢弃草稿').press('Enter');
  await page.waitForURL('**/diaries');
  await button(page, '新建记录').waitFor();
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
  await page.getByRole('menuitem', { name, exact: true }).click();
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
  await page.getByRole('menuitemradio', { name: '3 条', exact: true }).press('Enter');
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
  await page.getByRole('menuitemradio', { name: '1 条', exact: true }).click();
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
  const preview = page.locator('aside[aria-label="记录列表"] a').filter({ hasText: note.title }).locator('.line-clamp-2');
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
  assert.ok(Math.abs(footnote.y + footnote.height - (await checkTabs(phone, '记录')).y) <= 1);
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
  await button(tabs, '今天').tap();
  await page.locator('#today-note-input').waitFor();
  await button(tabs, '记录').tap();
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
  await page.locator('#today-note-input').waitFor();
  await button(page, '打开导航').tap();
  await page.locator('[data-visit^="art:"]').first().tap();
  await field.waitFor();
  assert.equal(await field.inputValue(), '本机旧稿');
  await screenshot(page, 'mobile', 'draft-conflict');
  await button(page, '返回上一级').first().press('Enter');
  await page.locator('#today-note-input').waitFor();
  await page.locator('[data-art-page]').waitFor({ state: 'detached' });
  const { draft } = await invoke('art.branch.read', { branchId });
  assert.deepEqual(draft, remote);
  await button(page, '打开导航').tap();
  await page.locator('[data-visit^="art:"]').first().tap();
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
  await page.locator('#today-note-input').waitFor();
  await button(page, '打开导航').tap();
  const history = page.locator('[data-visit^="art:"]');
  await history.first().waitFor();
  assert.equal(await history.count(), 1);
  await page.waitForFunction(() => document.querySelector('.mobile-library')?.getBoundingClientRect().left === 0);
  await screenshot(page, 'mobile', 'art-history');
  await history.first().tap();
  await page.waitForURL(editBranch);
  await preview.waitFor();
  assert.equal(await preview.inputValue(), '渡口细雨');
  await page.goBack();
  await page.locator('#today-note-input').waitFor();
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
  await page.locator('#today-note-input').waitFor();
  await button(tabs, '图库').tap();
  await page.waitForURL(url => url.pathname === '/gallery' && !url.searchParams.has('compose'));
  await page.locator('[data-gallery-card]').nth(1).waitFor();
  await checkTabs(page, '图库');
  await assertFitsViewport(page);
});

test('iOS PWA 禁缩放元信息与手势拦截、详情页左缘返回阈值及刷新后面板可正常关闭', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const note = await invoke('diary.create', { title: '手势验证', body: '确认边缘滑动与刷新后收起面板。' });
  // Seed enough records to make the mobile records list scrollable for tap-active-tab scroll-to-top.
  for (let i = 1; i <= 14; i++) {
    await invoke('diary.create', { title: `滚动条目 ${i}`, body: `用于校验再点当前底栏返回顶部的测试记录 ${i}。` });
  }
  const { page, context } = await openContext(t, origin, mobile);
  const session = await context.newCDPSession(page);
  await page.goto('/');
  await page.locator('#today-note-input').waitFor();

  const bootCheck = await page.evaluate(async () => {
    const scriptRes = await fetch('/assets/boot-theme.js');
    const manifestLink = document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? '/manifest.webmanifest';
    const manifest = await (await fetch(manifestLink)).json();
    return { scriptStatus: scriptRes.status, bg: manifest.background_color, theme: manifest.theme_color };
  });
  assert.equal(bootCheck.scriptStatus, 200);
  assert.equal(bootCheck.bg, '#f5f3ec');
  assert.equal(bootCheck.theme, '#ffffff');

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
  await page.locator('#today-note-input').waitFor();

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
    const btn = document.querySelector('[aria-label="打开导航"]') ?? document.querySelector('button');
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
    leftEdge: true,
    rightEdge: true,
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
  await page.locator('#today-note-input').waitFor();
  assert.equal(await page.evaluate(() => history.length), initialHistoryLen);

  // Refresh while a mobile panel is recorded in history.state; closing must still dismiss it cleanly.
  await button(page, '速记选项').press('Enter');
  const options = page.getByRole('dialog', { name: '速记选项' });
  await options.waitFor();
  await page.reload();
  await options.waitFor();
  // Pull-down gesture on the sheet handle: tiny drag stays open, long drag closes.
  const handleBox = await options.locator('[data-sheet-handle]').boundingBox();
  assert.ok(handleBox);
  const hx = handleBox.x + handleBox.width / 2;
  const hy = handleBox.y + 12;
  await swipeSteps(session, [hx, hy], [hx, hy + 28], 6, 40);
  await page.waitForTimeout(300);
  assert.equal(await options.isVisible(), true);
  await swipeSteps(session, [hx, hy], [hx, hy + 180], 6, 18);
  await options.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => history.state?.sthPanel ?? null), null);

  // Left-edge back gesture requires drag distance > 30% or fast right flick.
  await button(page.locator('[data-mobile-tabbar]'), '记录').tap();
  await page.locator('[data-records-page]').waitFor();
  await page.getByRole('link', { name: /手势验证/ }).tap();
  await page.waitForURL('**/diaries/' + note.noteId);
  await page.locator('#record-body').waitFor();
  await swipeSteps(session, [6, 300], [32, 302], 8, 35);
  await page.waitForTimeout(260);
  assert.equal(new URL(page.url()).pathname, '/diaries/' + note.noteId);
  await swipeSteps(session, [6, 300], [220, 304], 6, 12);
  await page.waitForURL('**/diaries');
});
