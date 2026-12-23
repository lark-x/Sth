import { ApiError, REQUEST_TIMEOUT_MS } from '../api/invoke'

export type DiscoveredModel = {
  id: string
  ownedBy?: string
  displayName?: string
  suggestedKind: 'image' | 'text'
  supportsEdit?: boolean
  supportsVision?: boolean
}

export async function discoverModels(input: {
  baseUrl: string
  apiKey?: string
  reuseSavedFrom?: 'text' | 'art'
  modelId?: string
}): Promise<{ baseUrl: string; models: DiscoveredModel[] }> {
  let response: Response
  try {
    response = await fetch('/api/web/models/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sth-web-client': 'browser' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new ApiError('network', 0, (error as Error).name === 'TimeoutError' ? 'timeout' : 'network', '网络没有响应，请检查地址或稍后重试。')
  }
  let value: { baseUrl?: string; models?: DiscoveredModel[]; code?: string; error?: string; message?: string } | undefined
  try {
    value = await response.json()
  } catch {
    if (response.ok) throw new ApiError('network', 0, 'truncated', '路由返回的模型列表不完整。')
  }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('sth:auth-required'))
    const kindMap: Record<number, 'input' | 'auth' | 'forbidden' | 'missing' | 'conflict' | 'too_large' | 'server'> = {
      400: 'input', 401: 'auth', 403: 'forbidden', 404: 'missing', 409: 'conflict', 413: 'too_large',
    }
    throw new ApiError(
      kindMap[response.status] ?? 'server',
      response.status,
      value?.code ?? value?.error ?? 'discover_failed',
      value?.message ?? `拉取模型列表失败（${response.status}）`,
    )
  }
  return {
    baseUrl: value?.baseUrl ?? input.baseUrl,
    models: Array.isArray(value?.models) ? value.models : [],
  }
}
