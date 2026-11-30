// 设置与连接专用的最小 REST 客户端。
// 连接管理是服务器级 REST（server.ts 的 /api/ 分支），不是业务操作，不走 invoke/receipt。
// 只用无需 Bearer 的 web 分支入口：GET /api/web/connections、POST /api/web/connections/code、
// POST /api/web/connections/{id}/revoke、GET /api/web/providers/media（见 docs/FRONTEND_BACKEND.md）。
import { ApiError, REQUEST_TIMEOUT_MS, describe } from '../api/invoke'

export { ApiError, describe }

async function request<T>(method: 'GET' | 'POST', path: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new ApiError('network', 0, (error as Error).name === 'TimeoutError' ? 'timeout' : 'network', '网络没有响应')
  }
  let value: (T & { code?: string, error?: string, message?: string }) | undefined
  try {
    value = await response.json()
  } catch {
    if (response.ok) throw new ApiError('network', 0, 'truncated', '网络没有响应')
  }
  if (!response.ok) {
    const KIND: Record<number, 'input' | 'auth' | 'forbidden' | 'missing' | 'conflict' | 'too_large' | 'server'> = { 400: 'input', 401: 'auth', 403: 'forbidden', 404: 'missing', 409: 'conflict', 413: 'too_large' }
    throw new ApiError(KIND[response.status] ?? 'server', response.status, value?.code ?? value?.error ?? 'unknown', value?.message ?? `请求失败（${response.status}）`)
  }
  return value as T
}

export interface Connection { connectionId: string, clientName: string, createdAt: string, revokedAt: string | null }
export interface PairingCode { code: string, expiresAt: string }
export interface MediaProviderStatus { status: 'ready' | 'unconfigured' | 'unreachable' | 'invalid_config', provider?: string, message?: string }

export const listConnections = () => request<{ items: Connection[] }>('GET', '/api/web/connections')
export const issueCode = () => request<PairingCode>('POST', '/api/web/connections/code')
export const revokeConnection = (connectionId: string) => request<{ connectionId: string, revoked: true }>('POST', `/api/web/connections/${encodeURIComponent(connectionId)}/revoke`)
export const mediaProviderStatus = () => request<MediaProviderStatus>('GET', '/api/web/providers/media')
