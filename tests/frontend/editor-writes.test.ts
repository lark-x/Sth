import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorWrites } from '../../frontend/api/editor-writes'
import { pendingWritesLoad } from '../../frontend/api/invoke'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('editorWrites lifecycle and recovery', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('recovers an interrupted create via receipt and chains into revise when edited further', async () => {
    const writes = editorWrites('character')
    const owner = writes.ownerOf('new')
    let draft = { name: '林舟', persona: '初版' }

    // First save loses network before receiving response (initial invoke -> receipt 404 -> replay invoke fails)
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('network lost'))
      .mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))
      .mockRejectedValueOnce(new TypeError('network still lost'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      writes.save(
        owner,
        'new',
        'characterId',
        'character.create',
        'character.revise',
        draft,
        draft,
        undefined,
        () => draft,
        () => true,
      ),
    ).rejects.toMatchObject({ kind: 'network' })

    const pendingKeys = Object.keys(pendingWritesLoad())
    expect(pendingKeys).toEqual(['character:new'])
    const initialStepId = pendingWritesLoad()['character:new']!.stepId

    // User edits again while offline; retry discovers the create HAD landed on server (rev 1)
    // and automatically sends character.revise against expectedRevision=1 with the new payload.
    draft = { name: '林舟', persona: '补充版' }
    writes.edit('new', draft)

    fetchMock.mockReset()
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ result: { characterId: 'char-10', revision: 1, name: '林舟', persona: '初版' } }))
      .mockResolvedValueOnce(jsonResponse({ result: { characterId: 'char-10', revision: 2, name: '林舟', persona: '补充版' } }))

    const result = await writes.save<{ characterId: string, revision: number, persona: string }>(
      owner,
      'new',
      'characterId',
      'character.create',
      'character.revise',
      draft,
      draft,
      undefined,
      () => draft,
      () => true,
    )

    expect(result).toMatchObject({ characterId: 'char-10', revision: 2, persona: '补充版' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetchMock.mock.calls[0]![1]?.body as string)).toEqual({
      operationId: 'character.create',
      stepId: initialStepId,
    })
    expect(JSON.parse(fetchMock.mock.calls[1]![1]?.body as string)).toMatchObject({
      operationId: 'character.revise',
      input: {
        characterId: 'char-10',
        expectedRevision: 1,
        name: '林舟',
        persona: '补充版',
      },
    })

    writes.move(owner, 'char-10')
    writes.clear(owner)
    expect(pendingWritesLoad()).toEqual({})
  })

  it('detaches discarded unconfirmed writes and reconciles them on restore', async () => {
    const writes = editorWrites('entity')
    const owner = writes.ownerOf('ent-1')
    const draft = { name: '杉渡', summary: '北岸渡口' }

    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('network lost'))
      .mockResolvedValueOnce(jsonResponse({ code: 'operation_receipt_not_found' }, 404))
      .mockRejectedValueOnce(new TypeError('network still lost'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      writes.save(
        owner,
        'ent-1',
        'entityId',
        'entity.create',
        'entity.revise',
        draft,
        draft,
        3,
        () => draft,
        () => true,
      ),
    ).rejects.toMatchObject({ kind: 'network' })

    const stepId = pendingWritesLoad()['entity:ent-1']!.stepId
    writes.discardDraft('ent-1')

    expect(pendingWritesLoad()['entity:ent-1']).toBeUndefined()
    expect(pendingWritesLoad()[`discarded:entity:${stepId}`]?.operationId).toBe('entity.revise')

    // On next startup restore(), the detached receipt is checked and cleaned once landed
    const freshWrites = editorWrites('entity')
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ result: { revision: 4 } }))

    const applied: string[] = []
    await freshWrites.restore(item => {
      applied.push(item.key)
      return item.key
    })
    expect(applied).toEqual([])
    await vi.waitFor(() => {
      expect(pendingWritesLoad()).toEqual({})
    })
  })

  it('restores active edited pending writes with confirmedRevision', async () => {
    sessionStorage.setItem(
      'sth.pendingWrites',
      JSON.stringify({
        'source:src-1': {
          operationId: 'source.revise',
          stepId: 'step-src-1',
          input: JSON.stringify({ sourceId: 'src-1', expectedRevision: 1, title: '旧' }),
          payload: JSON.stringify({ title: '新草稿' }),
          edited: true,
        },
      }),
    )

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({ result: { sourceId: 'src-1', revision: 2 } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const writes = editorWrites('source')
    const applied: Array<{ key: string, landed: unknown }> = []
    await writes.restore((owner, _entry, landed) => {
      applied.push({ key: owner.key, landed })
      return owner.key
    })

    expect(applied).toEqual([{ key: 'src-1', landed: { sourceId: 'src-1', revision: 2 } }])
    // Because entry.edited is true, the entry stays persisted with confirmedRevision: 2
    const persisted = pendingWritesLoad()['source:src-1'] as { confirmedRevision?: number } | undefined
    expect(persisted?.confirmedRevision).toBe(2)
  })
})
