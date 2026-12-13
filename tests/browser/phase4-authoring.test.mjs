// Phase 4 E2E regression: ProseMirror kernel (paragraphs/undo/redo/paste + zero CSP violations),
// word-level diff in StoryStep & ActivityDialog, direct web record pinning, SSE live invalidation,
// and cross-device reading preferences + resume-scene sync.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, launchChromium, screenshot, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function attachCspSpy(page) {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    window.addEventListener('securitypolicyviolation', event => {
      window.__cspViolations.push({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
      });
    });
  });
}

async function assertNoCspViolations(page) {
  const violations = await page.evaluate(() => window.__cspViolations ?? []);
  assert.deepEqual(violations, [], 'expected zero CSP violations');
}

for (const width of [1280, 390]) {
  test(`ProseMirror kernel: multiline paragraphs, undo/redo, plain paste & zero CSP (${width}px)`, async t => {
    const origin = await startService(t);
    const invoke = webInvoke(origin);
    const { projectId } = await invoke('project.create', { title: '汐声港' });
    const { chapterId } = await invoke('chapter.create', { projectId, title: '第一章' });
    const scene = await invoke('chapter.scene.create', { chapterId, title: '夜潮' });
    const draft = await invoke('draft.create', {
      sceneId: scene.sceneId,
      sceneRevision: scene.revision,
      title: '夜潮',
      body: '第一段初始内容。',
    });

    const browser = await launchChromium(t);
    const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 844 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await attachCspSpy(page);

    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(`/projects/${projectId}?step=story&focusKind=scene&focusId=${scene.sceneId}`);
    const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
    await prose.waitFor();

    // Verify paragraph editing, empty paragraph creation, and reload persistence.
    await prose.click();
    await prose.press('ControlOrMeta+a');
    await page.keyboard.insertText('第一段');
    await prose.press('Enter');
    await prose.press('Enter');
    await page.keyboard.insertText('第三段');

    // Wait >500ms so ProseMirror opens a distinct history group, then type more and test Undo/Redo.
    await page.waitForTimeout(600);
    await page.keyboard.insertText('追加词');
    assert.equal(await prose.locator('p').count(), 3);
    assert.match(await prose.innerText(), /第三段追加词/);

    await prose.press('ControlOrMeta+z');
    assert.doesNotMatch(await prose.innerText(), /追加词/);
    assert.match(await prose.innerText(), /第三段/);

    await prose.press('ControlOrMeta+Shift+z');
    assert.match(await prose.innerText(), /第三段追加词/);

    // Simulate rich HTML + text/plain paste and verify plain-text stripping without markup tags.
    await prose.press('ControlOrMeta+a');
    await prose.evaluate(el => {
      const dt = new DataTransfer();
      dt.setData('text/html', '<p><b>加粗粘贴</b></p><p><i>第二行</i></p>');
      dt.setData('text/plain', '加粗粘贴\n第二行');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    assert.equal(await prose.locator('b, i, span').count(), 0);
    assert.equal(await prose.locator('p').count(), 2);

    if (width < 1024) await page.getByRole('button', { name: '版本与操作', exact: true }).click();
    const saveResp = page.waitForResponse(
      r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'draft.revise',
    );
    await page.getByRole('button', { name: '保存', exact: true }).click();
    assert.equal((await saveResp).status(), 200);

    await page.reload();
    await prose.waitFor();
    assert.equal(await prose.locator('p').count(), 2);
    assert.equal((await invoke('draft.read', { draftId: draft.draftId })).body, '加粗粘贴\n第二行');

    await assertFitsViewport(page);
    await assertNoCspViolations(page);
    assert.deepEqual(errors, []);
  });
}

test('Phase 4 UI: revision diff, direct web record pinning, SSE live update, and cross-device preference sync', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  const { projectId } = await invoke('project.create', { title: '雾港灯塔' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId, title: '旧渡口' });
  const d1 = await invoke('draft.create', {
    sceneId: scene.sceneId,
    sceneRevision: scene.revision,
    title: '旧渡口',
    body: '风穿过雾港老街，远处的航灯慢慢亮了。',
  });
  await invoke('draft.revise', {
    draftId: d1.draftId,
    expectedRevision: d1.revision,
    body: '风穿过雾港码头，远处的渔火微微亮了。',
  });
  await invoke('draft.create', {
    sceneId: scene.sceneId,
    sceneRevision: scene.revision,
    title: '旧渡口备选',
    body: '风穿过雾港长堤，远处的汽笛响了两声。',
  });
  const diary = await invoke('diary.create', {
    title: '港湾手记',
    diaryDate: '2026-12-12',
    body: '夜潮退去时石阶上留着贝壳。',
  });

  const browser = await launchChromium(t);

  // Device A context
  const contextA = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  t.after(() => contextA.close());
  const pageA = await contextA.newPage();
  pageA.setDefaultTimeout(8000);
  await attachCspSpy(pageA);
  const errors = [];
  pageA.on('pageerror', error => errors.push(error.message));

  // Verify Today shows the unused diary initially & verify SSE live update when paired harness writes.
  await pageA.goto('/');
  await pageA.locator('[data-today-section="records"]').getByText('港湾手记').waitFor();

  const codeRes = await fetch(`${origin}/api/web/connections/code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).then(r => r.json());
  const claimRes = await fetch(`${origin}/api/v1/personal-operations/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: codeRes.code, clientName: 'Phase 4 SSE Harness' }),
  }).then(r => r.json());

  const harnessWrite = await fetch(`${origin}/api/v1/personal-operations/invoke`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${claimRes.token}`,
    },
    body: JSON.stringify({
      operationId: 'diary.create',
      stepId: crypto.randomUUID(),
      input: { title: 'SSE 实时记事', body: '刚从外部传来的速记。' },
    }),
  });
  assert.equal(harnessWrite.status, 200);

  // TodayPage should refresh automatically via SSE without reload.
  await pageA.locator('[data-today-section="records"]').getByText('SSE 实时记事').waitFor();

  // Open StoryStep and verify side-by-side word diff & clean compare toggle.
  const prefSave = pageA.waitForResponse(
    r => r.url().endsWith('/api/web/preferences') && r.request().method() === 'PUT' && r.status() === 200,
  );
  await pageA.goto(`/projects/${projectId}?step=story&focusKind=scene&focusId=${scene.sceneId}`);
  await pageA.locator('[data-story-revision]').getByText('修订 2').waitFor();
  await prefSave;

  await pageA.getByRole('button', { name: '并排对比', exact: true }).click();
  await pageA.locator('[data-diff-summary]').waitFor();
  assert.ok((await pageA.locator('[data-diff-view] ins').count()) > 0);
  assert.ok((await pageA.locator('[data-diff-view] del').count()) > 0);
  await assertFitsViewport(pageA);
  await screenshot(pageA, '1280', 'phase4-story-diff');

  await pageA.getByRole('button', { name: '高亮差异', exact: true }).click();
  assert.equal(await pageA.locator('[data-diff-view] ins').count(), 0);
  assert.equal(await pageA.locator('[data-diff-view] del').count(), 0);
  await pageA.getByRole('button', { name: '结束对比', exact: true }).click();

  // Verify ActivityDialog revision diff (revision 1 -> revision 2).
  await pageA.getByRole('button', { name: '修订与审阅', exact: true }).click();
  const dialog = pageA.getByRole('dialog');
  await dialog.getByText('修订 1', { exact: true }).waitFor();
  await dialog.getByText('修订 2', { exact: true }).waitFor();
  await dialog.locator('[data-diff-summary]').waitFor();
  assert.ok((await dialog.locator('[data-diff-view] ins').count()) > 0);
  assert.ok((await dialog.locator('[data-diff-view] del').count()) > 0);
  await screenshot(pageA, '1280', 'phase4-activity-diff');
  await pageA.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  // Verify direct web record pinning inside StorySettingsDrawer.
  await pageA.getByRole('button', { name: '本幕设定', exact: true }).click();
  const recordsSection = pageA.locator('[data-scene-records]');
  await recordsSection.getByRole('button', { name: '编入记录', exact: true }).click();
  await recordsSection.getByLabel('筛选记录').fill('港湾');
  const pinResp = pageA.waitForResponse(
    r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'scene.revise',
  );
  await recordsSection.getByRole('button', { name: '编入记录 港湾手记', exact: true }).click();
  assert.equal((await pinResp).status(), 200);
  await recordsSection.getByRole('link', { name: '港湾手记' }).waitFor();
  await assertFitsViewport(pageA);
  await screenshot(pageA, '1280', 'phase4-scene-records');

  // Verify TodayPage no longer lists 港湾手记 as unused, and DiaryBacklinks reflects the scene link.
  await pageA.goto('/');
  await pageA.locator('[data-today-section="records"]').getByText('SSE 实时记事').waitFor();
  assert.equal(await pageA.locator('[data-today-section="records"]').getByText('港湾手记').count(), 0);

  await pageA.goto(`/diaries/${diary.noteId}`);
  const backlinks = pageA.locator('[data-record-backlinks]');
  await backlinks.getByText('已编入故事 · 当前有 1 处引用').waitFor();
  await backlinks.getByRole('link', { name: '旧渡口' }).waitFor();

  // Set reading theme & size in Device A and verify Device B (fresh context, empty localStorage) syncs.
  await pageA.goto(`/projects/${projectId}?step=story&focusKind=scene&focusId=${scene.sceneId}`);
  await pageA.getByRole('button', { name: '专注写作', exact: true }).click();
  await pageA.getByRole('button', { name: '主题与排版', exact: true }).click();
  const themeSync = pageA.waitForResponse(
    r => r.url().endsWith('/api/web/preferences') && r.request().method() === 'PUT' && r.status() === 200,
  );
  await pageA.getByRole('button', { name: '深色', exact: true }).click();
  await themeSync;
  const sizeSync = pageA.waitForResponse(
    r => r.url().endsWith('/api/web/preferences') && r.request().method() === 'PUT' && r.status() === 200,
  );
  await pageA.getByRole('button', { name: '大', exact: true }).click();
  await sizeSync;

  const contextB = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  t.after(() => contextB.close());
  const pageB = await contextB.newPage();
  pageB.setDefaultTimeout(8000);
  await attachCspSpy(pageB);
  pageB.on('pageerror', error => errors.push(error.message));

  await pageB.goto('/');
  await pageB.waitForFunction(
    () =>
      document.documentElement.dataset.theme === 'night' &&
      document.documentElement.dataset.size === 'large',
  );
  await pageB.getByRole('button', { name: '继续阅读：雾港灯塔', exact: true }).click();
  await pageB.locator('[data-story-revision]').waitFor();

  await assertNoCspViolations(pageA);
  await assertNoCspViolations(pageB);
  assert.deepEqual(errors, []);
});
