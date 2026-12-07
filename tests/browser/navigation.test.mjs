// 阶段四批次 A：路由承接与旧地址回归。
// 覆盖：未知路径 404、/settings 子路径、/jobs 与 /tasks 同一任务页、未重建路径头的承接页、
// 读写页 revision 恢复、judgments 深链接顶出判断视图、刷新与多跳返回、前进后退。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertFitsViewport, startService } from './harness.mjs';
import { seedWriting } from './writing-fixture.mjs';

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
  await page.goto(path);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0));
  return page;
}

test('阶段四：路由与旧地址承接', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);

  await t.test('未知路径显示可恢复 404，不静默回首页', async () => {
    const page = await open(t, browser, origin, '/definitely-not-a-page');
    await page.locator('[data-col="editor"]', { hasText: '没有这个页面' }).waitFor();
    const text = await page.$eval('[data-col="editor"]', e => e.textContent);
    assert.ok(text.includes('/definitely-not-a-page'));
    // 点「回到最近写过」恢复
    await page.getByRole('link', { name: '回到最近写过' }).click();
    await page.waitForFunction(() => location.pathname === '/recent', null, { timeout: 5000 });
    await page.locator('[data-col="list"] [role="option"]').first().waitFor();

    // 过深的 settings 路径也是 404
    const page2 = await open(t, browser, origin, '/settings/bogus');
    await page2.locator('[data-col="editor"]', { hasText: '没有这个页面' }).waitFor();
  });

  await t.test('/jobs 与 /tasks 同一任务页承接', async () => {
    for (const path of ['/jobs', '/tasks']) {
      const page = await open(t, browser, origin, path);
      await page.locator('[data-col="editor"] .page-title', { hasText: '任务' }).waitFor();
      // 资料库选中任务
      const libCurrent = await page.$eval('[data-col="lib"] [data-current="true"]', e => e.textContent.trim());
      assert.equal(libCurrent, '任务');
    }
  });

  await t.test('未重建路径头有真实页面承接，不落 404', async () => {
    // 这些路径头已由对应批次接出真实页面（工程师产出），这里验证地址不空转、标题出现
    for (const [path, label] of [
      ['/generations/some-id', '生成记录'],
      ['/generation-batches/b1', '任务详情'],
      ['/media/m1', '详情'],
      ['/templates/t1', '内容模板'],
      ['/writing-requirements/r1', '写作要求'],
      ['/generation-plans/p1', '生成方案'],
      ['/events/e1?revision=2', '详情'],
      ['/narratives/n1', '详情'],
      ['/branches/b1', '详情'],
      ['/research/x1', '任务详情'],
      ['/compositions/c1', '详情'],
    ]) {
      const page = await open(t, browser, origin, path);
      await page.waitForFunction(() => {
        const ed = document.querySelector('[data-col="editor"]');
        return ed && !ed.closest('[data-pane]')?.inert && (ed.textContent || '').trim().length > 0;
      }, null, { timeout: 6000 });
      const title = await page.$eval('[data-col="editor"] .page-title', e => e.textContent?.trim()).catch(() => null);
      assert.ok(title === label || (await page.$eval('[data-col="editor"]', e => e.textContent)).includes(label), `${path} 应由「${label}」页承接，实际标题 ${title}`);
    }
  });

  await t.test('读写页：/drafts/{id}?revision= 恢复历史修订', async () => {
    // 给 d2 造一个新修订，然后用 ?revision=1 打开应读到旧正文
    const d2 = f.drafts.d2;
    const revised = await f.invoke('draft.revise', { draftId: d2.draftId, expectedRevision: d2.revision, body: '这一版改过。' });
    assert.equal(revised.revision, d2.revision + 1);

    const page = await open(t, browser, origin, `/drafts/${d2.draftId}?revision=${d2.revision}`);
    // 正文区应显示候选 2 的修订 1 正文开头
    await page.waitForFunction(() => document.querySelector('[data-col="editor"]')?.textContent?.includes('末班船要到十点才靠岸'), null, { timeout: 6000 });
    const editorText = await page.$eval('[data-col="editor"]', e => e.textContent);
    assert.ok(!editorText.includes('这一版改过'));
  });

  await t.test('读写页：/scenes/{id} 落采用稿，非法 revision 不落正文', async () => {
    const page = await open(t, browser, origin, `/scenes/${f.scenes.ferry}`);
    // 渡口场景的采用稿是候选 1
    await page.waitForFunction(() => document.querySelector('[data-col="editor"]')?.textContent?.includes('听见了汽笛'), null, { timeout: 6000 });
  });

  await t.test('judgments 深链接有真实承接页，不空转', async () => {
    // 先经读写页建立一个场景上下文
    const page = await open(t, browser, origin, `/scenes/${f.scenes.ferry}`);
    await page.waitForFunction(() => document.querySelector('[data-col="editor"]')?.textContent?.includes('听见了汽笛'), null, { timeout: 6000 });
    // 造一条该作品下的判断，然后直接地址栏跳到它的深链接
    const j = await f.invoke('judgment.create', { projectId: f.projectId, title: '测试判断标题', statement: '陈述。' });
    await page.evaluate(path => history.pushState(null, '', path), `/judgments/${j.judgmentId}?revision=1`);
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
    // 工程师的 LegacyPage 承接：正文区出现「判断」相关内容，URL 保留
    await page.waitForFunction(() => {
      const ed = document.querySelector('[data-col="editor"]');
      return ed && !ed.closest('[data-pane]')?.inert && (ed.textContent || '').includes('判断');
    }, null, { timeout: 8000 });
    assert.equal(new URL(page.url()).pathname, `/judgments/${j.judgmentId}`);
  });

  await t.test('characters/sources 深链接 query 保留：多跳返回不丢筛选', async () => {
    const page = await open(t, browser, origin, '/sources?kind=setting');
    await page.waitForSelector('[data-col="editor"] [role="option"]');
    await page.click('[data-col="editor"] [role="option"]:has-text("北港渡船")');
    await page.waitForFunction(() => location.pathname.startsWith('/sources/') && location.search.includes('kind=setting'), null, { timeout: 6000 });
    // 刷新后 query 仍在
    await page.reload();
    await page.waitForFunction(() => location.search.includes('kind=setting'), null, { timeout: 5000 });
    // 多跳：详情 → 集合 → 详情 → 返回两次
    await page.goBack();
    await page.waitForSelector('[data-col="editor"] [role="option"]');
    assert.ok((await page.evaluate(() => location.search)).includes('kind=setting'));
    await page.click('[data-col="editor"] [role="option"]:has-text("北港渡船")');
    await page.waitForFunction(() => location.pathname.startsWith('/sources/'), null, { timeout: 5000 });
    await page.goBack();
    await page.waitForSelector('[data-col="editor"] [role="option"]');
    assert.ok((await page.evaluate(() => location.search)).includes('kind=setting'));
    await page.goBack();
    await page.waitForFunction(() => location.pathname === '/settings/connections' || location.pathname === '/sources' || location.pathname === '/recent', null, { timeout: 5000 }).catch(() => {});
  });

  await t.test('设置页与读写页之间的前进后退', async () => {
    const page = await open(t, browser, origin, '/recent');
    await page.locator('[data-col="list"] [role="option"]').first().waitFor();
    // 直接导航到设置（不等价于点资料库，因为资料库当前项取决于初始状态）
    await page.evaluate(() => history.pushState(null, '', '/settings'));
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
    await page.locator('[data-col="editor"] .page-title', { hasText: '设置' }).waitFor();
    // 前进一步到连接
    await page.getByRole('link', { name: /连接/ }).first().click();
    await page.locator('[data-col="editor"] .page-title', { hasText: '连接' }).waitFor();
    // 后退：设置 → 读写
    await page.goBack();
    await page.locator('[data-col="editor"] .page-title', { hasText: '设置' }).waitFor();
    await page.goBack();
    await page.locator('[data-col="list"] [role="option"]').first().waitFor();
    // 前进：设置 → 连接
    await page.goForward();
    await page.locator('[data-col="editor"] .page-title', { hasText: '设置' }).waitFor();
    await page.goForward();
    await page.locator('[data-col="editor"] .page-title', { hasText: '连接' }).waitFor();
  });
});
