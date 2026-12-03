import { invoke, newStep, pendingWritesDelete, pendingWritesSet, receipt, reconcileDomain, type PendingLogEntry } from './invoke'

type Input = Record<string, unknown>
export type EditorEntry = PendingLogEntry & { edited?: boolean, discarded?: boolean }

export function editorWrites(namespace: string) {
  const entries = new Map<string, EditorEntry>()
  function set(key: string, entry: EditorEntry) {
    entries.set(key, entry)
    pendingWritesSet(`${namespace}:${key}`, entry)
  }
  function clear(key: string) {
    entries.delete(key)
    pendingWritesDelete(`${namespace}:${key}`)
  }
  function move(key: string, target: string) {
    const entry = entries.get(key)
    if (entry && key !== target) { set(target, entry); clear(key) }
  }
  function edit(key: string, draft: object) {
    const entry = entries.get(key)
    const payload = JSON.stringify(draft)
    if (entry && entry.payload !== payload) set(key, { ...entry, payload, edited: true, discarded: undefined })
  }
  function discardDraft(key: string) {
    const entry = entries.get(key)
    if (entry) set(key, { operationId: entry.operationId, stepId: entry.stepId, input: entry.input, discarded: true })
  }
  function discardAllDrafts() {
    for (const key of entries.keys()) discardDraft(key)
  }
  async function restore(apply: (key: string, entry: EditorEntry, landed?: unknown) => void) {
    const retained = await reconcileDomain(namespace, (key, result, entry) => apply(key, entry, result))
    for (const [key, entry] of retained) {
      entries.set(key, entry)
      apply(key, entry)
    }
  }
  async function save<T extends { revision: number }>(key: string, id: string, idField: string,
    create: string, revise: string, input: Input, revisionInput: Input, expectedRevision: number | undefined,
    draft: () => object | undefined): Promise<T> {
    let operationId = id === 'new' ? create : revise
    let request = id === 'new' ? input : { [idField]: id, expectedRevision, ...revisionInput }
    const submitted = JSON.stringify(draft())
    const pending = entries.get(key)
    if (pending) {
      const original = JSON.parse(pending.input) as Input
      const landed = await receipt<T>(pending.operationId, pending.stepId)
        ?? await invoke<T>(pending.operationId, original, { stepId: pending.stepId, write: true })
      const comparison = original[idField]
        ? { [idField]: original[idField], expectedRevision: original.expectedRevision, ...revisionInput } : input
      if (JSON.stringify(comparison) === pending.input) return landed
      operationId = revise
      request = { [idField]: (landed as Input)[idField], expectedRevision: landed.revision, ...revisionInput }
    }
    const stepId = newStep()
    const payload = JSON.stringify(draft())
    const write = { operationId, stepId, input: JSON.stringify(request) }
    set(key, entries.get(key)?.discarded ? { ...write, discarded: true } : { ...write, payload, edited: submitted !== payload })
    return invoke<T>(operationId, request, { stepId, write: true })
  }
  return { get: (key: string) => entries.get(key), edit, discardDraft, discardAllDrafts, clear, move, restore, save }
}
