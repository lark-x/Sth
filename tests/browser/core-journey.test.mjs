// 核心端到端主链路：桌面 (1280×800) 与手机 (390×844) 覆盖今天→世界→人物→正文→画廊→拍板→导出全流程与视口/CSP 底线。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openContext, screenshot, startService } from './harness.mjs';
import { imagesLoaded, mediaFiles, operation, webInvoke } from './writing-fixture.mjs';

for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`核心工作台主链路（${size}）：速记、世界与画风、正文采稿对比、人物、画廊、拍板与导出`, async t => {
    const origin = await startService(t);
    const invoke = webInvoke(origin);
    const files = await mediaFiles(t);
    const { page } = await openContext(t, origin, viewport, {
      permissions: ['clipboard-read', 'clipboard-write'],
      timeoutMs: 10_000,
    });
    const activate = (locator) => (size === 'mobile' ? locator.tap() : locator.click());

    const openProjectNav = async () => {
      if (size === 'mobile') {
        // Deep editors return to their list/tree, then back to the Project Hub.
        const backToList = page.getByRole('button', { name: '返回列表', exact: true });
        if (await backToList.isVisible().catch(() => false)) {
          await activate(backToList);
        }
        const backToTree = page.getByRole('button', { name: '章节', exact: true });
        if (await backToTree.isVisible().catch(() => false)) {
          await activate(backToTree);
        }
        const hub = page.locator('[data-project-hub]');
        if (!(await hub.isVisible().catch(() => false))) {
          const backToHub = page.getByRole('button', { name: '返回', exact: true });
          if (await backToHub.isVisible().catch(() => false)) {
            await activate(backToHub);
          }
        }
        await hub.waitFor();
        return hub;
      }
      return page.locator('[data-studio-sidebar]').getByRole('navigation', { name: '作品审阅流程' });
    };

    const goStep = async (id, labelRegex) => {
      const nav = await openProjectNav();
      if (size === 'mobile' && ['world', 'gallery', 'export'].includes(id)) {
        const tools = nav.getByRole('button', { name: '作品工具', exact: true });
        if ((await tools.getAttribute('aria-expanded')) !== 'true') await activate(tools);
      }
      await activate(size === 'mobile' ? nav.locator(`[data-hub-step="${id}"]`) : nav.getByRole('button', { name: labelRegex }));
      await page.waitForURL((url) => url.searchParams.get('step') === id);
      await assertFitsViewport(page);
    };

    // 1. 今天首页：随手记与新建作品
    await page.goto('/');
    await page.locator('[data-today-page]').waitFor();
    if (size === 'mobile') {
      await page.locator('[data-today-section="records"][aria-busy="false"]').waitFor({ state: 'attached' });
      await screenshot(page, 'mobile', 'today-start');
      const trigger = page.locator('[data-today-composer-trigger]');
      const triggerBox = await trigger.boundingBox();
      const tabs = await page.locator('[data-mobile-tabbar]').boundingBox();
      assert.ok(triggerBox.y + triggerBox.height <= tabs.y + 1);
      assert.equal(await page.getByRole('button', { name: '打开导航' }).count(), 0);
      await page.getByRole('button', { name: '设置', exact: true }).waitFor();
      await activate(trigger);
      const composer = page.locator('[data-today-composer]');
      await composer.waitFor();
      const noteInput = composer.getByLabel('随手记一笔');
      await noteInput.waitFor();
      await noteInput.fill('涨潮前的风向变化。');
      await operation(page, 'diary.create', () => noteInput.press('ControlOrMeta+Enter'));
      await composer.waitFor({ state: 'detached' });
    } else {
      const noteInput = page.getByLabel('随手记一笔');
      await noteInput.fill('涨潮前的风向变化。');
      await operation(page, 'diary.create', () => noteInput.press('ControlOrMeta+Enter'));
    }
    await assertFitsViewport(page);

    if (size === 'mobile') await activate(page.locator('[data-mobile-tabbar]').getByRole('button', { name: '作品' }));
    const newProjectBtn = size === 'mobile'
      ? page.locator('[data-books-page]').getByRole('button', { name: '新建作品', exact: true })
      : page.locator('[data-studio-rail]').getByRole('button', { name: '新建作品', exact: true });
    await activate(newProjectBtn);
    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel('作品名称').fill('雾港来信');
    const project = await operation(page, 'project.create', () => createDialog.getByLabel('作品名称').press('Enter'));
    await page.waitForURL(`**/projects/${project.projectId}?step=world`);

    // 2. 世界与画风：独立作品不出现「恢复沿用上级」，上传母图与保存
    if (size === 'mobile') {
      await page.locator('[data-world-mobile-readonly]').waitFor();
      await activate(page.getByRole('button', { name: '在手机上临时编辑', exact: true }));
    }
    await page.getByLabel('作品简介', { exact: true }).fill('守灯人在潮汐里找回旧信。');
    await page.getByLabel('审美基调', { exact: true }).fill('胶片海雾质感。');
    await page.getByLabel('色板关键词', { exact: true }).fill('雾蓝\n暖纸白');
    assert.equal(await page.getByRole('button', { name: /恢复沿用上级/ }).count(), 0);
    const master = await operation(page, 'asset.import', () => page.locator('input[type="file"]').setInputFiles(files.png));
    await imagesLoaded(page.getByRole('list', { name: '已选视觉母图' }).locator('img'));
    await operation(page, 'project.profile.revise', () => activate(page.getByRole('button', { name: '保存修改', exact: true })));
    const profile = await invoke('project.profile.read', { projectId: project.projectId });
    assert.deepEqual(profile.styleBible.masterAssetIds, [master.assetId]);

    // 3. 人物与地点：创建角色并校验移动端标题宽度 >= 150px
    await goStep('cast', /人物与地点/);
    const castForm = page.getByRole('form', { name: '编辑角色与设定' });
    await activate(page.getByRole('complementary', { name: '作品角色与设定名单' }).getByRole('button', { name: '新建角色', exact: true }));
    await castForm.getByLabel('名称（必填）').fill('林舟');
    await castForm.getByLabel('人物简介', { exact: true }).fill('北港测绘员。');
    await operation(page, 'asset.import', () => castForm.locator('input[type="file"][accept*="image"]').setInputFiles(files.png));
    await castForm.getByLabel('外貌 / 材质硬约束').fill('旧呢大衣，左眼下有痣。');
    const hero = await operation(page, 'character.create', () => activate(castForm.getByRole('button', { name: '保存修改', exact: true })));
    if (size === 'mobile') {
      const nameBox = await castForm.getByLabel('名称（必填）').boundingBox();
      assert.ok(nameBox && nameBox.width >= 150, `mobile cast name width (${nameBox?.width}) >= 150px`);
      await activate(page.getByRole('button', { name: '返回列表', exact: true }));
    }
    await activate(page.getByRole('button', { name: /^地点与物品/ }));
    await activate(page.getByRole('complementary', { name: '作品角色与设定名单' }).getByRole('button', { name: '新建设定', exact: true }));
    await castForm.getByLabel('名称（必填）').fill('旧灯塔');
    await castForm.getByLabel('一句话设定简介').fill('礁石尽头的八角石塔。');
    const lighthouse = await operation(page, 'entity.create', () => activate(castForm.getByRole('button', { name: '保存修改', exact: true })));

    // 4. 章节与正文：章/空章目录树、写稿、本幕设定关联、采用、对比与主题、手机底栏净空
    await goStep('story', /章节与正文/);
    await activate(page.getByRole('button', { name: '新建第一章' }));
    await page.getByLabel('章节标题').fill('第一章 · 抵达');
    const firstChapter = await operation(page, 'chapter.create', () => page.getByLabel('章节标题').press('Enter'));
    await invoke('chapter.create', { projectId: project.projectId, title: '第二章 · 空章' });
    await operation(page, 'chapter.list', () => activate(page.getByRole('button', { name: '刷新目录', exact: true })));
    const scene = await operation(page, 'chapter.scene.create', () => activate(page.getByRole('button', { name: '在第一章 · 抵达加一幕' })));

    const prose = page.getByRole('textbox', { name: '本幕正文', exact: true });
    const body = Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 段：雾从海堤外侧漫进来，灯塔亮着。`).join('\n\n');
    const draft = await operation(page, 'draft.create', () => prose.fill(body));
    if (size === 'mobile') {
      await activate(page.getByRole('button', { name: '完成编辑', exact: true }));
    }

    if (size === 'mobile') {
      await screenshot(page, 'mobile', 'manuscript');
      assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
      await activate(page.getByRole('button', { name: '专注写作', exact: true }));
      assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
      await activate(page.getByRole('button', { name: '退出专注', exact: true }));
    }
    await activate(page.getByRole('button', { name: '本幕设定', exact: true }));
    const drawer = page.getByRole('complementary', { name: '本幕设定' });
    for (const [trigger, name] of [['勾选添加角色', '林舟'], ['勾选添加实体', '旧灯塔']]) {
      await activate(drawer.getByRole('button', { name: trigger, exact: true }));
      await activate(page.getByRole('menuitemcheckbox', { name, exact: true }));
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'detached' });
    }
    await operation(page, 'scene.revise', () => activate(drawer.getByRole('button', { name: '保存设定', exact: true })));
    await activate(drawer.getByRole('button', { name: '返回正文', exact: true }));

    if (size === 'mobile') await activate(page.getByRole('button', { name: '版本与操作', exact: true }));
    await activate(page.getByRole('button', { name: '定稿采用', exact: true }));
    await page.getByRole('alertdialog', { name: '确认定稿采用' }).waitFor();
    const adopted = await operation(page, 'scene.adopt', () => activate(page.getByRole('button', { name: '确认采用', exact: true })));
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    assert.equal(adopted.adopted.draftId, draft.draftId);
    assert.equal(adopted.characters[0].characterId, hero.characterId);
    assert.equal(adopted.entities[0].entityId, lighthouse.entityId);

    // 手机底栏净空检查 & 空章无多余列表
    if (size === 'mobile') {
      const footer = page.locator('[data-story-footer]');
      const mobileBar = page.locator('[data-mobile-toolbar]');
      await footer.evaluate((el) => {
        const scroller = el.closest('.scroll-sth');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      const [footerBox, barBox] = await Promise.all([footer.boundingBox(), mobileBar.boundingBox()]);
      assert.ok(footerBox && barBox && footerBox.y + footerBox.height <= barBox.y + 1, 'story footer clears mobile toolbar');

      assert.equal(new URL(page.url()).searchParams.get('focusKind'), 'scene');
      await page.goBack();
      await page.getByRole('button', { name: '返回', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('focusId'), false);
      const emptyChapter = page.locator('[data-workbench-step="story"] nav[aria-label="章节目录"] > ol > li').filter({ hasText: '第二章 · 空章' });
      await emptyChapter.waitFor();
      assert.equal(await emptyChapter.locator('ol').count(), 0);
      await activate(page.locator('[data-workbench-step="story"] nav[aria-label="章节目录"] > ol > li').filter({ hasText: '第一章 · 抵达' }).locator('ol button').first());
    }

    // 候选对比 + 主题切换
    await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: adopted.revision, title: 'AI 候选', body: '另一版潮水声。' });
    if (size === 'mobile') await activate(page.getByRole('button', { name: '版本与操作', exact: true }));
    await activate(page.getByRole('button', { name: '刷新版本', exact: true }));
    await activate(page.getByRole('button', { name: '并排对比', exact: true }));
    if (size === 'mobile') await page.locator('[data-unified-diff]').waitFor();
    else await page.getByLabel('版本 2正文，只读').waitFor();
    await page.keyboard.press('Escape');

    await activate(page.getByRole('button', { name: '主题与排版', exact: true }));
    await activate(page.getByRole('button', { name: '深色', exact: true }));
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'night');
    await activate(page.getByRole('button', { name: '浅色', exact: true }));
    await page.keyboard.press('Escape');

    // 5. 素材画廊：打开审阅与设封面
    await goStep('gallery', /素材画廊/);
    const assetCard = page.locator('[data-gallery-step]').getByRole('button', { name: /^查看素材：/ }).first();
    await activate(assetCard);
    const dialog = page.getByRole('dialog');
    await activate(dialog.getByRole('button', { name: '设为封面', exact: true }));
    await page.getByText('已设为本浏览器的作品封面。').waitFor();

    // 6. 拍板与事实：提案确认、问题解决、世界事实
    const proposal = await invoke('decision.propose', { projectId: project.projectId, title: '灯塔遵循潮汐', body: '只在退潮后点灯。' });
    const question = await invoke('question.save', { projectId: project.projectId, title: '何时点灯？', body: '待确认时机。' });
    await goStep('canon', /拍板与事实/);
    const confirmed = await operation(page, 'decision.confirm', () => activate(page.getByRole('button', { name: /^确认生效：灯塔遵循潮汐/ })));
    assert.equal(confirmed.decisionId, proposal.decisionId);
    await activate(page.getByRole('button', { name: '关联已确认决定：何时点灯？' }));
    if (size === 'mobile') {
      await activate(page.locator('[data-action-sheet]').getByRole('button', { name: /灯塔遵循潮汐/ }));
    } else {
      await activate(page.getByRole('menuitemradio', { name: /灯塔遵循潮汐/ }));
    }
    const resolved = await operation(page, 'question.resolve', () => activate(page.getByRole('button', { name: '标记已解决：何时点灯？' })));
    assert.equal(resolved.questionId, question.questionId);
    await activate(page.getByRole('button', { name: '添加故事事实', exact: true }));
    await page.getByLabel('事实说明', { exact: true }).fill('灯塔已经点亮');
    const fact = await operation(page, 'story.fact.set', () => activate(page.getByRole('button', { name: '保存事实', exact: true })));
    assert.equal(fact.note, '灯塔已经点亮');

    // 7. 导出与盘点
    await goStep('export', /导出/);
    await page.locator('[data-readable-export]').waitFor();
    if (size === 'mobile') {
      await activate(page.getByRole('button', { name: /电脑端导出与体检工具/ }));
    }
    await page.locator('[data-content-sha]').waitFor();
    await page.locator('[data-inventory-view]').waitFor();
    await assertFitsViewport(page);

    // 8. 手机经设置进入任务页，桌面/移动深链接直达第 2 幕不闪跳第 1 幕
    if (size === 'mobile') {
      await page.goto('/books');
      await page.locator('[data-mobile-tabbar]').waitFor();
      await activate(page.getByRole('button', { name: '设置', exact: true }));
      await page.waitForURL('**/settings');
      assert.equal(await page.locator('[data-mobile-tabbar]').count(), 0);
      await activate(page.locator('a[href="/jobs"]'));
      await page.waitForURL('**/jobs');
      await assertFitsViewport(page);
    }

    const secondScene = await invoke('chapter.scene.create', { chapterId: firstChapter.chapterId, title: '直达目标第二幕' });
    const targetDraft = await invoke('draft.create', {
      sceneId: secondScene.sceneId,
      sceneRevision: secondScene.revision,
      title: '第二幕稿件',
      body: '应当直达这一幕而不闪跳第一幕。',
    });
    await page.goto(`/drafts/${targetDraft.draftId}`);
    await page.waitForURL((url) =>
      url.pathname === `/projects/${project.projectId}`
      && url.searchParams.get('step') === 'story'
      && url.searchParams.get('sceneId') === secondScene.sceneId,
    );
    await page.getByRole('textbox', { name: '本幕正文', exact: true }).waitFor();
    assert.equal(await page.getByLabel('本幕标题').inputValue(), '直达目标第二幕');
    await assertFitsViewport(page);
  });
}
