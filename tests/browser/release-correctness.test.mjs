import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function projectScene(invoke) {
  const { projectId } = await invoke('project.create', { title: '回归作品' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId, title: '渡口' });
  const first = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: 'A', body: 'A 原文' });
  const second = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: 'B', body: 'B 原文' });
  await invoke('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: first.draftId, draftRevision: 1 });
  return { projectId, scene, first, second };
}

test('scene candidate drafts stay isolated and flush on immediate refresh', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId, scene, second } = await projectScene(invoke);
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto(`/projects/${encodeURIComponent(projectId)}?step=story&focusKind=scene&focusId=${encodeURIComponent(scene.sceneId)}`);
  await page.getByRole('group', { name: '正文版本' }).getByRole('button', { name: '版本 2', exact: true }).click();
  const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
  await page.waitForFunction(() => document.querySelector('[role="textbox"]')?.textContent?.includes('B 原文'));
  const saved = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'draft.revise');
  await prose.press('ControlOrMeta+a');
  await page.keyboard.insertText('B 的最后一笔');
  await prose.press('Tab');
  await saved;
  await page.reload();
  assert.equal((await invoke('draft.read', { draftId: second.draftId })).body, 'B 的最后一笔');
  assert.equal((await invoke('scene.read', { sceneId: scene.sceneId })).adopted.body, 'A 原文');
});

test('inherited and referenced inventory cards load their actual detail', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const parent = await invoke('project.create', { title: '父作品' });
  const child = await invoke('project.create', { title: '子作品' });
  await invoke('project.profile.revise', { projectId: child.projectId, expectedRevision: 0, parentProjectId: parent.projectId });
  await invoke('character.create', { projectId: parent.projectId, name: '继承角色', persona: '继承人物正文' });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto(`/projects/${encodeURIComponent(child.projectId)}?step=export`);
  const inventory = page.locator('[data-inventory-view]');
  await inventory.waitFor();
  await inventory.getByRole('button', { name: /人物与设定/ }).waitFor();
  await inventory.getByRole('button', { name: '继承角色', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('step') === 'cast');
  await page.getByLabel('人物简介', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('人物简介', { exact: true }).inputValue(), '继承人物正文');
});

test('401 unmounts portal overlays and focuses the working login form', async t => {
  const password = 'browser-password';
  const origin = await startService(t, { STH_PUBLIC_ORIGIN: 'https://sth.example.test', STH_WEB_PASSWORD: password });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto('/');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('[data-today-page]').waitFor();
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/web/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sth-Web-Client': 'browser' },
      body: JSON.stringify({ operationId: 'project.create', stepId: crypto.randomUUID(), input: { title: '导出作品' } }),
    });
    return (await response.json()).result;
  });
  await page.goto(`/projects/${created.projectId}?step=world`);
  await page.locator('[data-workbench]').waitFor();
  await page.getByRole('button', { name: '更换封面', exact: true }).click();
  await page.getByRole('dialog', { name: '作品封面' }).waitFor();
  await page.evaluate(() => fetch('/api/web/session/logout', { method: 'POST' }));
  await page.route('**/api/web/invoke', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'owner_required' }) }));
  await page.keyboard.press('Escape');
  await page.getByLabel('作品简介', { exact: true }).fill('触发 401');
  await page.getByRole('button', { name: '保存修改', exact: true }).click();
  await page.locator('#workspace-password').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-password');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).pointerEvents), 'auto');
  await page.unroute('**/api/web/invoke');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('[data-workbench]').waitFor();
});

test('mobile forms stay zoom-safe and task filters open from an unfiltered list', async t => {
  const origin = await startService(t);
  const page = await openBrowser(t, origin, { width: 390, height: 844 });
  await page.goto('/tasks');
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  const select = page.getByLabel('类型', { exact: true });
  await select.waitFor();
  assert.ok(await select.evaluate(element => parseFloat(getComputedStyle(element).fontSize) >= 16));
});

test('cached Canon deep links reveal and focus each requested inventory row', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: 'Canon 深链作品' });
  const proposal = await invoke('decision.propose', { projectId, title: '待确认提案目标', body: '先读取 Canon，再从清单打开。' });
  const question = await invoke('question.save', { projectId, title: '开放问题目标', body: '问题目标也要精确聚焦。' });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  const cspViolations = [];
  await page.exposeFunction('__releaseCspViolation', value => cspViolations.push(value));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
    void window.__releaseCspViolation({ directive: event.violatedDirective, blocked: event.blockedURI });
  }));

  // Warm Canon cache first, then visit Export inventory panel
  await page.goto(`/projects/${encodeURIComponent(projectId)}?step=canon`);
  const proposalTarget = page.locator(`[data-canon-target="${proposal.decisionId}"]`);
  const questionTarget = page.locator(`[data-canon-target="${question.questionId}"]`);
  await proposalTarget.waitFor();
  await questionTarget.waitFor();

  await page.getByRole('navigation', { name: '作品审阅流程' }).getByRole('button', { name: /导出/ }).click();
  const inventory = page.locator('[data-inventory-view]');
  await inventory.waitFor();
  await inventory.getByText('待确认提案目标').waitFor();

  async function assertFocusedAndVisible(target) {
    const result = await target.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return {
        focused: document.activeElement === element,
        visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth,
      };
    });
    assert.deepEqual(result, { focused: true, visible: true });
  }

  await inventory.locator('li', { hasText: '待确认提案目标' }).getByRole('button', { name: '去处理', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('step') === 'canon' && url.searchParams.get('focusId') === proposal.decisionId);
  await proposalTarget.waitFor();
  await assertFocusedAndVisible(proposalTarget);

  await proposalTarget.evaluate(element => {
    window.__proposalFocusEvents = 0;
    element.addEventListener('focus', () => window.__proposalFocusEvents++);
  });
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set('keepFocus', '1');
    history.replaceState(null, '', url);
    window.dispatchEvent(new CustomEvent('sth:navigate', { detail: { identified: true } }));
  });
  await page.waitForURL(/keepFocus=1/);
  assert.equal(await page.evaluate(() => window.__proposalFocusEvents), 0, 'same-target route updates must not focus the row again');

  await page.goBack();
  await inventory.waitFor();
  await inventory.locator('li', { hasText: '开放问题目标' }).getByRole('button', { name: '去处理', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('step') === 'canon' && url.searchParams.get('focusId') === question.questionId);
  await questionTarget.waitFor();
  await assertFocusedAndVisible(questionTarget);
  assert.deepEqual(cspViolations, []);
});

test('mobile safe-area headers retain base spacing and reachable touch targets', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '安全区作品' });
  const page = await openBrowser(t, origin, { width: 390, height: 844 });
  const cspViolations = [];
  await page.exposeFunction('__releaseCspViolation', value => cspViolations.push(value));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
    void window.__releaseCspViolation({ directive: event.violatedDirective, blocked: event.blockedURI });
  }));

  async function assertSafeAreaRule(element, basePixels) {
    const details = await element.evaluate(node => {
      const rules = [];
      const visit = list => {
        for (const rule of list) {
          if (rule.selectorText === '.pt-safe') rules.push(rule.style.paddingTop);
          if (rule.cssRules) visit(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) {
        try { visit(sheet.cssRules); } catch { /* Ignore cross-origin browser styles. */ }
      }
      return { classes: node.className, paddingTop: getComputedStyle(node).paddingTop, rules };
    });
    assert.match(details.classes, /\bpt-safe\b/);
    assert.equal(details.paddingTop, `${basePixels}px`, 'zero safe inset preserves the existing top spacing');
    assert.ok(details.rules.some(rule => rule.includes('safe-area-inset-top')), 'the compiled pt-safe utility adds the platform safe-area inset');
  }

  async function assertMobileTargets(locator) {
    for (const button of await locator.locator('button:visible').all()) {
      const box = await button.boundingBox();
      const details = await button.evaluate(element => ({ label: element.innerText, classes: element.className }));
      assert.ok(box && box.height >= 44 && box.width >= 44, `mobile touch target ${JSON.stringify(details)} ${box?.width}x${box?.height} >= 44`);
    }
  }

  for (const [width, height] of [[390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const todayHeader = page.locator('header[aria-label="工作台顶栏"]');
    await todayHeader.waitFor();
    await assertSafeAreaRule(todayHeader, 12);
    await assertMobileTargets(todayHeader);
    await assertFitsViewport(page);

    await page.goto(`/projects/${encodeURIComponent(projectId)}?step=world`);
    const workbenchHeader = page.locator('header[aria-label="工作台顶栏"]');
    await workbenchHeader.waitFor();
    await assertSafeAreaRule(workbenchHeader, 12);
    await assertMobileTargets(workbenchHeader);
    await assertFitsViewport(page);
  }
  assert.deepEqual(cspViolations, []);
});

test('login screen applies its safe-area inset without changing mobile width or controls', async t => {
  const origin = await startService(t, { STH_PUBLIC_ORIGIN: 'https://sth.example.test', STH_WEB_PASSWORD: 'safe-area-password' });
  const page = await openBrowser(t, origin, { width: 390, height: 844 });
  for (const [width, height] of [[390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const login = page.locator('main');
    const result = await login.evaluate(node => ({
      classes: node.className,
      paddingTop: getComputedStyle(node).paddingTop,
      inputSize: parseFloat(getComputedStyle(node.querySelector('input')).fontSize),
      submitHeight: node.querySelector('button').getBoundingClientRect().height,
    }));
    assert.match(result.classes, /\bpt-safe\b/);
    assert.equal(result.paddingTop, '32px');
    assert.ok(result.inputSize >= 16);
    assert.ok(result.submitHeight >= 44);
    await assertFitsViewport(page);
  }
});
