// 任务列表与详情状态。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { UncertainError, describe, invoke, loggedPending, onceLogged, pendingWritesDelete, pendingWritesLoad, pendingWritesSet } from '../api/invoke'
import type { BatchDetail, ExternalDetail, ExternalDocument, JobDetail, ListResult, TaskItem } from './types'
import type { GenerationDetail, GenerationPrompt, GenerationResult } from './generation-types'

export const TASKS = reactive({
  items: [] as TaskItem[],
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  /** 服务端没有 kind 过滤；读全分页后在前端筛选，保留真实分页语义 */
  kind: undefined as TaskItem['kind'] | undefined,
  nextOffset: undefined as number | undefined,
  /** 集合键盘选中行：href 即详情地址（任务 id 只有搭配 kind 才唯一，href 天然唯一） */
  selectedHref: null as string | null,
})

let listSeq = 0

export const filteredTasks = () => TASKS.kind ? TASKS.items.filter(x => x.kind === TASKS.kind) : TASKS.items

export async function loadTasks(refresh = false) {
  const mine = ++listSeq
  TASKS.state = 'loading'
  TASKS.error = ''
  if (refresh) {
    TASKS.items = []
    TASKS.nextOffset = undefined
  }
  try {
    const page = await invoke<ListResult<TaskItem>>('tasks.list', { limit: 50, offset: TASKS.nextOffset })
    if (mine !== listSeq) return
    TASKS.items = [...TASKS.items, ...page.items]
    TASKS.nextOffset = page.nextOffset
    TASKS.state = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    TASKS.state = 'error'
    TASKS.error = describe(error)
    throw error
  }
}

export function setTaskKind(kind?: TaskItem['kind']) {
  TASKS.kind = kind
}

export function taskHrefToId(href: string) {
  const clean = href.split('?')[0]!.replace(/\/(?:prompt|result)$/, '')
  const id = clean.split('/').filter(Boolean).pop() ?? clean
  return decodeURIComponent(id)
}

let detailSeq = 0
export const TASK_DETAIL = reactive({
  href: '' as string,
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  media: null as JobDetail | null,
  batch: null as BatchDetail | null,
  writing: null as GenerationDetail | null,
  writingSub: 'detail' as 'detail' | 'prompt' | 'result',
  writingPrompt: null as GenerationPrompt | null,
  writingResult: null as GenerationResult | null,
  research: null as ExternalDetail | null,
  /** 研究正文分页：按文档续读拼接（external.get 的 docId+nextOffset）。key 是 docId。 */
  researchPages: reactive({} as Record<string, { body: string, nextOffset?: number, totalChars: number, title: string, origin: string, loading: boolean, error?: string }>),
  /** 取消/重试/核对进行中：哪个动作、针对哪个目标。锁按目标持有（P2-9），
   *  切换任务不清锁；动作完成时只释放自己的锁，目标不符也不能把别人的锁留在原地 */
  actionPending: {} as Record<string, 'cancel' | 'retry' | 'reconcile' | 'archive'>,
  actionError: '' as string,
})

export async function loadTaskDetail(kind: TaskItem['kind'], href: string) {
  const mine = ++detailSeq
  TASK_DETAIL.href = href
  TASK_DETAIL.state = 'loading'
  TASK_DETAIL.error = ''
  TASK_DETAIL.media = null
  TASK_DETAIL.batch = null
  TASK_DETAIL.writing = null
  TASK_DETAIL.writingSub = 'detail'
  TASK_DETAIL.writingPrompt = null
  TASK_DETAIL.writingResult = null
  TASK_DETAIL.research = null
  for (const key of Object.keys(TASK_DETAIL.researchPages)) delete TASK_DETAIL.researchPages[key]
  try {
    const id = taskHrefToId(href)
    if (kind === 'media') {
      const result = await invoke<JobDetail>('jobs.read', { jobId: id })
      if (mine === detailSeq) TASK_DETAIL.media = result
    } else if (kind === 'batch') {
      const result = await invoke<BatchDetail>('generation.batches.get', { batchId: id })
      if (mine === detailSeq) TASK_DETAIL.batch = result
    } else if (kind === 'writing') {
      const cleanPath = href.split('?')[0]!
      if (cleanPath.endsWith('/prompt')) {
        const result = await invoke<GenerationPrompt>('generations.prompt', { generationId: id })
        if (mine === detailSeq) {
          TASK_DETAIL.writingSub = 'prompt'
          TASK_DETAIL.writingPrompt = result
        }
      } else if (cleanPath.endsWith('/result')) {
        const detail = await invoke<GenerationDetail>('generations.get', { generationId: id })
        const res = detail.result?.resultId
          ? await invoke<GenerationResult>('generations.result.get', { resultId: detail.result.resultId })
          : null
        if (mine === detailSeq) {
          TASK_DETAIL.writingSub = 'result'
          TASK_DETAIL.writing = detail
          TASK_DETAIL.writingResult = res
        }
      } else {
        const result = await invoke<GenerationDetail>('generations.get', { generationId: id })
        if (mine === detailSeq) {
          TASK_DETAIL.writingSub = 'detail'
          TASK_DETAIL.writing = result
        }
      }
    } else {
      const result = await invoke<ExternalDetail>('external.get', { jobId: id })
      if (mine === detailSeq) TASK_DETAIL.research = result
    }
    if (mine !== detailSeq) return
    TASK_DETAIL.state = 'ready'
  } catch (error) {
    if (mine !== detailSeq) return
    TASK_DETAIL.state = 'error'
    TASK_DETAIL.error = describe(error)
    throw error
  }
}

/** 任务操作结果未确认：记住目标与 stepId，下次先核回执，不把未确认说成确定未提交。
 *  每次变化经 onceLogged 写共享日志（P1-6），启动时按目标找回。 */
/** 目标身份统一用详情地址 /jobs/:id、/generation-batches/:id、/generations/:id、/research/:id，
 *  与 TASK_DETAIL.href 天然一致，动作回来后直接相等比较（currentTarget） */
function taskTarget(kind: 'media' | 'batch' | 'writing' | 'research', id: string): string {
  const base = kind === 'media' ? '/jobs' : kind === 'batch' ? '/generation-batches' : kind === 'writing' ? '/generations' : '/research'
  return `${base}/${encodeURIComponent(id)}`
}
// 启动恢复：上次会话未确认的任务动作装回运行态；目标身份从操作与输入推导，下次同一目标的动作先核回执
function deriveTarget(operationId: string, input: object): string {
  const id = String((input as Record<string, unknown>).jobId ?? (input as Record<string, unknown>).batchId ?? '')
  const kind = operationId.startsWith('jobs.') ? 'media' : operationId.startsWith('external.') ? 'research' : 'batch'
  return taskTarget(kind, id)
}

function actionKey(target: string, operationId: string, input: object) {
  return `task:action:${target}:${operationId}:${JSON.stringify(input)}`
}

{
  const entry = pendingWritesLoad()['task:action']
  if (entry) {
    try {
      const input = JSON.parse(entry.input) as object
      const key = actionKey(deriveTarget(entry.operationId, input), entry.operationId, input)
      if (!pendingWritesLoad()[key]) pendingWritesSet(key, entry)
      pendingWritesDelete('task:action')
    } catch { /* 日志损坏按没有处理 */ }
  }
}

/** 动作携带目标身份：迟到的响应只认「当前详情仍是同一个目标」才更新当前视图（P1-5） */
function currentTarget(): string {
  return TASK_DETAIL.href || `${TASK_DETAIL.media?.jobId ?? TASK_DETAIL.batch?.batchId ?? TASK_DETAIL.research?.jobId ?? ''}`
}
const isCurrent = (target: string) => currentTarget() === target

/** 动作锁按目标持有（P2-9）：同一目标同时只允许一个动作；
 *  目标 A 的动作在途时切到 B，B 仍能操作；A 完成时释放自己的锁，不看当前页是谁。 */
function acquireActionLock(action: 'cancel' | 'retry' | 'reconcile' | 'archive', target: string): boolean {
  if (TASK_DETAIL.actionPending[target]) return false
  TASK_DETAIL.actionPending[target] = action
  TASK_DETAIL.actionError = ''
  return true
}
function releaseActionLock(target: string) {
  delete TASK_DETAIL.actionPending[target]
}
async function runAction<T>(target: string, operationId: string, input: object): Promise<T> {
  const key = actionKey(target, operationId, input)
  try {
    const { result } = await onceLogged<T>(key, loggedPending(key), operationId, input)
    return result
  } catch (error) {
    // 迟到错误与成功载荷一样绑定目标：只有详情仍停留在这个目标时才写全局错误（P2-4）
    if (error instanceof UncertainError) {
      if (isCurrent(target)) TASK_DETAIL.actionError = '结果未确认，再点一次会先查记录，不会重复操作'
    } else {
      if (isCurrent(target)) TASK_DETAIL.actionError = describe(error)
    }
    throw error
  }
}

/** 媒体批任务操作：取消剩余排队项 / 重试已确认失败 / 只读核对结果不明项。响应是更新后的任务详情；
 *  目标核对通过才替换当前视图，迟到响应不能覆盖已经切到的另一个任务（P1-5）。 */
export async function jobAction(action: 'cancel' | 'retry' | 'reconcile', jobId: string) {
  const target = taskTarget('media', jobId)
  if (!acquireActionLock(action, target)) return
  try {
    const result = await runAction<JobDetail>(target, action === 'cancel' ? 'jobs.cancel' : action === 'retry' ? 'jobs.retry' : 'jobs.reconcile', { jobId })
    if (isCurrent(target)) TASK_DETAIL.media = result
  } finally {
    // 完成回调释放自己的锁（P2-9）：目标已切走也要把锁清掉，不留永久禁用
    releaseActionLock(target)
  }
}

/** 文本批次操作：取消剩余 / 重试已确认失败 */
export async function batchAction(action: 'cancel' | 'retry', batchId: string) {
  const target = taskTarget('batch', batchId)
  if (!acquireActionLock(action, target)) return
  try {
    const result = await runAction<BatchDetail>(target, action === 'cancel' ? 'generation.batches.cancel' : 'generation.batches.retry-confirmed-failures', { batchId })
    if (isCurrent(target)) TASK_DETAIL.batch = result
  } finally {
    releaseActionLock(target)
  }
}

/** 外部研究：失败且可重试时按原输入重排队 */
export async function researchRetry(jobId: string) {
  const target = taskTarget('research', jobId)
  if (!acquireActionLock('retry', target)) return
  try {
    const result = await runAction<ExternalDetail>(target, 'external.retry', { jobId })
    if (isCurrent(target)) TASK_DETAIL.research = result
  } finally {
    releaseActionLock(target)
  }
}

/** 研究正文续读：同一文档按 nextOffset 一页页拼接，显示已读长度与总长度；失败可重试，不丢已读部分 */
export async function researchReadMore(doc: ExternalDocument) {
  const jobId = TASK_DETAIL.research?.jobId
  if (!jobId) return
  if (!TASK_DETAIL.researchPages[doc.docId]) {
    TASK_DETAIL.researchPages[doc.docId] = {
      body: doc.body, nextOffset: doc.nextOffset, totalChars: doc.totalChars, title: doc.title, origin: doc.origin, loading: false,
    }
  }
  // 必须经 reactive 读回：reactive() 返回新代理，持有字面量/旧引用赋值不会触发界面更新
  const page = TASK_DETAIL.researchPages[doc.docId]!
  if (page.nextOffset === undefined || page.loading) return
  page.loading = true
  page.error = undefined
  try {
    const next = await invoke<ExternalDetail>('external.get', { jobId, docId: doc.docId, offset: page.nextOffset })
    const chunk = next.result && 'documents' in next.result ? next.result.documents.find(d => d.docId === doc.docId) : undefined
    if (!chunk) { page.nextOffset = undefined; return }
    page.body += chunk.body
    page.nextOffset = chunk.nextOffset
    page.totalChars = chunk.totalChars
  } catch (error) {
    page.error = describe(error)
  } finally {
    page.loading = false
  }
}

/** 外部研究归档结果：成功记录归档来源链接（目标核对通过才更新当前视图），失败走 actionError */
export interface ArchivedResult { title: string, href: string }
export const researchArchived = reactive({ link: null as ArchivedResult | null })
export async function researchArchive(jobId: string, docId: string) {
  const target = taskTarget('research', jobId)
  if (!acquireActionLock('archive', target)) return
  researchArchived.link = null
  try {
    const result = await runAction<ArchivedResult>(target, 'external.archive', { jobId, docId })
    if (isCurrent(target)) researchArchived.link = { title: result.title, href: result.href }
  } finally {
    releaseActionLock(target)
  }
}
