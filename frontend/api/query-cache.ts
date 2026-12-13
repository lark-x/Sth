// 共享只读查询缓存与写后自动失效：TTL 缓存 + 进行中请求去重 + 失效序号隔离。
import { listAssets, type AssetMetadata } from './assets'
import { callOperation, onWriteCommitted } from './invoke'
import type { ProjectInventory } from './provenance-types'

interface CacheEntry {
  data: unknown
  expiresAt: number
  tags: string[]
}

interface FlightEntry {
  promise: Promise<unknown>
  tags: string[]
}

export interface QueryCacheOptions {
  ttlMs?: number
  tags?: string[]
  force?: boolean
}

const DEFAULT_TTL_MS = 15_000
const cache = new Map<string, CacheEntry>()
const inFlight = new Map<string, FlightEntry>()
let invalidationSeq = 0

export function cachedQuery<T>(key: string, fetcher: () => Promise<T>, options?: QueryCacheOptions): Promise<T> {
  const force = options?.force === true
  const tags = options?.tags ?? []
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS

  if (!force) {
    const existing = cache.get(key)
    if (existing && Date.now() < existing.expiresAt) return Promise.resolve(existing.data as T)
    const pending = inFlight.get(key)
    if (pending) return pending.promise as Promise<T>
  }

  const startSeq = invalidationSeq
  const work = fetcher().then(result => {
    // Only commit to cache if no write/invalidation occurred after this read began.
    if (invalidationSeq === startSeq) {
      cache.set(key, {
        data: result,
        expiresAt: Date.now() + ttlMs,
        tags,
      })
    }
    return result
  }).finally(() => {
    const current = inFlight.get(key)
    if (current?.promise === work) inFlight.delete(key)
  })

  inFlight.set(key, { promise: work, tags })
  return work
}

export function invalidateQueryCache(tags?: string[]): void {
  invalidationSeq++
  if (!tags?.length) {
    cache.clear()
    inFlight.clear()
    return
  }
  const wanted = new Set(tags)
  for (const [key, entry] of cache) {
    if (entry.tags.some(tag => wanted.has(tag))) cache.delete(key)
  }
  for (const [key, entry] of inFlight) {
    if (entry.tags.some(tag => wanted.has(tag))) inFlight.delete(key)
  }
}

export function _clearQueryCacheForTest(): void {
  invalidationSeq = 0
  cache.clear()
  inFlight.clear()
}

onWriteCommitted(operationId => {
  const tags = ['today', 'inventory']
  if (operationId.startsWith('asset.')) tags.push('assets')
  invalidateQueryCache(tags)
})

export function getProjectInventory(projectId: string, force = false): Promise<ProjectInventory> {
  return cachedQuery(
    `inventory:${projectId}`,
    () => callOperation('project.inventory', { projectId }),
    { ttlMs: 15_000, tags: ['inventory', `project:${projectId}`], force },
  )
}

export function getWorkspaceAssets(force = false): Promise<AssetMetadata[]> {
  return cachedQuery('assets:all', () => listAssets(), {
    ttlMs: 30_000,
    tags: ['assets'],
    force,
  })
}

export function getWorkspaceToday(force = false) {
  return cachedQuery(
    'workspace:today',
    () => callOperation('workspace.today', { reviewLimit: 12, recordLimit: 10, projectLimit: 12 }),
    { ttlMs: 10_000, tags: ['today'], force },
  )
}
