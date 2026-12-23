import { nextTick, onMounted, onScopeDispose, reactive, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { callOperation } from '@/api/invoke'
import { useRouter } from '@/navigation/context'
import { clearSearchContext } from '../context'
import { researchWrite } from '../write'
import type { SourceDraft, StoryListItem } from './types'
import { PAGE_SIZE, buildSourceInputs, emptySourceDraft, errorText, splitAliases } from './useResearch'

interface CreateForm {
  title: string
  aliases: string
  summary: string
  tellingTitle: string
  body: string
  source: SourceDraft
}

interface StoriesState {
  query: string
  appliedQuery: string
  resultQuery: string
  items: StoryListItem[]
  hasMore: boolean
  loading: boolean
  loadingMore: boolean
  error: string
  loadMoreError: string
  returning: boolean
  scrollTop: number
  dirty: boolean
  createOpen: boolean
  createBusy: boolean
  createError: string
  form: CreateForm
}

function emptyForm(): CreateForm {
  return { title: '', aliases: '', summary: '', tellingTitle: '', body: '', source: emptySourceDraft() }
}

function initialState(): StoriesState {
  return {
    query: '',
    appliedQuery: '',
    resultQuery: '',
    items: [],
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    returning: false,
    scrollTop: 0,
    dirty: false,
    createOpen: false,
    createBusy: false,
    createError: '',
    form: emptyForm(),
  }
}

const state = reactive<StoriesState>(initialState())
let listSeq = 0

export function resetStoriesState(): void {
  listSeq++
  Object.assign(state, initialState())
}

export function markStoriesDirty(): void {
  state.dirty = true
}

export function useStoriesPage(scrollEl: Ref<HTMLElement | null>) {
  const { navigate } = useRouter()
  let disposed = false
  let active = false
  let debounceTimer: ReturnType<typeof setTimeout> | undefined

  if (typeof onScopeDispose === 'function') {
    onScopeDispose(() => {
      disposed = true
      active = false
      if (debounceTimer) clearTimeout(debounceTimer)
    })
  }

  async function load(reset = true): Promise<void> {
    if (reset) {
      const seq = ++listSeq
      const query = state.query.trim()
      state.appliedQuery = query
      state.loading = true
      state.loadingMore = false
      state.error = ''
      state.loadMoreError = ''
      try {
        const page = await callOperation('research.story.list', {
          ...(query ? { query } : {}),
          limit: PAGE_SIZE,
          offset: 0,
        })
        if (disposed || seq !== listSeq) return
        state.items = page.items as StoryListItem[]
        state.resultQuery = query
        state.hasMore = page.items.length >= PAGE_SIZE
      } catch (cause) {
        if (disposed || seq !== listSeq) return
        state.error = errorText(cause, '读取故事库失败，请稍后再试。')
        if (state.resultQuery !== query) {
          state.items = []
          state.hasMore = false
        }
      } finally {
        if (!disposed && seq === listSeq) state.loading = false
      }
      return
    }

    if (state.loading || state.loadingMore || !state.hasMore) return
    const seq = listSeq
    const query = state.resultQuery
    state.loadingMore = true
    state.loadMoreError = ''
    try {
      const page = await callOperation('research.story.list', {
        ...(query ? { query } : {}),
        limit: PAGE_SIZE,
        offset: state.items.length,
      })
      if (disposed || seq !== listSeq) return
      const seen = new Set(state.items.map(item => item.storyId))
      for (const item of page.items as StoryListItem[]) {
        if (seen.has(item.storyId)) continue
        seen.add(item.storyId)
        state.items.push(item)
      }
      state.hasMore = page.items.length >= PAGE_SIZE
    } catch (cause) {
      if (disposed || seq !== listSeq) return
      state.loadMoreError = errorText(cause, '加载更多失败，请重试。')
    } finally {
      if (!disposed && seq === listSeq) state.loadingMore = false
    }
  }

  function loadMore(): void {
    void load(false)
  }

  function searchNow(): void {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = undefined
    }
    void load(true)
  }

  function openStory(storyId: string): void {
    state.returning = true
    state.scrollTop = scrollEl.value?.scrollTop ?? 0
    navigate(`/research/stories/${encodeURIComponent(storyId)}`, { transition: 'push' })
  }

  function openFind(): void {
    clearSearchContext()
    navigate('/research/find', { transition: 'lateral' })
  }

  function resetForm(): void {
    Object.assign(state.form, { ...emptyForm(), source: emptySourceDraft() })
    state.createError = ''
  }

  function openCreate(): void {
    resetForm()
    state.createOpen = true
  }

  function closeCreate(): void {
    if (state.createBusy) return
    state.createOpen = false
    resetForm()
  }

  async function submitCreate(): Promise<void> {
    if (state.createBusy) return
    const title = state.form.title.trim()
    const body = state.form.body.trim()
    if (!title) {
      state.createError = '给故事起个名称。'
      return
    }
    if (!body) {
      state.createError = '写下这则故事的一种讲述。'
      return
    }
    const summary = state.form.summary.trim()
    const aliases = splitAliases(state.form.aliases)
    const tellingTitle = state.form.tellingTitle.trim()
    const sources = buildSourceInputs(state.form.source)
    state.createBusy = true
    state.createError = ''
    try {
      const created = await researchWrite('research.story.create', {
        title,
        body,
        ...(summary ? { summary } : {}),
        ...(aliases.length ? { aliases } : {}),
        ...(tellingTitle ? { tellingTitle } : {}),
        ...(sources.length ? { sources } : {}),
      })
      if (disposed) return
      state.createOpen = false
      resetForm()
      state.createBusy = false
      state.dirty = true
      toast.success('故事与讲述已收录')
      navigate(`/research/stories/${encodeURIComponent(created.storyId)}`, { transition: 'push' })
    } catch (cause) {
      if (disposed) return
      state.createError = errorText(cause, '故事没有收录，请保留草稿后重试。')
    } finally {
      state.createBusy = false
    }
  }

  watch(
    () => state.query,
    () => {
      if (!active || disposed) return
      if (state.query.trim() === state.appliedQuery) return
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined
        if (active && !disposed) void load(true)
      }, 260)
    },
  )

  onMounted(() => {
    active = true
    if (state.returning) {
      state.returning = false
      const restore = state.scrollTop
      if (state.dirty || state.query.trim() !== state.appliedQuery) {
        state.dirty = false
        void load(true)
      }
      if (restore > 0) {
        void nextTick(() => {
          if (scrollEl.value) scrollEl.value.scrollTop = restore
        })
      }
      return
    }
    void load(true)
  })

  return {
    state,
    load,
    loadMore,
    searchNow,
    openStory,
    openFind,
    openCreate,
    closeCreate,
    submitCreate,
  }
}
