// 调后端的唯一入口：POST /api/web/invoke。
// 规则见 docs/FRONTEND_BACKEND.md「一次保存与一次网络重试」：
//  - 每个新动作一个新的 stepId；
//  - 写操作超时或网络断开后，先用原 stepId 查 receipt，回执不存在才用完全相同的输入重发一次；
//  - 领域 409 交给调用方保留草稿并提示冲突。

export type ErrorKind = 'input' | 'auth' | 'forbidden' | 'missing' | 'conflict' | 'too_large' | 'network' | 'server'

export class ApiError extends Error {
  constructor(readonly kind: ErrorKind, readonly status: number, readonly code: string, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

const KIND: Record<number, ErrorKind> = { 400: 'input', 401: 'auth', 403: 'forbidden', 404: 'missing', 409: 'conflict', 413: 'too_large' }

/** 写操作单次请求的超时。读操作用同一值；超时后读操作由调用方换新 stepId 重试。 */
export const REQUEST_TIMEOUT_MS = 10_000

async function post<T>(path: 'invoke' | 'receipt', body: object, timeoutMs: number): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/web/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new ApiError('network', 0, (error as Error).name === 'TimeoutError' ? 'timeout' : 'network', '网络没有响应')
  }
  let value: { result?: T, code?: string, error?: string, message?: string } | undefined
  try {
    value = await response.json()
  } catch {
    // 响应头到了、正文没读完（断流、超时、截断）：请求可能已经落地，按「网络没有确定结果」处理，交给回执恢复
    if (response.ok) throw new ApiError('network', 0, 'truncated', '网络没有响应')
  }
  if (!response.ok) {
    const kind = KIND[response.status] ?? 'server'
    throw new ApiError(kind, response.status, value?.code ?? value?.error ?? 'unknown', value?.message ?? `请求失败（${response.status}）`)
  }
  if (!value || typeof value !== 'object' || !('result' in value)) throw new ApiError('network', 0, 'truncated', '网络没有响应')
  return value.result as T
}

export function newStep(): string { return crypto.randomUUID() }

// ---- 结果未确认写请求的最小持久化日志（sessionStorage：只活到这次会话，重启浏览器不复活旧请求）----
// 刷新/关页时内存里的 unresolved 会丢；这里只留「对账必须」的三元组，不存正文快照：
// 正文的持久化在各领域自己的草稿机制（写作稿在内存 + beforeunload 拦截；领域页有 store 草稿）。
export interface PendingLogEntry { operationId: string, stepId: string, input: string }
const PENDING_KEY = 'sth.pendingWrites'

export function pendingWritesLoad(): Record<string, PendingLogEntry> {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    if (!raw) return {}
    const value = JSON.parse(raw) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return value as Record<string, PendingLogEntry>
  } catch { return {} }
}

/** 覆盖整份日志；空表时移除键，不把垃圾留到下次启动 */
export function pendingWritesSave(map: ReadonlyMap<string, PendingLogEntry>) {
  try {
    if (!map.size) { sessionStorage.removeItem(PENDING_KEY); return }
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(Object.fromEntries(map)))
  } catch { /* 隐私模式等写不进去时退化为纯内存行为，保存流程本身不受影响 */ }
}

/** 启动对账：落地 → landed；没有回执 → null（可安全重发）；查询本身失败 → 抛给调用方保留日志 */
export async function pendingWritesReconcile(map: Map<string, PendingLogEntry>): Promise<Map<string, unknown>> {
  const landed = new Map<string, unknown>()
  for (const [key, p] of [...map]) {
    const result = await receipt(p.operationId, p.stepId).catch((error: unknown) => {
      // 只读请求失败（网络/5xx）不代表写没落地：保留记录，让调用方决定稍后重试
      if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'server')) throw error
      return null
    })
    if (result !== null) landed.set(key, result)
    map.delete(key)
  }
  pendingWritesSave(map)
  return landed
}

/** 查某次写请求的结果。返回 null 表示后端没有这次请求的回执（请求没有落地） */
export async function receipt<T>(operationId: string, stepId: string): Promise<T | null> {
  try {
    return await post<T>('receipt', { operationId, stepId }, REQUEST_TIMEOUT_MS)
  } catch (error) {
    if (error instanceof ApiError && error.code === 'operation_receipt_not_found') return null
    throw error
  }
}

export interface InvokeOptions {
  /** 写操作传入：同一个动作的重试必须沿用同一个 stepId */
  stepId?: string
  write?: boolean
  timeoutMs?: number
}

export async function invoke<T>(operationId: string, input: object, options: InvokeOptions = {}): Promise<T> {
  const stepId = options.stepId ?? newStep()
  const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const payload = { operationId, stepId, input }
  try {
    return await post<T>('invoke', payload, timeout)
  } catch (error) {
    if (!options.write || !(error instanceof ApiError) || error.kind !== 'network') throw error
    return recover<T>(payload, timeout)
  }
}

/** 写请求结果不明：先查回执，没有回执再原样重发一次。两步都失败就把「结果不明」交给调用方。 */
async function recover<T>(payload: { operationId: string, stepId: string, input: object }, timeout: number): Promise<T> {
  try {
    return await post<T>('receipt', { operationId: payload.operationId, stepId: payload.stepId }, timeout)
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'operation_receipt_not_found') {
      throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
    }
  }
  try {
    return await post<T>('invoke', payload, timeout)
  } catch (error) {
    if (error instanceof ApiError && error.kind !== 'network') throw error
    throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
  }
}

/** 一次性外部动作（提交任务、批次、对任务的操作）：跨点击记住 stepId 与输入，
   结果未确认后再次调用先核回执，落地就直接用真实结果，不再重发。 */
export type PendingOp = { operationId: string, stepId: string, input: object }

export async function once<T>(pending: PendingOp | undefined, operationId: string, input: object): Promise<{ result: T, pending: PendingOp | undefined }> {
  const same = pending && pending.operationId === operationId && JSON.stringify(pending.input) === JSON.stringify(input)
  if (same) {
    const landed = await receipt<T>(pending.operationId, pending.stepId)
    if (landed !== null) return { result: landed, pending: undefined }
  }
  const stepId = same ? pending.stepId : newStep()
  const self: PendingOp = { operationId, stepId, input }
  try {
    const result = await invoke<T>(operationId, input, { stepId, write: true })
    return { result, pending: undefined }
  } catch (error) {
    // 只有结果未确认（网络）才记住 pending；输入错误、冲突等是确定失败，直接抛出
    if (error instanceof ApiError && error.kind === 'network') return Promise.reject(new UncertainError(self))
    throw error
  }
}

/** 结果未确认的一次性动作：携带已发出的 operationId/stepId/input，供下次先核回执 */
export class UncertainError extends Error {
  constructor(readonly pending: PendingOp) {
    super('结果未确认')
    this.name = 'UncertainError'
  }
}

/** 带日志键的一次性动作：与 once 相同的回执语义，但每次 pending 变化都写进共享日志，
 *  刷新/重开页面后能用 pendingWritesLoad/pendingWritesReconcile 找回这笔请求（P1-6）。 */
export async function onceLogged<T>(logKey: string, pending: PendingOp | undefined, operationId: string, input: object): Promise<{ result: T, pending: PendingOp | undefined }> {
  try {
    const out = await once<T>(pending, operationId, input)
    const log = new Map(Object.entries(pendingWritesLoad()))
    log.delete(logKey)
    pendingWritesSave(log)
    return out
  } catch (error) {
    if (error instanceof UncertainError) {
      const log = new Map(Object.entries(pendingWritesLoad()))
      log.set(logKey, { operationId: error.pending.operationId, stepId: error.pending.stepId, input: JSON.stringify(error.pending.input) })
      pendingWritesSave(log)
    }
    throw error
  }
}

/** 面向作者的一句话错误说明 */
export function describe(error: unknown): string {
  if (!(error instanceof ApiError)) return '出了点问题，请重试'
  switch (error.kind) {
    case 'input': return '内容不符合要求：' + error.message
    case 'auth': return '需要重新登录'
    case 'forbidden': return '这个页面的来源没有通过校验'
    case 'missing': return error.code === 'operation_receipt_not_found' ? '找不到这次操作的记录' : '内容不存在或已被移走'
    case 'conflict': return '内容已在别处更新'
    case 'too_large': return '内容太大，请缩短后再试'
    case 'network': return error.code === 'uncertain' ? '保存结果未确认，稍后会再试' : '网络没有响应'
    default: return '服务暂时出错，请重试'
  }
}
