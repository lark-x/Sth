import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../frontend/api/invoke'
import { createVersionedWriter, createWriteState } from '../../frontend/lib/versioned-draft'

interface MockDoc {
  revision: number
  text: string
}

describe('createVersionedWriter', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('coalesces scheduled edits and pauses cleanly during IME composition', async () => {
    vi.useFakeTimers()
    let server: MockDoc = { revision: 1, text: '初始' }
    let local = '初始'
    let composing = false
    const commits: string[] = []
    const state = createWriteState<MockDoc>()

    const writer = createVersionedWriter<MockDoc>({
      state,
      delayMs: 500,
      isDirty: () => local !== server.text,
      isComposing: () => composing,
      commit: async () => {
        commits.push(local)
        server = { revision: server.revision + 1, text: local }
        return server
      },
      onCommitted: doc => {
        server = doc
      },
      isConflict: () => false,
      readLatest: async () => server,
      applyResolution: (latest, keepMine) => {
        server = latest
        if (!keepMine) local = latest.text
      },
    })

    local = '第一段'
    writer.schedule()
    vi.advanceTimersByTime(300)
    local = '第一段续写'
    writer.schedule()
    vi.advanceTimersByTime(300)
    expect(commits).toEqual([])

    vi.advanceTimersByTime(200)
    await vi.runAllTimersAsync()
    expect(commits).toEqual(['第一段续写'])
    expect(server.revision).toBe(2)

    composing = true
    local = '正在组词'
    writer.schedule()
    vi.advanceTimersByTime(1000)
    expect(commits).toEqual(['第一段续写'])

    composing = false
    writer.schedule()
    await vi.runAllTimersAsync()
    expect(commits).toEqual(['第一段续写', '正在组词'])
  })

  it('serializes concurrent flushes and loops if edits arrive while a save is in flight', async () => {
    let server: MockDoc = { revision: 1, text: 'A' }
    let local = 'B'
    const sent: string[] = []
    let releaseFirst!: () => void
    const state = createWriteState<MockDoc>()

    const writer = createVersionedWriter<MockDoc>({
      state,
      isDirty: () => local !== server.text,
      commit: async () => {
        const snapshot = local
        sent.push(snapshot)
        if (sent.length === 1) {
          await new Promise<void>(resolve => {
            releaseFirst = resolve
          })
        }
        return { revision: server.revision + 1, text: snapshot }
      },
      onCommitted: result => {
        server = result
      },
      isConflict: () => false,
      readLatest: async () => server,
      applyResolution: () => {},
    })

    const first = writer.flush()
    const second = writer.flush()
    expect(second).toBe(first)

    // Author types while the first request is in flight.
    local = 'BC'
    releaseFirst()
    expect(await first).toBe(true)
    expect(sent).toEqual(['B', 'BC'])
    expect(server).toEqual({ revision: 3, text: 'BC' })
  })

  it('blocks empty invalid writes unless there is a pending recovery step, and retries uncertain network failures', async () => {
    vi.useFakeTimers()
    let server: MockDoc = { revision: 1, text: '旧正文' }
    let local = '   '
    let attempts = 0
    const state = createWriteState<MockDoc>()

    const writer = createVersionedWriter<MockDoc>({
      state,
      uncertainRetryMs: 2000,
      isDirty: () => local !== server.text,
      validate: () => (!local.trim() ? '正文不能为空。' : undefined),
      commit: async () => {
        attempts++
        if (attempts === 1) throw new ApiError('network', 0, 'timeout', '网络没有响应')
        return { revision: server.revision + 1, text: local }
      },
      onCommitted: result => {
        server = result
      },
      isConflict: () => false,
      readLatest: async () => server,
      applyResolution: () => {},
    })

    expect(await writer.flush()).toBe(false)
    expect(state.error).toBe('正文不能为空。')
    expect(attempts).toBe(0)

    local = '新正文'
    expect(await writer.flush()).toBe(false)
    expect(state.uncertain).toBe(true)
    expect(attempts).toBe(1)

    await vi.advanceTimersByTimeAsync(2000)
    expect(attempts).toBe(2)
    expect(state.uncertain).toBe(false)
    expect(state.error).toBe('')
    expect(server).toEqual({ revision: 2, text: '新正文' })
  })

  it('loads latest server version on 409 conflict and resolves both use-server and keep-mine', async () => {
    let server: MockDoc = { revision: 2, text: '他人修改' }
    let expectedRev = 1
    let local = '本地改动'
    const state = createWriteState<MockDoc>()

    const writer = createVersionedWriter<MockDoc>({
      state,
      isDirty: () => expectedRev === 1 || local !== server.text,
      commit: async () => {
        if (expectedRev < server.revision) {
          throw new ApiError('conflict', 409, 'draft_revision_conflict', '冲突')
        }
        server = { revision: server.revision + 1, text: local }
        expectedRev = server.revision
        return server
      },
      onCommitted: result => {
        server = result
        expectedRev = result.revision
      },
      isConflict: err => err instanceof ApiError && err.code === 'draft_revision_conflict',
      readLatest: async () => server,
      applyResolution: (latest, keepMine) => {
        expectedRev = latest.revision
        if (!keepMine) local = latest.text
      },
    })

    expect(await writer.flush()).toBe(false)
    expect(state.conflict).toBe(true)
    expect(state.latest).toEqual({ revision: 2, text: '他人修改' })
    expect(local).toBe('本地改动')

    expect(await writer.resolve(true)).toBe(true)
    expect(state.conflict).toBe(false)
    expect(server).toEqual({ revision: 3, text: '本地改动' })

    // Trigger another conflict and accept server version instead.
    server = { revision: 4, text: '最终定稿' }
    local = '会被放弃'
    expect(await writer.flush()).toBe(false)
    expect(state.conflict).toBe(true)
    expect(await writer.resolve(false)).toBe(true)
    expect(state.conflict).toBe(false)
    expect(local).toBe('最终定稿')
  })
})
