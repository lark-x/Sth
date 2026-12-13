// 工作区 SSE 实时事件流客户端：接收后端已提交写入通知，触发缓存失效与轻量视图刷新。
import { invalidateQueryCache } from './query-cache'

export type LiveEvent =
  | {
      type: 'write'
      operationId: string
      source: 'web' | 'harness'
      projectId?: string
      ts: number
    }
  | {
      type: 'preferences'
      ts: number
    }

type Listener = (event: LiveEvent) => void

let source: EventSource | null = null
const listeners = new Set<Listener>()

function dispatchEvent(event: LiveEvent): void {
  if (event.type === 'write') {
    const tags = ['today', 'inventory']
    if (event.operationId.startsWith('asset.')) tags.push('assets')
    if (event.projectId) tags.push(`project:${event.projectId}`)
    invalidateQueryCache(tags)
  }
  for (const listener of [...listeners]) {
    try {
      listener(event)
    } catch {
      /* Isolate failing listeners so remaining subscribers continue updating. */
    }
  }
}

export function startLiveEvents(): void {
  if (source || typeof EventSource === 'undefined') return
  const es = new EventSource('/api/web/events')
  es.addEventListener('write', raw => {
    try {
      const parsed = JSON.parse((raw as MessageEvent<string>).data) as LiveEvent
      if (parsed?.type === 'write') dispatchEvent(parsed)
    } catch {
      /* Ignore malformed SSE payloads. */
    }
  })
  es.addEventListener('preferences', raw => {
    try {
      const parsed = JSON.parse((raw as MessageEvent<string>).data) as LiveEvent
      if (parsed?.type === 'preferences') dispatchEvent(parsed)
    } catch {
      /* Ignore malformed SSE payloads. */
    }
  })
  source = es
}

export function stopLiveEvents(): void {
  if (!source) return
  source.close()
  source = null
}

export function subscribeLiveEvents(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function _dispatchLiveEventForTest(event: LiveEvent): void {
  dispatchEvent(event)
}
