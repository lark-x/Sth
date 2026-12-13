// 调后端的唯一入口：POST /api/web/invoke。
// 规则见 docs/FRONTEND_BACKEND.md「一次保存与一次网络重试」：
//  - 每个新动作一个新的 stepId；
//  - 写操作超时或网络断开后，先用原 stepId 查 receipt，回执不存在才用完全相同的输入重发一次；
//  - 领域 409 交给调用方保留草稿并提示冲突。

import { newUuid } from '../lib/uuid'
import type { OperationContracts, OperationId, OperationInput, OperationOutput, ReadOperationId, WriteOperationId } from './operations.generated'

export type { OperationContracts, OperationId, OperationInput, OperationOutput, ReadOperationId, WriteOperationId }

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

async function post<T>(path: 'invoke' | 'receipt', body: string, timeoutMs: number): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/web/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sth-Web-Client': 'browser' },
      body,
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
    if (value?.code === 'owner_required' || value?.error === 'owner_required') {
      window.dispatchEvent(new CustomEvent('sth:auth-required'))
    }
    const kind = KIND[response.status] ?? 'server'
    throw new ApiError(kind, response.status, value?.code ?? value?.error ?? 'unknown', value?.message ?? `请求失败（${response.status}）`)
  }
  if (!value || typeof value !== 'object' || !('result' in value)) throw new ApiError('network', 0, 'truncated', '网络没有响应')
  return value.result as T
}

export function newStep(): string { return newUuid() }

// ---- 结果未确认写请求的最小持久化日志（sessionStorage：只活到这次会话，重启浏览器不复活旧请求）----
// 刷新/关页时内存里的 unresolved 会丢；这里只留「对账必须」的三元组，不存正文快照：
// 正文的持久化在各领域自己的草稿机制（写作稿在内存 + beforeunload 拦截；领域页有 store 草稿）。
export interface PendingLogEntry { operationId: string, stepId: string, input: string, /** 调用方附带的业务意图（JSON 字符串）：启动恢复时据此把已落地的动作补回运行态（P1-2） */ payload?: string }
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

/** 启动对账：落地 → landed；没有回执 → 保留在日志里（可安全重发），但绝不能当成已完成交给调用方；
 *  查询本身失败 → 保留该条日志，继续处理其他请求。
 *  传入的 map 只是本领域的子集：落盘只按完整键+stepId 删除本次已落地的条目，
 *  绝不用跨 await 持有的整表快照回写（await 期间别的领域新增的条目会被旧快照覆盖删掉，P1-3）。 */
export async function pendingWritesReconcile(map: Map<string, PendingLogEntry>, keepLanded = false): Promise<{ landed: Map<string, unknown>, retained: Map<string, PendingLogEntry> }> {
  const landed = new Map<string, unknown>()
  const retained = new Map<string, PendingLogEntry>()
  for (const [key, p] of [...map]) {
    let result: unknown
    try { result = await receipt(p.operationId, p.stepId) }
    catch {
      retained.set(key, p)
      continue
    }
    if (result !== null) {
      // 查询完成后重读最新共享日志再删：期间其他领域 pendingWritesSet 的新条目不能跟着丢
      const log = new Map(Object.entries(pendingWritesLoad()))
      if (log.get(key)?.stepId === p.stepId) {
        landed.set(key, result)
        if (!keepLanded) {
          log.delete(key)
          pendingWritesSave(log)
        }
      }
    }
    else retained.set(key, p)
  }
  return { landed, retained }
}

/** 查某次写请求的结果。返回 null 表示后端没有这次请求的回执（请求没有落地） */
export async function receipt<T>(operationId: string, stepId: string, timeout = REQUEST_TIMEOUT_MS): Promise<T | null> {
  try {
    return await post<T>('receipt', JSON.stringify({ operationId, stepId }), timeout)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'operation_receipt_not_found') return null
    throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
  }
}

export interface InvokeOptions {
  /** 写操作传入：同一个动作的重试必须沿用同一个 stepId */
  stepId?: string
  write?: boolean
  canReplay?: () => boolean
  timeoutMs?: number
}

const writeObservers = new Set<(operationId: string) => void>()

export function onWriteCommitted(observer: (operationId: string) => void): () => void {
  writeObservers.add(observer)
  return () => {
    writeObservers.delete(observer)
  }
}

function notifyWriteCommitted(operationId: string) {
  for (const observer of [...writeObservers]) {
    try { observer(operationId) } catch { /* Observer failures must not break committed writes. */ }
  }
}

export async function invoke<T>(operationId: string, input: object, options: InvokeOptions = {}): Promise<T> {
  const stepId = options.stepId ?? newStep()
  const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const payload = JSON.stringify({ operationId, stepId, input, transient: options.write ? undefined : true })
  try {
    const result = await post<T>('invoke', payload, timeout)
    if (options.write) notifyWriteCommitted(operationId)
    return result
  } catch (error) {
    if (!options.write || !ambiguous(error)) throw error
  }
  const landed = await receipt<T>(operationId, stepId, timeout)
  if (landed !== null) {
    if (options.write) notifyWriteCommitted(operationId)
    return landed
  }
  if (options.canReplay && !options.canReplay()) throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
  try {
    const result = await post<T>('invoke', payload, timeout)
    if (options.write) notifyWriteCommitted(operationId)
    return result
  } catch (error) {
    if (!ambiguous(error)) throw error
    throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
  }
}

function ambiguous(error: unknown) {
  return error instanceof ApiError && (error.kind === 'network' || error.status === 408 || error.status >= 500)
}

export type PendingOp = { operationId: string, stepId: string, input: object }

/** 共享日志的精准增删：只动自己这一项，绝不整表覆盖其他领域的条目（P1 修复：按键增删接口） */
export function pendingWritesSet(key: string, entry: PendingLogEntry) {
  const log = new Map(Object.entries(pendingWritesLoad()))
  log.set(key, entry)
  pendingWritesSave(log)
}
export function pendingWritesDelete(key: string, stepId?: string) {
  const log = new Map(Object.entries(pendingWritesLoad()))
  if (stepId !== undefined && log.get(key)?.stepId !== stepId) return
  if (!log.delete(key)) return
  pendingWritesSave(log)
}
/** 领域启动恢复的通用骨架：从共享日志筛出本领域条目 → 对账 → 分发 landed / retained / 查询失败。
 *  返回的 unresolved 装回运行态（retained + 查询失败的全部），调用方据此继续安全重发。 */
export async function reconcileDomain(
  ns: string,
  applyLanded: (key: string, result: unknown, entry: PendingLogEntry) => void,
): Promise<Map<string, PendingLogEntry>> {
  const prefix = `${ns}:`
  // 全程保留完整日志键（P2-8）：pendingWritesReconcile 按完整键+stepId 从共享日志精准删除，
  // 若在这里就去掉命名空间前缀，full.delete(key) 不命中，已落地条目残留、下次启动重复应用旧回执。
  const mine = new Map([...Object.entries(pendingWritesLoad())].filter(([key]) => key.startsWith(prefix)))
  if (!mine.size) return new Map()
  let landed: Map<string, unknown>
  let retained: Map<string, PendingLogEntry>
  try {
    ({ landed, retained } = await pendingWritesReconcile(mine))
  } catch {
    // 查询本身失败（网络没回来）：全部装回，本次会话继续按未确认处理
    return stripPrefix(mine, prefix)
  }
  for (const [key, result] of landed) applyLanded(key.slice(prefix.length), result, mine.get(key)!)
  // 只有返回领域运行态时才去前缀：unresolved 装回后由各领域 persist 重新带前缀写日志
  return stripPrefix(retained, prefix)
}

function stripPrefix(map: Map<string, PendingLogEntry>, prefix: string): Map<string, PendingLogEntry> {
  return new Map([...map].map(([key, entry]) => [key.slice(prefix.length), entry] as const))
}

/** 一次性动作（onceLogged 写入的日志项）的启动恢复：把本命名空间里已落地的项清出日志，返回清单（P1-3）。
 *  一次性动作的语义是「请求已发出、不能盲重发」：恢复时只核回执，由调用方决定如何补记已落地的结果；
 *  没回执的项留在日志里，绝不删除——下次同一目标的动作仍会先核回执。 */
export async function reconcileLogged(ns: string, keepLanded = false): Promise<{ landed: Map<string, unknown>, retained: Map<string, PendingLogEntry> }> {
  const prefix = `${ns}:`
  const mine = new Map([...Object.entries(pendingWritesLoad())].filter(([key]) => key.startsWith(prefix)))
  if (!mine.size) return { landed: new Map(), retained: new Map() }
  try {
    return await pendingWritesReconcile(mine, keepLanded)
  } catch {
    // 查询本身失败（网络没回来）：全部保留在日志，本次会话继续按未确认处理
    return { landed: new Map(), retained: new Map(mine) }
  }
}

/** 一次性外部动作（提交任务、批次、对任务的操作）：跨点击记住 stepId 与输入，
   结果未确认后再次调用先核回执，落地就直接用真实结果，不再重发。 */
export async function once<T>(pending: PendingOp | undefined, operationId: string, input: object,
  persist?: { set: (entry: PendingLogEntry) => void, clear: (self: PendingOp) => void }): Promise<{ result: T, pending: PendingOp | undefined }> {
  const same = pending && pending.operationId === operationId && JSON.stringify(pending.input) === JSON.stringify(input)
  if (same) {
    let landed: T | null
    try {
      landed = await receipt<T>(pending.operationId, pending.stepId)
    } catch {
      // 回执查询本身失败（网络/5xx）：绝不能当成没落地重发，保留原 pending 等下次再核
      throw new UncertainError(pending)
    }
    if (landed !== null) {
      persist?.clear(pending)
      notifyWriteCommitted(operationId)
      return { result: landed, pending: undefined }
    }
  }
  const stepId = same ? pending.stepId : newStep()
  const self: PendingOp = { operationId, stepId, input }
  // 发出请求前先持久化：请求在途时刷新/关页，下次启动仍能找回这笔未确认写请求（P1 修复）
  persist?.set({ operationId: self.operationId, stepId: self.stepId, input: JSON.stringify(self.input) })
  try {
    const result = await invoke<T>(operationId, input, { stepId, write: true })
    persist?.clear(self)
    return { result, pending: undefined }
  } catch (error) {
    // 只有结果未确认（网络）才保留 pending；输入错误、冲突等是确定失败，精准清掉这一项再抛出
    if (error instanceof ApiError && error.kind === 'network') throw new UncertainError(self)
    persist?.clear(self)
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

/** 带日志键的一次性动作：与 once 相同的回执语义，但发送前写进共享日志，
 *  刷新/重开页面后能用 pendingWritesLoad/pendingWritesReconcile 找回这笔请求（P1-6）。 */
export function loggedPending(logKey: string): PendingOp | undefined {
  const entry = pendingWritesLoad()[logKey]
  if (!entry) return
  try { return { operationId: entry.operationId, stepId: entry.stepId, input: JSON.parse(entry.input) } } catch { return }
}

export function onceLogged<T>(logKey: string, pending: PendingOp | undefined, operationId: string, input: object, payload?: string): Promise<{ result: T, pending: PendingOp | undefined }> {
  return once<T>(pending, operationId, input, {
    set: entry => pendingWritesSet(logKey, { ...entry, payload }),
    // 只有当前日志项还是这笔请求自己时才删：后续动作可能已经把日志项换成了新的 stepId
    clear: self => { if (pendingWritesLoad()[logKey]?.stepId === self.stepId) pendingWritesDelete(logKey) },
  })
}

export function callOperation<K extends OperationId>(
  operationId: K,
  input: OperationInput<K>,
  options?: InvokeOptions,
): Promise<OperationOutput<K>> {
  return invoke<OperationOutput<K>>(operationId, input as object, options)
}

export function receiptFor<K extends OperationId>(
  operationId: K,
  stepId: string,
  timeout = REQUEST_TIMEOUT_MS,
): Promise<OperationOutput<K> | null> {
  return receipt<OperationOutput<K>>(operationId, stepId, timeout)
}

export function onceLoggedOperation<K extends OperationId>(
  logKey: string,
  pending: PendingOp | undefined,
  operationId: K,
  input: OperationInput<K>,
  payload?: string,
): Promise<{ result: OperationOutput<K>, pending: PendingOp | undefined }> {
  return onceLogged<OperationOutput<K>>(logKey, pending, operationId, input as object, payload)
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
