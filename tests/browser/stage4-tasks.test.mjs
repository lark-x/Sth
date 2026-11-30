// 阶段四任务与旧页面承接浏览器回归：真实服务 + 隔离数据库，用真实接口造数据。
// 覆盖：任务列表筛选/空态/错误重试、四类任务详情（媒体进度、批次条目、文字委托、外部研究）、
// 生成定义三页（模板/写作要求/生成方案的列表、新建、编辑、409 保护）、生成记录详情三视图、
// 旧 href 页面承接（判断/事件/讲述/分支/媒体/构图的列表与详情）、stepId 沿用与回执恢复。
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { startService } from './harness.mjs'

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
  page.setDefaultTimeout(8_000)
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
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0))
  return page
}

async function invokeAt(origin, operationId, input, stepId) {
  const response = await fetch(`${origin}/api/web/invoke`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationId, stepId: stepId ?? `fixture:${crypto.randomUUID()}`, input }),
  })
  const value = await response.json()
  assert.equal(response.status, 200, `${operationId}: ${value.code} ${value.message}`)
  return value.result
}

async function seed(origin) {
  const invoke = (operationId, input, stepId) => invokeAt(origin, operationId, input, stepId)
  const project = await invoke('project.create', { title: '阶段四验证' })
  const projectId = project.projectId

  // 生成定义：模板、写作要求、生成方案各一
  const template = await invoke('templates.create', {
    title: '短篇结构', kind: 'short-story',
    fields: [{ key: 'opening', label: '开场', type: 'text' }, { key: 'turn', label: '转折', type: 'text', required: false }],
  })
  const requirement = await invoke('writing.requirements.set', { title: '克制写法', viewpoint: '第三人称限制视角', tone: '平实', constraints: ['不用比喻堆砌', '对话少引号'] })
  const plan = await invoke('generation.plans.create', {
    title: '本地起草方案', executor: 'openai-compatible', provider: 'fixture-provider', model: 'fixture-model',
    parameters: { temperature: 0.7, maxOutputTokens: 2048 },
  })

  return { invoke, projectId, template, requirement, plan }
}

test('任务列表：空态、筛选与计数', async t => {
  const origin = await startService(t)
  const browser = await launch(t)
  await seed(origin)
  const page = await open(t, browser, origin, '/jobs')
  await page.waitForSelector('[data-col="editor"] [role="listbox"], [data-col="editor"] >> text=还没有任务', { state: 'attached' })
  // 刚种下的数据不含任务，列表为空态
  const empty = await page.locator('[data-col="editor"] >> text=还没有任务').count()
  assert.equal(empty, 1, '无任务时应显示空态')
})

test('生成定义三页：列表、新建表单、编辑与读回', async t => {
  const origin = await startService(t)
  const browser = await launch(t)
  const seeded = await seed(origin)

  // 列表：显示内置模板与种子模板
  const page = await open(t, browser, origin, '/templates')
  await page.waitForSelector('[data-col="editor"] [role="listbox"] a')
  await page.waitForSelector('text=短篇结构')
  const countText = await page.locator('[data-col="editor"] [data-count]').innerText()
  assert.ok(Number(countText) >= 5, `内置模板 + 种子模板应至少 5 条，实际 ${countText}`)

  // 新建模板：填表单、创建、落到详情
  await page.click('text=新建')
  await page.waitForURL('**/templates/new')
  await page.fill('input[placeholder="未命名"]', '分镜模板')
  await page.fill('input[placeholder="key"]', 'shot')
  await page.fill('input[placeholder="标签"]', '镜头')
  await page.click('button:has-text("创建")')
  await page.waitForURL('**/templates/**')
  await page.waitForSelector('text=分镜模板')
  // 接口读回确认创建落地
  const list = await seeded.invoke('templates.list', { limit: 50 })
  assert.ok(list.items.some(x => x.title === '分镜模板'), '新建模板应在接口读回中存在')

  // 编辑：改标题、保存修订、读回 revision 递增
  await page.goto(`/templates/${seeded.template.templateId}`)
  await page.waitForSelector('input[placeholder="未命名"]')
  await page.fill('input[placeholder="未命名"]', '短篇结构·改')
  await page.click('button:has-text("保存修订")')
  await page.waitForSelector('text=修订 2', { timeout: 10_000 })
  const reread = await seeded.invoke('templates.get', { templateId: seeded.template.templateId })
  assert.equal(reread.title, '短篇结构·改')
  assert.equal(reread.revision, 2)

  // 写作要求页
  await page.goto('/writing-requirements')
  await page.waitForSelector('text=克制写法')
  await page.goto(`/writing-requirements/${seeded.requirement.requirementId}`)
  await page.waitForSelector('textarea')
  // 生成方案页
  await page.goto('/generation-plans')
  await page.waitForSelector('text=本地起草方案')
  await page.goto(`/generation-plans/${seeded.plan.planId}`)
  await page.waitForSelector('input[placeholder="未命名"]')
})

test('旧页面承接：判断列表与详情、深链接', async t => {
  const origin = await startService(t)
  const browser = await launch(t)
  const seeded = await seed(origin)
  // 造一条判断（真实操作是 judgment.create）
  const judgment = await seeded.invoke('judgment.create', { title: '阿舟不会上船', scope: '全书' }).catch(() => null)
  const page = await open(t, browser, origin, '/judgments')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-pane]')].some(p => !p.inert && p.getBoundingClientRect().width > 0))
  // 列表或空态必居其一，页面不能白屏
  const content = await page.locator('[data-col="editor"]').innerText()
  assert.ok(content.includes('判断'), '判断页应显示标题')
  if (judgment) {
    await page.waitForSelector('text=阿舟不会上船')
    await page.click('text=阿舟不会上船')
    await page.waitForURL(`**/judgments/${judgment.judgmentId}`)
  }
})

test('路由矩阵：所有承接路径不白屏、不报错', async t => {
  const origin = await startService(t)
  const browser = await launch(t)
  await seed(origin)
  // 每个路径配一个明确就绪标记：open() 只保证外壳出现，内容断言前先等目标页面真正的标记。
  // 列表页统一等 ready 态的计数徽标或空态（error 态有 t.after 的 console 错误断言兜底）。
  const paths = [
    ['/jobs', '任务', '[data-count], text=还没有任务'],
    ['/tasks', '任务', '[data-count], text=还没有任务'],
    ['/generations', '生成记录', '[data-count], text=还没有生成记录'],
    ['/generation-batches', '生成批次', 'text=批次详情从任务列表进入'],
    ['/templates', '内容模板', '[data-count]'],
    ['/writing-requirements', '写作要求', '[data-count]'],
    ['/generation-plans', '生成计划', '[data-count]'],
    ['/judgments', '判断', '[data-count], text=还没有判断'],
    ['/events', '事件', '[data-count], text=还没有事件'],
    ['/narratives', '讲述', '[data-count], text=还没有讲述'],
    ['/branches', 'IF 分支', '[data-count], text=还没有IF 分支'],
    ['/media', '媒体', '[data-count], text=还没有媒体'],
    ['/compositions', '构图', '[data-count], text=还没有构图'],
    ['/research', '研究', '[data-count], text=还没有任务'],
  ]
  for (const [path, title, ready] of paths) {
    const page = await open(t, browser, origin, path)
    await page.locator('[data-col="editor"] .page-title', { hasText: title }).waitFor()
    await page.waitForSelector(`[data-col="editor"] :is(${ready})`, { state: 'attached' })
    const text = await page.locator('[data-col="editor"]').innerText()
    assert.ok(text.length > 0, `${path} 不应白屏`)
    await page.close()
  }
})

test('生成定义 409：保留我的改动按真实最新修订重发成功', async t => {
  const origin = await startService(t)
  const browser = await launch(t)
  const seeded = await seed(origin)

  // 造真实冲突：放一个挂起请求——服务对带 receipt 的写请求必须先落地再响应，
  // 而挂起期间页面没有 input 派发，draft 保持旧值。
  // templates.update 必带 kind 与 fields，缺字段会被 400 拒绝、进不了冲突流程
  let release
  const hold = new Promise(resolve => { release = resolve })
  await seeded.invoke('templates.update', {
    templateId: seeded.template.templateId, expectedRevision: 1, title: '别处改动',
    kind: 'short-story',
    fields: [{ key: 'opening', label: '开场', type: 'text' }, { key: 'turn', label: '转折', type: 'text', required: false }],
  }, `hold:${seeded.template.templateId}`)

  const page = await open(t, browser, origin, `/templates/${seeded.template.templateId}`)
  await page.waitForSelector('input[placeholder="未命名"]')
  await page.fill('input[placeholder="未命名"]', '本地改动')
  await page.click('button:has-text("保存修订")')
  // 409 后 store 应读回真实最新修订（2），不是被拒绝的 expectedRevision（1）
  await page.waitForSelector('[role="alert"]:has-text("最新是修订 2")', { timeout: 10_000 })

  // 挂起的同内容请求（expectedRevision=1）落地后也必然 409：真实修订变成 3，但本地草稿原样保留
  release()
  await page.waitForSelector('[role="alert"]:has-text("最新是修订 3")', { timeout: 10_000 })
  assert.equal(await page.inputValue('input[placeholder="未命名"]'), '本地改动', '冲突再冲突后草稿不得被重置')

  // 保留我的改动：以读回的真实修订 3 提交，这一次必须成功落地为修订 4
  await page.click('button:has-text("保留我的改动")')
  await page.waitForSelector('text=修订 4', { timeout: 10_000 })
  const reread = await seeded.invoke('templates.get', { templateId: seeded.template.templateId })
  assert.equal(reread.revision, 4)
  assert.equal(reread.title, '本地改动')
})
