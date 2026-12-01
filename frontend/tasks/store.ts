// 任务列表与详情状态。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { UncertainError, describe, invoke, once } from '../api/invoke'
import type { PendingOp } from '../api/invoke'
import type { BatchDetail, ExternalDetail, ExternalDocument, JobDetail, ListResult, TaskItem } from './types'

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
  const id = href.split('/').filter(Boolean).pop() ?? href
  return decodeURIComponent(id.replace(/\/prompt$|\/result$/, ''))
}

let detailSeq = 0
export const TASK_DETAIL = reactive({
  href: '' as string,
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  media: null as JobDetail | null,
  batch: null as BatchDetail | null,
  writing: null as unknown | null,
  research: null as ExternalDetail | null,
  /** 研究正文分页：按文档续读拼接（external.get 的 docId+nextOffset）。key 是 docId。 */
  researchPages: reactive({} as Record<string, { body: string, nextOffset?: number, totalChars: number, title: string, origin: string, loading: boolean, error?: string }>),
  /** 取消/重试/核对进行中，防止重复提交 */
  actionPending: '' as '' | 'cancel' | 'retry' | 'reconcile' | 'archive',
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
      const result = await invoke<unknown>('generations.get', { generationId: id })
      if (mine === detailSeq) TASK_DETAIL.writing = result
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

/** 任务操作结果未确认：记住 stepId，下次先核回执，不把未确认说成确定未提交 */
let actionOp: PendingOp | undefined

async function runAction<T>(operationId: string, input: object): Promise<T> {
  try {
    const { result } = await once<T>(actionOp, operationId, input)
    actionOp = undefined
    return result
  } catch (error) {
    if (error instanceof UncertainError) {
      actionOp = error.pending
      TASK_DETAIL.actionError = '结果未确认，再点一次会先查记录，不会重复操作'
    } else {
      actionOp = undefined
      TASK_DETAIL.actionError = describe(error)
    }
    throw error
  }
}

/** 媒体批任务操作：取消剩余排队项 / 重试已确认失败 / 只读核对结果不明项。响应是更新后的任务详情，直接替换。 */
export async function jobAction(action: 'cancel' | 'retry' | 'reconcile', jobId: string) {
  if (TASK_DETAIL.actionPending) return
  TASK_DETAIL.actionPending = action
  TASK_DETAIL.actionError = ''
  try {
    const operationId = action === 'cancel' ? 'jobs.cancel' : action === 'retry' ? 'jobs.retry' : 'jobs.reconcile'
    TASK_DETAIL.media = await runAction<JobDetail>(operationId, { jobId })
  } finally {
    TASK_DETAIL.actionPending = ''
  }
}

/** 文本批次操作：取消剩余 / 重试已确认失败 */
export async function batchAction(action: 'cancel' | 'retry', batchId: string) {
  if (TASK_DETAIL.actionPending) return
  TASK_DETAIL.actionPending = action
  TASK_DETAIL.actionError = ''
  try {
    const operationId = action === 'cancel' ? 'generation.batches.cancel' : 'generation.batches.retry-confirmed-failures'
    TASK_DETAIL.batch = await runAction<BatchDetail>(operationId, { batchId })
  } finally {
    TASK_DETAIL.actionPending = ''
  }
}

/** 外部研究：失败且可重试时按原输入重排队 */
export async function researchRetry(jobId: string) {
  if (TASK_DETAIL.actionPending) return
  TASK_DETAIL.actionPending = 'retry'
  TASK_DETAIL.actionError = ''
  try {
    TASK_DETAIL.research = await runAction<ExternalDetail>('external.retry', { jobId })
  } finally {
    TASK_DETAIL.actionPending = ''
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

/** 外部研究归档结果：成功记录归档来源链接，失败走 actionError */
export interface ArchivedResult { title: string, href: string }
export const researchArchived = reactive({ link: null as ArchivedResult | null })
export async function researchArchive(jobId: string, docId: string) {
  if (TASK_DETAIL.actionPending) return
  TASK_DETAIL.actionPending = 'archive'
  TASK_DETAIL.actionError = ''
  researchArchived.link = null
  try {
    const result = await runAction<ArchivedResult>('external.archive', { jobId, docId })
    researchArchived.link = { title: result.title, href: result.href }
  } finally {
    TASK_DETAIL.actionPending = ''
  }
}
