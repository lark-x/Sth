// 阶段五：四档视口与断点统一的回归。覆盖 320 手机档、768 平板档、1024 比稿边界、粗指针 44px 触控。
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertFitsViewport, screenshot, startService } from './harness.mjs';
import { seedWriting } from './writing-fixture.mjs';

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
  try {
    await page.goto(path);
    // 手机和平板深链接可能只显示正文或资料库，不能要求被裁掉的列表元素“可见”
    if (await page.evaluate(() => matchMedia('(width < 64rem)').matches)) {
      await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0));
    }
    else await page.locator('[data-col="list"] [role="option"]').first().waitFor();
    return page;
  } catch (error) {
    const state = await page.evaluate(() => ({
      readyState: document.readyState,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      activeElement: document.activeElement?.outerHTML,
      dom: document.documentElement.outerHTML,
    })).catch(evaluationError => ({ evaluationError: String(evaluationError) }));
    throw new Error(`Page ready failed: ${path}\n${JSON.stringify({ url: page.url(), viewport: page.viewportSize(), state, errors, violations }, null, 2)}`, { cause: error });
  }
}

// 手机档单 pane：只有 wanted 一栏可见且占满整宽，其余三栏 inert 且 0 宽。
async function expectPane(page, wanted) {
  await page.waitForFunction(wanted => {
    const panes = [...document.querySelectorAll('[data-pane]')];
    return panes.length === 4 && panes.every(p => {
      const width = p.getBoundingClientRect().width;
      return p.dataset.pane === wanted
        ? !p.inert && Math.abs(width - window.innerWidth) <= 1
        : p.inert && width <= 1;
    });
  }, wanted);
  await assertFitsViewport(page);
}

// 粗指针触控：给定 pane 里的交互目标都不小于 44px。
async function assertTouchTargets(page, pane) {
  const small = await page.evaluate(pane => {
    const root = document.querySelector(`[data-pane="${pane}"]`);
    return [...root.querySelectorAll('button, input, select, textarea, [role="option"], [role="treeitem"], [role="tab"]')].flatMap(el => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!r.width || !r.height || style.display === 'none' || style.visibility === 'hidden' || (r.width >= 44 && r.height >= 44)) return [];
      return [{ label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20), width: r.width, height: r.height }];
    });
  }, pane);
  assert.deepEqual(small, [], `${pane} 的粗指针触控目标都至少 44px`);
}

// 编辑器容器内部没有横向滚动（比稿两列不超宽）。
async function assertNoInternalHScroll(page) {
  const offenders = await page.evaluate(() => [...document.querySelectorAll('[data-pane="editor"] *')]
    .filter(el => el.scrollWidth > el.clientWidth + 1)
    .map(el => `${el.tagName}.${el.className}`).slice(0, 8));
  assert.deepEqual(offenders, [], '编辑器容器没有内部横向滚动');
}

test('视口档位：320 手机档、768 平板档、比稿边界、粗指针触控', async t => {
  const origin = await startService(t);
  const f = await seedWriting(origin);
  const browser = await launch(t);

  await t.test('320×640：读写页单 pane 不溢出，触控目标 ≥44px', async st => {
    const viewport = { width: 320, height: 640 };
    const context = await browser.newContext({ baseURL: origin, viewport, hasTouch: true });
    st.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.goto('/recent');
    await page.locator('[data-pane="list"] h2').filter({ hasText: '最近写过' }).waitFor();
    await expectPane(page, 'list');
    await assertTouchTargets(page, 'list');

    await page.getByRole('button', { name: '返回资料库' }).click();
    await expectPane(page, 'lib');
    await assertTouchTargets(page, 'lib');
    await screenshot(page, 'phone-320', 'writing-lib');
    await page.close();
  });

  await t.test('768×1024：列表+正文两栏默认、编辑器非零宽、无溢出', async st => {
    const page = await open(st, browser, origin, `/chapters/${f.chapters.ferry}`, { width: 768, height: 1024 });
    await page.locator('[data-col="list"] h2').filter({ hasText: '渡口' }).waitFor();
    await page.waitForFunction(() => {
      const w = p => document.querySelector(`[data-pane="${p}"]`).getBoundingClientRect().width;
      return w('list') > 100 && w('editor') > 100 && w('lib') <= 1 && w('panel') <= 1;
    });
    const widths = await page.evaluate(() => ({
      lib: document.querySelector('[data-pane="lib"]').getBoundingClientRect().width,
      list: document.querySelector('[data-pane="list"]').getBoundingClientRect().width,
      editor: document.querySelector('[data-pane="editor"]').getBoundingClientRect().width,
      panel: document.querySelector('[data-pane="panel"]').getBoundingClientRect().width,
      listInert: document.querySelector('[data-pane="list"]').inert,
      editorInert: document.querySelector('[data-pane="editor"]').inert,
      libInert: document.querySelector('[data-pane="lib"]').inert,
      panelInert: document.querySelector('[data-pane="panel"]').inert,
    }));
    assert.ok(widths.list > 100 && widths.editor > 100, `768 默认列表+正文两栏：list=${widths.list} editor=${widths.editor}`);
    assert.ok(!widths.listInert && !widths.editorInert, '列表与正文都未隐藏');
    assert.ok(widths.lib <= 1 && widths.libInert, '资料库收起');
    assert.ok(widths.panel <= 1 && widths.panelInert, '本稿面板收起');
    await assertFitsViewport(page);
    await assertNoInternalHScroll(page);
    await screenshot(page, 'tablet-768', 'writing-chapter');
    await page.close();
  });

  await t.test('768×1024：比稿时打开资料库是侧边浮层，正文右侧仍可见', async st => {
    const page = await open(st, browser, origin, `/chapters/${f.chapters.ferry}`, { width: 768, height: 1024 });
    await page.locator('[data-col="list"] [role="option"]', { hasText: '末班船要到十点' }).first().click();
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-sth').length === 2);
    // 按左方向键打开资料库：侧边浮层盖在左侧，正文宽度保持（不被挤成 0）。
    // 比稿时列表原本塌缩为 0，打开浮层后重新展开，等 240ms 宽度过渡结束再测量。
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => {
      const lib = document.querySelector('[data-pane="lib"]');
      const list = document.querySelector('[data-pane="list"]');
      const editor = document.querySelector('[data-pane="editor"]');
      const libW = lib.getBoundingClientRect().width;
      return !lib.inert && libW > 100 && list.getBoundingClientRect().width >= 299 && editor.getBoundingClientRect().width > 100 && editor.inert;
    });
    const overlay = await page.evaluate(() => {
      const lib = document.querySelector('[data-pane="lib"]');
      const editor = document.querySelector('[data-pane="editor"]');
      const rect = lib.getBoundingClientRect();
      const er = editor.getBoundingClientRect();
      return { left: rect.left, width: rect.width, right: rect.right, position: getComputedStyle(lib).position, zIndex: getComputedStyle(lib).zIndex, editorLeft: er.left, editorRight: er.right, editorWidth: er.width };
    });
    assert.equal(overlay.position, 'absolute', '资料库浮层脱离文档流');
    assert.ok(overlay.width >= 236 && overlay.width <= 300, `浮层是侧边宽度（236-300px）：${overlay.width}`);
    assert.ok(overlay.width < 768, `浮层不整宽替换正文：${overlay.width} < 768`);
    assert.equal(overlay.left, 0, '浮层从左侧滑出');
    // 正文在浮层右侧完整露出：右边缘顶到视口右缘（允许 1px 取整误差），宽度可读
    assert.ok(Math.abs(overlay.editorRight - 768) <= 1, `正文右缘顶到视口右缘：${overlay.editorRight}`);
    assert.ok(overlay.editorWidth > 100, `正文保持可读宽度：${overlay.editorWidth}`);
    assert.ok(overlay.editorLeft >= overlay.right - 1, `正文不被浮层完全遮盖：editorLeft=${overlay.editorLeft} overlayRight=${overlay.right}`);
    await screenshot(page, 'tablet-768', 'writing-lib-overlay');
    // Esc 关闭浮层，恢复正文
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => {
      const lib = document.querySelector('[data-pane="lib"]');
      const editor = document.querySelector('[data-pane="editor"]');
      return lib.inert && lib.getBoundingClientRect().width <= 1 && !editor.inert;
    });
    await page.close();
  });

  await t.test('768×1024：粗指针触控目标 ≥44px', async st => {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 768, height: 1024 }, hasTouch: true });
    st.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.goto(`/chapters/${f.chapters.ferry}`);
    await page.locator('[data-col="list"] h2').filter({ hasText: '渡口' }).waitFor();
    await assertTouchTargets(page, 'list');
    await assertTouchTargets(page, 'editor');
    await page.close();
  });

  await t.test('768×1024：资料详情编辑态的原生 select ≥44px（粗指针）', async st => {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 768, height: 1024 }, hasTouch: true });
    st.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.goto(`/sources/${f.sources.ferry.sourceId}`);
    // 进入编辑态，原生「类型」select 出现后再量触控目标
    await page.getByRole('button', { name: '编辑' }).click();
    await page.locator('[data-pane="editor"] select').first().waitFor();
    await assertTouchTargets(page, 'editor');
    await page.close();
  });

  await t.test('768×1024：模板详情编辑态的原生 select ≥44px（粗指针）', async st => {
    const template = await f.invoke('templates.create', { title: '触控验收模板', kind: 'short-story', fields: [{ key: 'goal', label: '目标', type: 'text', required: false }] });
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 768, height: 1024 }, hasTouch: true });
    st.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);
    await page.goto(`/templates/${template.templateId}`);
    // 定义详情 ready 即展开编辑表单：类型、字段类型等原生 select 就绪后再量
    await page.locator('[data-pane="editor"] select').first().waitFor();
    await assertTouchTargets(page, 'editor');
    await page.close();
  });

  await t.test('1023×800（<64rem）：比稿只显示正文区，两列并排、无内部横向滚动', async st => {
    const page = await open(st, browser, origin, `/chapters/${f.chapters.ferry}`, { width: 1023, height: 800 });
    await page.locator('[data-col="list"] [role="option"]', { hasText: '末班船要到十点' }).first().click();
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-sth').length === 2);
    // 栏位宽度有 240ms 过渡，等收缩动画结束再测量
    await page.waitForFunction(() => {
      const w = rems => document.querySelector(`[data-pane="${rems}"]`).getBoundingClientRect().width;
      return w('list') <= 1 && w('lib') <= 1 && w('panel') <= 1;
    });
    const layout = await page.evaluate(() => ({
      lib: document.querySelector('[data-pane="lib"]').getBoundingClientRect().width,
      list: document.querySelector('[data-pane="list"]').getBoundingClientRect().width,
      panel: document.querySelector('[data-pane="panel"]').getBoundingClientRect().width,
      libInert: document.querySelector('[data-pane="lib"]').inert,
      listInert: document.querySelector('[data-pane="list"]').inert,
      panelInert: document.querySelector('[data-pane="panel"]').inert,
      cols: [...document.querySelectorAll('.cmp-sth')].map(el => el.getBoundingClientRect().width),
    }));
    assert.ok(layout.lib <= 1 && layout.libInert, '<64rem 比稿：资料库让位');
    assert.ok(layout.list <= 1 && layout.listInert, '<64rem 比稿：列表让位');
    assert.ok(layout.panel <= 1 && layout.panelInert, '<64rem 比稿：面板让位');
    assert.equal(layout.cols.length, 2, '两份候选并排');
    assert.ok(layout.cols.every(w => w > 300), `两列占满可读宽度：${layout.cols}`);
    await assertFitsViewport(page);
    await assertNoInternalHScroll(page);
    await screenshot(page, 'tablet-1023', 'compare');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-sth').length === 0);
    await page.close();
  });

  await t.test('1024×800（≥64rem）：比稿保留资料库+列表、正文并排两列、无内部横向滚动', async st => {
    const page = await open(st, browser, origin, `/chapters/${f.chapters.ferry}`, { width: 1024, height: 800 });
    await page.locator('[data-col="list"] [role="option"]', { hasText: '末班船要到十点' }).first().click();
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-sth').length === 2);
    // 等 240ms 宽度过渡结束：列表保持展开、面板收起到 0
    await page.waitForFunction(() => {
      const w = rems => document.querySelector(`[data-pane="${rems}"]`).getBoundingClientRect().width;
      return w('list') > 100 && w('panel') <= 1;
    });
    const layout = await page.evaluate(() => ({
      lib: document.querySelector('[data-pane="lib"]').getBoundingClientRect().width,
      list: document.querySelector('[data-pane="list"]').getBoundingClientRect().width,
      panel: document.querySelector('[data-pane="panel"]').getBoundingClientRect().width,
      libInert: document.querySelector('[data-pane="lib"]').inert,
      listInert: document.querySelector('[data-pane="list"]').inert,
      panelInert: document.querySelector('[data-pane="panel"]').inert,
      cols: [...document.querySelectorAll('.cmp-sth')].map(el => el.getBoundingClientRect().width),
    }));
    // 列表取得焦点时资料库本就收起（读稿布局），比稿只要求列表保留、正文并排、其余让位
    assert.ok(layout.list > 100 && !layout.listInert, '≥64rem 比稿：列表保留');
    assert.ok(layout.panel <= 1 && layout.panelInert, '≥64rem 比稿：面板收起');
    assert.equal(layout.cols.length, 2, '正文区并排两份候选');
    assert.ok(layout.cols.every(w => w > 200), `候选列可读：${layout.cols}`);
    await assertFitsViewport(page);
    await assertNoInternalHScroll(page);
    await screenshot(page, 'desktop-1024', 'compare');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-sth').length === 0);
    await page.close();
  });

  await t.test('768×1024：任务、设置、生成定义列表无溢出', async st => {
    for (const path of ['/tasks', '/settings', '/definitions/characters']) {
      const page = await open(st, browser, origin, path, { width: 768, height: 1024 });
      await assertFitsViewport(page);
      await assertNoInternalHScroll(page);
      await page.close();
    }
  });
});
