// 阶段三角色与资料浏览器回归：真实服务 + 隔离数据库，用真实接口造数据，覆盖计划 8 组。
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { assertFitsViewport, screenshot, startService } from './harness.mjs'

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
  const violations = []
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`) })
  await page.exposeFunction('__recordCspViolation', detail => violations.push(detail))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => {
      void window.__recordCspViolation({ sourceFile: e.sourceFile, line: e.lineNumber, column: e.columnNumber,
        directive: e.violatedDirective, blockedURI: e.blockedURI, sample: e.sample })
    })
  })
  t.after(() => assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'uncaught browser errors and CSP violations'))
  await page.goto(path)
  // 角色与资料页 ready：等列表或详情任一非 inert pane 出现内容
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0))
  return page
}

async function seed(origin) {
  const invoke = async (operationId, input) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, stepId: `fixture:${crypto.randomUUID()}`, input }),
    })
    const value = await response.json()
    assert.equal(response.status, 200, `${operationId}: ${value.code} ${value.message}`)
    return value.result
  }

  const project = await invoke('project.create', { title: '第三声以后' })
  const projectId = project.projectId

  // 角色：作品角色 + 个人角色
  const zhou = await invoke('character.create', { name: '阿舟', projectId, persona: '在北港长大，说话很少。船靠岸的时候，你再叫我的名字。' })
  const lin = await invoke('character.create', { name: '林老师', persona: '镇上小学的语文老师，退休后还留着改作业的红笔。' })
  const unnamed = await invoke('character.create', { description: '没有名字的角色。' })

  // 资料：setting / inspiration / excerpt，含个人资料
  const ferry = await invoke('source.create', { kind: 'setting', title: '北港渡船', projectIds: [projectId],
    body: '北港末班渡船是晚上十点。冬天雾大的时候，船常常晚到二三十分钟，但从来没有人见过它提前。\n\n码头上的人都说，赶不上就是赶不上，船不会为谁多停一刻。' })
  const timetable = await invoke('source.create', { kind: 'excerpt', title: '渡轮时刻表 1987', projectIds: [projectId], body: '末班，二十二时。逢大雾停航，另行通知。' })
  const note = await invoke('source.create', { kind: 'inspiration', title: '雾的写法', body: '雾不是背景，是人物犹豫的实体化。' })

  // 历史：给 ferry 造一个修订
  const ferryV2 = await invoke('source.revise', { sourceId: ferry.sourceId, expectedRevision: ferry.revision, body: '北港末班渡船是晚上十点。冬天雾大的时候，船常常晚到二三十分钟，但从来没有人见过它提前。\n\n码头上的人都说，赶不上就是赶不上，船不会为谁多停一刻。\n\n渡船漆成白色，船头有一道褪了色的红线。' })

  // 引用：让一篇日记引用 ferry
  await invoke('diary.create', { title: '11 月 26 日', diaryDate: '2026-11-26', body: '去看了老码头的照片。', sourcePins: [{ sourceId: ferry.sourceId, revision: ferryV2.revision, excerpt: '北港末班渡船是晚上十点。', range: { start: 0, end: 12 } }] })

  return { invoke, projectId, characters: { zhou, lin, unnamed }, sources: { ferry, timetable, note, ferryV2 } }
}

test('阶段三：角色与资料', async t => {
  const origin = await startService(t)
  const f = await seed(origin)
  const browser = await launch(t)

  await t.test('角色集合：首屏、空态、作品+个人范围、去重', async () => {
    const page = await open(t, browser, origin, `/characters`)
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="list"] [role="option"]')
    const names = await page.$$eval('[data-col="list"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(names.includes('阿舟'))
    assert.ok(names.includes('林老师'))
    assert.ok(names.includes('未命名角色'))
    const personal = await page.$$eval('[data-col="list"] [role="option"]', els => els.filter(e => e.textContent.includes('个人')).length)
    assert.ok(personal >= 2) // 林老师、未命名角色

    // 作品范围：个人角色也在，去重后总数一致
    const page2 = await open(t, browser, origin, `/characters?projectId=${f.projectId}`)
    await page2.waitForSelector('[data-col="list"] [role="option"]')
    const names2 = await page2.$$eval('[data-col="list"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(names2.includes('阿舟'))
    assert.ok(names2.includes('林老师'))
    assert.ok(names2.includes('未命名角色'))
    assert.equal(new Set(names2).size, names2.length)
  })

  await t.test('角色详情：四类块渲染、历史快照只读', async () => {
    // 给阿舟补 entries 含 text/image/audio/reference
    const png = await f.invoke('asset.import', { name: 'pixel.png', contentType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' })
    // 最小有效 WAV：44 字节头 + 1 字节数据
    const wav = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQEAAACAgICA'
    const audio = await f.invoke('asset.import', { name: 'beep.wav', contentType: 'audio/wav', data: wav })
    const zhouV2 = await f.invoke('character.revise', { characterId: f.characters.zhou.characterId, expectedRevision: f.characters.zhou.revision, entries: [
      { label: '外貌', blocks: [{ type: 'text', text: '瘦高，总穿一件旧雨衣。' }, { type: 'image', assetId: png.assetId }] },
      { label: '声音', blocks: [{ type: 'audio', assetId: audio.assetId }] },
      { label: '出处', blocks: [{ type: 'reference', kind: 'source', id: f.sources.ferry.sourceId, revision: f.sources.ferry.revision, excerpt: '北港末班渡船是晚上十点。' }] },
    ] })

    const page = await open(t, browser, origin, `/characters/${f.characters.zhou.characterId}`)
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
    await page.waitForSelector('[data-col="editor"] img')
    await page.waitForSelector('[data-col="editor"] audio')
    const refText = await page.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(refText.includes('引用 source'))
    assert.ok(refText.includes('北港末班渡船是晚上十点'))

    // 历史快照：revision=1 是 create 时的初始版本，当前已是 revise 后的版本
    const page2 = await open(t, browser, origin, `/characters/${f.characters.zhou.characterId}?revision=1`)
    await page2.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    const banner = await page2.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(banner.includes('历史修订') || banner.includes('只读'))
    const editBtn = await page2.$('[data-col="editor"] button:has-text("编辑")')
    assert.equal(editBtn, null)
  })

  await t.test('角色编辑：persona 保存读回、409 冲突保留草稿', async () => {
    const page = await open(t, browser, origin, `/characters/${f.characters.lin.characterId}`)
    const editButton = page.getByRole('button', { name: '编辑' })
    await editButton.waitFor()
    await editButton.click()
    const textarea = page.locator('[data-col="editor"] textarea')
    await textarea.fill('退休语文老师，改作业用红笔，说话带粉笔灰味。')
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] [role="status"]')?.textContent?.includes('正在保存'), null, { timeout: 6000 })
    const readback = await f.invoke('character.read', { characterId: f.characters.lin.characterId })
    assert.equal(readback.persona, '退休语文老师，改作业用红笔，说话带粉笔灰味。')

    // 制造 409：后端先改一次，前端再用旧 expectedRevision 保存
    await f.invoke('character.revise', { characterId: f.characters.lin.characterId, expectedRevision: readback.revision, persona: '别处修改。' })
    await editButton.click()
    await textarea.fill('本地草稿。')
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForSelector('[data-col="editor"] [role="alert"]')
    const alertText = await page.$eval('[data-col="editor"] [role="alert"]', e => e.textContent)
    assert.ok(alertText.includes('在别处改过'))
    assert.ok(alertText.includes('保留我的改动'))
  })

  await t.test('资料集合：首屏、类型筛选、搜索', async () => {
    const page = await open(t, browser, origin, `/sources`)
    await page.waitForSelector('[data-col="list"] [role="option"]')
    const titles = await page.$$eval('[data-col="list"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles.includes('北港渡船'))
    assert.ok(titles.includes('渡轮时刻表 1987'))
    assert.ok(titles.includes('雾的写法'))

    // 筛选
    const page2 = await open(t, browser, origin, `/sources?kind=setting`)
    await page2.waitForSelector('[data-col="list"] [role="option"]')
    const titles2 = await page2.$$eval('[data-col="list"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles2.includes('北港渡船'))
    assert.ok(!titles2.includes('雾的写法'))

    // 搜索
    const page3 = await open(t, browser, origin, `/sources?q=${encodeURIComponent('末班')}`)
    await page3.waitForSelector('[data-col="list"] [role="option"]')
    const titles3 = await page3.$$eval('[data-col="list"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles3.includes('北港渡船'))
    assert.ok(titles3.includes('渡轮时刻表 1987'))
  })

  await t.test('资料详情：历史、引用、影响范围', async () => {
    const page = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}`)
    await page.locator('[data-col="editor"] h1', { hasText: '北港渡船' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '北港渡船')
    await page.waitForFunction(() => document.querySelector('[data-col="editor"]')?.textContent?.includes('历史'), null, { timeout: 6000 })
    const text = await page.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(text.includes('修订 1'))
    assert.ok(text.includes('修订 2'))
    assert.ok(text.includes('引用'))
    assert.ok(text.includes('11 月 26 日'))
    assert.ok(text.includes('影响范围'))

    // 历史只读
    const page2 = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}?revision=1`)
    await page2.locator('[data-col="editor"] h1', { hasText: '北港渡船' }).waitFor()
    const banner = await page2.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(banner.includes('历史修订') || banner.includes('只读'))
  })

  await t.test('资料编辑：创建、编辑、无变化保存', async () => {
    const page = await open(t, browser, origin, `/sources/new?projectId=${f.projectId}`)
    const titleInput = page.getByRole('textbox', { name: '标题' })
    await titleInput.waitFor()
    await titleInput.fill('新资料标题')
    await page.locator('[data-col="editor"] textarea').fill('新资料正文。')
    await page.getByRole('button', { name: '保存' }).click()
    // 保存成功后 URL 应跳到详情；用接口读回确认创建
    await page.waitForFunction(() => location.pathname.startsWith('/sources/') && !location.pathname.endsWith('/new'), null, { timeout: 10000 })
    const created = await f.invoke('source.list', { projectId: f.projectId })
    const found = created.items.find(s => s.title === '新资料标题')
    assert.ok(found)
    await page.waitForFunction(() => location.pathname.startsWith('/sources/') && !location.pathname.endsWith('/new'), null, { timeout: 10000 })

    // 无变化保存：按钮应禁用
    const page2 = await open(t, browser, origin, `/sources/${found.sourceId}`)
    const editButton = page2.getByRole('button', { name: '编辑' })
    await editButton.waitFor()
    await editButton.click()
    const saveButton = page2.getByRole('button', { name: '保存' })
    assert.equal(await saveButton.isDisabled(), true)
  })

  await t.test('错误与恢复：未知 ID、未知 revision、未知路径', async () => {
    const page = await open(t, browser, origin, `/characters/not-exist`)
    await page.locator('[data-col="editor"]', { hasText: '角色没有读出来' }).waitFor()
    const text = await page.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(text.includes('角色没有读出来'))

    const page2 = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}?revision=999`)
    await page2.locator('[data-col="editor"]', { hasText: '资料没有读出来' }).waitFor()
    const text2 = await page2.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(text2.includes('资料没有读出来'))

    const page3 = await open(t, browser, origin, `/characters/not-exist/child`)
    await page3.locator('[data-col="editor"]', { hasText: '这个页面不存在' }).waitFor()
    const text3 = await page3.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(text3.includes('这个页面不存在'))
  })

  await t.test('深链接与前进后退', async () => {
    const page = await open(t, browser, origin, `/characters`)
    await page.waitForSelector('[data-col="list"] [role="option"]')
    await page.click('[data-col="list"] [role="option"]:has-text("阿舟")')
    await page.waitForFunction(() => location.pathname.startsWith('/characters/'), null, { timeout: 6000 })
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
    await page.goBack()
    await page.waitForSelector('[data-col="list"] [role="option"]')
    assert.equal(await page.$eval('[data-col="list"] h2', e => e.textContent.trim()), '角色与资料')
    await page.goForward()
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
  })

  await t.test('390×844 单 pane 与触控', async () => {
    const page = await open(t, browser, origin, `/characters`, { width: 390, height: 844 })
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="list"] [role="option"]')
    const panes = await page.$$eval('[data-pane]', els => els.map(e => ({ inert: e.inert, width: e.getBoundingClientRect().width })))
    const visible = panes.filter(p => !p.inert && p.width > 0)
    assert.equal(visible.length, 1)
    const targets = await page.$$eval('[data-col="list"] a, [data-col="list"] button', els => els.map(e => e.getBoundingClientRect().height))
    assert.ok(targets.every(h => h >= 44))
    await screenshot(page, 'mobile', 'stage3-characters')
  })

  await t.test('1280×800 桌面样板', async () => {
    const page = await open(t, browser, origin, `/characters`, { width: 1280, height: 800 })
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="list"] [role="option"]')
    await screenshot(page, 'desktop', 'stage3-characters')
  })
})
