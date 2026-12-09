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

function crc32(buf) {
  let table
  let c
  table = table ?? []
  if (!table.length) {
    for (let n = 0; n < 256; n++) {
      c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

// 测试媒体资产：程序即时生成最小 PNG/WAV，不落盘、不进仓库、不依赖外部环境变量。
const PNG_DATA = (() => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(1, 0)
  ihdr.writeUInt32BE(1, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace
  const raw = Buffer.from([0x00, 0xff, 0x00, 0x00, 0xff]) // filter 0 + red pixel
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', Buffer.from(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
})()
const WAV_DATA = (() => {
  const data = Buffer.from([0x00])
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0) // PCM
  fmt.writeUInt16LE(1, 2) // mono
  fmt.writeUInt32LE(8000, 4)
  fmt.writeUInt32LE(8000, 8)
  fmt.writeUInt16LE(1, 12)
  fmt.writeUInt16LE(8, 14)
  const riffSize = 4 + (8 + fmt.length) + (8 + data.length)
  const riff = Buffer.alloc(8)
  riff.write('RIFF', 0)
  riff.writeUInt32LE(riffSize, 4)
  return Buffer.concat([riff, Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', data)]).toString('base64')
})()

test('阶段三：角色与资料', async t => {
  const origin = await startService(t)
  const f = await seed(origin)
  const browser = await launch(t)

  await t.test('角色集合：首屏、空态、作品+个人范围、去重', async () => {
    const page = await open(t, browser, origin, `/characters`)
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    const names = await page.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(names.includes('阿舟'))
    assert.ok(names.includes('林老师'))
    assert.ok(names.includes('未命名角色'))
    const personal = await page.$$eval('[data-col="editor"] [role="option"]', els => els.filter(e => e.textContent.includes('个人')).length)
    assert.ok(personal >= 2) // 林老师、未命名角色
    assert.equal(await page.$eval('[data-col="editor"] [data-count]', e => Number(e.textContent)), names.length)

    // 方向键移动真实领域选中项，Enter 打开当前项
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-current') === 'true')
    const first = await page.$eval('[data-col="editor"] [role="option"][data-current="true"]', e => ({ text: e.textContent ?? '', href: e.getAttribute('href') ?? '' }))
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(previous => document.querySelector('[data-col="editor"] [role="option"][data-current="true"]')?.textContent !== previous, first.text, { timeout: 6000 })
    const second = await page.$eval('[data-col="editor"] [role="option"][data-current="true"]', e => ({ text: e.textContent ?? '', href: e.getAttribute('href') ?? '' }))
    assert.notEqual(second.href, first.href)
    await page.keyboard.press('Enter')
    await page.waitForFunction(expected => location.pathname + location.search === expected, second.href, { timeout: 6000 })
    const expectedTitle = second.href.split('/').pop() === f.characters.zhou.characterId ? '阿舟' : second.href.split('/').pop() === f.characters.lin.characterId ? '林老师' : '未命名角色'
    await page.locator('[data-col="editor"] h1', { hasText: expectedTitle }).waitFor()
    await page.goBack()
    await page.waitForSelector('[data-col="editor"] [role="option"][data-current="true"]')
    assert.equal(await page.$eval('[data-col="editor"] [role="option"][data-current="true"]', e => e.getAttribute('href')), second.href)

    // 作品范围：个人角色也在，去重后总数一致
    const page2 = await open(t, browser, origin, `/characters?projectId=${f.projectId}`)
    await page2.waitForSelector('[data-col="editor"] [role="option"]')
    const names2 = await page2.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(names2.includes('阿舟'))
    assert.ok(names2.includes('林老师'))
    assert.ok(names2.includes('未命名角色'))
    assert.equal(new Set(names2).size, names2.length)
  })

  await t.test('角色详情：四类块渲染、历史快照只读', async () => {
    // 给阿舟补 entries 含 text/image/audio/reference
    const png = await f.invoke('asset.import', { name: 'pixel.png', contentType: 'image/png', data: PNG_DATA })
    const audio = await f.invoke('asset.import', { name: 'beep.wav', contentType: 'audio/wav', data: WAV_DATA })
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
    await page.getByRole('link', { name: /北港渡船/ }).waitFor()
    const refText = await page.$eval('[data-col="editor"]', e => e.textContent)
    assert.ok(refText.includes('北港渡船'))
    assert.ok(!refText.includes('引用 source'))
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
    // 修订请求已落地但首个响应丢失：必须先查回执，且只产生一个修订
    let droppedRevise = 0
    await page.route('**/api/web/invoke', async route => {
      const body = route.request().postDataJSON()
      if (body.operationId === 'character.revise' && droppedRevise === 0) {
        droppedRevise++
        await route.fetch()
        await route.abort('connectionreset')
        return
      }
      await route.continue()
    })
    const editButton = page.getByRole('button', { name: '编辑' })
    await editButton.waitFor()
    await editButton.click()
    const textarea = page.locator('[data-col="editor"] textarea')
    await textarea.fill('退休语文老师，改作业用红笔，说话带粉笔灰味。')
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] [role="status"]')?.textContent?.includes('正在保存'), null, { timeout: 6000 })
    const readback = await f.invoke('character.read', { characterId: f.characters.lin.characterId })
    assert.equal(readback.persona, '退休语文老师，改作业用红笔，说话带粉笔灰味。')
    assert.equal(droppedRevise, 1)
    assert.equal(readback.revision, f.characters.lin.revision + 1, '丢失响应后只产生一个修订')

    // 制造 409：后端先改一次，前端再用旧 expectedRevision 保存
    await f.invoke('character.revise', { characterId: f.characters.lin.characterId, expectedRevision: readback.revision, persona: '别处修改。' })
    await editButton.click()
    await textarea.fill('本地草稿。')
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForSelector('[data-col="editor"] [role="alert"]')
    const alertText = await page.$eval('[data-col="editor"] [role="alert"]', e => e.textContent)
    assert.ok(alertText.includes('在别处改过'))
    assert.ok(alertText.includes('保留我的改动'))

    // 保留我的改动：不清草稿，下一次以最新 revision 提交并成功
    await page.getByRole('button', { name: '保留我的改动' }).click()
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] [role="alert"]') && !document.querySelector('[data-col="editor"] [role="status"]')?.textContent?.includes('正在保存'), null, { timeout: 6000 })
    const merged = await f.invoke('character.read', { characterId: f.characters.lin.characterId })
    assert.equal(merged.persona, '本地草稿。')

    // beforeunload：未保存草稿阻止离开，保存成功后不再阻止
    await editButton.click()
    await textarea.fill('又一处未保存。')
    const blocked = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(blocked, true)
    await page.getByRole('button', { name: '保存' }).click()
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] textarea') && !document.querySelector('[data-col="editor"] [role="status"]')?.textContent?.includes('正在保存'), null, { timeout: 6000 })
    const clear = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(clear, false)

    // 取消编辑是明确丢弃当前草稿：不再误报未保存，读回仍保持已保存版本
    await editButton.click()
    await textarea.fill('取消后不保存。')
    const cancelBlocked = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(cancelBlocked, true)
    await page.getByRole('button', { name: '取消' }).click()
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] textarea'))
    assert.equal((await f.invoke('character.read', { characterId: f.characters.lin.characterId })).persona, '又一处未保存。')
    const cancelClear = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(cancelClear, false)

    // 保存途中继续输入：成功响应只推进服务器版本，不得清掉较新的草稿
    const inflight = await open(t, browser, origin, `/characters/${f.characters.lin.characterId}`)
    await inflight.getByRole('button', { name: '编辑' }).click()
    const inflightText = inflight.locator('[data-col="editor"] textarea')
    await inflightText.fill('请求中的角色版本。')
    let releaseInflight
    const inflightGate = new Promise(resolve => { releaseInflight = resolve })
    let holdRevise = true
    await inflight.route('**/api/web/invoke', async route => {
      const body = route.request().postDataJSON()
      if (body.operationId === 'character.revise' && holdRevise) {
        holdRevise = false
        await inflightGate
      }
      await route.continue()
    })
    const reviseSent = inflight.waitForRequest(r => r.url().endsWith('/api/web/invoke') && r.postDataJSON()?.operationId === 'character.revise')
    const reviseResponse = inflight.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'character.revise')
    await inflight.getByRole('button', { name: '保存' }).click()
    await reviseSent
    await inflightText.fill('请求途中保留的新草稿。')
    releaseInflight()
    await reviseResponse
    await inflight.waitForFunction(() => {
      const area = document.querySelector('[data-col="editor"] textarea')
      const save = [...document.querySelectorAll('[data-col="editor"] button')].find(b => b.textContent?.trim() === '保存')
      return area?.value === '请求途中保留的新草稿。' && save && !save.disabled
    })
    assert.equal((await f.invoke('character.read', { characterId: f.characters.lin.characterId })).persona, '请求中的角色版本。')
    await inflight.getByRole('button', { name: '保存' }).click()
    await inflight.waitForFunction(() => !document.querySelector('[data-col="editor"] textarea'))
    assert.equal((await f.invoke('character.read', { characterId: f.characters.lin.characterId })).persona, '请求途中保留的新草稿。')

    // 空名是真实输入，不得把「未命名角色」展示占位写回后端
    const unnamed = await open(t, browser, origin, `/characters/${f.characters.unnamed.characterId}`)
    await unnamed.getByRole('button', { name: '编辑' }).click()
    const nameInput = unnamed.getByRole('textbox', { name: '名称' })
    await nameInput.fill('临时名称')
    await unnamed.getByRole('button', { name: '保存' }).click()
    await unnamed.getByRole('button', { name: '编辑' }).waitFor()
    await unnamed.getByRole('button', { name: '编辑' }).click()
    await nameInput.fill('')
    const clearNameSent = unnamed.waitForRequest(r => r.url().endsWith('/api/web/invoke') && r.postDataJSON()?.operationId === 'character.revise' && r.postDataJSON()?.input?.name === '')
    await unnamed.getByRole('button', { name: '保存' }).click()
    await clearNameSent
    await unnamed.locator('[data-col="editor"] h1', { hasText: '未命名角色' }).waitFor()
    const clearedName = await f.invoke('character.read', { characterId: f.characters.unnamed.characterId })
    assert.equal(clearedName.authorName, undefined)
  })

  await t.test('资料集合：首屏、类型筛选、搜索', async () => {
    const page = await open(t, browser, origin, `/sources`)
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    const titles = await page.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles.includes('北港渡船'))
    assert.ok(titles.includes('渡轮时刻表 1987'))
    assert.ok(titles.includes('雾的写法'))

    // 筛选
    const page2 = await open(t, browser, origin, `/sources?kind=setting`)
    await page2.waitForSelector('[data-col="editor"] [role="option"]')
    const titles2 = await page2.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles2.includes('北港渡船'))
    assert.ok(!titles2.includes('雾的写法'))

    // 搜索
    const page3 = await open(t, browser, origin, `/sources?q=${encodeURIComponent('末班')}`)
    await page3.waitForSelector('[data-col="editor"] [role="option"]')
    const titles3 = await page3.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titles3.includes('北港渡船'))
    assert.ok(titles3.includes('渡轮时刻表 1987'))

    // 列表进入详情保留完整筛选上下文，返回后筛选不丢失
    const page4 = await open(t, browser, origin, `/sources?kind=setting`)
    await page4.waitForSelector('[data-col="editor"] [role="option"]')
    const href = await page4.$eval('[data-col="editor"] [role="option"]:has-text("北港渡船")', e => e.getAttribute('href'))
    assert.equal(href, `/sources/${f.sources.ferry.sourceId}?kind=setting`)
    await page4.click('[data-col="editor"] [role="option"]:has-text("北港渡船")')
    await page4.waitForFunction(() => location.pathname.startsWith('/sources/') && location.search.includes('kind=setting'), null, { timeout: 6000 })
    await page4.locator('[data-col="editor"] h1', { hasText: '北港渡船' }).waitFor()
    await page4.goBack()
    await page4.waitForSelector('[data-col="editor"] [role="option"]')
    const backSearch = await page4.evaluate(() => location.search)
    assert.ok(backSearch.includes('kind=setting'))
    const titlesBack = await page4.$$eval('[data-col="editor"] [role="option"] h3', els => els.map(e => e.textContent.trim()))
    assert.ok(titlesBack.includes('北港渡船'))
    assert.ok(!titlesBack.includes('雾的写法'))
  })

  await t.test('资料详情：历史、引用、影响范围', async () => {
    const page = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}`)
    await page.locator('[data-col="editor"] h1', { hasText: '北港渡船' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '北港渡船')
    await page.waitForFunction(() => {
      const text = document.querySelector('[data-col="editor"]')?.textContent ?? ''
      return text.includes('修订 1') && text.includes('修订 2') && text.includes('引用') && text.includes('11 月 26 日') && text.includes('影响范围')
    }, null, { timeout: 6000 })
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

    // 实际修改所属作品：切换后保存，接口读回与勾选状态一致（空数组即个人资料）
    const projectLabel = page2.locator('[data-col="editor"] label', { hasText: '第三声以后' }).locator('input[type="checkbox"]')
    await projectLabel.waitFor()
    const wasChecked = await projectLabel.isChecked()
    if (wasChecked) await projectLabel.uncheck()
    else await projectLabel.check()
    await page2.getByRole('button', { name: '保存' }).click()
    await page2.waitForFunction(() => !document.querySelector('[data-col="editor"] [role="status"]')?.textContent?.includes('正在保存'), null, { timeout: 6000 })
    const readback = await f.invoke('source.read', { sourceId: found.sourceId })
    assert.deepEqual(readback.projectIds, wasChecked ? [] : [f.projectId])

    // 取消编辑同样清理当前草稿的未保存保护
    const cancelPage = await open(t, browser, origin, `/sources/${found.sourceId}`)
    await cancelPage.getByRole('button', { name: '编辑' }).click()
    await cancelPage.getByRole('textbox', { name: '标题' }).fill('取消后不保存。')
    const sourceCancelBlocked = await cancelPage.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(sourceCancelBlocked, true)
    await cancelPage.getByRole('button', { name: '取消' }).click()
    await cancelPage.waitForFunction(() => !document.querySelector('[data-col="editor"] textarea'))
    assert.equal((await f.invoke('source.read', { sourceId: found.sourceId })).title, '新资料标题')
    const sourceCancelClear = await cancelPage.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })
    assert.equal(sourceCancelClear, false)

    // 首次创建已落地，响应与首次回执查询均失败；再次保存查到原回执后不重发。
    const retry = await open(t, browser, origin, '/sources/new')
    const createSteps = []
    let dropCreate = true
    await retry.route('**/api/web/invoke', async route => {
      const body = route.request().postDataJSON()
      if (body.operationId === 'source.create') {
        createSteps.push(body.stepId)
        if (dropCreate) {
          dropCreate = false
          await route.fetch()
          await route.abort('connectionreset')
          return
        }
      }
      await route.continue()
    })
    const receiptRequests = []
    await retry.route('**/api/web/receipt', async route => {
      receiptRequests.push(route.request().postDataJSON())
      if (receiptRequests.length === 1) {
        await route.abort('connectionreset')
        return
      }
      await route.continue()
    })
    await retry.getByRole('textbox', { name: '标题' }).fill('回执恢复资料')
    await retry.locator('[data-col="editor"] textarea').fill('只应创建一次。')
    await retry.getByRole('button', { name: '保存' }).click()
    await retry.locator('[data-col="editor"] [role="status"]', { hasText: '保存结果未确认' }).waitFor()
    assert.equal(createSteps.length, 1)
    assert.ok(createSteps[0])
    const originalReceipt = { operationId: 'source.create', stepId: createSteps[0] }
    assert.deepEqual(receiptRequests, [originalReceipt])
    await retry.getByRole('button', { name: '保存' }).click()
    await retry.waitForFunction(() => location.pathname.startsWith('/sources/') && !location.pathname.endsWith('/new'))
    assert.deepEqual(receiptRequests, [originalReceipt, originalReceipt])
    assert.equal(createSteps.length, 1, '查到原回执后不得重发创建请求')
    const afterRetry = await f.invoke('source.list', {})
    assert.equal(afterRetry.items.filter(s => s.title === '回执恢复资料').length, 1, '网络结果不明后重试不重复创建')

    // 资料保存途中也要保留新草稿；返回列表后摘要必须读回最新正文
    const inflight = await open(t, browser, origin, `/sources/${found.sourceId}`)
    await inflight.getByRole('button', { name: '编辑' }).click()
    const inflightText = inflight.locator('[data-col="editor"] textarea')
    await inflightText.fill('请求中的资料正文。')
    let releaseInflight
    const inflightGate = new Promise(resolve => { releaseInflight = resolve })
    let holdRevise = true
    await inflight.route('**/api/web/invoke', async route => {
      const body = route.request().postDataJSON()
      if (body.operationId === 'source.revise' && holdRevise) {
        holdRevise = false
        await inflightGate
      }
      await route.continue()
    })
    const reviseSent = inflight.waitForRequest(r => r.url().endsWith('/api/web/invoke') && r.postDataJSON()?.operationId === 'source.revise')
    const reviseResponse = inflight.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'source.revise')
    await inflight.getByRole('button', { name: '保存' }).click()
    await reviseSent
    await inflightText.fill('资料请求期间的新草稿。')
    releaseInflight()
    await reviseResponse
    await inflight.waitForFunction(() => {
      const area = document.querySelector('[data-col="editor"] textarea')
      const save = [...document.querySelectorAll('[data-col="editor"] button')].find(b => b.textContent?.trim() === '保存')
      return area?.value === '资料请求期间的新草稿。' && save && !save.disabled
    })
    assert.equal((await f.invoke('source.read', { sourceId: found.sourceId })).body, '请求中的资料正文。')
    await inflight.getByRole('button', { name: '保存' }).click()
    await inflight.waitForFunction(() => !document.querySelector('[data-col="editor"] textarea'))
    assert.equal((await f.invoke('source.read', { sourceId: found.sourceId })).body, '资料请求期间的新草稿。')
    await inflight.getByRole('link', { name: '返回资料列表' }).click()
    await inflight.waitForFunction(id => {
      const row = [...document.querySelectorAll('[data-col="editor"] [role="option"]')].find(e => e.getAttribute('href')?.includes(id))
      return row?.textContent?.includes('资料请求期间的新草稿。')
    }, found.sourceId)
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

    const page4 = await open(t, browser, origin, `/characters/${f.characters.zhou.characterId}?revision=abc`)
    await page4.locator('[data-col="editor"]', { hasText: '这个页面不存在' }).waitFor()
    const page5 = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}?revision=0`)
    await page5.locator('[data-col="editor"]', { hasText: '这个页面不存在' }).waitFor()
  })

  await t.test('深链接与前进后退', async () => {
    const page = await open(t, browser, origin, `/characters`)
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    await page.click('[data-col="editor"] [role="option"]:has-text("阿舟")')
    await page.waitForFunction(() => location.pathname.startsWith('/characters/'), null, { timeout: 6000 })
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    // 点击进入详情后逻辑焦点交给正文；指针保护结束后再由焦点同步落位
    await page.locator('[data-col="editor"] h1').click()
    await page.waitForFunction(() => document.activeElement?.closest('[data-col]')?.getAttribute('data-col') === 'editor', null, { timeout: 6000 })
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
    const focusDetail = await page.evaluate(() => ({ col: document.activeElement?.closest('[data-col]')?.getAttribute('data-col'), label: document.activeElement?.getAttribute('aria-label') }))
    assert.equal(focusDetail.col, 'editor')
    assert.equal(focusDetail.label, '返回角色列表')
    await page.goBack()
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    assert.equal(await page.$eval('[data-col="editor"] h2', e => e.textContent.trim()), '角色')
    const backFocus = await page.evaluate(() => ({ col: document.activeElement?.closest('[data-col]')?.getAttribute('data-col'), current: document.activeElement?.getAttribute('data-current'), selected: document.activeElement?.getAttribute('aria-selected') }))
    assert.equal(backFocus.col, 'editor')
    assert.equal(backFocus.current, 'true')
    assert.equal(backFocus.selected, 'true')
    await page.goForward()
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
    const forwardFocus = await page.evaluate(() => ({ col: document.activeElement?.closest('[data-col]')?.getAttribute('data-col'), label: document.activeElement?.getAttribute('aria-label') }))
    assert.equal(forwardFocus.col, 'editor')
    assert.equal(forwardFocus.label, '返回角色列表')

    // 旧导航的迟到响应不得覆盖较新的路由
    await page.goBack()
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    let releaseOldRead
    const oldReadGate = new Promise(resolve => { releaseOldRead = resolve })
    let holdOldRead = true
    await page.route('**/api/web/invoke', async route => {
      const body = route.request().postDataJSON()
      if (body.operationId === 'character.read' && body.input.characterId === f.characters.lin.characterId && holdOldRead) {
        holdOldRead = false
        await oldReadGate
      }
      await route.continue()
    })
    const oldReadSent = page.waitForRequest(r => r.url().endsWith('/api/web/invoke') && r.postDataJSON()?.operationId === 'character.read' && r.postDataJSON()?.input?.characterId === f.characters.lin.characterId)
    await page.click('[data-col="editor"] [role="option"]:has-text("林老师")')
    await oldReadSent
    await page.goBack()
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    await page.click('[data-col="editor"] [role="option"]:has-text("阿舟")')
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    const oldReadResponse = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'character.read' && r.request().postDataJSON()?.input?.characterId === f.characters.lin.characterId)
    releaseOldRead()
    await oldReadResponse
    assert.equal(new URL(page.url()).pathname, `/characters/${f.characters.zhou.characterId}`)
    assert.equal(await page.$eval('[data-col="editor"] h1', e => e.textContent.trim()), '阿舟')
  })

  await t.test('390×844 单 pane 与触控', async () => {
    const page = await open(t, browser, origin, `/characters`, { width: 390, height: 844 })
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    const visiblePanes = p => p.$$eval('[data-pane]', els => els.filter(e => !e.inert && e.getBoundingClientRect().width > 0).map(e => e.getAttribute('data-pane')))
    assert.deepEqual(await visiblePanes(page), ['editor'])
    const targets = await page.$$eval('[data-col="editor"] a, [data-col="editor"] button', els => els.map(e => e.getBoundingClientRect().height))
    assert.ok(targets.every(h => h >= 44))
    await screenshot(page, 'mobile', 'stage3-characters')

    // 列表使用真实链接整页导航；手机详情必须切到正文 pane，不能留在已隐藏的列表
    await page.click('[data-col="editor"] [role="option"]:has-text("阿舟")')
    await page.locator('[data-col="editor"] h1', { hasText: '阿舟' }).waitFor()
    assert.deepEqual(await visiblePanes(page), ['editor'])
    await assertFitsViewport(page)

    const page2 = await open(t, browser, origin, `/sources/${f.sources.ferry.sourceId}?revision=1`, { width: 390, height: 844 })
    await page2.locator('[data-col="editor"] h1', { hasText: '北港渡船' }).waitFor()
    await page2.locator('[data-col="editor"]', { hasText: '历史修订 1 · 只读' }).waitFor()
    assert.deepEqual(await visiblePanes(page2), ['editor'])
    await assertFitsViewport(page2)

    // 集合 → 返回资料库 → 再进入，焦点与选中项恢复
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => location.pathname === '/characters', null, { timeout: 6000 })
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => p.getAttribute('data-pane') === 'lib' && !p.inert && p.getBoundingClientRect().width > 0), null, { timeout: 6000 })
    assert.deepEqual(await visiblePanes(page), ['lib'])
    const libFocus = await page.evaluate(() => ({ col: document.activeElement?.closest('[data-col]')?.getAttribute('data-col'), current: document.activeElement?.getAttribute('data-current') }))
    assert.equal(libFocus.col, 'lib')
    assert.equal(libFocus.current, 'true')
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => p.getAttribute('data-pane') === 'editor' && !p.inert && p.getBoundingClientRect().width > 0), null, { timeout: 6000 })
    await page.waitForSelector('[data-col="editor"] [role="option"][data-current="true"]')
    const restoredFocus = await page.evaluate(() => ({ col: document.activeElement?.closest('[data-col]')?.getAttribute('data-col'), current: document.activeElement?.getAttribute('data-current'), selected: document.activeElement?.getAttribute('aria-selected') }))
    assert.equal(restoredFocus.col, 'editor')
    assert.equal(restoredFocus.current, 'true')
    assert.equal(restoredFocus.selected, 'true')
    assert.deepEqual(await visiblePanes(page), ['editor'])
  })

  await t.test('1280×800 桌面样板', async () => {
    const page = await open(t, browser, origin, `/characters`, { width: 1280, height: 800 })
    await assertFitsViewport(page)
    await page.waitForSelector('[data-col="editor"] [role="option"]')
    await screenshot(page, 'desktop', 'stage3-characters')
  })
})
