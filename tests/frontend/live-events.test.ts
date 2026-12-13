import { afterEach, describe, expect, it, vi } from 'vitest'
import { _dispatchLiveEventForTest, subscribeLiveEvents, type LiveEvent } from '../../frontend/api/live-events'
import { _clearQueryCacheForTest, cachedQuery } from '../../frontend/api/query-cache'

describe('live-events', () => {
  afterEach(() => {
    _clearQueryCacheForTest()
  })

  it('invalidates today, inventory, project, and asset caches on write events and notifies subscribers', async () => {
    let todayCount = 0
    let inventoryCount = 0
    let assetCount = 0

    await cachedQuery('workspace:today', async () => ++todayCount, { tags: ['today'] })
    await cachedQuery('inventory:p1', async () => ++inventoryCount, { tags: ['inventory', 'project:p1'] })
    await cachedQuery('assets:all', async () => ++assetCount, { tags: ['assets'] })

    const seen: LiveEvent[] = []
    const unsub = subscribeLiveEvents(ev => seen.push(ev))

    _dispatchLiveEventForTest({
      type: 'write',
      operationId: 'diary.create',
      source: 'harness',
      ts: 1,
    })

    expect(seen).toHaveLength(1)
    expect(await cachedQuery('workspace:today', async () => ++todayCount, { tags: ['today'] })).toBe(2)
    expect(await cachedQuery('inventory:p1', async () => ++inventoryCount, { tags: ['inventory', 'project:p1'] })).toBe(2)
    // Non-asset writes keep asset cache warm.
    expect(await cachedQuery('assets:all', async () => ++assetCount, { tags: ['assets'] })).toBe(1)

    _dispatchLiveEventForTest({
      type: 'write',
      operationId: 'asset.import',
      source: 'web',
      ts: 2,
    })
    expect(await cachedQuery('assets:all', async () => ++assetCount, { tags: ['assets'] })).toBe(2)

    unsub()
    const spy = vi.fn()
    const unsub2 = subscribeLiveEvents(spy)
    unsub2()
    _dispatchLiveEventForTest({ type: 'preferences', ts: 3 })
    expect(spy).not.toHaveBeenCalled()
    expect(seen).toHaveLength(2)
  })
})
