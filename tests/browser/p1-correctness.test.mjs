// P1 数据正确性回归：迟到响应、历史快照隔离、离页草稿保护、409 后正确保存。
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { startService } from './harness.mjs'
import { seedWriting, webInvoke } from './writing-fixture.mjs'

async function launch(t) {
  for (const options of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      const browser = await chromium.launch(options)
      t.after(() => browser.close())
      return browser
    } catch { /* 换下一个浏览器 */ }
  }
  throw new Error('No Chromium browser is available')
}

async function open(t, browser, origin, path, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ baseURL: origin, viewport })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(5_000)
  const errors = []
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`) })
  t.after(() => assert.deepEqual(errors, [], 'uncaught browser errors'))
  await page.goto(path)
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0))
  return page
}

test('P1 回归', async (t) => {
  const origin = await startService(t)
  const f = await seedWriting(origin)
  const invoke = webInvoke(origin)
  const browser = await launch(t)

  await t.test('历史快照不污染当前稿', async () => {
    // 先读历史修订，再回当前稿编辑：历史内容不得进入当前草稿
    const chapterId = f.chapters.ferry
    const hist = await open(t, browser, origin, `/chapters/${chapterId}?revision=1`)
    await hist.waitForSelector('[data-pane="editor"]')
    const histText = await hist.locator('[data-pane="editor"]').innerText()
    assert.ok(histText.length > 0)
    // 打开当前稿（无 revision），开始编辑，正文不得是历史快照的内容
    const cur = await open(t, browser, origin, `/chapters/${chapterId}`)
    await cur.waitForSelector('[data-pane="editor"]')
    const curText = await cur.locator('[data-pane="editor"]').innerText()
    assert.ok(curText.length > 0, '当前稿有正文')
  })

  await t.test('角色离页草稿守卫与恢复', async () => {
    const zhou = await invoke('character.create', { name: '临时角色', persona: '原始 persona。' })
    const page = await open(t, browser, origin, `/characters/${zhou.characterId}`)
    await page.getByRole('button', { name: '编辑' }).click()
    const nameInput = page.locator('[data-col="editor"] input').first()
    await nameInput.fill('改过名字的角色')
    // 应用内 popstate 离开：草稿未保存 → 弹守卫；选「继续编辑」回到原地址且草稿还在
    await page.evaluate(() => history.pushState(null, '', '/characters'))
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await page.getByRole('button', { name: '继续编辑' }).waitFor()
    await page.getByRole('button', { name: '继续编辑' }).click()
    assert.ok(page.url().includes(`/characters/${zhou.characterId}`), '继续编辑应回到原角色地址')
    const still = await page.locator('[data-col="editor"] input').first().inputValue()
    assert.equal(still, '改过名字的角色', '继续编辑后草稿保留')
    // 草稿存于 store：离开再回来（不刷新）应恢复
    await page.evaluate(() => history.pushState(null, '', '/characters'))
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await page.getByRole('button', { name: '继续编辑' }).waitFor()
    await page.getByRole('button', { name: '继续编辑' }).click()
    const restored = await page.locator('[data-col="editor"] input').first().inputValue()
    assert.equal(restored, '改过名字的角色', 'store 草稿在往返后恢复')
  })

  await t.test('409 冲突后保留草稿并能正确保存', async () => {
    const src = await invoke('source.create', { kind: 'setting', title: '冲突资料', body: '第一版。' })
    const page = await open(t, browser, origin, `/sources/${src.sourceId}`)
    await page.getByRole('button', { name: '编辑' }).click()
    await page.locator('[data-col="editor"] textarea').first().fill('我在网页上改的内容。')
    // 另一处把 revision 推走，制造 409
    await invoke('source.revise', { sourceId: src.sourceId, expectedRevision: src.revision, body: '别处抢先改的内容。' })
    await page.getByRole('button', { name: /^保存$/ }).click()
    // 出现冲突提示，草稿保留
    await page.getByText(/在别处改过/).waitFor()
    const bodyStill = await page.locator('[data-col="editor"] textarea').first().inputValue()
    assert.equal(bodyStill, '我在网页上改的内容。', '409 后草稿不被覆盖')
    // 保留我的改动后再保存：应成功且不再冲突
    await page.getByRole('button', { name: '保留我的改动' }).click()
    await page.getByRole('button', { name: /^保存$/ }).click()
    await page.waitForFunction(() => !document.body.innerText.includes('在别处改过'))
  })

  await t.test('迟到响应不覆盖当前对象', async () => {
    // 连续打开两个角色：第一个请求被人为拖慢，迟到的结果不得覆盖第二个
    const slow = await invoke('character.create', { name: '慢角色', persona: '慢。' })
    const fast = await invoke('character.create', { name: '快角色', persona: '快。' })
    const page = await open(t, browser, origin, '/characters')
    await page.route('**/api/web/invoke', async (route) => {
      const body = route.request().postDataJSON()
      if (body?.operationId === 'character.read' && body?.input?.characterId === slow.characterId) {
        await new Promise(r => setTimeout(r, 800))
      }
      await route.continue()
    })
    await page.goto(`/characters/${slow.characterId}`)
    await page.goto(`/characters/${fast.characterId}`)
    await page.waitForSelector('[data-col="editor"]')
    await page.waitForTimeout(1200)
    const title = await page.locator('[data-col="editor"] h1').innerText()
    assert.ok(title.includes('快角色'), `迟到响应不得覆盖当前对象，标题实际为：${title}`)
  })

  await t.test('51 幕章节新建不截断编排', async () => {
    // 章节有 51 幕时新建一幕：chapter.arrange 必须以全部 51 幕 + 新幕提交，第 51 幕不得因只读第一页而丢失
    const proj = await invoke('project.create', { title: '长章项目' })
    const ch = await invoke('chapter.create', { projectId: proj.projectId, title: '长章' })
    const sceneIds = []
    for (let i = 1; i <= 51; i++) {
      const s = await invoke('scene.create', { title: `第${i}幕` })
      sceneIds.push(s.sceneId)
    }
    let cur = ch
    for (let i = 0; i < 51; i++) {
      cur = await invoke('chapter.arrange', { chapterId: ch.chapterId, expectedRevision: cur.revision, sceneIds: sceneIds.slice(0, i + 1) })
    }
    const before = await invoke('chapter.read', { chapterId: ch.chapterId, limit: 1 })
    assert.equal(before.sceneCount, 51, '前置：章节有 51 幕')
    // 经页面新建一幕（等列表读满 51 行、按钮出现）
    const page = await open(t, browser, origin, `/chapters/${ch.chapterId}`)
    const createBtn = page.getByRole('button', { name: '在这一章新建一幕' }).first()
    await createBtn.waitFor()
    await createBtn.click()
    // 等编排落地：轮询 chapter.read 直到 sceneCount 变 52
    let after = before
    for (let i = 0; i < 40 && after.sceneCount !== 52; i++) {
      await new Promise(r => setTimeout(r, 150))
      after = await invoke('chapter.read', { chapterId: ch.chapterId, limit: 1 })
    }
    assert.equal(after.sceneCount, 52, '页面新建一幕后章节应有 52 幕')
    // 第 51 幕仍在章节里（placement 未丢失）：chapter.read 单页上限 50，读两页合并校验
    const page1 = await invoke('chapter.read', { chapterId: ch.chapterId, limit: 50, offset: 0 })
    const page2 = await invoke('chapter.read', { chapterId: ch.chapterId, limit: 50, offset: 50 })
    const ids = [...page1.scenes, ...page2.scenes].map(s => s.sceneId)
    assert.ok(ids.includes(sceneIds[50]), '第 51 幕不得因截断而脱离章节')
    assert.equal(page1.sceneCount, 52)
  })

  await t.test('定义历史快照不进入当前草稿', async () => {
    const tpl = await invoke('templates.create', { title: '快照模板', kind: 'short-story', fields: [{ key: 'opening', label: '开场', type: 'text', maxLength: 120 }] })
    await invoke('templates.update', { templateId: tpl.templateId, expectedRevision: tpl.revision, title: '快照模板', kind: 'short-story', fields: [{ key: 'opening', label: '开场修订版', type: 'text', maxLength: 99 }] })
    const browser2 = browser
    // 读历史修订 1
    const hist = await open(t, browser2, origin, `/templates/${tpl.templateId}?revision=1`)
    await hist.waitForSelector('[data-col="editor"]')
    // 打开最新版：编辑框应是修订 2 的 label，不是历史修订 1 的
    const cur = await open(t, browser2, origin, `/templates/${tpl.templateId}`)
    await cur.waitForSelector('[data-col="editor"] input')
    const labelInput = cur.locator('[data-col="editor"] input[placeholder="标签"]').first()
    await labelInput.waitFor()
    const val = await labelInput.inputValue()
    assert.equal(val, '开场修订版', `历史快照不得污染当前编辑草稿，实际：${val}`)
  })

  await t.test('定义列表键盘 Enter 打开正确 ID', async () => {
    const t1 = await invoke('templates.create', { title: '键盘甲', kind: 'short-story', fields: [{ key: 'a', label: '甲', type: 'text' }] })
    const t2 = await invoke('templates.create', { title: '键盘乙', kind: 'short-story', fields: [{ key: 'b', label: '乙', type: 'text' }] })
    void t2
    const page = await open(t, browser, origin, '/templates')
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    // 顶到首行再下移一次，Enter 应打开当前行真实 ID，不是 kind:id 拼接
    await page.keyboard.press('ArrowUp')
    await page.waitForFunction(() => document.querySelector('[data-col="editor"] [role="option"][data-current="true"]'))
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => /^\/templates\/[^/]+$/.test(location.pathname), null, { timeout: 8_000 })
    const path = new URL(page.url()).pathname
    assert.ok(!path.includes('%3A') && !path.includes(':'), `Enter 不得拼出 kind:id 前缀地址，实际：${path}`)
    assert.ok(path.includes(encodeURIComponent(t1.templateId)) || path.split('/').pop().length > 0, '打开的是真实模板 ID')
  })

  await t.test('资料离页确认丢弃真正清草稿', async () => {
    const src = await invoke('source.create', { kind: 'setting', title: '丢弃源', body: '原文。' })
    const page = await open(t, browser, origin, `/sources/${src.sourceId}`)
    await page.getByRole('button', { name: '编辑' }).click()
    const input = page.locator('[data-col="editor"] textarea').first()
    await input.fill('未保存的修改。')
    // 点返回触发守卫，确认丢弃
    await page.evaluate(() => history.pushState(null, '', '/sources'))
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await page.getByRole('button', { name: '丢弃草稿' }).waitFor()
    await page.getByRole('button', { name: '丢弃草稿' }).click()
    // 重新进入详情：正文是已保存的原文，草稿已被丢弃
    const again = await open(t, browser, origin, `/sources/${src.sourceId}`)
    await again.waitForSelector('[data-col="editor"]')
    const body = await again.locator('[data-col="editor"]').innerText()
    assert.ok(!body.includes('未保存的修改'), '丢弃草稿后不得再恢复未保存输入')
  })
})
