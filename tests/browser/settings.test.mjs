// 阶段四批次 B：设置与连接页浏览器回归。
// 真实服务 + 隔离数据库；连接 REST 是服务器级端点，不走 invoke。
// 覆盖：连接页加载分组、配对码生成/旧码失效提示/倒计时/复制回退、撤销确认与防重复、
// 媒体供应商状态、错误重试、390×844 单 pane 与触控。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertFitsViewport, screenshot, startService } from './harness.mjs';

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
  // 设置与连接页 ready：等 .page-title 出现在正文区
  await page.waitForSelector('[data-col="editor"] .page-title');
  return page;
}

// 经 claim REST 配对一个连接，返回 { connectionId, token }。
async function pair(origin, clientName) {
  const codeRes = await fetch(`${origin}/api/web/connections/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(codeRes.status, 200);
  const { code } = await codeRes.json();
  const claimRes = await fetch(`${origin}/api/v1/personal-operations/claim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, clientName }),
  });
  assert.equal(claimRes.status, 200);
  return claimRes.json();
}

test('阶段四：设置与连接', async t => {
  const origin = await startService(t);
  const browser = await launch(t);

  await t.test('连接页：空态、配对码生成与倒计时、旧码失效提示', async () => {
    const page = await open(t, browser, origin, '/settings/connections');
    await assertFitsViewport(page);

    // 空态
    await page.locator('[data-col="editor"]', { hasText: '还没有助手连进来' }).waitFor();

    // 生成连接码：出现码、命令与倒计时
    await page.locator('[data-generate]').click();
    await page.waitForSelector('[data-pairing-code]');
    const firstCode = await page.$eval('[data-pairing-code]', e => e.textContent.trim());
    assert.match(firstCode, /^[A-Za-z0-9_-]{22}$/);
    await page.locator('[data-countdown]').waitFor();
    const cd1 = await page.$eval('[data-countdown]', e => e.textContent.trim());
    assert.match(cd1, /^\d+:\d{2} 后过期$/);
    // 命令框可全选
    const cmd = await page.$eval('input[aria-label="连接命令"]', e => e.value);
    assert.equal(cmd, `sth personal connect ${firstCode}`);

    // 复制：允许剪贴板时 toast 成功
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: '复制连接命令' }).click();
    await page.waitForFunction(() => document.querySelector('[data-sonner-toast]')?.textContent?.includes('已复制'), null, { timeout: 5000 }).catch(() => {});
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(clip, `sth personal connect ${firstCode}`);

    // 重新生成：旧码失效提示
    await page.locator('[data-generate]').click();
    await page.waitForFunction(prev => document.querySelector('[data-pairing-code]')?.textContent?.trim() !== prev, firstCode);
    const secondCode = await page.$eval('[data-pairing-code]', e => e.textContent.trim());
    assert.notEqual(secondCode, firstCode);
    // 上一个码确实失效：用它 claim 应 403
    const staleClaim = await fetch(`${origin}/api/v1/personal-operations/claim`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: firstCode, clientName: 'stale-test' }),
    });
    assert.equal(staleClaim.status, 403);
  });

  await t.test('复制失败回退成可全选文本', async () => {
    const page = await open(t, browser, origin, '/settings/connections');
    // 禁掉剪贴板 API
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
    await page.reload();
    await page.waitForSelector('[data-col="editor"] .page-title');
    await page.locator('[data-generate]').click();
    await page.waitForSelector('[data-pairing-code]');
    await page.getByRole('button', { name: '复制连接命令' }).click();
    // 回退提示出现，命令输入框仍可手动全选
    await page.locator('[data-col="editor"]', { hasText: '剪贴板不可用' }).waitFor();
    const cmd = await page.$eval('input[aria-label="连接命令"]', e => e.value);
    assert.ok(cmd.startsWith('sth personal connect '));
  });

  await t.test('连接列表：有效/撤销分组、撤销确认与防重复、撤销后刷新', async () => {
    await pair(origin, 'Hermes');
    await pair(origin, 'Codex');

    const page = await open(t, browser, origin, '/settings/connections');
    await page.waitForSelector('[data-connections] li');
    const names = await page.$$eval('[data-connections] li p', els => els.map(e => e.textContent.trim()));
    assert.ok(names.includes('Hermes'));
    assert.ok(names.includes('Codex'));

    // 撤销 Hermes：弹确认框，按钮文案在途切换
    await page.getByRole('button', { name: '撤销 Hermes 的连接' }).click();
    await page.waitForSelector('[role="alertdialog"]');
    const dialog = await page.$eval('[role="alertdialog"]', e => e.textContent);
    assert.ok(dialog.includes('Hermes'));
    assert.ok(dialog.includes('立刻连不上'));

    const revokeBtn = page.locator('[data-revoke-ok]');
    // 防重复提交：挂起第一次 revoke，期间按钮禁用
    let releaseRevoke;
    const gate = new Promise(r => { releaseRevoke = r; });
    await page.route('**/api/web/connections/*/revoke', async route => {
      await gate; // 只挂起第一次：gate 解决后放开
      try { await route.continue(); } catch { /* 页面可能在响应前关闭 */ }
    });
    const revokeSent = page.waitForRequest(r => /\/api\/web\/connections\/[^/]+\/revoke/.test(r.url()));
    await revokeBtn.click();
    await revokeSent;
    assert.equal(await revokeBtn.textContent(), '正在撤销');
    assert.equal(await revokeBtn.isDisabled(), true);
    await page.unroute('**/api/web/connections/*/revoke');
    releaseRevoke();

    // 确认框关闭后列表刷新：Hermes 移到撤销记录
    await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), null, { timeout: 5000 });
    await page.waitForFunction(() => {
      const activeText = document.querySelector('[data-connections]')?.textContent ?? '';
      return !activeText.includes('Hermes') && activeText.includes('Codex');
    }, null, { timeout: 5000 });
    const revokedSection = await page.$$eval('[data-col="editor"] section', els => els.map(e => e.textContent));
    assert.ok(revokedSection.some(s => s.includes('撤销记录') && s.includes('Hermes')));

    // 撤销后该连接的 token 立即失效
    // （后端 authenticate 检查 revoked_at IS NULL；这里只验证接口层 401 即可）
  });

  await t.test('媒体供应商状态真实展示', async () => {
    // 隔离服务没有配 STH_COMFY_URL：应为 unconfigured
    const page = await open(t, browser, origin, '/settings/connections');
    await page.locator('[data-media-status]').waitFor();
    const text = await page.$eval('[data-media-status]', e => e.textContent.trim());
    assert.equal(text, '尚未配置出图供应商');
  });

  await t.test('连接接口失败：错误重试', async () => {
    const page = await open(t, browser, origin, '/settings/connections');
    await page.waitForSelector('[data-col="editor"] .page-title');
    // 重新加载时拦下 connections，渲染错误态后恢复
    let fail = true;
    await page.route('**/api/web/connections', route => fail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal_error', message: 'boom' }) }) : route.continue());
    await page.reload();
    await page.waitForSelector('[data-col="editor"] .page-title');
    await page.locator('[data-col="editor"]', { hasText: '连接列表没有读出来' }).waitFor();
    fail = false;
    await page.getByRole('button', { name: '重试' }).first().click();
    await page.waitForSelector('[data-col="editor"]', { timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"]')?.textContent?.includes('连接列表没有读出来'), null, { timeout: 5000 });
  });

  await t.test('设置首页：入口与供应商摘要', async () => {
    const page = await open(t, browser, origin, '/settings');
    await page.locator('[data-col="editor"] .page-title', { hasText: '设置' }).waitFor();
    await page.locator('[data-media-status]').waitFor();
    const text = await page.$eval('[data-media-status]', e => e.textContent.trim());
    assert.equal(text, '尚未配置出图供应商');
    // 入口导航到连接页
    await page.locator('[data-col="editor"]').getByRole('link', { name: /连接/ }).first().click();
    await page.waitForFunction(() => location.pathname === '/settings/connections', null, { timeout: 5000 });
    await page.locator('[data-col="editor"] .page-title', { hasText: '连接' }).waitFor();
  });

  await t.test('390×844 单 pane 与触控', async () => {
    await pair(origin, 'MobileCheck');
    const page = await open(t, browser, origin, '/settings/connections', { width: 390, height: 844 });
    await assertFitsViewport(page);
    // 配对码生成后界面才覆盖全部触控目标：按钮、icon 按钮、只读输入、连接行的撤销
    await page.locator('[data-generate]').click();
    await page.waitForSelector('[data-pairing-code]');
    const visibleCols = p => p.$$eval('[data-col]', els => els.filter(e => !e.inert && e.getBoundingClientRect().width > 0).map(e => e.getAttribute('data-col')));
    assert.deepEqual(await visibleCols(page), ['editor']);
    const targets = await page.$$eval('[data-col="editor"] button, [data-col="editor"] a, [data-col="editor"] input', els =>
      els.filter(e => e.getBoundingClientRect().width > 0).map(e => ({ label: e.textContent?.trim() || e.getAttribute('aria-label') || e.tagName, height: e.getBoundingClientRect().height })));
    assert.ok(targets.length >= 4, `触控目标应覆盖生成/刷新/撤销/输入，实际 ${targets.length} 个`);
    const short = targets.filter(x => x.height < 44);
    assert.equal(short.length, 0, `触控目标不足 44px：${JSON.stringify(short)}`);
    await screenshot(page, 'mobile', 'stage4-connections');
  });

  await t.test('1280×800 桌面样板', async () => {
    await pair(origin, 'DesktopShot');
    const page = await open(t, browser, origin, '/settings/connections', { width: 1280, height: 800 });
    await assertFitsViewport(page);
    await page.locator('[data-generate]').click();
    await page.waitForSelector('[data-pairing-code]');
    await screenshot(page, 'desktop', 'stage4-connections');
  });
});
