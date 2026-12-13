// Phase 1 收口验证：全站搜索（Ctrl+K 与按钮）、历史 URL 重定向与只读归档、ExportStep 内容盘点、四档视口与零 CSP 违规。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertFitsViewport, launchChromium, screenshot, startService } from './harness.mjs';
import { mediaFiles } from './v2-fixture.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function openTracked(t, browser, origin, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: viewport.width < 640 });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const errors = [], violations = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('__p1Csp', d => violations.push(d));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => void window.__p1Csp(e.violatedDirective)));
  t.after(() => assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero errors and CSP violations'));
  return page;
}

test('全站搜索：Ctrl+K 与顶栏入口可搜索跨类资源并直达作品页或记录', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '雾港检索作品' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '灯塔交接夜' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '初稿', body: '青石灯塔上的钟声响了三下。' });
  const hero = await invoke('character.create', { projectId: project.projectId, name: '沈渡', persona: '老渡工' });
  const note = await invoke('diary.create', { title: '船舱随笔', body: '旧船舱里有半张海图。' });

  const browser = await launchChromium(t);
  const page = await openTracked(t, browser, origin, { width: 1280, height: 800 });
  await page.goto('/');
  await page.locator('[data-today-page]').waitFor();
  await screenshot(page, 'desktop', 'phase1-today');

  // Ctrl+K 打开搜索并直达人物标签
  await page.keyboard.press('Control+k');
  const dialog = page.locator('[data-global-search-dialog]');
  await dialog.waitFor();
  await page.getByLabel('全站搜索关键词').fill('沈渡');
  await dialog.getByRole('link', { name: /沈渡/ }).click();
  await page.waitForURL(url => url.pathname === `/projects/${project.projectId}` && url.searchParams.get('step') === 'cast' && url.searchParams.get('focusId') === hero.characterId);

  // 顶栏搜索按钮打开搜索并直达正文与记录
  await page.locator('[data-global-search-trigger]').click();
  await dialog.waitFor();
  await dialog.getByRole('button', { name: '记录', exact: true }).click();
  await page.getByLabel('全站搜索关键词').fill('船舱随笔');
  await dialog.getByRole('link', { name: /船舱随笔/ }).click();
  await page.waitForURL(url => url.pathname === `/diaries/${note.noteId}`);
  await page.locator('[data-records-page]').waitFor();

  await page.locator('[data-global-search-trigger]').click();
  await dialog.waitFor();
  await dialog.getByRole('button', { name: '正文', exact: true }).click();
  await page.getByLabel('全站搜索关键词').fill('钟声');
  await dialog.getByRole('link', { name: /灯塔交接夜|初稿/ }).first().click();
  await page.waitForURL(url => url.pathname === `/projects/${project.projectId}` && url.searchParams.get('step') === 'story');
  await page.locator('[data-story-revision]').waitFor();
  await page.close();
});

test('历史链接兼容性：旧入口重定向、资源跳转、归档只读与受控 404', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const project = await invoke('project.create', { title: '兼容链接作品' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '码头' });
  const draft = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '一稿', body: '海风吹过栈桥。' });
  const character = await invoke('character.create', { projectId: project.projectId, name: '林舟', persona: '守灯人' });
  const entity = await invoke('entity.create', { projectId: project.projectId, name: '北港灯塔', kind: 'location', summary: '老灯塔' });
  const judgment = await invoke('judgment.create', { projectId: project.projectId, title: '潮汐规律', statement: '每逢大潮停航' });
  const source = await invoke('source.create', { kind: 'setting', title: '港口志', body: '北港建于百年前。', projectIds: [project.projectId] });

  const browser = await launchChromium(t);
  const page = await openTracked(t, browser, origin, { width: 1280, height: 800 });

  for (const [legacyPath, expectedPath, expectedStep] of [
    [`/?projectId=${project.projectId}`, `/projects/${project.projectId}`, 'world'],
    [`/vault/${project.projectId}`, `/projects/${project.projectId}`, 'world'],
    ['/home', '/', null],
    ['/recent', '/', null],
    ['/settings/projects', '/', null],
    [`/chapters/${chapter.chapterId}`, `/projects/${project.projectId}`, 'story'],
    [`/scenes/${scene.sceneId}`, `/projects/${project.projectId}`, 'story'],
    [`/drafts/${draft.draftId}`, `/projects/${project.projectId}`, 'story'],
    [`/characters/${character.characterId}`, `/projects/${project.projectId}`, 'cast'],
    [`/entities/${entity.entityId}`, `/projects/${project.projectId}`, 'cast'],
    [`/judgments/${judgment.judgmentId}`, `/projects/${project.projectId}`, 'canon'],
    ['/media', '/', null],
  ]) {
    await page.goto(legacyPath);
    await page.waitForURL(url => url.pathname === expectedPath && (!expectedStep || url.searchParams.get('step') === expectedStep));
  }

  // 参考资料保留可读归档页
  await page.goto(`/sources/${source.sourceId}`);
  await page.locator('[data-legacy-archive]').waitFor();
  await page.getByRole('heading', { name: '港口志', exact: true }).waitFor();
  await page.getByText('北港建于百年前。', { exact: true }).waitFor();

  // 非法编码与不存在路径进入受控 404，不抛白屏错误
  await page.goto('/%E0%A4%A');
  await page.getByRole('heading', { name: '没有这个页面', exact: true }).waitFor();
  await page.getByRole('link', { name: '回到首页「今天」', exact: true }).waitFor();
});

test('作品页内容盘点与素材画廊在 1280 / 390 / 320 视口下适配无溢出', async t => {
  const origin = await startService(t), invoke = webInvoke(origin), files = await mediaFiles(t);
  const project = await invoke('project.create', { title: '多端盘点作品' });
  const chapter = await invoke('chapter.create', { projectId: project.projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '启航' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '首稿', body: '汽笛拉响。' });
  const bytes = await readFile(files.png);
  const asset = await invoke('asset.import', { contentType: 'image/png', name: '港湾草图.png', data: bytes.toString('base64') });
  await invoke('project.profile.revise', { projectId: project.projectId, expectedRevision: 0, styleBible: { masterAssetIds: [asset.assetId] } });

  const browser = await launchChromium(t);
  const page = await openTracked(t, browser, origin, { width: 1280, height: 800 });

  for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }], ['narrow', { width: 320, height: 640 }]]) {
    await page.setViewportSize(viewport);
    await page.goto(`/projects/${project.projectId}?step=export`);
    await page.locator('[data-inventory-view]').waitFor();
    await page.locator('[data-inventory-view]').getByText('启航').first().waitFor();
    await assertFitsViewport(page);
    if (label !== 'narrow') await screenshot(page, label, 'phase1-export-inventory');

    await page.goto(`/projects/${project.projectId}?step=gallery`);
    await page.locator('[data-gallery-step]').getByText('港湾草图.png', { exact: true }).waitFor();
    await assertFitsViewport(page);
    if (label !== 'narrow') await screenshot(page, label, 'phase1-gallery');
  }
  await page.close();
});
