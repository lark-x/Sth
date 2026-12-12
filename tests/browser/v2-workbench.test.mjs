import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startService, screenshot, assertFitsViewport } from './harness.mjs';
import { client, mediaFiles, operation, imagesLoaded } from './v2-fixture.mjs';
import { pairPersonalClient } from './personal-api.mjs';
import { formatPackDiagnostic } from '../../frontend/lib/humanize.ts';
import { parsePath, workbenchStep } from '../../frontend/router.ts';

test('v2 routes: explicit steps, old tabs, encoded repair targets and malformed paths', () => {
  for (const [tab, step] of [['overview', 'world'], ['bible', 'world'], ['facts', 'canon'], ['export', 'export']]) {
    assert.equal(workbenchStep(null, tab), step);
    assert.equal(workbenchStep('story', tab), 'story');
  }
  assert.equal(workbenchStep('invalid'), 'world');
  for (const [code, kind, step] of [['missing_style_bible', 'project', 'world'], ['character_missing_visual_ref', 'character', 'cast'], ['missing_entity_slug', 'entity', 'cast'], ['scene_missing_adopted_draft', 'scene', 'story'], ['unresolved_open_questions', 'project', 'canon']]) {
    const href = formatPackDiagnostic({ code, resourceKind: kind, resourceId: '中文/id', message: '' }, { projectId: '中文/id' }).href;
    const parsed = parsePath(href);
    assert.equal(parsed.invalid, false); assert.equal(parsed.id, '中文/id');
    assert.equal(new URLSearchParams(parsed.search).get('step'), step);
  }
  assert.equal(parsePath('/recent/extra').invalid, true);
});

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`v2 workbench: ${size} full author journey, persistence, pairing and in-project repair`, async t => {
    const origin = await startService(t), invoke = client(origin), files = await mediaFiles(t);
    const browser = await chromium.launch({ channel: 'msedge' });
    t.after(() => browser.close());
    const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: size === 'mobile' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [], violations = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.exposeFunction('__v2Csp', detail => violations.push(detail));
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => {
      void window.__v2Csp({ directive: e.violatedDirective, blocked: e.blockedURI });
    }));
    t.after(async () => {
      try { assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'zero console errors and CSP violations'); }
      finally { await context.close(); }
    });
    const activate = locator => size === 'mobile' ? locator.tap() : locator.click();
    const nav = page.getByRole('navigation', { name: '作品审阅流程' });
    const step = async (id, name) => {
      await activate(nav.getByRole('button', { name: new RegExp(name) }));
      await page.waitForURL(url => url.searchParams.get('step') === id);
      assert.match(await nav.locator('[aria-current="step"]').textContent(), new RegExp(name));
      await assertFitsViewport(page);
    };
    const saveCast = () => activate(page.getByRole('button', { name: '保存修改', exact: true }));
    const cardForm = page.getByRole('form', { name: '编辑角色与设定' });
    async function returnCastList() {
      if (size === 'mobile') await activate(page.getByRole('button', { name: '返回列表', exact: true }));
    }
    async function topShot(name) {
      await page.locator('[data-workbench-body]').evaluate(el => el.scrollTo({ top: 0 }));
      await screenshot(page, size, name);
    }

    await page.goto('/home');
    await page.getByRole('heading', { name: '从一个想法，走到一部作品' }).waitFor();
    assert.equal(await page.getByRole('heading', { level: 3 }).count(), 3);
    assert.match(await page.getByRole('button', { name: '新建第一个作品' }).getAttribute('class'), /bg-primary/);
    const primary = await page.getByRole('button', { name: '新建第一个作品' }).evaluate(el => {
      const s = getComputedStyle(el);
      return { foreground: s.color, background: s.backgroundColor, size: s.fontSize };
    });
    assert.equal(primary.foreground, 'rgb(255, 254, 250)', 'solid action keeps paper-colored text after token merging');
    assert.equal(primary.background, 'rgb(32, 55, 71)');
    assert.equal(primary.size, '14px', 'text-ui is a font size, independent from foreground color');
    await screenshot(page, size, 'v2-home-empty');
    await activate(page.getByRole('button', { name: '配对 AI 助手', exact: true }));
    const dialog = page.getByRole('dialog');
    const codeResponse = page.waitForResponse(r => r.url().endsWith('/api/web/connections/code'));
    await activate(dialog.getByRole('button', { name: '生成 10 分钟连接码' }));
    const issued = await (await codeResponse).json();
    assert.ok(Date.parse(issued.expiresAt) - Date.now() > 9 * 60 * 1000);
    assert.ok(Date.parse(issued.expiresAt) - Date.now() <= 10 * 60 * 1000);
    assert.equal(await dialog.getByLabel('本次连接码').inputValue(), issued.code);
    await activate(dialog.getByRole('button', { name: '复制指令：从设定开始' }));
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /我的第一部作品.*视觉圣经/);
    await pairPersonalClient(origin, issued.code);
    await activate(dialog.getByRole('button', { name: '刷新状态', exact: true }));
    await dialog.getByText('AI 已连接 (1)', { exact: true }).waitFor();
    await activate(dialog.getByRole('button', { name: '关闭', exact: true }));
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('banner', { name: '工作台顶栏' }).getByRole('button', { name: 'AI 已连接 (1)' }).waitFor();

    await activate(page.getByRole('button', { name: '新建第一个作品' }));
    await dialog.getByLabel('作品名称').fill('雾港来信');
    const project = await operation(page, 'project.create', () => dialog.getByLabel('作品名称').press('Enter'));
    const projectPath = `/projects/${project.projectId}`;
    await page.waitForURL(`**${projectPath}?step=world`);
    assert.equal(await nav.getByRole('button').count(), 6);
    await page.getByLabel('作品简介', { exact: true }).fill('雾港的守灯人，在潮汐里寻找一封迟到的信。');
    await page.getByLabel('审美基调', { exact: true }).fill('温润纸感，克制的海港水彩。');
    await page.getByLabel('色板关键词', { exact: true }).fill('雾蓝\n暖纸白');
    const master = await operation(page, 'asset.import', () => page.locator('input[type="file"]').setInputFiles(files.png));
    await imagesLoaded(page.getByRole('list', { name: '已选视觉母图' }).locator('img'));
    await operation(page, 'project.profile.revise', () => activate(page.getByRole('button', { name: '保存修改', exact: true })));
    await page.getByText('已保存 · 修订 1', { exact: true }).waitFor();
    const profile = await invoke('project.profile.read', { projectId: project.projectId });
    assert.deepEqual(profile.styleBible.masterAssetIds, [master.assetId]);
    assert.deepEqual(profile.styleBible.paletteKeywords, ['雾蓝', '暖纸白']);
    await topShot('v2-world');
    await activate(page.getByRole('button', { name: '下一步：审阅人物与地点' }));
    await page.waitForURL(`**${projectPath}?step=cast`);

    await activate(page.getByRole('complementary', { name: '作品角色与设定名单' }).getByRole('button', { name: '新建角色', exact: true }));
    await page.getByLabel('名称（必填）').fill('林舟');
    await page.getByLabel('人物简介', { exact: true }).fill('守着雾港灯塔，等待来信。');
    const portrait = await operation(page, 'asset.import', () => page.locator('input[type="file"][accept*="image"]').setInputFiles(files.png));
    const voice = await operation(page, 'asset.import', () => page.locator('input[type="file"][accept*="audio"]').setInputFiles(files.audio));
    await page.getByLabel('外貌 / 材质硬约束').fill('灰色外衣，左眼下有一颗痣，旧银耳环。');
    await activate(page.getByRole('button', { name: '记一条笔记' }));
    await cardForm.getByLabel('标题', { exact: true }).fill('不肯离港的理由');
    await cardForm.getByLabel('内容', { exact: true }).fill('每天黄昏都去旧码头等信。');
    const hero = await operation(page, 'character.create', saveCast);
    await page.getByText('已保存 · 修订 1', { exact: true }).waitFor();
    assert.equal(await cardForm.getByRole('button', { name: '编辑', exact: true }).count(), 0);
    assert.equal(await cardForm.getByRole('button', { name: /添加条目|添加块/ }).count(), 0);
    await imagesLoaded(page.getByRole('list', { name: '已选视觉参考图' }).locator('img'));
    await page.locator('audio').first().evaluate(el => el.load());
    await page.waitForFunction(() => document.querySelector('audio')?.readyState >= 2);
    await topShot('v2-cast-4card');
    await page.reload();
    await activate(page.getByRole('list', { name: '可审阅条目' }).getByRole('button', { name: /林舟/ }));
    assert.equal(await page.getByLabel('外貌 / 材质硬约束').inputValue(), '灰色外衣，左眼下有一颗痣，旧银耳环。');
    assert.equal(await cardForm.getByLabel('内容', { exact: true }).inputValue(), '每天黄昏都去旧码头等信。');
    const savedHero = await invoke('character.read', { characterId: hero.characterId });
    assert.deepEqual(savedHero.entries, hero.entries, 'card mapping persists losslessly');
    const blocks = savedHero.entries.flatMap(e => e.blocks);
    assert.ok(blocks.some(b => b.assetId === portrait.assetId));
    assert.ok(blocks.some(b => b.assetId === voice.assetId));

    // Preserve explicit unsaved card edits across steps, without silently publishing them.
    await page.getByLabel('人物简介', { exact: true }).fill('未保存的守灯人简介');
    await step('world', '世界与画风');
    await step('cast', '人物与地点');
    await activate(page.getByRole('list', { name: '可审阅条目' }).getByRole('button', { name: /林舟/ }));
    assert.equal(await page.getByLabel('人物简介', { exact: true }).inputValue(), '未保存的守灯人简介');
    assert.equal((await invoke('character.read', { characterId: hero.characterId })).persona, hero.persona);
    await operation(page, 'character.revise', saveCast);
    await returnCastList();
    await activate(page.getByRole('button', { name: /^地点与物品/ }));
    const entities = [];
    for (const [name, summary] of [['雾港', '潮汐环绕的港湾。'], ['旧灯塔', '照亮归港航道的旧灯塔。']]) {
      await activate(page.getByRole('complementary', { name: '作品角色与设定名单' }).getByRole('button', { name: '新建设定', exact: true }));
      await page.getByLabel('名称（必填）').fill(name);
      await page.getByLabel('一句话设定简介').fill(summary);
      entities.push(await operation(page, 'entity.create', saveCast));
      await page.getByText('已保存 · 修订 1', { exact: true }).waitFor();
      if (name === '雾港') await returnCastList();
    }
    await page.getByLabel('目标实体').selectOption(entities[0].entityId);
    await operation(page, 'entity.relation.add', () => activate(page.getByRole('button', { name: '添加关系' })));
    assert.equal((await invoke('entity.relation.list', { entityId: entities[1].entityId })).items.length, 1);

    await step('story', '章节与正文');
    await activate(page.getByRole('button', { name: '新建第一章' }));
    await page.getByLabel('章节标题').fill('第一章 · 抵达');
    const chapter = await operation(page, 'chapter.create', () => page.getByLabel('章节标题').press('Enter'));
    assert.equal(new URL(page.url()).pathname, projectPath);
    const scene = await operation(page, 'chapter.scene.create', () => activate(page.getByRole('button', { name: '在第一章 · 抵达加一幕' })));
    await page.getByLabel('本幕标题').fill('第一幕 · 雾中来信');
    await operation(page, 'scene.revise', () => page.getByLabel('本幕标题').press('Tab'));
    const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
    assert.equal(await prose.getAttribute('contenteditable'), 'true');
    const body = '雾慢慢退去。林舟提着灯，走向码头尽头。\n\n潮水送来一封没有署名的信。';
    const draft = await operation(page, 'draft.create', () => prose.fill(body));
    await page.getByText('已自动保存', { exact: true }).waitFor();
    assert.equal((await invoke('draft.read', { draftId: draft.draftId })).body, body);
    assert.equal(await page.getByText('候选 1', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('group', { name: '正文版本' }).count(), 0);
    await activate(page.getByRole('button', { name: '本幕设定', exact: true }));
    const drawer = page.getByRole('complementary', { name: '本幕设定' });
    assert.equal(await drawer.getByRole('tab').count(), 3);
    await activate(drawer.getByRole('button', { name: '编辑本幕设定', exact: true }));
    for (const [trigger, name] of [['勾选添加角色', '林舟'], ['勾选添加实体', '旧灯塔']]) {
      await activate(drawer.getByRole('button', { name: trigger, exact: true }));
      await activate(page.getByRole('menuitemcheckbox', { name, exact: true }));
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'detached' });
    }
    await operation(page, 'scene.revise', () => activate(drawer.getByRole('button', { name: '保存设定', exact: true })));
    await drawer.getByText('本幕设定已保存。', { exact: true }).waitFor();
    await activate(drawer.getByRole('button', { name: '返回正文', exact: true }));
    await activate(page.getByRole('button', { name: '定稿采用', exact: true }));
    await page.getByRole('alertdialog', { name: '确认定稿采用' }).waitFor();
    const adopted = await operation(page, 'scene.adopt', () => activate(page.getByRole('button', { name: '确认采用', exact: true })));
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    assert.equal(adopted.adopted.draftId, draft.draftId);
    assert.equal(adopted.characters[0].characterId, hero.characterId);
    assert.equal(adopted.entities[0].entityId, entities[1].entityId);
    await page.getByRole('region', { name: '章节与正文编辑器' }).getByText('已定稿', { exact: true }).waitFor();
    await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: adopted.revision, title: 'AI 对照稿', body: '潮水退去时，灯塔先收到了回信。' });
    await activate(page.getByRole('button', { name: '刷新版本', exact: true }));
    await page.getByRole('group', { name: '正文版本' }).getByRole('button', { name: '版本 2', exact: true }).waitFor();
    await activate(page.getByRole('button', { name: '并排对比', exact: true }));
    await page.getByLabel('版本 2正文，只读').waitFor();
    await page.keyboard.press('Escape');
    await prose.waitFor();
    await topShot('v2-story');
    await step('cast', '人物与地点');
    await activate(page.getByRole('button', { name: '关系图', exact: true }));
    const graph = page.getByRole('dialog', { name: '人物与地点关系图' });
    await graph.getByLabel('关系图中心').selectOption(hero.characterId);
    await graph.getByText('同场 1 幕').first().waitFor();
    await screenshot(page, size, 'cast-map');
    await page.keyboard.press('Escape');
    await graph.waitFor({ state: 'detached' });
    await step('gallery', '素材画廊');
    const preview = page.getByRole('button', { name: /^大图预览：/ }).first();
    await preview.waitFor();
    await page.getByLabel('搜索画廊').fill('无此图片');
    assert.equal(await preview.count(), 0);
    await page.getByLabel('搜索画廊').fill('');
    await activate(preview);
    await page.getByRole('dialog').locator('img').waitFor();
    await screenshot(page, size, 'preview-image');
    await activate(page.getByRole('button', { name: '设为封面', exact: true }));
    await page.getByText('已设为本浏览器的作品封面。').waitFor();
    assert.equal(await page.evaluate(id => localStorage.getItem('sth.cover.v1.' + id), project.projectId), master.assetId);
    await step('world', '世界与画风');
    await page.getByRole('heading', { name: '雾港来信', exact: true }).first().waitFor();
    await activate(page.getByRole('button', { name: 'AI 动态', exact: true }));
    await page.getByRole('dialog', { name: 'AI 创作动态' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    const proposal = await invoke('decision.propose', { projectId: project.projectId, title: '灯塔遵循潮汐', body: '灯塔只在退潮时点亮，所有归信都经由海雾送达。' });
    const question = await invoke('question.save', { projectId: project.projectId, title: '灯塔什么时候点亮？', body: '确认点灯的时机。' });
    await step('canon', '拍板与事实');
    await nav.getByLabel('1 条待确认提案').waitFor();
    const confirmed = await operation(page, 'decision.confirm', () => activate(page.getByRole('button', { name: /^确认生效：灯塔遵循潮汐/ })));
    assert.equal(confirmed.status, 'confirmed'); assert.equal(confirmed.decisionId, proposal.decisionId);
    await activate(page.getByRole('button', { name: '关联已确认决定：灯塔什么时候点亮？' }));
    await activate(page.getByRole('menuitemradio', { name: '灯塔遵循潮汐 · 修订 2' }));
    const resolved = await operation(page, 'question.resolve', () => activate(page.getByRole('button', { name: '标记已解决：灯塔什么时候点亮？' })));
    assert.equal(resolved.questionId, question.questionId); assert.equal(resolved.status, 'resolved');
    await activate(page.getByRole('button', { name: '添加故事事实', exact: true }));
    await page.getByLabel('事实说明', { exact: true }).fill('灯塔已经点亮');
    if (await page.getByRole('switch').getAttribute('aria-checked') !== 'true') await activate(page.getByRole('switch'));
    const fact = await operation(page, 'story.fact.set', () => activate(page.getByRole('button', { name: '保存事实', exact: true })));
    assert.equal(fact.value, true);
    await page.getByRole('button', { name: '添加故事事实', exact: true }).waitFor();
    await topShot('v2-canon');

    const visitor = await invoke('character.create', { projectId: project.projectId, name: '待补画面的访客', persona: 'AI 新增的人物，等待作者补充参考图。' });
    const latestScene = await invoke('scene.read', { sceneId: scene.sceneId });
    await invoke('scene.revise', { sceneId: scene.sceneId, expectedRevision: latestScene.revision, characters: [...latestScene.characters.map(({ characterId, revision }) => ({ characterId, revision })), { characterId: visitor.characterId, revision: visitor.revision }] });
    await step('export', '导出');
    await page.locator('[data-content-sha]').waitFor();
    assert.equal(await page.getByRole('list', { name: '发布就绪清单' }).locator('li').count(), 5);
    await topShot('v2-export');
    for (const [name, prefix] of [['Docker 容器（9321）', 'docker compose exec -T web'], ['本机源码目录', 'npm run export:pack --']]) {
      await activate(page.getByRole('button', { name, exact: true }));
      const command = await page.locator('[data-export-command]').textContent();
      assert.ok(command.startsWith(prefix)); assert.ok(command.includes(project.projectId));
      await activate(page.getByRole('button', { name: '复制命令', exact: true }));
      await page.getByText('已复制', { exact: true }).waitFor();
      assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), command);
    }
    await activate(page.getByRole('button', { name: '去补充：角色缺少视觉母图', exact: true }).last());
    await page.waitForURL(url => url.pathname === projectPath && url.searchParams.get('step') === 'cast');
    await page.getByLabel('名称（必填）').waitFor();
    assert.equal(await page.getByLabel('名称（必填）').inputValue(), '待补画面的访客');
    assert.equal(await page.locator('[data-pane]').count(), 0, 'repair stays inside workbench');

    // Back/forward and old tab bookmarks remain route-driven.
    await page.goBack();
    await page.locator('[data-export-step]').waitFor();
    await page.goForward();
    await page.getByLabel('名称（必填）').waitFor();
    for (const [tab, label] of [['overview', '世界与画风'], ['bible', '世界与画风'], ['facts', '拍板与事实'], ['export', '导出']]) {
      await page.goto(`${projectPath}?tab=${tab}`);
      await nav.locator('[aria-current="step"]').filter({ hasText: label }).waitFor();
    }
    await activate(page.getByRole('link', { name: 'Sth · 返回首页' }));
    await page.waitForURL(url => url.pathname === '/' && !url.search);
    await page.locator('[data-today-page]').waitFor();
    // 「今天」不挂资产馆侧栏：从「我的作品」进入资产馆，再打开旧版作品总览。
    await activate(page.locator('[data-today-section="projects"]').getByRole('button', { name: '打开资产馆：雾港来信', exact: true }));
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('projectId') === project.projectId);
    await page.locator('[data-vault-page]').waitFor();
    if (size === 'mobile') await activate(page.getByRole('button', { name: '打开导航菜单' }));
    await activate(page.getByRole('button', { name: '更多工具', exact: true }));
    await activate(page.getByRole('menuitem', { name: '作品总览', exact: true }));
    await page.waitForURL('**/home');
    await page.getByText(/已就绪 \d \/ 5 步/).waitFor();
    await page.getByRole('button', { name: '进入工作台：雾港来信' }).waitFor();
    await screenshot(page, size, 'v2-home-cards');
    await activate(page.getByRole('button', { name: '进入工作台：雾港来信' }));
    await page.getByLabel('作品简介', { exact: true }).waitFor();

    // A project switch preserves unsaved world edits and selects the new identity.
    await page.getByLabel('作品简介', { exact: true }).fill('尚未保存的世界简介');
    await activate(page.getByRole('button', { name: '新建作品', exact: true }));
    await dialog.getByLabel('作品名称').fill('第二个世界');
    const second = await operation(page, 'project.create', () => dialog.getByLabel('作品名称').press('Enter'));
    await page.waitForURL(`**/projects/${second.projectId}?step=world`);
    await page.getByLabel('切换作品').selectOption(project.projectId);
    await page.getByLabel('作品简介', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('作品简介', { exact: true }).inputValue(), '尚未保存的世界简介');
    await activate(page.getByRole('button', { name: '还原', exact: true }));
    if (size === 'mobile') {
      await step('cast', '人物与地点');
      await activate(page.getByRole('list', { name: '可审阅条目' }).getByRole('button', { name: /林舟/ }));
      await topShot('v2-workbench');
      const small = await page.locator('[data-workbench] button, [data-workbench] select, [data-workbench] a').evaluateAll(elements => elements.flatMap(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44) ? [{ text: el.textContent, width: r.width, height: r.height }] : [];
      }));
      assert.deepEqual(small, [], 'phone controls are at least 44px');
      assert.ok(await nav.evaluate(el => {
        const row = el.getBoundingClientRect();
        const buttons = [...el.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return buttons.length === 6 && el.scrollWidth <= el.clientWidth + 1 && Math.abs(row.bottom - innerHeight) < 2
          && buttons.every(b => b.top === buttons[0].top && b.left >= 0 && b.right <= innerWidth);
      }), 'all six mobile tabs fit the bottom row without scrolling');
    }
    await assertFitsViewport(page);
    await activate(page.getByRole('button', { name: '更多工具', exact: true }));
    assert.equal(await page.getByRole('menuitem').count(), 8);
    await activate(page.getByRole('menuitem', { name: '最近写过（旧版写作页）', exact: true }));
    await page.waitForURL('**/recent');
    await page.getByRole('heading', { name: '最近写过', exact: true }).waitFor();
    if (size === 'mobile') await activate(page.getByRole('button', { name: '返回资料库', exact: true }));
    await activate(page.getByRole('link', { name: '← 返回工作台' }));
    await page.waitForURL(url => url.pathname === '/' && !url.search);
    await page.locator('[data-today-page]').waitFor();
    assert.equal((await invoke('chapter.read', { chapterId: chapter.chapterId })).sceneCount, 1);
    await page.close();
  });
}
