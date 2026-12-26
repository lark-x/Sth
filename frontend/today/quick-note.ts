import { reactive, ref, watch } from 'vue'
import type { PendingOp } from '../api/invoke'
import { readCheckpoint, writeCheckpoint } from '../lib/local-draft'
import { offlineDraftKey } from '../lib/offline-notes'

const key = 'sth.today.quick-note.v2'
const legacyKey = 'sth.today.quick-note.v1'

function restore() {
  const raw = readCheckpoint(key)
  if (!raw) return
  try {
    const value = JSON.parse(raw)
    if (typeof value?.body !== 'string' || !value.meta) return
    const { title, diaryDate, tags, projectId } = value.meta
    if (![title, diaryDate, tags, projectId].every(part => typeof part === 'string')) return
    const pending = value.pending
    return {
      body: value.body as string,
      meta: { title, diaryDate, tags, projectId } as Record<'title' | 'diaryDate' | 'tags' | 'projectId', string>,
      pending: pending?.operationId === 'diary.create' && typeof pending.stepId === 'string' && typeof pending.input?.body === 'string'
        ? pending as PendingOp : undefined,
    }
  } catch { return }
}

export function useQuickNoteDraft() {
  const saved = restore()
  const legacy = saved ? null : readCheckpoint(legacyKey)
  const draft = ref(saved?.body ?? legacy ?? '')
  const meta = reactive(saved?.meta ?? { title: '', diaryDate: '', tags: '', projectId: '' })
  const pending = ref(saved?.pending)
  const warning = ref('')

  function checkpoint() {
    const empty = !draft.value && !pending.value && !Object.values(meta).some(Boolean)
    const data = empty ? null : JSON.stringify({ body: draft.value, meta, pending: pending.value })
    const stored = writeCheckpoint(key, data)
    warning.value = stored || empty ? '' : '草稿仅保留在当前页面，请在离开前记下。'
    return stored
  }

  // The unauthenticated capture screen has a separate draft. Move it only into
  // an empty composer, after the authenticated copy is safely persisted.
  if (legacy !== null && checkpoint()) writeCheckpoint(legacyKey, null)
  if (!saved && !legacy) {
    const offline = readCheckpoint(offlineDraftKey)
    if (offline) {
      draft.value = offline
      if (checkpoint()) writeCheckpoint(offlineDraftKey, null)
    }
  }
  watch([draft, meta, pending], checkpoint, { flush: 'sync' })
  return { draft, meta, pending, warning }
}
