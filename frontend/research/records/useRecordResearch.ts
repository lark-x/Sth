import { computed, getCurrentScope, onScopeDispose, reactive, watch } from 'vue'
import { callOperation, describe } from '@/api/invoke'
import { all } from '@/api/paginate'
import { useRouter } from '@/navigation/context'
import { startSearch } from '../context'
import { researchWrite } from '../write'
import {
  anchorInput,
  emptyAnchor,
  findSource,
  findTelling,
  loadAllTellingRevisions,
  mergeTellings,
  parseTellingOption,
  selectableSources,
  tellingKey,
  type AnchorDraft,
} from './anchor'
import { writeErrorText } from './feedback'
import type { NoteLink, Question, QuestionStory, Source, StoryListItem, Telling } from '../pages/types'

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

export function linkKey(link: Pick<NoteLink, 'targetKind' | 'targetId'>): string {
  return `${link.targetKind}:${link.targetId}`
}

export function storyHref(storyId: string): string {
  return `/research/stories/${encodeURIComponent(storyId)}`
}

export function questionHref(questionId: string): string {
  return `/research/questions/${encodeURIComponent(questionId)}`
}

export function useRecordResearch(getNoteId: () => string, questionStories: () => QuestionStory[] | undefined) {
  const { navigate } = useRouter()
  const state = reactive({
    links: [] as NoteLink[],
    loadState: 'idle' as LoadState,
    loadError: '',
    actionError: '',
    notice: '',
    busyKey: '',

    lookupOpen: false,
    lookupQuery: '',
    selectedSnippet: '',
    lookupError: '',

    questionPickerOpen: false,
    storyPickerOpen: false,
    catalogState: 'idle' as LoadState,
    catalogError: '',
    questions: [] as Question[],
    stories: [] as StoryListItem[],
    pickerQuery: '',

    storyTellings: {} as Record<string, Telling[]>,
    storyRevisions: {} as Record<string, Telling[]>,
    tellingCache: {} as Record<string, Telling>,
    tellingLoading: {} as Record<string, boolean>,
    tellingError: {} as Record<string, string>,

    editingKey: '',
    editAnchor: emptyAnchor() as AnchorDraft,
    editLoadingKey: '',
    editError: '',

    viewingKey: '',
  })

  let loadTicket = 0
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })

  const questionLinks = computed(() => state.links.filter(link => link.targetKind === 'question'))
  const storyLinks = computed(() => state.links.filter(link => link.targetKind === 'story'))
  const totalCount = computed(() => questionLinks.value.length + storyLinks.value.length)

  const availableQuestions = computed(() => {
    const linked = new Set(questionLinks.value.map(link => link.targetId))
    const query = state.pickerQuery.trim().toLocaleLowerCase()
    return state.questions
      .filter(question => !linked.has(question.questionId))
      .filter(question => !query || question.title.toLocaleLowerCase().includes(query))
  })

  const availableStories = computed(() => {
    const linked = new Set(storyLinks.value.map(link => link.targetId))
    const query = state.pickerQuery.trim().toLocaleLowerCase()
    const choices: (QuestionStory & { aliases?: string[] })[] = questionStories() ?? state.stories
    return choices
      .filter(story => !linked.has(story.storyId))
      .filter(story => !query || [story.title, story.summary, ...(story.aliases ?? [])].some(text => text.toLocaleLowerCase().includes(query)))
  })

  async function loadLinks(): Promise<void> {
    const noteId = getNoteId()
    if (!noteId) {
      state.links = []
      state.loadState = 'idle'
      return
    }
    const mine = ++loadTicket
    state.loadState = 'loading'
    state.loadError = ''
    try {
      const result = await callOperation('research.note.targets', { noteId })
      if (disposed || mine !== loadTicket) return
      state.links = result.links ?? []
      state.loadState = 'ready'
    } catch (error) {
      if (disposed || mine !== loadTicket) return
      state.loadError = describe(error)
      state.loadState = 'error'
    }
  }

  watch(getNoteId, noteId => {
    state.links = []
    state.notice = ''
    state.actionError = ''
    state.lookupOpen = false
    state.lookupQuery = ''
    state.selectedSnippet = ''
    state.lookupError = ''
    state.questionPickerOpen = false
    state.storyPickerOpen = Boolean(questionStories()?.length)
    state.pickerQuery = ''
    state.editingKey = ''
    state.editLoadingKey = ''
    state.editError = ''
    state.viewingKey = ''
    if (noteId) void loadLinks()
  }, { immediate: true })

  async function loadCatalog(force = false): Promise<void> {
    if (questionStories()) return
    if (!force && (state.catalogState === 'loading' || state.catalogState === 'ready')) return
    state.catalogState = 'loading'
    state.catalogError = ''
    try {
      const [questions, stories] = await Promise.all([
        all<Question>('research.question.list', {}, () => !disposed),
        all<StoryListItem>('research.story.list', {}, () => !disposed),
      ])
      if (disposed) return
      state.questions = questions
      state.stories = stories
      state.catalogState = 'ready'
    } catch (error) {
      if (disposed) return
      state.catalogError = describe(error)
      state.catalogState = 'error'
    }
  }

  function toggleQuestionPicker(): void {
    state.questionPickerOpen = !state.questionPickerOpen
    if (state.questionPickerOpen) {
      state.storyPickerOpen = false
      state.pickerQuery = ''
      state.actionError = ''
      void loadCatalog()
    }
  }

  function toggleStoryPicker(): void {
    state.storyPickerOpen = !state.storyPickerOpen
    if (state.storyPickerOpen) {
      state.questionPickerOpen = false
      state.pickerQuery = ''
      state.actionError = ''
      void loadCatalog()
    }
  }

  async function addLink(kind: 'question' | 'story', targetId: string): Promise<void> {
    const noteId = getNoteId()
    if (!noteId || state.busyKey) return
    state.busyKey = `add:${kind}:${targetId}`
    state.actionError = ''
    state.notice = ''
    try {
      await researchWrite('research.note.link', {
        noteId,
        targetKind: kind,
        targetId,
        action: 'add',
      })
      await loadLinks()
      state.notice = kind === 'story'
        ? '已关联故事。可在下面选择讲述修订与出处。'
        : '已关联问题。'
    } catch (error) {
      state.actionError = writeErrorText(error)
    } finally {
      state.busyKey = ''
    }
  }

  async function removeLink(link: NoteLink): Promise<void> {
    const noteId = getNoteId()
    if (!noteId || state.busyKey) return
    const key = linkKey(link)
    state.busyKey = `remove:${key}`
    state.actionError = ''
    state.notice = ''
    try {
      await researchWrite('research.note.link', {
        noteId,
        targetKind: link.targetKind,
        targetId: link.targetId,
        action: 'remove',
      })
      if (state.editingKey === key) state.editingKey = ''
      if (state.viewingKey === key) state.viewingKey = ''
      await loadLinks()
      state.notice = link.targetKind === 'story'
        ? '已解除这条故事关联。'
        : '已解除这条问题关联。'
    } catch (error) {
      state.actionError = writeErrorText(error)
    } finally {
      state.busyKey = ''
    }
  }

  function toggleLookup(): void {
    state.lookupOpen = !state.lookupOpen
    state.lookupError = ''
    if (state.lookupOpen) {
      state.lookupQuery = ''
      state.selectedSnippet = ''
    }
  }

  function captureSelection(container: HTMLElement | null): void {
    if (!container) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return
    const range = selection.getRangeAt(0)
    const common = range.commonAncestorContainer
    const anchorNode = common.nodeType === 3 ? common.parentNode : common
    if (!anchorNode || !container.contains(anchorNode)) return
    const text = selection.toString().trim()
    if (text) state.selectedSnippet = text
  }

  function useSnippet(container?: HTMLElement | null): void {
    if (container) captureSelection(container)
    if (!state.selectedSnippet) return
    state.lookupQuery = state.selectedSnippet
    state.lookupError = ''
  }

  function startLookup(): void {
    const query = state.lookupQuery.trim()
    if (!query) {
      state.lookupError = '先选择或写下要查找的文字。'
      return
    }
    if (query.length > 500) {
      state.lookupError = '请将本次查找文字缩短至 500 字符以内。'
      return
    }
    const noteId = getNoteId()
    if (!noteId) return
    state.lookupError = ''
    startSearch({ noteId, query })
    navigate('/research/find')
  }

  function go(path: string): void {
    navigate(path)
  }

  function openResearch(): void {
    startSearch({ query: '' })
    navigate('/research/find')
  }

  async function loadTellingRevision(tellingId: string, revision: number, force = false): Promise<Telling | null> {
    const key = tellingKey(tellingId, revision)
    if (!force && state.tellingCache[key]) return state.tellingCache[key]!
    state.tellingLoading[key] = true
    state.tellingError[key] = ''
    try {
      const telling = await callOperation('research.telling.read', {
        tellingId,
        ...(revision > 0 ? { revision } : {}),
      })
      if (disposed) return null
      state.tellingCache[key] = telling
      return telling
    } catch (error) {
      if (disposed) return null
      state.tellingError[key] = describe(error)
      return null
    } finally {
      if (!disposed) state.tellingLoading[key] = false
    }
  }

  async function loadStoryTellings(
    storyId: string,
    pinned: { tellingId?: string; tellingRevision?: number } | undefined,
    key: string,
  ): Promise<void> {
    state.editError = ''
    state.editLoadingKey = key
    try {
      if (!state.storyTellings[storyId]) {
        const story = await callOperation('research.story.read', { storyId })
        if (disposed) return
        state.storyTellings[storyId] = story.tellings ?? []
      }
      const list = state.storyTellings[storyId] ?? []
      if (state.editingKey === key && state.editAnchor.tellingId && !state.editAnchor.tellingRevision) {
        const matched = list.find(telling => telling.tellingId === state.editAnchor.tellingId)
        if (matched) state.editAnchor.tellingRevision = matched.revision
      }
      if (!state.storyRevisions[storyId]) {
        try {
          const revisions = await loadAllTellingRevisions(list, (tellingId, revision) =>
            callOperation('research.telling.read', { tellingId, revision }))
          if (disposed) return
          state.storyRevisions[storyId] = revisions
        } catch (error) {
          if (disposed) return
          if (state.editingKey === key) state.editError = `部分历史修订未能读取：${describe(error)}`
        }
      }
      if (pinned?.tellingId && pinned.tellingRevision) {
        const available = state.storyRevisions[storyId] ?? list
        const hasExact = available.some(telling => telling.tellingId === pinned.tellingId && telling.revision === pinned.tellingRevision)
        if (!hasExact) {
          const fetched = await loadTellingRevision(pinned.tellingId, pinned.tellingRevision)
          if (!disposed && !fetched && state.editingKey === key) {
            const failure = state.tellingError[tellingKey(pinned.tellingId, pinned.tellingRevision)]
            if (failure) state.editError = `无法读取已固定的讲述修订：${failure}。仍可改选当前讲述或保存为普通关联。`
          }
        }
      }
    } catch (error) {
      if (disposed) return
      if (state.editingKey === key) state.editError = describe(error)
    } finally {
      if (!disposed && state.editLoadingKey === key) state.editLoadingKey = ''
    }
  }

  function beginEditAnchor(link: NoteLink): void {
    if (link.targetKind !== 'story') return
    const key = linkKey(link)
    state.editingKey = key
    state.editError = ''
    state.editAnchor = {
      tellingId: link.tellingId ?? '',
      tellingRevision: link.tellingRevision ?? 0,
      sourceId: link.excerpt?.trim() ? link.sourceId ?? '' : '',
    }
    void loadStoryTellings(
      link.targetId,
      link.tellingId ? { tellingId: link.tellingId, tellingRevision: link.tellingRevision } : undefined,
      key,
    )
  }

  function toggleEditAnchor(link: NoteLink): void {
    if (state.editingKey === linkKey(link)) cancelEditAnchor()
    else beginEditAnchor(link)
  }

  function cancelEditAnchor(): void {
    state.editingKey = ''
    state.editError = ''
  }

  function setEditTelling(value: string): void {
    const parsed = parseTellingOption(value)
    state.editAnchor.tellingId = parsed.tellingId
    state.editAnchor.tellingRevision = parsed.tellingRevision
    state.editAnchor.sourceId = ''
    state.editError = ''
  }

  function setEditSource(value: string): void {
    state.editAnchor.sourceId = value
  }

  function tellingsForEdit(link: NoteLink): Telling[] {
    const list = state.storyRevisions[link.targetId] ?? state.storyTellings[link.targetId] ?? []
    if (link.tellingId && link.tellingRevision) {
      const cached = state.tellingCache[tellingKey(link.tellingId, link.tellingRevision)]
      if (cached) return mergeTellings(list, [cached])
    }
    return list
  }

  function editTellingValue(): string {
    return state.editAnchor.tellingId
      ? tellingKey(state.editAnchor.tellingId, state.editAnchor.tellingRevision)
      : ''
  }

  function editTellingOptions(link: NoteLink): Array<{ value: string; label: string }> {
    const options = [{ value: '', label: '不固定讲述（普通关联）' }]
    const tellings = tellingsForEdit(link)
    const selectedValue = state.editAnchor.tellingId
      ? tellingKey(state.editAnchor.tellingId, state.editAnchor.tellingRevision)
      : ''
    if (selectedValue && !tellings.some(telling => tellingKey(telling.tellingId, telling.revision) === selectedValue)) {
      options.push({
        value: selectedValue,
        label: `${link.tellingTitle || '讲述'} · 修订 ${state.editAnchor.tellingRevision || link.tellingRevision || '—'}`,
      })
    }
    for (const telling of tellings) {
      options.push({
        value: tellingKey(telling.tellingId, telling.revision),
        label: `${telling.title || '讲述'} · 修订 ${telling.revision}`,
      })
    }
    return options
  }

  function editSourceOptions(link: NoteLink): Array<{ value: string; label: string }> {
    const options = [{ value: '', label: '不固定出处' }]
    if (!state.editAnchor.tellingId) return options
    const telling = findTelling(tellingsForEdit(link), state.editAnchor.tellingId, state.editAnchor.tellingRevision)
    const sources = selectableSources(telling)
    if (!telling && state.editAnchor.sourceId && link.excerpt?.trim() && !sources.some(source => source.sourceId === state.editAnchor.sourceId)) {
      options.push({
        value: state.editAnchor.sourceId,
        label: link.sourceVersion || '已固定的出处',
      })
    }
    for (const source of sources) {
      options.push({
        value: source.sourceId,
        label: `${source.title}${source.version ? ` · ${source.version}` : ''}`,
      })
    }
    return options
  }

  function editSource(link: NoteLink): Source | undefined {
    if (!state.editAnchor.tellingId) return undefined
    const telling = findTelling(tellingsForEdit(link), state.editAnchor.tellingId, state.editAnchor.tellingRevision)
    return selectableSources(telling).find(source => source.sourceId === state.editAnchor.sourceId)
  }

  async function saveAnchor(link: NoteLink): Promise<void> {
    const noteId = getNoteId()
    if (!noteId || state.busyKey) return
    const telling = findTelling(tellingsForEdit(link), state.editAnchor.tellingId, state.editAnchor.tellingRevision)
    if (state.editAnchor.sourceId && !findSource(telling, state.editAnchor.sourceId)?.excerpt?.trim()) {
      state.editError = '所选出处没有可固定的摘录，请改选其他出处或设为不固定出处。'
      return
    }
    const key = linkKey(link)
    const clearing = !state.editAnchor.tellingId
    state.busyKey = `anchor:${key}`
    state.editError = ''
    state.actionError = ''
    state.notice = ''
    try {
      await researchWrite('research.note.link', {
        noteId,
        targetKind: 'story',
        targetId: link.targetId,
        action: 'set',
        ...anchorInput(state.editAnchor),
      })
      state.editingKey = ''
      state.viewingKey = ''
      await loadLinks()
      state.notice = clearing
        ? '已改为普通关联。'
        : '已更新讲述修订与出处。'
    } catch (error) {
      state.editError = writeErrorText(error)
    } finally {
      state.busyKey = ''
    }
  }

  function toggleSourceView(link: NoteLink): void {
    const key = linkKey(link)
    if (state.viewingKey === key) {
      state.viewingKey = ''
      return
    }
    state.viewingKey = key
    if (!link.tellingId) return
    const revision = link.tellingRevision ?? 0
    const cacheKey = tellingKey(link.tellingId, revision)
    if (!state.tellingCache[cacheKey] && !state.tellingLoading[cacheKey]) {
      void loadTellingRevision(link.tellingId, revision)
    }
  }

  function retrySourceView(link: NoteLink): void {
    if (!link.tellingId) return
    void loadTellingRevision(link.tellingId, link.tellingRevision ?? 0, true)
  }

  function cachedTelling(link: NoteLink): Telling | undefined {
    if (!link.tellingId) return undefined
    return state.tellingCache[tellingKey(link.tellingId, link.tellingRevision ?? 0)]
  }

  function cachedSource(link: NoteLink): Source | undefined {
    return findSource(cachedTelling(link), link.sourceId ?? '')
  }

  function isTellingLoading(link: NoteLink): boolean {
    if (!link.tellingId) return false
    return !!state.tellingLoading[tellingKey(link.tellingId, link.tellingRevision ?? 0)]
  }

  function tellingViewError(link: NoteLink): string {
    if (!link.tellingId) return ''
    return state.tellingError[tellingKey(link.tellingId, link.tellingRevision ?? 0)] ?? ''
  }

  return {
    state,
    questionLinks,
    storyLinks,
    totalCount,
    availableQuestions,
    availableStories,
    linkKey,
    storyHref,
    questionHref,
    go,
    openResearch,
    loadLinks,
    loadCatalog,
    toggleQuestionPicker,
    toggleStoryPicker,
    addLink,
    removeLink,
    toggleLookup,
    captureSelection,
    useSnippet,
    startLookup,
    toggleEditAnchor,
    cancelEditAnchor,
    setEditTelling,
    setEditSource,
    editTellingValue,
    editTellingOptions,
    editSourceOptions,
    editSource,
    saveAnchor,
    toggleSourceView,
    retrySourceView,
    cachedTelling,
    cachedSource,
    isTellingLoading,
    tellingViewError,
  }
}
