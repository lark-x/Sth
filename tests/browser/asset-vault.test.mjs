import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { startService, assertFitsViewport } from './harness.mjs';
import { pairPersonalClient } from './personal-api.mjs';
import { mediaFiles, operation } from './v2-fixture.mjs';
import { parsePath } from '../../frontend/router.ts';

const artifacts = join(import.meta.dirname, '.artifacts');
const note = '外貌改成粗麻布短衫，再补一张背面参考图';
// A second complete, distinct PNG. Synthetic color swatches test decoding and ownership.
function portraitPng() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), length = Buffer.alloc(4), checksum = Buffer.alloc(4);
    length.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const width = 96, height = 96, header = Buffer.alloc(13), pixels = Buffer.alloc((width * 3 + 1) * height);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    pixels.set(x > 24 && x < 72 && y > 16 ? [144, 123, 105] : [225, 216, 198], y * (width * 3 + 1) + 1 + x * 3);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

async function seedHarness(t, origin) {
  const response = await fetch(`${origin}/api/web/connections/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(response.status, 200);
  const api = await pairPersonalClient(origin, (await response.json()).code, 'Codex');
  const invoke = api.invoke;
  const project = await invoke('project.create', { title: '雾港来信' });
  const projectId = project.projectId, files = await mediaFiles(t);
  const master = await invoke('asset.import', { name: '雾港主视觉.png', contentType: 'image/png', data: (await readFile(files.png)).toString('base64') });
  const portrait = await invoke('asset.import', { name: '林舟肖像.png', contentType: 'image/png', data: portraitPng().toString('base64') });
  assert.notEqual(master.assetId, portrait.assetId);
  await invoke('project.profile.revise', { projectId, expectedRevision: 0, slug: 'fog-harbor', summary: '雾港的守灯人，在潮汐里寻找一封迟到的信。每逢退潮，旧灯塔照亮归港的航道，送信的人却从未现身。', styleBible: { aesthetic: '温润纸感，克制的海港水彩', paletteKeywords: ['雾蓝', '暖纸白'], lightingMood: '清晨海雾中的柔光', masterAssetIds: [master.assetId] } });
  const character = await invoke('character.create', { projectId, name: '林舟', persona: '年轻的守灯人。每天黄昏，他都去旧码头等待一封没有署名的信。', entries: [
    { label: '外貌与材质约束', role: 'appearance_spec', blocks: [{ type: 'text', text: '灰色外衣，左眼下有一颗痣，旧银耳环。' }] },
    { label: '视觉参考', role: 'visual_ref', blocks: [{ type: 'image', assetId: portrait.assetId }] },
  ] });
  const entity = await invoke('entity.create', { projectId, name: '旧灯塔', kind: 'location', summary: '海雾中的旧灯塔，只在退潮时点亮，为迷航的船引路。' });
  const chapter = await invoke('chapter.create', { projectId, title: '第一章 · 抵达' });
  const scene = await invoke('chapter.scene.create', { chapterId: chapter.chapterId, title: '第一幕 · 雾中来信' });
  await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: scene.title, body: '雾慢慢退去。林舟提着灯，走向码头尽头。旧灯塔的光落在湿漉漉的石阶上，像一行尚未写完的字。\n\n潮水送来一封没有署名的信。他捻开信封，里面只有一句话：等灯塔再亮起来，就回家。\n\n他抬起头，望向远处渐渐露出的航道。归来的船尚未出现，海风却已经带来了熟悉的气息。' });
  const decision = await invoke('decision.propose', { projectId, title: '灯塔遵循潮汐', body: '灯塔只在退潮时点亮，所有归信都经由海雾送达。' });
  await invoke('story.fact.set', { projectId, key: 'lighthouse.lit', expectedRevision: 0, scope: 'world', valueType: 'boolean', value: true, note: '灯塔只在退潮时点亮' });
  return { api, project, character, entity, scene, decision, master, portrait };
}

async function open(t, origin, size, viewport) {
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: size === 'mobile' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage(), errors = [], violations = [];
  page.setDefaultTimeout(12_000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('__vaultCsp', detail => violations.push(detail));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => void window.__vaultCsp({ directive: e.violatedDirective, blocked: e.blockedURI })));
  t.after(async () => {
    try { assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero console errors and CSP violations'); }
    finally { await context.close(); }
  });
  const activate = locator => size === 'mobile' ? locator.tap() : locator.click();
  const inspector = page.locator('[data-vault-inspector]');
  const main = page.getByRole('main', { name: '资产展区' });
  const header = page.getByRole('banner', { name: '资产馆顶栏' });
  const nav = () => size === 'mobile' ? page.locator('[data-vault-mobile-nav]') : page.locator('[data-vault-page] > div').first();
  async function menu() {
    if (size === 'mobile') await activate(page.getByRole('button', { name: '打开导航菜单' }));
    return nav();
  }
  async function section(name) {
    const sidebar = await menu();
    await activate(sidebar.getByRole('navigation', { name: '资产馆分类' }).getByRole('button', { name: new RegExp(`^${name}`) }));
    if (size === 'mobile') await page.locator('[data-vault-mobile-nav]').waitFor({ state: 'detached' });
    await header.getByRole('heading', { name, exact: true }).waitFor();
    await assertFitsViewport(page);
  }
  async function shot(name) {
    await assertFitsViewport(page);
    if (await main.isVisible()) await main.evaluate(el => el.scrollTo({ top: 0 }));
    await mkdir(artifacts, { recursive: true });
    await page.screenshot({ path: join(artifacts, `${size}-vault-${name}.png`), animations: 'disabled' });
  }
  return { page, activate, inspector, main, header, menu, section, shot };
}

test('Vault routes reject malformed paths and revisions', () => {
  for (const path of ['/vault', '/vault/a/extra', '/vault/%E0%A4%A', '/vault/a?revision=1', '/?revision=1', '/home/extra']) assert.equal(parsePath(path).invalid, true, path);
  for (const path of ['/', '/?projectId=abc', '/vault/a', '/vault/%E9%9B%BE%E6%B8%AF', '/home', '/projects/a']) assert.equal(parsePath(path).invalid, false, path);
});

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`Asset Vault: ${size} Harness writes, human review, readback, search, creation and export`, async t => {
    let closePage;
    t.after(async () => { await closePage?.(); });
    const origin = await startService(t), f = await seedHarness(t, origin);
    const { page, activate, inspector, main, header, menu, section, shot } = await open(t, origin, size, viewport);
    closePage = () => page.close();
    // 不带参数的 / 已是首页「今天」；资产馆从作品入口进入。
    await page.goto(`/?projectId=${encodeURIComponent(f.project.projectId)}`);
    await page.locator('[data-vault-page]').waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-vault-page] main [aria-busy="true"]'));
    await main.getByRole('button', { name: '雾港来信', exact: true }).waitFor();
    assert.equal(await page.locator('[data-vault-page] select').count(), 0);
    assert.equal(await page.locator('[data-vault-page] header[role="banner"]').count(), 1);
    const sidebar = await menu();
    await sidebar.getByRole('button', { name: '已连 Codex', exact: true }).waitFor();
    if (size === 'mobile') {
      await page.keyboard.press('Escape');
      await page.locator('[data-vault-mobile-nav]').waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: '打开导航菜单' }).evaluate(el => document.activeElement === el), true);
      await menu();
      await page.locator('[data-slot="dialog-overlay"]').tap({ position: { x: 375, y: 400 } });
      await page.locator('[data-vault-mobile-nav]').waitFor({ state: 'detached' });
    }
    await main.locator('img').first().evaluate(img => img.decode());
    await shot('overview');

    await section('待我过目');
    await main.getByRole('button', { name: /人物 林舟/ }).waitFor();
    assert.ok(await main.getByText('Codex 新增', { exact: true }).count() >= 8);
    await shot('inbox');
    await section('视觉画廊');
    assert.equal(await main.locator('img').count(), 2);
    for (const image of await main.locator('img').all()) {
      await image.scrollIntoViewIfNeeded(); await image.evaluate(img => img.decode());
      assert.equal(await image.evaluate(img => img.complete && img.naturalWidth > 0), true);
    }
    await activate(main.getByRole('button', { name: '筛选媒体类型' }));
    await activate(page.getByRole('menuitemradio', { name: '世界母图' }));
    await page.getByRole('menu').waitFor({ state: 'detached' });
    assert.equal(await main.locator('img').count(), 1);
    await activate(main.getByRole('button', { name: '筛选媒体类型' }));
    await activate(page.getByRole('menuitemradio', { name: '全部媒体' }));
    await page.getByRole('menu').waitFor({ state: 'detached' });
    await main.locator('img').last().evaluate(img => img.decode());
    await shot('gallery');

    await section('人物');
    const card = page.getByRole('button', { name: '查看人物：林舟', exact: true });
    await card.locator('img').evaluate(img => img.decode());
    assert.equal(await card.locator('[data-slot="badge"]').count(), 1);
    await activate(card);
    await inspector.getByRole('heading', { name: '林舟', exact: true }).waitFor();
    await inspector.getByRole('heading', { name: '修改足迹', exact: true }).waitFor();
    await inspector.locator('ol').getByText('Codex', { exact: true }).waitFor();
    await inspector.locator('img').first().evaluate(img => img.decode());
    await shot('inspector');
    await activate(inspector.getByRole('button', { name: '编辑', exact: true }));
    await inspector.getByLabel('外貌与材质约束', { exact: true }).fill('粗麻布短衫，左眼下有一颗痣，旧银耳环。');
    await operation(page, 'character.revise', () => activate(inspector.getByRole('button', { name: '保存修改', exact: true })));
    await inspector.getByText('共同修订', { exact: true }).waitFor();
    await inspector.locator('ol').getByText('我', { exact: true }).waitFor();
    await inspector.locator('ol').getByText('Codex', { exact: true }).waitFor();
    await inspector.locator('ol li').last().scrollIntoViewIfNeeded();
    await shot('inspector-history');
    const saved = await f.api.invoke('character.read', { characterId: f.character.characterId });
    assert.equal(saved.entries.find(e => e.role === 'appearance_spec').blocks[0].text, '粗麻布短衫，左眼下有一颗痣，旧银耳环。');
    await activate(inspector.getByRole('button', { name: '待讨论', exact: true }));
    await inspector.getByLabel('想与 Harness 讨论什么？').fill(note);
    await operation(page, 'provenance.review.set', () => activate(inspector.getByRole('button', { name: '保存讨论标记' })));
    await inspector.getByText('讨论备注已保存。', { exact: true }).waitFor();
    await activate(inspector.getByRole('button', { name: '复制给 Harness', exact: true }));
    await inspector.getByRole('button', { name: '已复制', exact: true }).waitFor();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    for (const text of ['林舟', 'characterId', f.character.characterId, note]) assert.ok(clipboard.includes(text), text);
    const discussion = await f.api.invoke('provenance.activity.list', { projectId: f.project.projectId, reviewStatus: 'discuss' });
    assert.deepEqual(discussion.states.map(s => [s.title, s.resourceId, s.reviewNote]), [['林舟', f.character.characterId, note]]);
    await assertFitsViewport(page);
    await activate(inspector.getByRole('button', { name: size === 'mobile' ? '返回列表' : '关闭详情', exact: true }));
    await inspector.waitFor({ state: 'detached' });

    // Source filters apply both to exhibitions and instant global search.
    await activate(header.getByRole('button', { name: '共同修订', exact: true }));
    await card.waitFor();
    await activate(header.getByRole('button', { name: 'AI 新写', exact: true }));
    await card.waitFor({ state: 'detached' });
    await activate(header.getByRole('button', { name: '全部', exact: true }));
    await page.locator('[data-vault-search]').fill('灯塔');
    const results = page.locator('[data-vault-search-results]');
    for (const title of ['旧灯塔', '灯塔遵循潮汐', '第一幕 · 雾中来信']) await results.getByText(title, { exact: true }).first().waitFor();
    await assertFitsViewport(page);
    await activate(header.getByRole('button', { name: '待讨论', exact: true }));
    await results.getByText('没有找到相关资产，试试其他关键词或修改来源。', { exact: true }).waitFor();
    await page.locator('[data-vault-search]').fill('林舟');
    await results.getByText('林舟', { exact: true }).waitFor();
    await activate(results.getByRole('button', { name: /林舟/ }));
    await inspector.getByRole('heading', { name: '林舟', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await inspector.waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-vault-search]').inputValue(), '林舟', 'closing inspector does not also clear search');
    await activate(results.getByRole('button', { name: '清除搜索', exact: true }));
    await activate(header.getByRole('button', { name: '全部', exact: true }));

    await activate(header.getByRole('button', { name: '新增', exact: true }));
    const create = page.locator('[data-vault-quick-create]');
    await activate(create.getByRole('button', { name: '地点与设定', exact: true }));
    await create.getByLabel('名称（必填）').fill('雾港码头');
    await create.getByLabel('概要', { exact: true }).fill('作者记下的码头，黄昏时有船归来。');
    const human = await operation(page, 'entity.create', () => activate(create.getByRole('button', { name: '创建', exact: true })));
    await create.waitFor({ state: 'detached' });
    await inspector.getByRole('heading', { name: '雾港码头', exact: true }).waitFor();
    await inspector.getByText('我创建', { exact: true }).waitFor();
    assert.equal((await f.api.invoke('provenance.activity.list', { resourceKind: 'entity', resourceId: human.entityId })).states[0].createdByKind, 'human');
    await activate(inspector.getByRole('button', { name: size === 'mobile' ? '返回列表' : '关闭详情', exact: true }));
    await inspector.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '查看设定：雾港码头', exact: true }).getByText('我创建', { exact: true }).waitFor();
    await assertFitsViewport(page);

    // The remaining sections render the same saved world, with no second shell.
    await section('章节与正文');
    await main.getByRole('heading', { name: '第一幕 · 雾中来信', exact: true }).waitFor();
    await main.getByText(/旧灯塔的光落在湿漉漉的石阶上/).waitFor();
    await section('拍板与事实');
    await main.getByText('灯塔遵循潮汐', { exact: true }).waitFor();
    await main.getByText('灯塔只在退潮时点亮', { exact: true }).waitFor();
    await activate((await menu()).getByRole('button', { name: '导出故事包', exact: true }));
    const exportModal = page.locator('[data-vault-export-modal]');
    await exportModal.getByRole('heading', { name: '发布就绪统计' }).waitFor();
    await page.waitForFunction(() => document.querySelector('[data-pack-count="characters"] dd')?.textContent.trim() === '1');
    assert.equal((await exportModal.locator('[data-pack-count="chapters"] dd').textContent()).trim(), '1');
    const command = await exportModal.locator('[data-export-command]').textContent();
    assert.ok(command.includes(f.project.projectId));
    await activate(exportModal.getByRole('button', { name: '复制命令', exact: true }));
    await exportModal.getByText('已复制', { exact: true }).waitFor();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), command);
    await assertFitsViewport(page);
    await activate(exportModal.getByRole('button', { name: '关闭', exact: true }));
    await exportModal.waitFor({ state: 'detached' });
    // Readiness diagnostics land in the Vault section and resource, never the removed Studio.
    await activate((await menu()).getByRole('button', { name: '导出故事包', exact: true }));
    await activate(exportModal.getByRole('button', { name: '去补充：场景还没有采用稿', exact: true }));
    await exportModal.waitFor({ state: 'detached' });
    await inspector.getByRole('heading', { name: '第一幕 · 雾中来信', exact: true }).waitFor();
    await activate(inspector.getByRole('button', { name: size === 'mobile' ? '返回列表' : '关闭详情', exact: true }));
    await inspector.waitFor({ state: 'detached' });

    if (size === 'mobile') {
      const small = await page.locator('[data-vault-page] button').evaluateAll(elements => elements.flatMap(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.height < 44 ? [{ text: el.textContent, height: r.height }] : [];
      }));
      assert.deepEqual(small, [], 'all visible touch buttons are at least 44px high');
    }
    await page.goto(`/vault/${f.project.projectId}`);
    await main.getByRole('button', { name: '雾港来信', exact: true }).waitFor();
    await assertFitsViewport(page);
  });
}

test('Vault empty welcome, project creation, project switching, and removed Studio URLs', async t => {
  let closePage;
  t.after(async () => { await closePage?.(); });
  const origin = await startService(t);
  const { page, activate, main } = await open(t, origin, 'desktop', { width: 1280, height: 800 });
  closePage = () => page.close();
  // 首页「今天」在没有作品时提示新建，新建后进入该作品的资产馆。
  await page.goto('/');
  const todayProjects = page.locator('[data-today-section="projects"]');
  await todayProjects.getByText('还没有作品。', { exact: false }).waitFor();
  await activate(todayProjects.getByRole('button', { name: '新建作品', exact: true }));
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('作品名称').fill('第一个世界');
  const first = await operation(page, 'project.create', () => dialog.getByLabel('作品名称').press('Enter'));
  // 首页新建作品进入作品页，再从资产馆入口继续。
  await page.waitForURL(url => url.pathname === `/projects/${first.projectId}`);
  await page.locator('[data-workbench]').waitFor();
  await page.goto(`/?projectId=${encodeURIComponent(first.projectId)}`);
  await main.getByRole('button', { name: '第一个世界', exact: true }).waitFor();
  await activate(page.getByRole('button', { name: '切换作品' }));
  await activate(page.getByRole('menuitem', { name: '新建作品' }));
  await dialog.getByLabel('作品名称').fill('第二个世界');
  const second = await operation(page, 'project.create', () => dialog.getByLabel('作品名称').press('Enter'));
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('projectId') === second.projectId);
  await main.getByRole('button', { name: '第二个世界', exact: true }).waitFor();
  await page.goBack();
  await main.getByRole('button', { name: '第一个世界', exact: true }).waitFor();
  await page.goForward();
  await main.getByRole('button', { name: '第二个世界', exact: true }).waitFor();
  await activate(page.getByRole('button', { name: '切换作品' }));
  await activate(page.getByRole('menuitem', { name: '第一个世界', exact: true }));
  await main.getByRole('button', { name: '第一个世界', exact: true }).waitFor();
  await page.goBack();
  await main.getByRole('button', { name: '第二个世界', exact: true }).waitFor();
  for (const path of ['/studio', '/studio/old', '/vault', '/vault/a/extra']) {
    await page.goto(path);
    await page.getByRole('heading', { name: '没有这个页面', exact: true }).waitFor();
    assert.equal(await page.locator('[data-vault-page]').count(), 0);
  }
});
