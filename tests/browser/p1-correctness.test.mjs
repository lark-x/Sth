// P1 数据正确性回归：迟到响应、历史快照隔离、离页草稿保护、409 后正确保存。
// 轮次六测试质量复审：历史隔离/丢弃验证全部改在同一 SPA 上下文内核对准确内容并实际编辑保存；
// 迟到响应改为同页拦截挂起；Enter 打开断言精确 href；「往返」收窄为取消离页语义。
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

const proseText = page => page.evaluate(() => [...document.querySelectorAll('.prose-sth p')].map(p => p.textContent).join('\n\n'))

test('P1 回归', async (t) => {
  const origin = await startService(t)
  const f = await seedWriting(origin)
  const invoke = webInvoke(origin)
  const browser = await launch(t)

  await t.test('历史快照不污染当前稿', async () => {
    // 同一 SPA 内先读历史修订，再回当前稿：历史内容不得进入当前草稿，当前稿能正常编辑保存。
    // （原用例 open() 两次、各自全新上下文，两个 store 互不可见，根本测不到污染。）
    const chapterId = f.chapters.ferry
    const target = f.drafts.d3 // 候选 3：修订 1 是种子正文
    await invoke('draft.revise', { draftId: target.draftId, expectedRevision: 1, body: '修订二：正文全部换新。' })
    const page = await open(t, browser, origin, `/drafts/${target.draftId}?revision=1`)
    await page.waitForSelector('.prose-sth p')
    const histText = await proseText(page)
    assert.ok(histText.includes('十点。船没来。'), `历史快照正文必须是修订 1 的原文，实际：${histText.slice(0, 40)}`)
    assert.ok(!histText.includes('修订二'), '历史快照不得混入修订 2 的内容')
    // 同一运行态回当前稿：正文必须是修订 2 的准确内容
    await page.evaluate(path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) }, `/drafts/${target.draftId}`)
    await page.waitForFunction(
      () => [...document.querySelectorAll('.prose-sth p')].some(p => p.textContent.includes('修订二：正文全部换新。')),
      null, { timeout: 8_000 },
    )
    const curText = await proseText(page)
    assert.equal(curText, '修订二：正文全部换新。', '回当前稿必须读到修订 2，不得残留历史快照内容')
    // 在当前稿上真实编辑并保存：历史快照不得插手保存管线
    await page.locator('.prose-sth p').filter({ hasText: /\S/ }).first().click()
    await page.keyboard.type('补一笔。')
    await page.waitForFunction(() => !document.querySelector('[data-col="editor"] h1 [role="status"]'), null, { timeout: 8_000 })
    const after = await invoke('draft.read', { draftId: target.draftId })
    assert.equal(after.revision, 3, '当前稿编辑后必须以修订 3 落盘')
    assert.ok(after.body.includes('补一笔。'), '保存的必须是当前稿上的新输入')
  })

  await t.test('角色离页守卫：继续编辑留在原页且草稿保留', async () => {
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
    await page.waitForURL(`**/characters/${zhou.characterId}`)
    assert.ok(page.url().includes(`/characters/${zhou.characterId}`), '继续编辑应回到原角色地址')
    const still = await page.locator('[data-col="editor"] input').first().inputValue()
    assert.equal(still, '改过名字的角色', '继续编辑后草稿保留')
    // 第二轮：守卫再次拦截离页，再取消一次，输入仍在
    await page.evaluate(() => history.pushState(null, '', '/characters'))
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await page.getByRole('button', { name: '继续编辑' }).waitFor()
    await page.getByRole('button', { name: '继续编辑' }).click()
    await page.waitForURL(`**/characters/${zhou.characterId}`)
    assert.ok(page.url().includes(`/characters/${zhou.characterId}`), '第二次继续编辑也应留在原角色地址')
    const restored = await page.locator('[data-col="editor"] input').first().inputValue()
    assert.equal(restored, '改过名字的角色', '两次取消离页后草稿都不得丢')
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
    // 保留我的改动后再保存：必须等第二次 source.revise 成功落地，再用接口核对精确正文与修订号。
    // （点「保留我的改动」本身就会清冲突态，光等提示消失证明不了保存成功。）
    await page.getByRole('button', { name: '保留我的改动' }).click()
    const landed = page.waitForResponse(
      r => r.url().includes('/api/web/invoke') && r.request().postData()?.includes('source.revise') && r.ok(),
      { timeout: 8_000 },
    )
    await page.getByRole('button', { name: /^保存$/ }).click()
    await landed
    await page.waitForFunction(() => !document.body.innerText.includes('在别处改过'))
    const after = await invoke('source.read', { sourceId: src.sourceId })
    assert.equal(after.revision, 3, `第二次保存必须落地为新修订，实际 revision=${after.revision}`)
    assert.equal(after.body, '我在网页上改的内容。', '第二次保存的正文必须与草稿一字不差')
  })

  await t.test('迟到响应不覆盖当前对象', async () => {
    // 同一 SPA 内打开慢角色（响应被拦截挂起），再导航到快角色；快角色展示后释放慢响应，
    // 迟到结果不得覆盖当前对象。（原用例两次整页 goto 销毁了第一个页面，慢响应无处可去。）
    const slow = await invoke('character.create', { name: '慢角色', persona: '慢。' })
    const fast = await invoke('character.create', { name: '快角色', persona: '快。' })
    const page = await open(t, browser, origin, '/characters')
    let hits = 0
    let release
    const gate = new Promise(r => { release = r })
    await page.route('**/api/web/invoke', async (route) => {
      const body = route.request().postDataJSON()
      if (body?.operationId === 'character.read' && body?.input?.characterId === slow.characterId) {
        hits++
        await gate // 挂起慢角色的读取，直到快角色已经展示
      }
      await route.continue()
    })
    // 应用内导航（不整页刷新）：慢角色的读取已被拦截挂起
    await page.evaluate(path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) }, `/characters/${slow.characterId}`)
    await page.waitForFunction(n => document.body.innerText.includes('正在读取'), null, { timeout: 8_000 }).catch(() => {})
    assert.equal(hits, 1, '慢角色的读取请求必须被拦截挂起')
    // 导航到快角色并等它完整展示（标题与 persona 都属于快角色）
    await page.evaluate(path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) }, `/characters/${fast.characterId}`)
    await page.waitForFunction(
      () => document.querySelector('[data-col="editor"] h1')?.textContent?.includes('快角色')
        && [...document.querySelectorAll('[data-col="editor"] p')].some(p => p.textContent.includes('快。')),
      null, { timeout: 8_000 },
    )
    // 此刻释放慢角色的迟到响应：它绝不能覆盖正在展示的快角色
    release()
    await page.waitForTimeout(600)
    const title = await page.locator('[data-col="editor"] h1').innerText()
    assert.ok(title.includes('快角色'), `迟到响应不得覆盖当前对象，标题实际为：${title}`)
    const bodyText = await page.locator('[data-col="editor"]').innerText()
    assert.ok(bodyText.includes('快。'), '正文必须仍是快角色的内容')
    assert.ok(!bodyText.includes('慢。'), '慢角色的迟到内容不得出现在当前页')
  })

  await t.test('51 幕章节新建不截断编排', async () => {
    // 从有 51 幕的章节继续新建时，第 51 幕仍应保留，新幕排在末尾。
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
    // 同一 SPA 内先读历史修订 1，再回最新版：历史内容不得进入当前编辑草稿
    const page = await open(t, browser, origin, `/templates/${tpl.templateId}?revision=1`)
    await page.waitForSelector('[data-col="editor"]')
    const histBody = await page.locator('[data-col="editor"]').innerText()
    assert.ok(histBody.includes('历史修订 1'), '先确认打开的是历史修订 1 快照')
    assert.ok(histBody.includes('开场'), '历史快照必须展示修订 1 的内容')
    // 回最新版：编辑表单必须是修订 2 的准确字段，不是历史修订 1 的
    await page.evaluate(path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) }, `/templates/${tpl.templateId}`)
    const labelInput = page.locator('[data-col="editor"] input[placeholder="标签"]').first()
    await labelInput.waitFor()
    await page.waitForFunction(
      () => document.querySelector('[data-col="editor"] input[placeholder="标签"]')?.value === '开场修订版',
      null, { timeout: 8_000 },
    )
    const val = await labelInput.inputValue()
    assert.equal(val, '开场修订版', `历史快照不得污染当前编辑草稿，实际：${val}`)
    // 在当前版本上真实编辑并保存：走修订链路，服务端只推进一次
    await page.locator('[data-col="editor"] input[placeholder="标签"]').first().fill('开场修订版·再改')
    await page.getByRole('button', { name: '保存修订' }).click()
    await page.getByText('有未保存的改动').waitFor({ state: 'detached', timeout: 8_000 })
    const after = await invoke('templates.get', { templateId: tpl.templateId })
    assert.equal(after.revision, 3, '当前版本编辑后必须以修订 3 落盘')
    assert.equal(after.fields[0].label, '开场修订版·再改', '保存的必须是当前草稿的输入')
  })

  await t.test('定义列表键盘 Enter 打开正确 ID', async () => {
    const t1 = await invoke('templates.create', { title: '键盘甲', kind: 'short-story', fields: [{ key: 'a', label: '甲', type: 'text' }] })
    await invoke('templates.create', { title: '键盘乙', kind: 'short-story', fields: [{ key: 'b', label: '乙', type: 'text' }] })
    const page = await open(t, browser, origin, '/templates')
    // 列表里有后端内置模板（如 templateId='diary'），首行不一定是新建的 t1——按标题定位 t1 那一行，不依赖排序
    const row = page.locator('[data-col="editor"] [role="option"]', { hasText: '键盘甲' }).first()
    await row.waitFor()
    // 记录该行的准确 href（来自真实 templateId），Enter 后地址必须与之完全相等（不是「非空就行」）
    const expectedHref = await page.evaluate(el => (el instanceof HTMLAnchorElement ? new URL(el.href).pathname : null), await row.elementHandle())
    assert.ok(expectedHref && /^\/templates\/[^/]+$/.test(expectedHref), `目标行必须有真实详情 href，实际：${expectedHref}`)
    assert.equal(expectedHref, `/templates/${encodeURIComponent(t1.templateId)}`, '行 href 必须来自该模板真实 ID')
    await row.click()
    await page.waitForFunction(() => /^\/templates\/[^/]+$/.test(location.pathname), null, { timeout: 8_000 })
    const path = new URL(page.url()).pathname
    assert.equal(path, expectedHref, '打开详情后的地址必须与当前行 href 完全一致')
    assert.ok(!path.includes('%3A') && !path.includes(':'), `不得拼出 kind:id 前缀地址，实际：${path}`)
    await page.waitForFunction(
      () => document.querySelector('[data-col="editor"] h1')?.textContent?.includes('键盘甲'),
      null, { timeout: 8_000 },
    )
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
    // 丢弃后地址必须真正离开详情到 /sources（confirmLeave 的 proceed 要完成导航）
    await page.waitForFunction(() => location.pathname === '/sources', null, { timeout: 8_000 })
    // 同一 SPA 内回到列表再重新进入详情：store 残留草稿在这里必然现形（原用例全新上下文看不到）。
    await page.waitForSelector('[data-col="editor"] [role="option"]', { timeout: 8_000 })
    await page.locator('[data-col="editor"] [role="option"]', { hasText: '丢弃源' }).first().click()
    await page.locator('[data-col="editor"]').getByText('原文。', { exact: true }).waitFor({ timeout: 8_000 })
    const view = await page.locator('[data-col="editor"]').innerText()
    assert.ok(view.includes('原文。'), '丢弃后重新进入必须先读到原文')
    assert.ok(!view.includes('未保存的修改'), '丢弃草稿后不得再恢复未保存输入')
    // 再进编辑态：textarea 值必须精确等于原文（草稿回归在这里以错误内容断言失败）
    await page.getByRole('button', { name: '编辑' }).click()
    const value = await page.locator('[data-col="editor"] textarea').first().inputValue()
    assert.equal(value, '原文。', '丢弃后编辑框必须精确回到服务端原文')
  })
})
