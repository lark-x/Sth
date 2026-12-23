import { getCurrentScope, onScopeDispose, reactive, watch } from 'vue'
import { callOperation, describe } from '@/api/invoke'
import { researchWrite } from '../write'
import type { Question } from './types'
import { errorText } from './useResearch'

export interface QuestionComposerOptions {
  onCreated: (question: Question) => void
  onOpenExisting: (question: Question) => void
}

export function useQuestionComposer(options: QuestionComposerOptions) {
  const state = reactive({
    open: false,
    draft: '',
    duplicate: null as Question | null,
    checking: false,
    busy: false,
    error: '',
    allowDuplicateFor: '',
  })

  let disposed = false
  let checkSeq = 0
  let checkTimer: ReturnType<typeof setTimeout> | undefined

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      if (checkTimer) clearTimeout(checkTimer)
    })
  }

  function clearTimer(): void {
    if (checkTimer) {
      clearTimeout(checkTimer)
      checkTimer = undefined
    }
  }

  function resetFields(): void {
    clearTimer()
    checkSeq++
    state.draft = ''
    state.duplicate = null
    state.checking = false
    state.error = ''
    state.allowDuplicateFor = ''
  }

  function openWith(text = ''): void {
    resetFields()
    state.open = true
    state.draft = text
    if (text.trim()) scheduleLiveCheck()
  }

  function close(): void {
    if (state.busy) return
    state.open = false
    resetFields()
  }

  function scheduleLiveCheck(): void {
    clearTimer()
    if (!state.open || state.busy) return
    checkTimer = setTimeout(() => {
      checkTimer = undefined
      const title = state.draft.trim()
      if (title && state.open && !state.busy) void runDuplicateCheck(title, false)
    }, 280)
  }

  async function runDuplicateCheck(
    title: string,
    forSubmit: boolean,
  ): Promise<{ ok: boolean; match: Question | null; message?: string }> {
    if (!title) return { ok: true, match: null }
    const seq = ++checkSeq
    if (!forSubmit) state.checking = true
    try {
      const result = await callOperation('research.question.list', { query: title, limit: 50, offset: 0 })
      if (disposed) return { ok: true, match: null }
      const match = (result.items as Question[]).find(item => item.title.trim() === title) ?? null
      if (forSubmit) {
        if (state.draft.trim() !== title) return { ok: false, match: null }
        state.duplicate = match
        state.checking = false
        return { ok: true, match }
      }
      if (seq !== checkSeq) return { ok: true, match: null }
      if (state.draft.trim() === title) state.duplicate = match
      return { ok: true, match }
    } catch (cause) {
      if (disposed) return { ok: true, match: null }
      if (forSubmit) {
        state.checking = false
        return { ok: false, match: null, message: describe(cause) }
      }
      if (seq === checkSeq) state.duplicate = null
      return { ok: true, match: null }
    } finally {
      if (!disposed && seq === checkSeq) state.checking = false
    }
  }

  async function create(title: string): Promise<void> {
    if (state.busy) return
    state.busy = true
    state.error = ''
    try {
      const question = await researchWrite('research.question.create', { title })
      if (disposed) return
      const created = question as Question
      state.open = false
      resetFields()
      state.busy = false
      options.onCreated(created)
    } catch (cause) {
      if (disposed) return
      state.error = errorText(cause, '问题没有保存，请重试。')
    } finally {
      state.busy = false
    }
  }

  async function submit(): Promise<void> {
    if (state.busy) return
    const title = state.draft.trim()
    if (!title) {
      state.error = '先写下问题原文。'
      return
    }
    state.error = ''
    if (state.allowDuplicateFor !== title) {
      clearTimer()
      const check = await runDuplicateCheck(title, true)
      if (disposed) return
      if (!check.ok) {
        if (check.message) state.error = `无法确认是否已有相同问题：${check.message}`
        return
      }
      if (check.match) {
        state.duplicate = check.match
        return
      }
    }
    if (state.draft.trim() !== title) return
    await create(title)
  }

  async function createAnyway(): Promise<void> {
    if (state.busy) return
    const title = state.draft.trim()
    if (!title) {
      state.error = '先写下问题原文。'
      return
    }
    state.allowDuplicateFor = title
    clearTimer()
    await create(title)
  }

  function openExisting(): void {
    if (state.busy) return
    const match = state.duplicate
    if (!match) return
    state.open = false
    resetFields()
    options.onOpenExisting(match)
  }

  watch(
    () => state.draft,
    () => {
      state.duplicate = null
      state.allowDuplicateFor = ''
      state.error = ''
      state.checking = false
      checkSeq++
      clearTimer()
      if (state.open && !state.busy) scheduleLiveCheck()
    },
  )

  return { state, openWith, close, submit, createAnyway, openExisting }
}

export type QuestionComposerController = ReturnType<typeof useQuestionComposer>
