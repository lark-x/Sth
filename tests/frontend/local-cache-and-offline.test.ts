import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH, expireAuth } from '../../frontend/auth/store'
import {
  _resetLocalCacheDbForTest,
  clearAllOfflineNotes,
  clearAllSnapshots,
  readAllOfflineNotes,
  readSnapshot,
  writeSnapshot,
} from '../../frontend/lib/local-cache'
import {
  enqueueOfflineNote,
  flushOfflineNotes,
  OFFLINE_NOTES,
  resetOfflineNotesState,
} from '../../frontend/lib/offline-notes'

function installMemoryIndexedDb(abort = false) {
  const stores = new Map<string, Map<string, unknown>>([
    ['snapshots', new Map()],
    ['offlineNotes', new Map()],
  ])

  const makeReq = <T>(executor: () => T) => {
    const req: Record<string, unknown> = { result: undefined, onsuccess: null, onerror: null }
    queueMicrotask(() => {
      try {
        req.result = executor()
        ;(req.onsuccess as (() => void) | null)?.()
      } catch {
        ;(req.onerror as (() => void) | null)?.()
      }
    })
    return req
  }

  const fakeDb = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      stores.set(name, new Map())
      return {}
    },
    close: () => {},
    transaction: (storeName: string) => {
      const storeMap = stores.get(storeName)!
      const keyPath = storeName === 'snapshots' ? 'key' : 'stepId'
      const transaction = {
        oncomplete: null as (() => void) | null,
        onabort: null as (() => void) | null,
        onerror: null,
        objectStore: () => ({
          get: (key: string) => makeReq(() => storeMap.get(key)),
          getAll: () => makeReq(() => [...storeMap.values()]),
          put: (value: Record<string, unknown>) => makeReq(() => {
            storeMap.set(String(value[keyPath]), value)
            return value[keyPath]
          }),
          delete: (key: string) => makeReq(() => { storeMap.delete(key) }),
          clear: () => makeReq(() => { storeMap.clear() }),
        }),
      }
      queueMicrotask(() => queueMicrotask(() => {
        if (abort) transaction.onabort?.()
        else transaction.oncomplete?.()
      }))
      return transaction
    },
  }

  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const req: Record<string, unknown> = { result: fakeDb, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null }
        queueMicrotask(() => {
          ;(req.onupgradeneeded as (() => void) | null)?.()
          ;(req.onsuccess as (() => void) | null)?.()
        })
        return req
      },
    },
  })
}

describe('local-cache and offline-notes', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    _resetLocalCacheDbForTest()
    installMemoryIndexedDb()
    resetOfflineNotesState()
    AUTH.authenticated = true
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    resetOfflineNotesState()
  })

  it('only reports a note as queued when the transaction commits', async () => {
    installMemoryIndexedDb(true)
    await expect(enqueueOfflineNote('aborted', { body: '原稿' })).rejects.toThrow('本机存储')
    expect(OFFLINE_NOTES.items).toHaveLength(0)
  })

  it('stores, reads, and wipes SWR snapshots on expireAuth', async () => {
    await writeSnapshot('workspace:today', { marker: 'ok' })
    expect(await readSnapshot<{ marker: string }>('workspace:today')).toEqual({ marker: 'ok' })

    expireAuth()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(await readSnapshot('workspace:today')).toBeNull()
  })

  it('checks receipt before replaying offline quick-notes and never double-writes landed notes', async () => {
    const calls: Array<{ url: string; stepId: string }> = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = JSON.parse(String(init?.body ?? '{}')) as { stepId: string }
      calls.push({ url, stepId: body.stepId })
      if (url.endsWith('/receipt') && body.stepId === 'step-landed') {
        return new Response(JSON.stringify({ result: { noteId: 'n1', body: '已落地' } }), { status: 200 })
      }
      if (url.endsWith('/receipt')) {
        return new Response(JSON.stringify({ code: 'operation_receipt_not_found', message: 'not found' }), { status: 404 })
      }
      return new Response(JSON.stringify({ result: { noteId: 'n2', body: '待补交' } }), { status: 200 })
    }) as typeof fetch

    await enqueueOfflineNote('step-landed', { body: '已落地' })
    await enqueueOfflineNote('step-new', { body: '待补交' })
    expect(OFFLINE_NOTES.items).toHaveLength(2)

    const synced = await flushOfflineNotes({ force: true })
    expect(synced).toBe(2)
    expect(OFFLINE_NOTES.items).toHaveLength(0)
    expect(await readAllOfflineNotes()).toHaveLength(0)
    expect(calls).toEqual([
      { url: '/api/web/receipt', stepId: 'step-landed' },
      { url: '/api/web/receipt', stepId: 'step-new' },
      { url: '/api/web/invoke', stepId: 'step-new' },
    ])

    await clearAllSnapshots()
    await clearAllOfflineNotes()
  })
})
