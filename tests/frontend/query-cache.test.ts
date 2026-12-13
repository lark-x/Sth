import { afterEach, describe, expect, it, vi } from 'vitest'
import { callOperation } from '../../frontend/api/invoke'
import { _clearQueryCacheForTest, cachedQuery, invalidateQueryCache } from '../../frontend/api/query-cache'

describe('query-cache', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    _clearQueryCacheForTest()
    vi.useRealTimers()
    globalThis.fetch = originalFetch
  })

  it('deduplicates concurrent reads, respects TTL, and supports force bypass', async () => {
    vi.useFakeTimers()
    let calls = 0
    let resolvePending!: (val: string) => void
    const fetcher = () => {
      calls++
      if (calls === 1) {
        return new Promise<string>(resolve => {
          resolvePending = resolve
        })
      }
      return Promise.resolve(`res-${calls}`)
    }

    const first = cachedQuery('k:1', fetcher, { ttlMs: 5000, tags: ['inventory'] })
    const second = cachedQuery('k:1', fetcher, { ttlMs: 5000, tags: ['inventory'] })
    expect(calls).toBe(1)
    resolvePending('res-1')
    expect(await Promise.all([first, second])).toEqual(['res-1', 'res-1'])

    // Subsequent read within TTL reuses cached entry without calling fetcher.
    expect(await cachedQuery('k:1', fetcher, { ttlMs: 5000, tags: ['inventory'] })).toBe('res-1')
    expect(calls).toBe(1)

    // Forced read bypasses fresh cache and updates cached value.
    expect(await cachedQuery('k:1', fetcher, { ttlMs: 5000, tags: ['inventory'], force: true })).toBe('res-2')
    expect(calls).toBe(2)

    // Expired TTL triggers fresh read.
    vi.advanceTimersByTime(5001)
    expect(await cachedQuery('k:1', fetcher, { ttlMs: 5000, tags: ['inventory'] })).toBe('res-3')
    expect(calls).toBe(3)
  })

  it('prevents stale in-flight reads from poisoning cache after invalidation', async () => {
    let calls = 0
    let finishStale!: (val: string) => void
    const staleRead = cachedQuery(
      'today:key',
      () => {
        calls++
        return new Promise<string>(resolve => {
          finishStale = resolve
        })
      },
      { ttlMs: 10_000, tags: ['today'] },
    )

    invalidateQueryCache(['today'])

    const freshRead = cachedQuery(
      'today:key',
      async () => {
        calls++
        return 'fresh-after-write'
      },
      { ttlMs: 10_000, tags: ['today'] },
    )
    expect(await freshRead).toBe('fresh-after-write')

    // Even when the pre-invalidation read resolves later, it must not overwrite fresh cache.
    finishStale('stale-before-write')
    expect(await staleRead).toBe('stale-before-write')
    expect(await cachedQuery('today:key', async () => 'unexpected', { ttlMs: 10_000, tags: ['today'] })).toBe(
      'fresh-after-write',
    )
    expect(calls).toBe(2)
  })

  it('automatically invalidates today/inventory (and assets for asset.*) when a write commits', async () => {
    let todayReads = 0
    let assetReads = 0

    await cachedQuery('workspace:today', async () => ({ count: ++todayReads }), { tags: ['today'] })
    await cachedQuery('assets:all', async () => ({ count: ++assetReads }), { tags: ['assets'] })

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ result: { noteId: 'n1', title: '记下', body: 'hi', revision: 1, href: '/diaries/n1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await callOperation('diary.create', { body: 'hi' }, { write: true })

    // `today` was invalidated while non-asset cache stayed warm.
    expect(await cachedQuery('workspace:today', async () => ({ count: ++todayReads }), { tags: ['today'] })).toEqual({
      count: 2,
    })
    expect(await cachedQuery('assets:all', async () => ({ count: ++assetReads }), { tags: ['assets'] })).toEqual({
      count: 1,
    })

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          result: { assetId: 'a1', kind: 'image', contentType: 'image/png', byteLength: 10, sha256: 'abc', href: '/assets/a1' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await callOperation('asset.import', { contentType: 'image/png', data: 'AQID' }, { write: true })
    expect(await cachedQuery('assets:all', async () => ({ count: ++assetReads }), { tags: ['assets'] })).toEqual({
      count: 2,
    })
  })
})
