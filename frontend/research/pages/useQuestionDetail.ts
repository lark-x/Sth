import { getCurrentScope, onMounted, onScopeDispose, reactive, watch } from 'vue'
import { toast } from 'vue-sonner'
import { callOperation } from '@/api/invoke'
import { useRouter } from '@/navigation/context'
import { startSearch } from '../context'
import { researchWrite } from '../write'
import type { Question, StoryListItem } from './types'
import { PAGE_SIZE, errorText, isMissingError } from './useResearch'
import { markQuestionsDirty } from './useQuestions'

interface QuestionDetailState {
  question: Question | null
  loading: boolean
  error: string
  notFound: boolean
  actionError: string
  removingId: string
  pickerOpen: boolean
  pickerQuery: string
  pickerItems: StoryListItem[]
  pickerHasMore: boolean
  pickerLoading: boolean
  pickerLoadingMore: boolean
  pickerError: string
  pickerLoadMoreError: string
  pickerSelected: string[]
  pickerBusy: boolean
  pickerActionError: string
}

function initialState(): QuestionDetailState {
  return {
    question: null,
    loading: true,
    error: '',
    notFound: false,
    actionError: '',
    removingId: '',
    pickerOpen: false,
    pickerQuery: '',
    pickerItems: [],
    pickerHasMore: false,
    pickerLoading: false,
    pickerLoadingMore: false,
    pickerError: '',
    pickerLoadMoreError: '',
    pickerSelected: [],
    pickerBusy: false,
    pickerActionError: '',
  }
}

export function useQuestionDetail(questionId: string) {
  const state = reactive<QuestionDetailState>(initialState())
  const { navigate } = useRouter()
  let loadSeq = 0
  let pickerSeq = 0
  let pickerTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      if (pickerTimer) clearTimeout(pickerTimer)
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
      const question = await callOperation('research.question.read', { questionId })
      if (disposed || seq !== loadSeq) return
      state.question = question as Question
      state.error = ''
      state.notFound = false
    } catch (cause) {
      if (disposed || seq !== loadSeq) return
      if (isMissingError(cause)) {
        state.notFound = true
        state.question = null
      } else if (silent) {
        toast.error('刷新问题失败', { description: errorText(cause) })
      } else {
        state.error = errorText(cause, '读取问题失败，请稍后再试。')
      }
    } finally {
      if (!disposed && seq === loadSeq) state.loading = false
    }
  }

  function onReflectionsChanged(): void {
    markQuestionsDirty()
    void load(true)
  }

  function continueSearch(): void {
    const question = state.question
    if (!question) return
    startSearch({ questionId: question.questionId, query: question.title })
    navigate('/research/find', { transition: 'push' })
  }

  async function removeStory(storyId: string): Promise<void> {
    if (state.removingId) return
    state.removingId = storyId
    state.actionError = ''
    try {
      const updated = await researchWrite('research.question.relate', {
        questionId,
        storyId,
        action: 'remove',
      })
      if (disposed) return
      state.question = updated as Question
      state.pickerSelected = state.pickerSelected.filter(id => id !== storyId)
      markQuestionsDirty()
      toast.success('已从问题移除；故事和记录关联保持不变')
    } catch (cause) {
      if (disposed) return
      state.actionError = errorText(cause, '移除没有完成，请重试。')
    } finally {
      if (!disposed) state.removingId = ''
    }
  }

  function resetPicker(): void {
    if (pickerTimer) {
      clearTimeout(pickerTimer)
      pickerTimer = undefined
    }
    pickerSeq++
    state.pickerQuery = ''
    state.pickerItems = []
    state.pickerHasMore = false
    state.pickerLoading = false
    state.pickerLoadingMore = false
    state.pickerError = ''
    state.pickerLoadMoreError = ''
    state.pickerSelected = []
    state.pickerBusy = false
    state.pickerActionError = ''
  }

  function openPicker(): void {
    resetPicker()
    state.pickerOpen = true
    void loadPicker(true)
  }

  function closePicker(): void {
    if (state.pickerBusy) return
    state.pickerOpen = false
    resetPicker()
  }

  async function loadPicker(reset = true): Promise<void> {
    if (reset) {
      const seq = ++pickerSeq
      const query = state.pickerQuery.trim()
      state.pickerLoading = true
      state.pickerLoadingMore = false
      state.pickerError = ''
      state.pickerLoadMoreError = ''
      try {
        const page = await callOperation('research.story.list', {
          ...(query ? { query } : {}),
          limit: PAGE_SIZE,
          offset: 0,
        })
        if (disposed || seq !== pickerSeq) return
        state.pickerItems = page.items as StoryListItem[]
        state.pickerHasMore = page.items.length >= PAGE_SIZE
      } catch (cause) {
        if (disposed || seq !== pickerSeq) return
        state.pickerError = errorText(cause, '读取故事库失败，请重试。')
        state.pickerItems = []
        state.pickerHasMore = false
      } finally {
        if (!disposed && seq === pickerSeq) state.pickerLoading = false
      }
      return
    }

    if (state.pickerLoading || state.pickerLoadingMore || !state.pickerHasMore) return
    const seq = pickerSeq
    state.pickerLoadingMore = true
    state.pickerLoadMoreError = ''
    try {
      const query = state.pickerQuery.trim()
      const page = await callOperation('research.story.list', {
        ...(query ? { query } : {}),
        limit: PAGE_SIZE,
        offset: state.pickerItems.length,
      })
      if (disposed || seq !== pickerSeq) return
      const seen = new Set(state.pickerItems.map(item => item.storyId))
      for (const item of page.items as StoryListItem[]) {
        if (seen.has(item.storyId)) continue
        seen.add(item.storyId)
        state.pickerItems.push(item)
      }
      state.pickerHasMore = page.items.length >= PAGE_SIZE
    } catch (cause) {
      if (disposed || seq !== pickerSeq) return
      state.pickerLoadMoreError = errorText(cause, '加载更多失败，请重试。')
    } finally {
      if (!disposed && seq === pickerSeq) state.pickerLoadingMore = false
    }
  }

  function loadMorePicker(): void {
    void loadPicker(false)
  }

  function searchPickerNow(): void {
    if (pickerTimer) {
      clearTimeout(pickerTimer)
      pickerTimer = undefined
    }
    pickerSeq++
    state.pickerSelected = []
    state.pickerActionError = ''
    void loadPicker(true)
  }

  function retryPicker(): void {
    void loadPicker(true)
  }

  function alreadyInQuestion(storyId: string): boolean {
    return Boolean(state.question?.stories.some(story => story.storyId === storyId))
  }

  function togglePickerStory(storyId: string): void {
    if (state.pickerBusy || alreadyInQuestion(storyId)) return
    state.pickerSelected = state.pickerSelected.includes(storyId)
      ? state.pickerSelected.filter(id => id !== storyId)
      : [...state.pickerSelected, storyId]
    state.pickerActionError = ''
  }

  async function addSelectedStories(): Promise<void> {
    if (state.pickerBusy) return
    const existing = new Set(state.question?.stories.map(story => story.storyId) ?? [])
    const ids = state.pickerSelected.filter(id => !existing.has(id))
    if (!ids.length) {
      state.pickerActionError = '先选择要加入的故事。'
      return
    }
    state.pickerBusy = true
    state.pickerActionError = ''
    let added = 0
    let failure = ''
    try {
      for (const storyId of ids) {
        try {
          const updated = await researchWrite('research.question.relate', {
            questionId,
            storyId,
            action: 'add',
          })
          if (disposed) return
          state.question = updated as Question
          state.pickerSelected = state.pickerSelected.filter(id => id !== storyId)
          added++
        } catch (cause) {
          if (disposed) return
          failure = errorText(cause, '加入没有完成。')
          break
        }
      }
      if (disposed) return
      if (added) markQuestionsDirty()
      if (added && !failure) {
        state.pickerOpen = false
        state.pickerBusy = false
        resetPicker()
        toast.success(`已加入 ${added} 则故事；原有感想关联保持不变`)
      } else if (added && failure) {
        state.pickerActionError = `已加入 ${added} 则；其余没有完成：${failure}。未成功的仍保留在勾选中。`
      } else {
        state.pickerActionError = failure || '加入没有完成。'
      }
    } finally {
      if (!disposed) state.pickerBusy = false
    }
  }

  watch(
    () => state.pickerQuery,
    () => {
      pickerSeq++
      state.pickerSelected = []
      state.pickerActionError = ''
      if (pickerTimer) clearTimeout(pickerTimer)
      pickerTimer = setTimeout(() => {
        pickerTimer = undefined
        if (!disposed && state.pickerOpen && !state.pickerBusy) void loadPicker(true)
      }, 260)
    },
  )

  onMounted(() => {
    void load()
  })

  return {
    state,
    load,
    onReflectionsChanged,
    continueSearch,
    removeStory,
    openPicker,
    closePicker,
    loadMorePicker,
    loadPicker,
    searchPickerNow,
    retryPicker,
    alreadyInQuestion,
    togglePickerStory,
    addSelectedStories,
  }
}
