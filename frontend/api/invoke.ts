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
