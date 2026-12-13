import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  ApiError,
  UncertainError,
  callOperation,
  describe as describeError,
  invoke,
  loggedPending,
  once,
  onceLoggedOperation,
  pendingWritesDelete,
  pendingWritesLoad,
  pendingWritesSet,
  receiptFor,
  reconcileDomain,
  reconcileLogged,
  type OperationOutput,
} from '../../frontend/api/invoke'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('api invoke, receipt recovery, and strong contracts', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('sends invoke payload with transient flag on reads and validates typed contracts', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        result: {
          noteId: 'n-1',
          revision: 1,
          title: '测试记录',
          diaryDate: '2026-12-12',
          body: '随手记',
          href: '/diaries/n-1',
          untitled: false,
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const created = await callOperation('diary.create', { body: '随手记' }, { write: true, stepId: 'step-1' })
    expect(created.noteId).toBe('n-1')
    expectTypeOf(created).toEqualTypeOf<OperationOutput<'diary.create'>>()

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/web/invoke')
    expect((init?.headers as Record<string, string>)['X-Sth-Web-Client']).toBe('browser')
    expect(JSON.parse(init?.body as string)).toEqual({
      operationId: 'diary.create',
      stepId: 'step-1',
      input: { body: '随手记' },
    })

    fetchMock.mockResolvedValueOnce(jsonResponse({ result: { items: [], total: 0 } }))
    const searched = await callOperation('workspace.search', { query: '杉渡', limit: 10 })
    expect(searched.total).toBe(0)
    expectTypeOf(searched).toEqualTypeOf<OperationOutput<'workspace.search'>>()
    expect(JSON.parse(fetchMock.mock.calls[1]![1]?.body as string)).toMatchObject({
      operationId: 'workspace.search',
      transient: true,
    })

    // Type-level contract assertions (never executed at runtime)
    if (false as boolean) {
      // @ts-expect-error invalid operationId must be rejected at compile time
      void callOperation('nonexistent.operation', {})
      // @ts-expect-error missing required projectId must be rejected at compile time
      void callOperation('project.inventory', {})
      const inv: Promise<OperationOutput<'project.inventory'>> = callOperation('project.inventory', { projectId: 'p1' })
      void inv
    }
  })

  it('maps HTTP statuses, truncated JSON, and owner_required auth event accurately', async () => {
    const authEvents: Event[] = []
    const onAuth = (event: Event) => authEvents.push(event)
    window.addEventListener('sth:auth-required', onAuth)

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: 'bad_input', message: '标题太长' }, 400))
      .mockResolvedValueOnce(jsonResponse({ code: 'owner_required', message: '需要登录' }, 401))
      .mockResolvedValueOnce(jsonResponse({ code: 'origin_denied', message: '禁止' }, 403))
      .mockResolvedValueOnce(jsonResponse({ code: 'not_found', message: '没找到' }, 404))
      .mockResolvedValueOnce(jsonResponse({ code: 'conflict', message: '版本冲突' }, 409))
      .mockResolvedValueOnce(jsonResponse({ code: 'too_large', message: '过大' }, 413))
      .mockResolvedValueOnce(new Response('{"result":', { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ code: 'boom', message: '挂了' }, 500))
    vi.stubGlobal('fetch', fetchMock)

    try {
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'input', status: 400 })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'auth', status: 401 })
      expect(authEvents).toHaveLength(1)
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'forbidden', status: 403 })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'missing', status: 404 })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'conflict', status: 409 })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'too_large', status: 413 })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'network', code: 'truncated' })
      await expect(invoke('diary.list', {})).rejects.toMatchObject({ kind: 'server', status: 500 })

      expect(describeError(new ApiError('conflict', 409, 'conflict', 'x'))).toBe('内容已在别处更新')
      expect(describeError(new Error('other'))).toBe('出了点问题，请重试')
    } finally {
      window.removeEventListener('sth:auth-required', onAuth)
    }
  })

  it('recovers ambiguous write failures via receipt before replaying', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      // Case 1: invoke fails with 500, receipt already landed -> returns receipt without replay
      .mockResolvedValueOnce(jsonResponse({ code: 'err', message: 'timeout' }, 500))
      .mockResolvedValueOnce(jsonResponse({ result: { noteId: 'n-landed', revision: 1 } }))
    vi.stubGlobal('fetch', fetchMock)

    const recovered = await invoke<{ noteId: string }>('diary.create', { body: 'a' }, { write: true, stepId: 's-1' })
    expect(recovered.noteId).toBe('n-landed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/web/receipt')
    expect(JSON.parse(fetchMock.mock.calls[1]![1]?.body as string)).toEqual({
      operationId: 'diary.create',
      stepId: 's-1',
    })

    // Case 2: invoke fails with network error, receipt returns 404, canReplay=true -> replays once with same stepId
    fetchMock.mockReset()
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))
      .mockResolvedValueOnce(jsonResponse({ result: { noteId: 'n-replayed' } }))

    const replayed = await invoke<{ noteId: string }>('diary.create', { body: 'b' }, {
      write: true,
      stepId: 's-2',
      canReplay: () => true,
    })
    expect(replayed.noteId).toBe('n-replayed')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(JSON.parse(fetchMock.mock.calls[2]![1]?.body as string).stepId).toBe('s-2')

    // Case 3: receipt returns 404, but canReplay=false -> throws uncertain without replaying
    fetchMock.mockReset()
    fetchMock
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))

    await expect(
      invoke('diary.create', { body: 'c' }, { write: true, stepId: 's-3', canReplay: () => false }),
    ).rejects.toMatchObject({ kind: 'network', code: 'uncertain' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('handles once / onceLoggedOperation persistence, UncertainError, and receipt retry', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))
      .mockRejectedValueOnce(new TypeError('still offline'))
    vi.stubGlobal('fetch', fetchMock)

    const logKey = 'review:p1:d1:1'
    const input = {
      projectId: 'p1',
      resourceKind: 'draft' as const,
      resourceId: 'd1',
      expectedRevision: 1,
      status: 'reviewed' as const,
    }

    await expect(onceLoggedOperation(logKey, undefined, 'provenance.review.set', input)).rejects.toBeInstanceOf(UncertainError)
    const savedPending = loggedPending(logKey)
    expect(savedPending?.operationId).toBe('provenance.review.set')
    expect(savedPending?.input).toEqual(input)

    // Retry with identical pending checks receipt first and resolves if landed
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ result: { resourceKind: 'draft', resourceId: 'd1', reviewStatus: 'reviewed' } }))

    const retried = await onceLoggedOperation(logKey, savedPending, 'provenance.review.set', input)
    expect(retried.result.reviewStatus).toBe('reviewed')
    expect(retried.pending).toBeUndefined()
    expect(loggedPending(logKey)).toBeUndefined()

    // Deterministic 409 conflict clears pending log and rethrows ApiError
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'conflict', message: 'changed' }, 409))
    await expect(once(undefined, 'provenance.review.set', input, {
      set: entry => pendingWritesSet(logKey, entry),
      clear: () => pendingWritesDelete(logKey),
    })).rejects.toMatchObject({ kind: 'conflict', status: 409 })
    expect(loggedPending(logKey)).toBeUndefined()
  })

  it('reconciles a domain without clobbering concurrent writes from other domains', async () => {
    pendingWritesSet('writing:k1', { operationId: 'draft.revise', stepId: 'step-w1', input: '{}' })
    pendingWritesSet('writing:k2', { operationId: 'draft.revise', stepId: 'step-w2', input: '{}' })
    pendingWritesSet('review:r1', { operationId: 'provenance.review.set', stepId: 'step-r1', input: '{}' })

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init?.body as string) as { stepId: string }
      if (body.stepId === 'step-w1') {
        // Simulate another domain adding a pending write while receipt check is in flight.
        pendingWritesSet('characters:c-new', { operationId: 'character.create', stepId: 'step-c1', input: '{}' })
        return jsonResponse({ result: { revision: 4 } })
      }
      if (body.stepId === 'step-w2') {
        return jsonResponse({ code: 'operation_receipt_not_found' }, 404)
      }
      return jsonResponse({ result: { reviewStatus: 'discuss' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const landedList: Array<{ key: string, result: unknown }> = []
    const retained = await reconcileDomain('writing', (key, result) => {
      landedList.push({ key, result })
    })

    expect(landedList).toEqual([{ key: 'k1', result: { revision: 4 } }])
    expect([...retained.keys()]).toEqual(['k2'])

    const log = pendingWritesLoad()
    expect(log['writing:k1']).toBeUndefined()
    expect(log['writing:k2']?.stepId).toBe('step-w2')
    expect(log['characters:c-new']?.stepId).toBe('step-c1')
    expect(log['review:r1']?.stepId).toBe('step-r1')

    const loggedResult = await reconcileLogged('review')
    expect(loggedResult.landed.get('review:r1')).toEqual({ reviewStatus: 'discuss' })
    expect(pendingWritesLoad()['review:r1']).toBeUndefined()

    // receiptFor returns null on 404
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))
    expect(await receiptFor('diary.read', 'missing-step')).toBeNull()
  })
})
