// Full author journey: real UI writes, real file uploads, API readback, isolated temporary service.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { assertFitsViewport, screenshot, startService } from './harness.mjs';
import { formatPackDiagnostic } from '../../frontend/lib/humanize.ts';
import { parsePath, projectTab } from '../../frontend/router.ts';

test('Project routes and diagnostics preserve encoded identity and select the repair tab', () => {
  const projectId = '港口 世界', path = `/projects/${encodeURIComponent(projectId)}`;
  for (const [code, tab] of [['missing_style_bible', 'bible'], ['missing_project_slug', 'overview'], ['unresolved_open_questions', 'canon'], ['missing_asset', 'bible'], ['invalid_master_asset_kind', 'bible']]) {
    const href = formatPackDiagnostic({ code, message: '3 baseline questions remain open.' }, { projectId }).href;
    assert.equal(href, `${path}?step=${tab === 'canon' ? 'canon' : 'world'}`);
    const route = parsePath(href);
    assert.equal(route.invalid, false); assert.equal(route.id, projectId);
    assert.equal(new URLSearchParams(route.search).get('step'), tab === 'canon' ? 'canon' : 'world');
  }
  for (const invalid of ['/projects', '/projects/id/extra', '/projects/%ZZ', '/projects/id?revision=1']) assert.equal(parsePath(invalid).invalid, true);
  assert.equal(projectTab('unknown'), 'overview');
});

function client(origin) {
  return async (operationId, input = {}) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, input, stepId: `ux:${crypto.randomUUID()}` }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${JSON.stringify(body)}`);
    return body.result;
  };
}

async function mediaFiles(t) {
  const root = resolve(tmpdir()), folder = await mkdtemp(join(root, 'sth-ux-media-'));
  t.after(async () => {
    assert.equal(dirname(resolve(folder)), root);
    assert.match(basename(folder), /^sth-ux-media-[a-z0-9]+$/i);
    await rm(folder, { recursive: true, force: true });
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13), width = 96, height = 64;
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = y * (width * 3 + 1) + 1 + x * 3;
    pixels.set(y < 40 ? [191, 204, 208] : [104, 125, 132], offset);
  }
  const png = join(folder, 'harbor-reference.png');
  await writeFile(png, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));
  // A complete little-endian PCM RIFF/WAVE file, including a valid data chunk.
  const samples = 800, wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / 8000) * 1200), 44 + i * 2);
  const audio = join(folder, 'harbor-voice.wav');
  await writeFile(audio, wav);
  return { png, audio };
}

async function operation(page, id, action) {
  const response = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === id);
  await action();
  const received = await response;
  assert.equal(received.status(), 200, `${id}: ${await received.text()}`);
  return (await received.json()).result;
}

async function imagesLoaded(locator) {
  await locator.first().waitFor();
  for (const image of await locator.all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img => img.decode());
    assert.equal(await image.evaluate(img => img.naturalWidth), 96);
  }
}

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`UX overhaul: ${size} welcome → project → uploads → facts → writing → adoption → export`, async t => {
    const origin = await startService(t), invoke = client(origin), files = await mediaFiles(t);
    const browser = await chromium.launch({ channel: 'msedge' });
    t.after(() => browser.close());
    const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: size === 'mobile' });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    const errors = [], violations = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.exposeFunction('__uxCsp', detail => violations.push(detail));
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => {
      void window.__uxCsp({ directive: e.violatedDirective, blockedURI: e.blockedURI, source: e.sourceFile });
    }));
    t.after(async () => {
      try { assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero console errors and CSP violations'); }
      finally { await context.close(); }
    });
    const activate = locator => size === 'mobile' ? locator.tap() : locator.click();
    const editor = page.locator('[data-col="editor"]'), library = page.locator('[data-col="lib"]');
    const tab = name => activate(page.getByRole('tab', { name, exact: true }));
    async function phonePane(name = 'editor') {
      if (size === 'mobile') await page.waitForFunction(name => [...document.querySelectorAll('[data-pane]')].every(el => {
        const width = el.getBoundingClientRect().width;
        return el.dataset.pane === name ? !el.inert && Math.abs(width - innerWidth) <= 1 : el.inert && width <= 1;
      }), name);
      await assertFitsViewport(page);
    }
    async function browse(name) {
      await page.goto('/recent');
      if (size === 'mobile') {
        for (const label of ['返回实体列表', '返回角色列表']) {
          const back = page.getByRole('link', { name: label, exact: true });
          if (await back.isVisible()) await activate(back);
        }
        await activate(page.getByRole('button', { name: '返回资料库', exact: true }));
      }
      await activate(library.getByRole('treeitem', { name, exact: true }));
      assert.equal(await library.getByRole('treeitem', { name, exact: true, includeHidden: true }).getAttribute('aria-selected'), 'true');
    }

    // 1. Both entry points are actionable on a truly empty workspace.
    await page.goto('/recent');
    const welcome = page.getByRole('region', { name: '开始你的创作' });
    await welcome.waitFor();
    await screenshot(page, size, 'ux-welcome');
    await activate(welcome.getByRole('button', { name: '先记一篇随手日记' }));
    await page.waitForURL('**/diaries');
    await page.locator('.prose-sth').waitFor();
    assert.deepEqual((await invoke('diary.list')).items, [], 'empty diary stays local until prose is entered');
    await page.goto('/recent');
    await activate(welcome.getByRole('button', { name: '新建作品', exact: true }));
    await page.getByRole('dialog').getByLabel('作品名称').fill('雾港来信');
    const project = await operation(page, 'project.create', () => page.getByRole('dialog').getByRole('button', { name: '创建', exact: true }).click());
    const projectPath = `/settings/projects?projectId=${project.projectId}`;
    await page.waitForURL(`**/projects/${project.projectId}?step=world`);
    await page.goto(projectPath);
    await phonePane();

    // 2. Zero chapters still has a live project section and a direct creation action.
    await page.getByRole('heading', { name: '创作就绪清单', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '新建章节', exact: true }).count(), 1);
    assert.match(await library.textContent(), /雾港来信.*作品总览.*新建第一章/s);
    assert.equal(await library.locator('[data-current="true"]').textContent(), '设置');
    await assertFitsViewport(page);
    await screenshot(page, size, 'ux-project-overview');
    if (size === 'mobile') { await page.goto('/recent'); await activate(page.getByRole('button', { name: '返回资料库' })); }
    await activate(library.getByRole('button', { name: '新建第一章', exact: true }));
    assert.match(await page.getByRole('dialog').textContent(), /雾港来信/);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    if (size === 'mobile') await page.goto(projectPath);

    await tab('导出故事包');
    const bibleFix = page.getByRole('link', { name: '去补充：还没有视觉规范', exact: true });
    assert.equal(await bibleFix.getAttribute('href'), `/settings/projects?tab=bible&projectId=${project.projectId}`);
    await activate(bibleFix);
    assert.equal(await page.getByRole('tab', { name: '视觉圣经', exact: true }).getAttribute('aria-selected'), 'true');

    // 3. Upload bytes through the real file input, save and read back masterAssetIds.
    await tab('视觉圣经');
    await page.waitForURL(url => url.pathname === '/settings/projects' && url.searchParams.get('tab') === 'bible');
    const master = await operation(page, 'asset.import', () => page.locator('input[type="file"]').setInputFiles(files.png));
    await imagesLoaded(page.getByRole('list', { name: '已选视觉母图' }).locator('img'));
    await operation(page, 'project.profile.revise', () => page.getByRole('button', { name: '保存设定', exact: true }).click());
    await page.getByText('已保存 · 修订 1', { exact: true }).waitFor();
    await page.reload();
    assert.equal(await page.getByRole('tab', { name: '视觉圣经', exact: true }).getAttribute('aria-selected'), 'true');
    await imagesLoaded(page.getByRole('list', { name: '已选视觉母图' }).locator('img'));
    assert.deepEqual((await invoke('project.profile.read', { projectId: project.projectId })).styleBible.masterAssetIds, [master.assetId]);

    // 4. Core form first; export identity is disclosed and generated, never typed as an ID.
    await browse('设定实体');
    await activate(page.getByRole('link', { name: '新建实体', exact: true }));
    await page.getByLabel('名称', { exact: true }).fill('旧灯塔');
    await page.getByLabel('类型', { exact: true }).selectOption('location');
    await page.getByLabel('所属作品', { exact: true }).selectOption(project.projectId);
    await page.getByLabel('简介', { exact: true }).fill('照亮归港航道的旧灯塔。');
    assert.equal(await page.locator('details').getAttribute('open'), null);
    assert.equal(await page.getByLabel('导出代号（可选）').isVisible(), false);
    await activate(page.locator('summary', { hasText: '更多设置' }));
    await activate(page.getByRole('button', { name: '自动生成', exact: true }));
    const slug = await page.getByLabel('导出代号（可选）').inputValue();
    assert.match(slug, /^[a-z][a-z0-9_-]{0,63}$/);
    const entity = await operation(page, 'entity.create', () => page.getByRole('button', { name: '保存', exact: true }).click());
    await page.waitForURL(`**/entities/${entity.entityId}`);
    await page.reload();
    await page.getByText('照亮归港航道的旧灯塔。', { exact: true }).waitFor();
    await phonePane();
    assert.equal((await invoke('entity.read', { entityId: entity.entityId })).slug, slug);

    // 5. A real existing source is picked by title; media is uploaded from PNG and WAV files.
    const source = await invoke('source.create', { title: '雾港航海日志', kind: 'setting', body: '灯塔每天黄昏亮起。', projectIds: [project.projectId] });
    await browse('角色');
    await activate(page.getByRole('link', { name: '新建角色', exact: true }));
    await page.getByLabel('名称', { exact: true }).fill('林舟');
    await page.getByLabel('人物简介', { exact: true }).fill('守着雾港灯塔，等待来信。');
    await activate(page.getByRole('button', { name: '添加条目', exact: true }));
    const entry = page.locator('[data-entry]').first();
    await entry.getByPlaceholder('条目标签').fill('外貌与来历');
    await entry.locator('textarea').fill('灰色外衣，声音低缓。');
    await entry.getByLabel('语义角色').selectOption('visual_ref');
    await activate(entry.getByRole('button', { name: '+ 图片', exact: true }));
    const portrait = await operation(page, 'asset.import', () => entry.locator('input[type="file"]').setInputFiles(files.png));
    await imagesLoaded(entry.locator('img'));
    await activate(entry.getByRole('button', { name: '+ 音频', exact: true }));
    const voice = await operation(page, 'asset.import', () => entry.locator('input[type="file"][accept*="audio"]').setInputFiles(files.audio));
    await activate(entry.getByRole('button', { name: '+ 引用', exact: true }));
    await entry.getByLabel('查找资料', { exact: true }).fill('雾港航海日志');
    await activate(entry.getByRole('button', { name: '选择雾港航海日志，修订 1', exact: true }));
    assert.equal(await entry.getByLabel('资料 ID', { exact: true }).count(), 0);
    await screenshot(page, size, 'ux-character-upload');
    const hero = await operation(page, 'character.create', () => page.getByRole('button', { name: '保存', exact: true }).click());
    await page.waitForURL(`**/characters/${hero.characterId}`);
    await page.reload();
    await editor.getByRole('link', { name: '雾港航海日志', exact: true }).waitFor();
    await imagesLoaded(editor.locator('img'));
    await editor.locator('audio').evaluate(audio => audio.load());
    await page.waitForFunction(() => document.querySelector('[data-col="editor"] audio')?.readyState >= 2);
    await phonePane();
    await editor.getByRole('heading', { name: '林舟', exact: true }).scrollIntoViewIfNeeded();
    await screenshot(page, size, 'ux-character-upload');
    const character = await invoke('character.read', { characterId: hero.characterId });
    const blocks = character.entries.flatMap(e => e.blocks);
    assert.ok(blocks.some(b => b.type === 'image' && b.assetId === portrait.assetId));
    assert.ok(blocks.some(b => b.type === 'audio' && b.assetId === voice.assetId));
    assert.ok(blocks.some(b => b.type === 'reference' && b.id === source.sourceId && b.revision === 1));

    // 6. Boolean and integer values stay typed after a reload.
    await page.goto(`${projectPath}&tab=facts`);
    for (const [note, kind, value] of [['灯塔已经点亮', 'boolean', true], ['距离归航的天数', 'integer', 7]]) {
      await activate(page.getByRole('button', { name: '添加故事事实', exact: true }));
      await page.getByLabel('事实说明', { exact: true }).fill(note);
      if (kind === 'boolean') {
        const toggle = page.getByRole('switch');
        if (await toggle.getAttribute('aria-checked') !== 'true') await activate(toggle);
      } else {
        await activate(page.getByLabel('值的类型', { exact: true }));
        await activate(page.getByRole('menuitemradio', { name: '数字', exact: true }));
        await page.getByLabel('事实的值', { exact: true }).fill(String(value));
      }
      await operation(page, 'story.fact.set', () => page.getByRole('button', { name: '保存事实', exact: true }).click());
      await page.getByRole('button', { name: '添加故事事实', exact: true }).waitFor();
    }
    await page.reload();
    for (const note of ['灯塔已经点亮', '距离归航的天数']) await page.getByText(note, { exact: true }).waitFor();
    const facts = (await invoke('story.fact.list', { projectId: project.projectId })).items;
    assert.deepEqual(facts.map(f => [f.valueType, f.value]).sort(), [['boolean', true], ['integer', 7]]);

    // 7. First scene, first prose and adoption are all discoverable pointer actions.
    await tab('概览与章节');
    await activate(page.getByRole('button', { name: '新建章节', exact: true }));
    await page.getByLabel('章节名称').fill('第一章');
    const chapter = await operation(page, 'chapter.create', () => page.getByRole('dialog').getByRole('button', { name: '创建', exact: true }).click());
    await page.waitForURL(`**/chapters/${chapter.chapterId}`);
    const scene = await operation(page, 'chapter.scene.create', () => page.getByRole('button', { name: '在这一章新建一幕', exact: true }).click());
    await page.waitForURL(`**/scenes/${scene.sceneId}`);
    await activate(page.getByRole('button', { name: '开始写第一稿', exact: true }));
    const prose = '雾慢慢退去。林舟提着灯，走向码头尽头。';
    const draft = await operation(page, 'draft.create', () => page.locator('.prose-sth[contenteditable="true"]').fill(prose));
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] h1 [role="status"]'));
    assert.equal((await invoke('draft.read', { draftId: draft.draftId })).body, prose);
    const panelButton = page.getByRole('button', { name: '本稿面板', exact: true });
    if (await panelButton.getAttribute('aria-pressed') !== 'true') await activate(panelButton);
    const panel = page.locator('[data-col="panel"]');
    await activate(panel.getByRole('button', { name: '编辑本幕角色与地点', exact: true }));
    await phonePane('panel');
    await activate(panel.getByRole('button', { name: '编辑本幕设定', exact: true }));
    await activate(panel.getByRole('button', { name: '勾选添加角色', exact: true }));
    await activate(page.getByRole('menuitemcheckbox', { name: '林舟', exact: true }));
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached' });
    await activate(panel.getByRole('button', { name: '勾选添加实体', exact: true }));
    await activate(page.getByRole('menuitemcheckbox', { name: '旧灯塔', exact: true }));
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached' });
    await operation(page, 'scene.revise', () => panel.getByRole('button', { name: '保存设定', exact: true }).click());
    await panel.getByText('本幕设定已保存。', { exact: true }).waitFor();
    if (size === 'mobile') await activate(panel.getByRole('button', { name: '返回正文', exact: true }));
    await activate(page.getByRole('button', { name: '采用此稿', exact: true }));
    await page.getByRole('alertdialog').waitFor();
    await operation(page, 'scene.adopt', () => page.getByRole('alertdialog').getByRole('button', { name: '采用', exact: true }).click());
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    const adopted = await invoke('scene.read', { sceneId: scene.sceneId });
    assert.equal(adopted.adopted.draftId, draft.draftId);
    assert.equal(adopted.adopted.revision, draft.revision);
    assert.equal(adopted.adopted.body, prose);
    assert.equal(adopted.characters[0].characterId, hero.characterId);
    assert.equal(adopted.entities[0].entityId, entity.entityId);

    // 8. Chinese diagnostics link to the precise editing tab, and both command modes copy exactly.
    await page.goto(`${projectPath}&tab=export`);
    await phonePane();
    const pack = await operation(page, 'export.pack.snapshot', () => page.getByRole('button', { name: '检查导出包', exact: true }).click());
    assert.equal(await page.locator('[data-content-sha]').textContent(), pack.contentSha256);
    assert.match(pack.contentSha256, /^[a-f0-9]{64}$/);
    for (const [key, count] of Object.entries(pack.counts)) {
      const row = page.locator(`[data-pack-count="${key}"]`);
      assert.equal(Number(await row.locator('dd').textContent()), count);
      assert.match(await row.locator('dt').textContent(), /[\u4e00-\u9fff]/);
    }
    assert.equal(pack.counts.adoptedScenes, 1); assert.equal(pack.counts.facts, 2);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    for (const [mode, prefix] of [['Docker（9321 容器）', 'docker compose exec -T web'], ['本机源码', 'npm run export:pack --']]) {
      await activate(page.getByRole('button', { name: mode, exact: true }));
      const command = await page.locator('[data-export-command]').textContent();
      assert.ok(command.startsWith(prefix)); assert.ok(command.includes(project.projectId));
      await activate(page.getByRole('button', { name: '复制命令', exact: true }));
      await page.getByText('命令已复制', { exact: true }).waitFor();
      // Windows normalizes plain clipboard text to CRLF; every command character still matches.
      assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), command);
    }
    const fix = page.getByRole('link', { name: '去补充：角色缺少外貌约束', exact: true });
    assert.equal(await fix.getAttribute('href'), `/projects/${project.projectId}?step=cast&focusKind=character&focusId=${hero.characterId}`);
    await activate(fix);
    await page.waitForURL(`**/projects/${project.projectId}?step=cast&focusKind=character&focusId=${hero.characterId}`);
    await page.getByLabel('外貌 / 材质硬约束').waitFor();
    await assertFitsViewport(page);
    await page.close();
  });
}
