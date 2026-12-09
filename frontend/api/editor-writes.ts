import { ApiError, invoke, newStep, pendingWritesDelete, pendingWritesLoad, pendingWritesSet, receipt, type PendingLogEntry } from './invoke'

type Input = Record<string, unknown>
type EditorEntry = PendingLogEntry & { edited?: boolean, discarded?: boolean, confirmedRevision?: number }
type Owner = { key: string, entry?: EditorEntry }

export function editorWrites(namespace: string) {
  const owners = new Map<string, Owner>()
  const logKey = (key: string) => `${namespace}:${key}`
  const detachedKey = (stepId: string) => `discarded:${namespace}:${stepId}`
  const owns = (owner: Owner) => owners.get(owner.key) === owner
  function ownerOf(key: string): Owner {
    const owner = owners.get(key) ?? { key }
    owners.set(key, owner)
    return owner
  }
  function set(owner: Owner, entry: EditorEntry) {
    owner.entry = entry
    pendingWritesSet(logKey(owner.key), entry)
  }
  function clear(owner: Owner) {
    if (!owns(owner)) return
    if (owner.entry) pendingWritesDelete(logKey(owner.key), owner.entry.stepId)
    owners.delete(owner.key)
  }
  function move(owner: Owner, target: string) {
    if (owner.key === target || !owner.entry) return
    clear(owner)
    owner.key = target
    owners.set(target, owner)
    set(owner, owner.entry)
  }
  function edit(key: string, draft: object) {
    const owner = owners.get(key)
    if (!owner?.entry) return
    const payload = JSON.stringify(draft)
    if (owner.entry.payload !== payload) set(owner, { ...owner.entry, payload, edited: true })
  }
  function detach(entry: PendingLogEntry) {
    const { operationId, stepId, input } = entry
    pendingWritesSet(detachedKey(stepId), { operationId, stepId, input })
  }
  function discardDraft(key: string) {
    const owner = owners.get(key)
    if (!owner) return
    if (owner.entry && owner.entry.confirmedRevision === undefined) detach(owner.entry)
    clear(owner)
  }
  function discardAllDrafts() {
    for (const key of owners.keys()) discardDraft(key)
  }
  async function restore(apply: (owner: Owner, entry: EditorEntry, landed?: unknown) => string) {
    const attached: Promise<void>[] = []
    for (const [key, entry] of Object.entries(pendingWritesLoad()) as [string, EditorEntry][]) {
      const activeKey = key.startsWith(logKey(''))
      if (!activeKey && !key.startsWith(detachedKey(''))) continue
      if (!activeKey || entry.discarded) {
        if (activeKey) {
          detach(entry)
          pendingWritesDelete(key, entry.stepId)
        }
        void receipt(entry.operationId, entry.stepId).then(result => {
          if (result !== null) pendingWritesDelete(detachedKey(entry.stepId), entry.stepId)
        }).catch(() => {})
        continue
      }
      const owner = ownerOf(key.slice(namespace.length + 1))
      owner.entry = entry
      if (entry.confirmedRevision !== undefined) {
        apply(owner, entry)
        continue
      }
      attached.push(receipt<{ revision: number }>(entry.operationId, entry.stepId).catch(() => null).then(result => {
        if (!owns(owner)) {
          if (result !== null) pendingWritesDelete(detachedKey(entry.stepId), entry.stepId)
          return
        }
        const target = apply(owner, entry, result ?? undefined)
        if (result !== null && !entry.edited) clear(owner)
        else {
          move(owner, target)
          if (result !== null) set(owner, { ...entry, confirmedRevision: result.revision })
        }
      }))
    }
    await Promise.all(attached)
  }
  async function save<T extends { revision: number }>(owner: Owner, id: string, idField: string,
    create: string, revise: string, input: Input, revisionInput: Input, expectedRevision: number | undefined,
    draft: () => object | undefined, onRoute: () => boolean): Promise<T | null> {
    const canReplay = () => owns(owner) && onRoute()
    let operationId = id === 'new' ? create : revise
    let request = id === 'new' ? input : { [idField]: id, expectedRevision: owner.entry?.confirmedRevision ?? expectedRevision, ...revisionInput }
    const submitted = JSON.stringify(draft())
    const dispatch = (entry: PendingLogEntry) => invoke<T>(entry.operationId, JSON.parse(entry.input), { stepId: entry.stepId, write: true, canReplay })
    try {
      const pending = owner.entry
      if (pending && pending.confirmedRevision === undefined) {
        const original = JSON.parse(pending.input) as Input
        let landed = await receipt<T>(pending.operationId, pending.stepId)
        if (landed === null) {
          if (!canReplay()) throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
          landed = await dispatch(pending)
        }
        if (!owns(owner)) {
          pendingWritesDelete(detachedKey(pending.stepId), pending.stepId)
          return null
        }
        const comparison = original[idField]
          ? { [idField]: original[idField], expectedRevision: original.expectedRevision, ...revisionInput } : input
        if ((expectedRevision ?? 0) <= landed.revision && JSON.stringify(comparison) === pending.input) return landed
        operationId = revise
        request = { [idField]: (landed as Input)[idField], expectedRevision: landed.revision, ...revisionInput }
      }
      if (!canReplay()) throw new ApiError('network', 0, 'uncertain', '保存结果未确认')
      const payload = JSON.stringify(draft())
      const entry = { operationId, stepId: newStep(), input: JSON.stringify(request), payload, edited: submitted !== payload }
      set(owner, entry)
      const result = await dispatch(entry)
      if (owns(owner)) return result
      pendingWritesDelete(detachedKey(entry.stepId), entry.stepId)
    } catch (error) {
      if (owns(owner)) throw error
      if (owner.entry && !(error instanceof ApiError && error.kind === 'network')) pendingWritesDelete(detachedKey(owner.entry.stepId), owner.entry.stepId)
    }
    return null
  }
  return { ownerOf, owns, edit, discardDraft, discardAllDrafts, clear, move, restore, save }
}
