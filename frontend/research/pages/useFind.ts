import { computed, nextTick, onMounted, reactive, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { callOperation, describe } from '@/api/invoke'
import { useRouter } from '@/navigation/context'
import { searchContext, startSearch } from '../context'
import { researchWrite } from '../write'
import type { DiarySummary, Question, SearchMode, SearchResultItem, Story } from './types'
import { PAGE_SIZE, errorText, isMissingError } from './useResearch'

interface PreviewState {
  open: boolean
  loading: boolean
  error: string
  story: Story | null
}

interface SavedRecord {
  noteId: string
  href: string
  query: string
}

interface FindState {
  mode: SearchMode
  query: string
  submittedQuery: string
  resultQuery: string
  resultMode: SearchMode
  contextSig: string | null
  contextQuestionId: string
  contextNoteId: string
  items: SearchResultItem[]
  hasMore: boolean
  searched: boolean
  attempted: boolean
  loading: boolean
  loadingMore: boolean
  error: string
  loadMoreError: string
  selected: string[]
  linkedIds: string[]
  actionBusy: boolean
  actionError: string
  question: Question | null
  questionError: string
  note: DiarySummary | null
  noteError: string
  externalSaved: { storyId: string; title: string } | null
  preview: Record<string, PreviewState>
  recordBusy: boolean
  recordError: string
  savedRecord: SavedRecord | null
  returning: boolean
  scrollTop: number
}

function initialState(): FindState {
  return {
    mode: 'recall',
    query: '',
    submittedQuery: '',
    resultQuery: '',
    resultMode: 'recall',
    contextSig: null,
    contextQuestionId: '',
    contextNoteId: '',
    items: [],
    hasMore: false,
    searched: false,
    attempted: false,
    loading: false,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    selected: [],
    linkedIds: [],
    actionBusy: false,
    actionError: '',
    question: null,
    questionError: '',
    note: null,
    noteError: '',
    externalSaved: null,
    preview: {},
    recordBusy: false,
    recordError: '',
    savedRecord: null,
    returning: false,
    scrollTop: 0,
  }
}

const state = reactive<FindState>(initialState())

let searchSeq = 0
let metaSeq = 0
let actionSeq = 0
let previewTokens: Record<string, number> = {}

export function resetFindState(): void {
  searchSeq++
  metaSeq++
  actionSeq++
  previewTokens = {}
  Object.assign(state, initialState())
}

export function clearFindReturn(): void {
  state.returning = false
}

export function findHasReturnTarget(): boolean {
  return state.returning
}

interface NormalizedContext {
  questionId?: string
  noteId?: string
  query: string
}

function normalizedContext(): NormalizedContext {
  const value = searchContext.value
  const questionId = value.questionId?.trim() || undefined
  const noteId = questionId ? undefined : (value.noteId?.trim() || undefined)
  return { questionId, noteId, query: value.query ?? '' }
}

function signatureOf(ctx: NormalizedContext): string {
  return `${ctx.questionId ?? ''}|${ctx.noteId ?? ''}|${ctx.query}`
}

function storyPath(storyId: string): string {
  return `/research/stories/${encodeURIComponent(storyId)}`
}

function questionPath(questionId: string): string {
  return `/research/questions/${encodeURIComponent(questionId)}`
}

export function useFindPage(scrollEl: Ref<HTMLElement | null>) {
  const { navigate } = useRouter()

  const context = computed(() => ({
    questionId: state.contextQuestionId || undefined,
    noteId: state.contextNoteId || undefined,
  }))
  const hasSelectionContext = computed(() => Boolean(state.contextQuestionId || state.contextNoteId))
  const isQuestionContext = computed(() => Boolean(state.contextQuestionId))
  const isNoteContext = computed(() => Boolean(state.contextNoteId))

  function isAlreadyInQuestion(storyId: string): boolean {
    return Boolean(state.question?.stories.some(story => story.storyId === storyId))
  }

  function isLinkedToNote(storyId: string): boolean {
    return state.linkedIds.includes(storyId)
  }

  function pruneSelection(): void {
    state.selected = state.selected.filter(id => !isAlreadyInQuestion(id) && !isLinkedToNote(id))
  }

  async function loadContextMeta(ctx: NormalizedContext): Promise<void> {
    const seq = ++metaSeq
    state.question = null
    state.questionError = ''
    state.note = null
    state.noteError = ''
    state.linkedIds = []
    if (ctx.questionId) {
      try {
        const question = await callOperation('research.question.read', { questionId: ctx.questionId })
        if (seq !== metaSeq) return
        state.question = question
        pruneSelection()
      } catch (cause) {
        if (seq !== metaSeq) return
        state.questionError = isMissingError(cause) ? '找不到原来的问题，仍可继续查找。' : describe(cause)
      }
    }
    if (ctx.noteId) {
      let loaded = false
      try {
        const note = await callOperation('diary.read', { noteId: ctx.noteId })
        if (seq !== metaSeq) return
        state.note = note
        loaded = true
      } catch (cause) {
        if (seq !== metaSeq) return
        state.noteError = isMissingError(cause) ? '找不到原来的记录，仍可继续查找。' : describe(cause)
      }
      if (loaded && seq === metaSeq) {
        try {
          const targets = await callOperation('research.note.targets', { noteId: ctx.noteId })
          if (seq !== metaSeq) return
          state.linkedIds = targets.links.filter(link => link.targetKind === 'story').map(link => link.targetId)
          pruneSelection()
        } catch (cause) {
          if (seq === metaSeq) state.noteError = `暂时无法确认已关联的故事：${describe(cause)}`
        }
      }
    }
  }

  async function runSearch(options: { append?: boolean; preserveSelection?: boolean } = {}): Promise<void> {
    if (options.append) {
      if (state.loading || state.loadingMore || !state.hasMore) return
      const query = state.resultQuery
      const mode = state.resultMode
      if (!query) return
      const seq = searchSeq
      state.loadingMore = true
      state.loadMoreError = ''
      const offset = state.items.length
      try {
        const page = await callOperation('research.search', { query, mode, limit: PAGE_SIZE, offset })
        if (seq !== searchSeq) return
        const seen = new Set(state.items.map(item => item.story.storyId))
        for (const item of page.items) {
          if (seen.has(item.story.storyId)) continue
          seen.add(item.story.storyId)
          state.items.push(item)
        }
        state.hasMore = page.items.length >= PAGE_SIZE
      } catch (cause) {
        if (seq === searchSeq) state.loadMoreError = errorText(cause, '加载更多失败，请重试。')
      } finally {
        if (seq === searchSeq) state.loadingMore = false
      }
      return
    }

    const query = state.query.trim()
    if (!query) {
      state.error = '先写下想找的内容，再查本地收藏。'
      return
    }
    const seq = ++searchSeq
    const mode = state.mode
    const previousSelected = options.preserveSelection ? [...state.selected] : []
    state.submittedQuery = query
    state.loading = true
    state.loadingMore = false
    state.error = ''
    state.loadMoreError = ''
    try {
      const page = await callOperation('research.search', { query, mode, limit: PAGE_SIZE, offset: 0 })
      if (seq !== searchSeq) return
      state.items = page.items
      state.resultQuery = query
      state.resultMode = mode
      state.searched = true
      state.hasMore = page.items.length >= PAGE_SIZE
      if (options.preserveSelection) {
        const available = new Set(state.items.map(item => item.story.storyId))
        state.selected = previousSelected.filter(id => available.has(id) && !isAlreadyInQuestion(id) && !isLinkedToNote(id))
      } else {
        state.selected = []
      }
    } catch (cause) {
      if (seq !== searchSeq) return
      state.error = errorText(cause, '本地收藏暂时无法查找，请稍后再试。')
      state.selected = []
    } finally {
      if (seq === searchSeq) {
        state.loading = false
        state.attempted = true
      }
    }
  }

  function applyContext(ctx: NormalizedContext): void {
    searchSeq++
    metaSeq++
    actionSeq++
    previewTokens = {}
    const mode: SearchMode = ctx.questionId ? 'discover' : 'recall'
    state.contextSig = signatureOf(ctx)
    state.contextQuestionId = ctx.questionId ?? ''
    state.contextNoteId = ctx.noteId ?? ''
    state.query = ctx.query
    state.mode = mode
    state.submittedQuery = ''
    state.resultQuery = ''
    state.resultMode = mode
    state.items = []
    state.hasMore = false
    state.searched = false
    state.attempted = false
    state.loading = false
    state.loadingMore = false
    state.error = ''
    state.loadMoreError = ''
    state.selected = []
    state.linkedIds = []
    state.actionBusy = false
    state.actionError = ''
    state.question = null
    state.questionError = ''
    state.note = null
    state.noteError = ''
    state.externalSaved = null
    state.preview = {}
    state.recordBusy = false
    state.recordError = ''
    state.savedRecord = null
    state.returning = false
    state.scrollTop = 0
    void loadContextMeta(ctx)
    if (ctx.query.trim()) void runSearch()
  }

  function activate(): number {
    const ctx = normalizedContext()
    const sig = signatureOf(ctx)
    if (state.returning && state.contextSig === sig) {
      state.returning = false
      if (state.contextQuestionId) void reloadQuestionMeta()
      return state.scrollTop
    }
    state.returning = false
    state.scrollTop = 0
    applyContext(ctx)
    return 0
  }

  function search(): void {
    if (!state.query.trim()) {
      searchSeq++
      state.loading = false
      state.loadingMore = false
      state.error = '先写下想找的内容，再查本地收藏。'
      return
    }
    void runSearch()
  }

  function loadMore(): void {
    void runSearch({ append: true })
  }

  function setMode(mode: SearchMode): void {
    if (state.mode === mode) return
    state.mode = mode
    state.actionError = ''
    if (!state.query.trim()) return
    if (state.searched || state.loading || state.loadingMore || state.resultQuery) void runSearch()
  }

  function toggleSelect(storyId: string): void {
    if (state.actionBusy || isAlreadyInQuestion(storyId) || isLinkedToNote(storyId)) return
    state.selected = state.selected.includes(storyId)
      ? state.selected.filter(id => id !== storyId)
      : [...state.selected, storyId]
  }

  function selectAllVisible(): void {
    if (state.actionBusy) return
    state.selected = state.items
      .map(item => item.story.storyId)
      .filter(id => !isAlreadyInQuestion(id) && !isLinkedToNote(id))
  }

  function clearSelection(): void {
    if (state.actionBusy) return
    state.selected = []
  }

  async function addSelectedToQuestion(): Promise<void> {
    const questionId = state.contextQuestionId
    if (!questionId || state.actionBusy) return
    const ids = state.selected.filter(id => state.items.some(item => item.story.storyId === id) && !isAlreadyInQuestion(id))
    if (!ids.length) {
      state.actionError = '先勾选要加入当前问题的故事。'
      return
    }
    const seq = ++actionSeq
    state.actionBusy = true
    state.actionError = ''
    let added = 0
    let failure = ''
    try {
      for (const storyId of ids) {
        try {
          const question = await researchWrite('research.question.relate', { questionId, storyId, action: 'add' })
          if (seq !== actionSeq || state.contextQuestionId !== questionId) return
          state.question = question
          state.selected = state.selected.filter(id => id !== storyId)
          added++
        } catch (cause) {
          if (seq !== actionSeq) return
          failure = errorText(cause, '加入问题没有完成。')
          break
        }
      }
      if (seq !== actionSeq) return
      if (added && !failure) {
        toast.success(`已加入当前问题（${added} 则）；原有感想关联保持不变`)
      } else if (added && failure) {
        state.actionError = `已加入 ${added} 则；其余没有完成：${failure}。未成功的仍保留在勾选中。`
      } else {
        state.actionError = failure || '加入问题没有完成。'
      }
    } finally {
      if (seq === actionSeq) state.actionBusy = false
    }
  }

  async function linkStoriesToNote(storyIds: string[]): Promise<void> {
    const noteId = state.contextNoteId
    if (!noteId || state.actionBusy || !storyIds.length) return
    const seq = ++actionSeq
    state.actionBusy = true
    state.actionError = ''
    let linked = 0
    let failure = ''
    try {
      for (const storyId of storyIds) {
        if (isLinkedToNote(storyId)) continue
        try {
          await researchWrite('research.note.link', {
            noteId,
            targetKind: 'story',
            targetId: storyId,
            action: 'add',
          })
          if (seq !== actionSeq || state.contextNoteId !== noteId) return
          if (!state.linkedIds.includes(storyId)) state.linkedIds.push(storyId)
          state.selected = state.selected.filter(id => id !== storyId)
          linked++
        } catch (cause) {
          if (seq !== actionSeq) return
          failure = errorText(cause, '关联原记录没有完成。')
          break
        }
      }
      if (seq !== actionSeq) return
      if (linked && !failure) {
        toast.success(`已关联原记录（${linked} 则）；原记录正文和问题关系没有改动`)
      } else if (linked && failure) {
        state.actionError = `已关联 ${linked} 则；其余没有完成：${failure}。未成功的仍保留在勾选中。`
      } else {
        state.actionError = failure || '关联原记录没有完成。'
      }
    } finally {
      if (seq === actionSeq) state.actionBusy = false
    }
  }

  function linkSelectedToNote(): void {
    const ids = state.selected.filter(id =>
      state.items.some(item => item.story.storyId === id) && !isLinkedToNote(id),
    )
    if (!ids.length) {
      state.actionError = '先勾选要关联到原记录的故事。'
      return
    }
    void linkStoriesToNote(ids)
  }

  async function reloadQuestionMeta(): Promise<void> {
    const questionId = state.contextQuestionId
    if (!questionId) return
    try {
      const question = await callOperation('research.question.read', { questionId })
      if (state.contextQuestionId !== questionId) return
      state.question = question
      state.questionError = ''
      pruneSelection()
    } catch (cause) {
      if (state.contextQuestionId !== questionId) return
      state.questionError = describe(cause)
    }
  }

  function onExternalSaved(storyId: string): void {
    state.externalSaved = { storyId, title: '' }
    if (state.contextNoteId && !state.linkedIds.includes(storyId)) state.linkedIds.push(storyId)
    if (state.contextQuestionId) void reloadQuestionMeta()
    void (async () => {
      try {
        const story = await callOperation('research.story.read', { storyId })
        if (state.externalSaved?.storyId === storyId) {
          state.externalSaved = { storyId, title: story.title }
        }
      } catch {}
    })()
    if (state.query.trim()) void runSearch({ preserveSelection: true })
    toast.success('已收录；可打开故事继续查看')
  }

  function dropContext(): void {
    if (!state.contextQuestionId && !state.contextNoteId) return
    const query = state.query
    state.contextQuestionId = ''
    state.contextNoteId = ''
    state.question = null
    state.questionError = ''
    state.note = null
    state.noteError = ''
    state.linkedIds = []
    state.selected = []
    state.actionError = ''
    state.contextSig = signatureOf({ query })
    metaSeq++
    actionSeq++
    startSearch({ query })
  }

  function ensurePreview(storyId: string): PreviewState {
    if (!state.preview[storyId]) {
      state.preview[storyId] = { open: false, loading: false, error: '', story: null }
    }
    return state.preview[storyId]
  }

  async function loadPreview(storyId: string): Promise<void> {
    const entry = ensurePreview(storyId)
    const token = (previewTokens[storyId] ?? 0) + 1
    previewTokens[storyId] = token
    entry.loading = true
    entry.error = ''
    try {
      const story = await callOperation('research.story.read', { storyId })
      if (previewTokens[storyId] !== token) return
      entry.story = story
    } catch (cause) {
      if (previewTokens[storyId] !== token) return
      entry.error = errorText(cause, '预览读取失败，请重试。')
    } finally {
      if (previewTokens[storyId] === token) entry.loading = false
    }
  }

  function togglePreview(storyId: string): void {
    const entry = ensurePreview(storyId)
    entry.open = !entry.open
    if (entry.open && !entry.story && !entry.loading) void loadPreview(storyId)
  }

  function retryPreview(storyId: string): void {
    void loadPreview(storyId)
  }

  async function saveQueryAsRecord(): Promise<void> {
    if (state.recordBusy) return
    const query = state.query.trim()
    if (!query) {
      state.recordError = '先写下想另存的查询文字。'
      return
    }
    state.recordBusy = true
    state.recordError = ''
    try {
      const created = await researchWrite('diary.create', { body: query })
      state.savedRecord = {
        noteId: created.noteId,
        href: created.href || `/diaries/${encodeURIComponent(created.noteId)}`,
        query,
      }
      toast.success('已另存为独立记录')
    } catch (cause) {
      state.recordError = errorText(cause, '另存记录没有完成，请保留查询后重试。')
    } finally {
      state.recordBusy = false
    }
  }

  function leaveTo(path: string, transition: 'push' | 'pop' | 'lateral' = 'push'): void {
    state.returning = true
    state.scrollTop = scrollEl.value?.scrollTop ?? 0
    navigate(path, { transition })
  }

  function openStory(storyId: string): void {
    leaveTo(storyPath(storyId), 'push')
  }

  function openQuestion(questionId: string): void {
    leaveTo(questionPath(questionId), 'push')
  }

  function openRecord(noteId: string): void {
    leaveTo(`/diaries/${encodeURIComponent(noteId)}`, 'push')
  }

  function openExternalSaved(): void {
    if (!state.externalSaved) return
    openStory(state.externalSaved.storyId)
  }

  watch(
    () => [searchContext.value.questionId, searchContext.value.noteId, searchContext.value.query] as const,
    () => {
      const ctx = normalizedContext()
      if (signatureOf(ctx) !== state.contextSig) applyContext(ctx)
    },
  )

  watch(
    () => state.query,
    value => {
      if (value.trim() !== state.submittedQuery) {
        state.selected = []
        state.actionError = ''
        state.recordError = ''
        state.attempted = false
      }
    },
  )

  onMounted(() => {
    const restore = activate()
    if (restore > 0) {
      void nextTick(() => {
        if (scrollEl.value) scrollEl.value.scrollTop = restore
      })
    }
  })

  return {
    state,
    context,
    hasSelectionContext,
    isQuestionContext,
    isNoteContext,
    isAlreadyInQuestion,
    isLinkedToNote,
    search,
    loadMore,
    setMode,
    toggleSelect,
    selectAllVisible,
    clearSelection,
    addSelectedToQuestion,
    linkSelectedToNote,
    dropContext,
    togglePreview,
    retryPreview,
    saveQueryAsRecord,
    openStory,
    openQuestion,
    openRecord,
    openExternalSaved,
    onExternalSaved,
  }
}
