import { afterEach, expect, it, vi } from 'vitest'
import { pendingWritesLoad } from '../../frontend/api/invoke'
import { researchWrite } from '../../frontend/research/write'

afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it('retains separate uncertain writes and reconciles the original step before retrying', async () => {
  const offline = new Error('offline')
  const request = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(offline)
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(Response.json({ result: { noteId: 'second' } }))
    .mockResolvedValueOnce(Response.json({ result: { noteId: 'first' } }))
  vi.stubGlobal('fetch', request)
  const operation = 'research.reflection.create'
  const first = { targetId: 'question-one', targetKind: 'question' as const, body: '我的感想' }
  await expect(researchWrite(operation, first)).rejects.toMatchObject({ code: 'uncertain' })
  const [pending] = Object.values(pendingWritesLoad())
  expect(pending.operationId).toBe(operation)
  expect(await researchWrite(operation, { ...first, targetId: 'question-two' })).toMatchObject({ noteId: 'second' })
  expect(Object.values(pendingWritesLoad())).toEqual([pending])
  expect(await researchWrite(operation, first)).toMatchObject({ noteId: 'first' })
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/web/invoke', '/api/web/receipt', '/api/web/invoke', '/api/web/receipt'])
  expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({ operationId: operation, stepId: pending.stepId })
  expect(pendingWritesLoad()).toEqual({})
})
