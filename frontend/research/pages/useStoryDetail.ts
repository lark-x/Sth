import { getCurrentScope, onMounted, onScopeDispose, reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, callOperation } from '@/api/invoke'
import { researchWrite } from '../write'
import type { SourceDraft, Story, Telling } from './types'
import { buildSourceInputs, emptySourceDraft, errorText, isMissingError } from './useResearch'
import { markStoriesDirty } from './useStories'

interface TellingForm {
  title: string
  body: string
  source: SourceDraft
}

interface ConflictState {
  latest: Telling | null
  loading: boolean
  error: string
  message: string
}

interface HistoryEntry {
  open: boolean
  loading: boolean
  error: string
  revisions: Telling[]
}

interface StoryDetailState {
  story: Story | null
  loading: boolean
  error: string
  notFound: boolean
  actionError: string
  dialogOpen: boolean
  dialogMode: 'add' | 'revise'
  editingTelling: Telling | null
  expectedRevision: number
  form: TellingForm
  saving: boolean
  saveError: string
  saveNotice: string
  conflict: ConflictState | null
  history: Record<string, HistoryEntry>
}

function emptyForm(): TellingForm {
  return { title: '', body: '', source: emptySourceDraft() }
}

function initialState(): StoryDetailState {
  return {
    story: null,
    loading: true,
    error: '',
    notFound: false,
    actionError: '',
    dialogOpen: false,
    dialogMode: 'add',
    editingTelling: null,
    expectedRevision: 0,
    form: emptyForm(),
    saving: false,
    saveError: '',
    saveNotice: '',
    conflict: null,
    history: {},
  }
}

export function useStoryDetail(storyId: string) {
  const state = reactive<StoryDetailState>(initialState())
  const historyTokens: Record<string, number> = {}
  let loadSeq = 0
  let disposed = false

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
    })
  }

  async function load(silent = false): Promise<void> {
    const seq = ++loadSeq
    if (!silent) {
      state.loading = true
      state.error = ''
      state.notFound = false
    }
    try {
      const story = await callOperation('research.story.read', { storyId })
      if (disposed || seq !== loadSeq) return
      state.story = story as Story
      state.error = ''
      state.notFound = false
    } catch (cause) {
      if (disposed || seq !== loadSeq) return
      if (isMissingError(cause)) {
        state.notFound = true
        state.story = null
      } else if (silent) {
        toast.error('刷新故事失败', { description: errorText(cause) })
      } else {
        state.error = errorText(cause, '读取故事失败，请稍后再试。')
      }
    } finally {
      if (!disposed && seq === loadSeq) state.loading = false
    }
  }

  function onReflectionsChanged(): void {
    markStoriesDirty()
    void load(true)
  }

  function ensureHistory(tellingId: string): HistoryEntry {
    if (!state.history[tellingId]) {
      state.history[tellingId] = { open: false, loading: false, error: '', revisions: [] }
    }
    return state.history[tellingId]
  }

  function historyOpen(tellingId: string): boolean {
    return Boolean(state.history[tellingId]?.open)
  }

  async function loadHistory(telling: Telling): Promise<void> {
    const entry = ensureHistory(telling.tellingId)
    const token = (historyTokens[telling.tellingId] ?? 0) + 1
    historyTokens[telling.tellingId] = token
    entry.loading = true
    entry.error = ''
    entry.revisions = []
    try {
      for (let revision = telling.revision; revision >= 1; revision--) {
        const item = await callOperation('research.telling.read', { tellingId: telling.tellingId, revision })
        if (disposed || historyTokens[telling.tellingId] !== token) return
        entry.revisions.push(item as Telling)
      }
    } catch (cause) {
      if (disposed || historyTokens[telling.tellingId] !== token) return
      entry.error = errorText(cause, '读取历史修订失败。')
    } finally {
      if (!disposed && historyTokens[telling.tellingId] === token) entry.loading = false
    }
  }

  function toggleHistory(telling: Telling): void {
    const entry = ensureHistory(telling.tellingId)
    if (entry.open) {
      entry.open = false
      return
    }
    entry.open = true
    if (!entry.revisions.length && !entry.loading) void loadHistory(telling)
  }

  function retryHistory(telling: Telling): void {
    const entry = ensureHistory(telling.tellingId)
    entry.open = true
    void loadHistory(telling)
  }

  function invalidateHistory(tellingId: string): void {
    historyTokens[tellingId] = (historyTokens[tellingId] ?? 0) + 1
    delete state.history[tellingId]
  }

  function resetDialog(): void {
    state.form.title = ''
    state.form.body = ''
    state.form.source = emptySourceDraft()
    state.saveError = ''
    state.saveNotice = ''
    state.conflict = null
    state.editingTelling = null
    state.expectedRevision = 0
  }

  function openAddTelling(): void {
    resetDialog()
    state.dialogMode = 'add'
    state.dialogOpen = true
  }

  function openReviseTelling(telling: Telling): void {
    resetDialog()
    state.dialogMode = 'revise'
    state.editingTelling = telling
    state.expectedRevision = telling.revision
    state.form.title = telling.title
    state.form.body = telling.body
    state.dialogOpen = true
  }

  function closeTellingDialog(): void {
    if (state.saving) return
    state.dialogOpen = false
    resetDialog()
  }

  async function refreshConflictLatest(): Promise<void> {
    const telling = state.editingTelling
    const conflict = state.conflict
    if (!telling || !conflict) return
    conflict.loading = true
    conflict.error = ''
    try {
      const latest = await callOperation('research.telling.read', { tellingId: telling.tellingId })
      if (disposed || state.conflict !== conflict) return
      conflict.latest = latest as Telling
    } catch (cause) {
      if (disposed || state.conflict !== conflict) return
      conflict.error = errorText(cause, '读取最新版本失败，请重试。')
    } finally {
      if (!disposed && state.conflict === conflict) conflict.loading = false
    }
  }

  function keepMineAfterConflict(): void {
    const latest = state.conflict?.latest
    if (!latest) return
    state.expectedRevision = latest.revision
    state.conflict = null
    state.saveError = ''
    state.saveNotice = `已读取最新修订 ${latest.revision}；你的草稿保留，再次保存将创建修订 ${latest.revision + 1}。`
  }

  function useLatestAfterConflict(): void {
    const latest = state.conflict?.latest
    if (!latest) return
    state.form.title = latest.title
    state.form.body = latest.body
    state.expectedRevision = latest.revision
    state.conflict = null
    state.saveError = ''
    state.saveNotice = `已改用最新修订 ${latest.revision} 的正文；表单里补充的出处仍会追加到新修订。`
  }

  async function submitTelling(): Promise<void> {
    if (state.saving || state.conflict) return
    const body = state.form.body.trim()
    if (!body) {
      state.saveError = '讲述内容不能为空。'
      return
    }
    const sources = buildSourceInputs(state.form.source)
    state.saving = true
    state.saveError = ''
    state.saveNotice = ''
    try {
      if (state.dialogMode === 'add') {
        const title = state.form.title.trim()
        if (!title) {
          state.saveError = '给这则讲述起个名称。'
          return
        }
        const created = await researchWrite('research.telling.create', {
          storyId,
          title,
          body,
          ...(sources.length ? { sources } : {}),
        })
        if (disposed) return
        state.dialogOpen = false
        resetDialog()
        state.saving = false
        markStoriesDirty()
        toast.success(`已添加讲述「${created.title}」`)
        await load(true)
        return
      }

      const telling = state.editingTelling
      if (!telling) return
      try {
        const revised = await researchWrite('research.telling.revise', {
          tellingId: telling.tellingId,
          expectedRevision: state.expectedRevision,
          body,
          ...(sources.length ? { sources } : {}),
        })
        if (disposed) return
        state.dialogOpen = false
        invalidateHistory(telling.tellingId)
        resetDialog()
        state.saving = false
        markStoriesDirty()
        toast.success(`已保存修订 ${revised.revision}；其他讲述和旧关联保持不变`)
        await load(true)
      } catch (cause) {
        if (disposed) return
        const revisionConflict = cause instanceof ApiError && cause.kind === 'conflict' && cause.code !== 'research_busy'
        if (revisionConflict) {
          state.saveError = ''
          state.conflict = {
            latest: null,
            loading: true,
            error: '',
            message: '这则讲述已在别处更新。你的草稿仍保留，请先读取最新版本再决定。',
          }
          void refreshConflictLatest()
          return
        }
        state.saveError = errorText(cause, '修订没有保存，请重试。')
      }
    } catch (cause) {
      if (!disposed) state.saveError = errorText(cause, '讲述没有保存，请重试。')
    } finally {
      if (!disposed) state.saving = false
    }
  }

  onMounted(() => {
    void load()
  })

  return {
    state,
    load,
    onReflectionsChanged,
    historyOpen,
    toggleHistory,
    retryHistory,
    openAddTelling,
    openReviseTelling,
    closeTellingDialog,
    refreshConflictLatest,
    keepMineAfterConflict,
    useLatestAfterConflict,
    submitTelling,
  }
}
