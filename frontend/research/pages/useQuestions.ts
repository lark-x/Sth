import { nextTick, onMounted, onScopeDispose, reactive, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { callOperation } from '@/api/invoke'
import { useRouter } from '@/navigation/context'
import type { Question } from './types'
import { PAGE_SIZE, errorText } from './useResearch'
import { useQuestionComposer } from './useQuestionComposer'

interface QuestionsState {
  items: Question[]
  hasMore: boolean
  loading: boolean
  loadingMore: boolean
  error: string
  loadMoreError: string
  returning: boolean
  scrollTop: number
  dirty: boolean
}

function initialState(): QuestionsState {
  return {
    items: [],
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    returning: false,
    scrollTop: 0,
    dirty: false,
  }
}

const state = reactive<QuestionsState>(initialState())
let listSeq = 0

export function resetQuestionsState(): void {
  listSeq++
  Object.assign(state, initialState())
}

export function markQuestionsDirty(): void {
  state.dirty = true
}

export function useQuestionsPage(scrollEl: Ref<HTMLElement | null>) {
  const { navigate } = useRouter()
  let disposed = false

  if (typeof onScopeDispose === 'function') {
    onScopeDispose(() => {
      disposed = true
    })
  }

  function openQuestion(questionId: string): void {
    state.returning = true
    state.scrollTop = scrollEl.value?.scrollTop ?? 0
    navigate(`/research/questions/${encodeURIComponent(questionId)}`, { transition: 'push' })
  }

  async function load(reset = true): Promise<void> {
    if (reset) {
      const seq = ++listSeq
      state.loading = true
      state.error = ''
      state.loadMoreError = ''
      state.loadingMore = false
      try {
        const page = await callOperation('research.question.list', { limit: PAGE_SIZE, offset: 0 })
        if (disposed || seq !== listSeq) return
        state.items = page.items as Question[]
        state.hasMore = page.items.length >= PAGE_SIZE
      } catch (cause) {
        if (disposed || seq !== listSeq) return
        state.error = errorText(cause, '读取问题列表失败，请稍后再试。')
      } finally {
        if (!disposed && seq === listSeq) state.loading = false
      }
      return
    }

    if (state.loading || state.loadingMore || !state.hasMore) return
    const seq = listSeq
    state.loadingMore = true
    state.loadMoreError = ''
    try {
      const page = await callOperation('research.question.list', { limit: PAGE_SIZE, offset: state.items.length })
      if (disposed || seq !== listSeq) return
      const seen = new Set(state.items.map(item => item.questionId))
      for (const item of page.items as Question[]) {
        if (seen.has(item.questionId)) continue
        seen.add(item.questionId)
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

  function retry(): void {
    void load(true)
  }

  const composer = useQuestionComposer({
    onCreated(question) {
      state.dirty = true
      toast.success('问题已保留')
      navigate(`/research/questions/${encodeURIComponent(question.questionId)}`, { transition: 'push' })
    },
    onOpenExisting(question) {
      navigate(`/research/questions/${encodeURIComponent(question.questionId)}`, { transition: 'push' })
    },
  })

  onMounted(() => {
    if (state.returning) {
      state.returning = false
      const restore = state.scrollTop
      if (state.dirty) {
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

  return { state, load, loadMore, retry, openQuestion, composer }
}
