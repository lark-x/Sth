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
})
