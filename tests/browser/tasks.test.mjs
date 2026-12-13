// 任务与外部研究页回归（统一顶栏下）：空态、筛选、任务详情、/research 预设与桌面/手机视口检查。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, launchChromium, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function openTracked(t, browser, origin, path, viewport) {
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: viewport.width < 640 });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const errors = [], violations = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('__tasksCsp', d => violations.push(d));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => void window.__tasksCsp(e.violatedDirective)));
  t.after(() => assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero errors and CSP violations'));
  await page.goto(path);
  return page;
}

test('任务列表：统一顶栏、空态、类型筛选与详情返回', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const browser = await launchChromium(t);

  // 空态（desktop + mobile）
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const page = await openTracked(t, browser, origin, '/jobs', viewport);
    await page.getByRole('heading', { name: '任务', exact: true }).waitFor();
    await page.getByText('还没有任务。', { exact: true }).waitFor();
    await assertFitsViewport(page);

    await page.getByRole('button', { name: '筛选', exact: true }).click();
    await page.getByLabel('类型', { exact: true }).selectOption('writing');
    await page.waitForURL(url => url.searchParams.get('kind') === 'writing');
    await page.goto('/research');
    await page.getByRole('heading', { name: '研究', exact: true }).waitFor();
    await assertFitsViewport(page);
  }

  // 创建真实媒体任务并核对列表 -> 详情 -> 返回任务列表
  const project = await invoke('project.create', { title: '任务测试作品' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '夜渡' });
  const comp = await invoke('composition.create', {
    projectId: project.projectId,
    sceneId: scene.sceneId,
    sceneRevision: scene.revision,
    candidates: [{ title: '码头', prompt: 'misty pier at dawn' }],
  });
  await invoke('composition.select', { compositionId: comp.compositionId, candidateId: comp.candidates[0].candidateId, expectedSelectionRevision: comp.selectionRevision });
  const job = await invoke('jobs.create', {
    projectId: project.projectId,
    title: '夜渡配图任务',
    items: [{ compositionId: comp.compositionId, candidateId: comp.candidates[0].candidateId }],
  });

  // 手机端任务页滚动到底部应清出浮岛底栏
  const mobileJobs = await openTracked(t, browser, origin, '/jobs', { width: 390, height: 844 });
  await mobileJobs.getByText('夜渡配图任务', { exact: true }).waitFor();
  const clearance = await mobileJobs.evaluate(() => {
    const scroller = document.querySelector('[data-col="editor"] [data-slot="scroll-area"]');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    const listBox = document.querySelector('[data-col="editor"] [role="listbox"]');
    const toolbar = document.querySelector('[data-mobile-toolbar]');
    if (!listBox || !toolbar) return { ok: false, reason: 'missing elements' };
    return {
      ok: listBox.getBoundingClientRect().bottom <= toolbar.getBoundingClientRect().top + 2,
      listBottom: listBox.getBoundingClientRect().bottom,
      toolbarTop: toolbar.getBoundingClientRect().top,
    };
  });
  assert.equal(clearance.ok, true, `任务列表底部应让出浮岛底栏: ${JSON.stringify(clearance)}`);
  await mobileJobs.close();

  const page = await openTracked(t, browser, origin, '/jobs', { width: 1280, height: 800 });
  await page.getByText('夜渡配图任务', { exact: true }).waitFor();
  await page.getByRole('option', { name: /夜渡配图任务/ }).click();
  await page.waitForURL(url => url.pathname === `/jobs/${job.jobId}`);
  await page.getByRole('heading', { name: '任务详情', exact: true }).waitFor();
  await page.getByRole('heading', { name: '夜渡配图任务', exact: true }).waitFor();
  await page.getByRole('button', { name: '返回任务列表', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/jobs');
  await page.close();
});
