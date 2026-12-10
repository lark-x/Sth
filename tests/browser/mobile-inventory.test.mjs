import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startService, assertFitsViewport } from './harness.mjs';
import { crc32, deflateSync } from 'node:zlib';

const artifacts = join(import.meta.dirname, '.artifacts');

// Identical bytes dedupe to one asset; each inventory image needs its own byte sequence.
function pngWithSeed(seed) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.from([0, seed & 0xff, (seed >> 8) & 0xff, (seed >> 16) & 0xff]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

// Seed one project with chapters, scenes in every adoption state, characters, entities,
// sources, judgments, diaries, an IF branch, decisions, questions, facts and assets.
async function seed(origin, t) {
  const invoke = async (operationId, input = {}) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, input, stepId: `seed:${crypto.randomUUID()}` }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${JSON.stringify(body)}`);
    return body.result;
  };
  const master = await invoke('asset.import', { name: '主视觉母图.png', contentType: 'image/png', data: pngWithSeed(0x010203).toString('base64') });
  const portrait = await invoke('asset.import', { name: '角色肖像.png', contentType: 'image/png', data: pngWithSeed(0x112233).toString('base64') });
  const unused = await invoke('asset.import', { name: '未引用素材.png', contentType: 'image/png', data: pngWithSeed(0x334455).toString('base64') });
  void unused;

  const project = await invoke('project.create', { title: '雾港来信' });
  const projectId = project.projectId;
  await invoke('project.profile.revise', { projectId, expectedRevision: 0, summary: '雾港的守灯人。',
    styleBible: { masterAssetIds: [master.assetId] } });

  const character = await invoke('character.create', { projectId, name: '林舟', persona: '年轻的守灯人。',
    entries: [{ label: '视觉参考', role: 'visual_ref', blocks: [{ type: 'image', assetId: portrait.assetId }] }] });
  const entity = await invoke('entity.create', { projectId, name: '旧灯塔', kind: 'location', summary: '海雾中的旧灯塔。' });

  const chapter = await invoke('chapter.create', { projectId, title: '第一章 · 抵达' });
  const adoptedScene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '雾中来信' });
  const draft = await invoke('draft.create', { sceneId: adoptedScene.sceneId, sceneRevision: adoptedScene.revision, title: '稿', body: '正文内容。' });
  await invoke('scene.adopt', { sceneId: adoptedScene.sceneId, expectedRevision: adoptedScene.revision, draftId: draft.draftId, draftRevision: draft.revision });
  const unadoptedScene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '未定稿场景' });
  await invoke('draft.create', { sceneId: unadoptedScene.sceneId, sceneRevision: unadoptedScene.revision, title: '候选', body: '候选正文。' });
  await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '空场景' });

  await invoke('source.create', { kind: 'setting', title: '北港渡船', body: '末班渡船是晚上十点。', projectIds: [projectId] });
  await invoke('judgment.create', { projectId, title: '十点是心理时限', statement: '与第二章呼应。' });
  await invoke('diary.create', { projectId, title: '写作日记', body: '今天写完第三章。', diaryDate: '2026-12-01' });
  await invoke('decision.propose', { projectId, title: '灯塔遵循潮汐', body: '灯塔只在退潮时点亮。' });
  await invoke('question.save', { projectId, title: '信封里还有谁的字？', body: '待解决。' });
  await invoke('story.fact.set', { projectId, key: 'lighthouse.lit', expectedRevision: 0, scope: 'world', valueType: 'boolean', value: true });
  const fork = await invoke('scene.branch', { sceneId: adoptedScene.sceneId, revision: 2, divergence: '她没有上船。', branchName: '渡口 IF' });
  void fork;
  return { projectId, master, portrait, character, entity };
}

async function open(t, origin, viewport) {
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  const errors = [], violations = [];
  page.setDefaultTimeout(12_000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('__vaultCsp', detail => violations.push(detail));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => void window.__vaultCsp({ directive: e.violatedDirective, blocked: e.blockedURI })));
  t.after(async () => {
    try { assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero console errors and CSP violations'); }
    finally { await context.close(); }
  });
  return page;
}

async function shot(page, name) {
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: join(artifacts, `${name}.png`), animations: 'disabled' });
}

async function openInventory(page, projectId, viewport) {
  await page.goto(`/?projectId=${encodeURIComponent(projectId)}`);
  await page.getByRole('heading', { name: '总览与动态' }).waitFor();
  const nav = viewport.width < 640
    ? await (async () => {
      await page.getByRole('button', { name: '打开导航菜单' }).click();
      const drawer = page.locator('[data-vault-mobile-nav]');
      await drawer.waitFor();
      return drawer;
    })()
    : page.locator('[data-vault-page] > div').first();
  await nav.getByRole('navigation', { name: '资产馆分类' }).getByRole('button', { name: /^作品清单/ }).click();
  if (viewport.width < 640) await page.locator('[data-vault-mobile-nav]').waitFor({ state: 'detached' });
  await page.getByRole('heading', { name: '作品清单', exact: true }).waitFor();
  await page.locator('[data-inventory-view]').waitFor();
  // Wait for the first inventory load to finish before asserting content.
  await page.getByRole('list', { name: '作品统计摘要' }).waitFor();
  await assertFitsViewport(page);
}

test('inventory view shows counts, ownership badges, gap filters and navigation at 1280px', async t => {
  const origin = await startService(t);
  const { projectId, character, entity } = await seed(origin, t);
  const page = await open(t, origin, { width: 1280, height: 800 });
  await openInventory(page, projectId, { width: 1280, height: 800 });

  // Summary cards are visible.
  const view = page.locator('[data-inventory-view]');
  await assert.match(await view.innerText(), /已定稿场景/);
  await assert.match(await view.innerText(), /缺漏与待处理/);
  await assert.match(await view.innerText(), /人物与设定/);

  // Ownership badges appear next to characters and entities.
  await assert.match(await view.innerText(), /本作品/);

  // Gap filter shows only unadopted/newer scenes.
  await page.getByLabel('清单筛选').getByRole('button', { name: '仅看缺漏与待定稿' }).click();
  await assert.match(await view.innerText(), /未定稿场景/);
  await assert.doesNotMatch(await view.locator('[aria-label="章节与场景定稿进度"]').innerText(), /雾中来信/);
  await page.getByLabel('清单筛选').getByRole('button', { name: '全部' }).click();
  await assert.match(await view.locator('[aria-label="章节与场景定稿进度"]').innerText(), /雾中来信/);

  // Scene status badges.
  const chaptersSection = view.locator('[aria-label="章节与场景定稿进度"]');
  await assert.match(await chaptersSection.innerText(), /已定稿/);
  await assert.match(await chaptersSection.innerText(), /未定稿/);
  await assert.match(await chaptersSection.innerText(), /空场景/);

  // Assets: project-referenced vs workspace pool shown separately. Expand the section first.
  await view.getByRole('button', { name: /本作品引用的素材/ }).click();
  await assert.match(await view.innerText(), /本作品引用的素材（2）/);
  await assert.match(await view.innerText(), /公共素材池 3 项/);

  // Clicking a scene opens the inspector.
  await chaptersSection.getByRole('button', { name: /雾中来信/ }).first().click();
  await page.locator('[data-vault-inspector]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-vault-inspector]').waitFor({ state: 'detached' });

  // Clicking a character opens the inspector with its name.
  await view.getByRole('button', { name: new RegExp(character.name) }).first().click();
  await page.locator('[data-vault-inspector]').waitFor();
  await assert.match(await page.locator('[data-vault-inspector]').innerText(), /林舟/);
  await page.keyboard.press('Escape');
  await page.locator('[data-vault-inspector]').waitFor({ state: 'detached' });

  // Sources link navigates away from the vault.
  await view.getByRole('link', { name: /北港渡船/ }).click();
  await page.waitForURL(/\/sources\//);
  await page.goBack();
  await page.locator('[data-inventory-view]').waitFor();

  await shot(page, 'desktop-inventory-1280');
  void entity;
});

test('inventory view fits 390px and 320px without horizontal overflow', async t => {
  const origin = await startService(t);
  const { projectId } = await seed(origin, t);

  for (const [width, height, name] of [[390, 844, 'mobile-inventory-390'], [320, 640, 'mobile-inventory-320']]) {
    const page = await open(t, origin, { width, height });
    await openInventory(page, projectId, { width, height });
    await assertFitsViewport(page);
    const view = page.locator('[data-inventory-view]');
    await assert.match(await view.innerText(), /已定稿场景/);
    // Touch targets: filter buttons are at least 44px tall on mobile.
    const filterButtons = await view.getByRole('button', { name: /^(全部|仅看缺漏与待定稿|仅本作品|含继承与引用)$/ }).all();
    for (const button of filterButtons) {
      const box = await button.boundingBox();
      assert.ok(box && box.height >= 44, `filter button height ${box?.height} >= 44 at ${width}px`);
    }
    await shot(page, name);
    await page.close();
  }
});

test('mobile form inputs use at least 16px font size to prevent iOS zoom', async t => {
  const origin = await startService(t);
  const { projectId, character } = await seed(origin, t);
  const page = await open(t, origin, { width: 390, height: 844 });

  // Vault search input.
  await page.goto(`/?projectId=${encodeURIComponent(projectId)}`);
  await page.getByRole('heading', { name: '总览与动态' }).waitFor();
  const searchInput = page.locator('[data-vault-search]');
  await searchInput.waitFor();
  const fontSize = await searchInput.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(fontSize >= 16, `vault search input fontSize ${fontSize} >= 16`);

  // Character detail page inputs.
  await page.goto(`/characters/${character.characterId}`);
  await page.getByRole('button', { name: '编辑' }).waitFor();
  await page.getByRole('button', { name: '编辑' }).click();
  await page.locator('input').first().waitFor();
  const inputs = await page.locator('input:visible, textarea:visible, select:visible').all();
  for (const el of inputs) {
    const size = await el.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
    assert.ok(size >= 16, `input fontSize ${size} >= 16 on character detail`);
  }
});

test('source detail restores an unsaved draft after a page reload and clears it after save', async t => {
  const origin = await startService(t);
  const invoke = async (operationId, input = {}) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, input, stepId: `seed:${crypto.randomUUID()}` }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${JSON.stringify(body)}`);
    return body.result;
  };
  const project = await invoke('project.create', { title: '测试作品' });
  const source = await invoke('source.create', { kind: 'setting', title: '旧标题', body: '旧正文。', projectIds: [project.projectId] });

  const page = await open(t, origin, { width: 390, height: 844 });
  await page.goto(`/sources/${source.sourceId}`);
  await page.getByRole('button', { name: '编辑' }).click();
  const titleInput = page.locator('input').first();
  await titleInput.waitFor();
  await titleInput.fill('未保存的新标题');

  // Reload the page; the sessionStorage draft should restore the input.
  await page.reload();
  await page.getByRole('button', { name: '编辑' }).click();
  const restored = page.locator('input').first();
  await restored.waitFor();
  assert.equal(await restored.inputValue(), '未保存的新标题');
  await assert.match(await page.locator('[role="status"]').first().innerText(), /已恢复上次未保存的草稿/);

  // Save the restored draft; the local draft should be cleared.
  await page.getByRole('button', { name: /保存/ }).first().click();
  await page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'source.revise');
  await page.reload();
  await page.getByRole('button', { name: '编辑' }).click();
  const afterSave = page.locator('input').first();
  await afterSave.waitFor();
  assert.equal(await afterSave.inputValue(), '未保存的新标题');
  // No restore banner after a clean save.
  const banners = await page.getByText('已恢复上次未保存的草稿').count();
  assert.equal(banners, 0);
});
