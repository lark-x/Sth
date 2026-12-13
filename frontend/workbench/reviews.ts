import { reactive } from 'vue'
import { describe, invoke, loggedPending, onceLogged, UncertainError } from '../api/invoke'
import type { ProvenanceState } from '../api/provenance-types'
import type { Draft } from '../api/types'

type Feedback = { note: string, message: string, error: string, busy: boolean, uncertain: boolean }
const feedback = reactive(new Map<string, Feedback>())
const keyFor = (id: string, d: Draft) => `review:${id}:${d.draftId}:${d.revision}`
export function feedbackFor(projectId: string, draft: Draft) {
  const key = keyFor(projectId, draft)
  if (!feedback.has(key)) {
    const pending = loggedPending(key)
    const note = (pending?.input as { note?: string } | undefined)?.note ?? ''
    feedback.set(key, { note, message: '', error: '', busy: false, uncertain: !!pending })
  }
  return feedback.get(key)!
}
export async function reviewDraft(projectId: string, draft: Draft, status: 'discuss' | 'reviewed') {
  const form = feedbackFor(projectId, draft)
  if (form.busy) return
  const key = keyFor(projectId, draft)
  form.busy = true; form.error = ''; form.message = ''
  try {
    const pending = loggedPending(key)
    const input = pending?.input ?? {
      projectId, resourceKind: 'draft', resourceId: draft.draftId, expectedRevision: draft.revision,
      status, note: form.note.trim(),
    }
    const { result } = await onceLogged<ProvenanceState>(key, pending, 'provenance.review.set', input)
    form.message = result.reviewStatus === 'discuss' ? '已退回待讨论，定稿未变。' : '已标记为已审阅，定稿未变。'
    form.note = ''; form.uncertain = false
  } catch (error) {
    form.uncertain = error instanceof UncertainError
    form.error = form.uncertain ? '结果未确认，请核对上次操作。' : describe(error) + '，请刷新版本后再试。'
  } finally { form.busy = false }
}
export function previousDraft(draft: Draft) {
  return invoke<Draft>('draft.read', { draftId: draft.draftId, revision: draft.revision - 1 })
}
