import { computed, getCurrentScope, onScopeDispose, reactive, watch } from 'vue'
import { callOperation, describe } from '@/api/invoke'
import { all } from '@/api/paginate'
import type { Diary } from '@/api/types'
import { useRouter } from '@/navigation/context'
import { researchWrite } from '../write'
import {
  anchorInput,
  emptyAnchor,
  findTelling,
  loadAllTellingRevisions,
  mergeTellings,
  parseTellingOption,
  selectableSources,
  tellingKey,
  type AnchorDraft,
} from './anchor'
import { writeErrorText } from './feedback'
import type { NoteLink, ReflectionTargetKind, Source, Telling } from '../pages/types'

interface ReflectionsProps {
  targetKind: ReflectionTargetKind
  targetId: string
  notes: NoteLink[]
  tellings?: Telling[]
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

export function useReflections(props: ReflectionsProps, onChanged: () => void) {
  const { navigate } = useRouter()
  const state = reactive({
    dialog: null as 'write' | 'link' | null,
    busy: false,
    error: '',
    notice: '',
    lastCreatedHref: '',

    writeTitle: '',
    writeBody: '',

    anchor: emptyAnchor() as AnchorDraft,
    extraTellings: [] as Telling[],
    anchorLoading: false,
    anchorError: '',
    historyLoading: false,
    historyError: '',
    historySignature: '',

    linkQuery: '',
    linkNotes: [] as Diary[],
    linkNotesState: 'idle' as LoadState,
    linkNotesError: '',
    linkSelected: [] as string[],

    expandedNoteId: '',
  })

  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })

  const allTellings = computed(() => mergeTellings(props.tellings ?? [], state.extraTellings))

  const tellingOptions = computed(() => [
    { value: '', label: '不固定讲述（普通关联）' },
    ...allTellings.value.map(telling => ({
      value: tellingKey(telling.tellingId, telling.revision),
      label: `${telling.title || '讲述'} · 修订 ${telling.revision}`,
    })),
  ])

  const anchorValue = computed(() =>
    state.anchor.tellingId ? tellingKey(state.anchor.tellingId, state.anchor.tellingRevision) : '',
  )

  const selectedTelling = computed(() => {
    if (!state.anchor.tellingId) return undefined
    return findTelling(allTellings.value, state.anchor.tellingId, state.anchor.tellingRevision)
      ?? (state.anchor.tellingRevision === 0
        ? allTellings.value.find(telling => telling.tellingId === state.anchor.tellingId)
        : undefined)
  })

  const sourceOptions = computed(() => [
    { value: '', label: '不固定出处' },
    ...selectableSources(selectedTelling.value).map(source => ({
      value: source.sourceId,
      label: `${source.title}${source.version ? ` · ${source.version}` : ''}`,
    })),
  ])

  const selectedSource = computed<Source | undefined>(() =>
    selectableSources(selectedTelling.value).find(source => source.sourceId === state.anchor.sourceId),
  )

  const availableLinkNotes = computed(() => {
    const linked = new Set(props.notes.map(note => note.noteId))
    const query = state.linkQuery.trim().toLocaleLowerCase()
    return state.linkNotes
      .filter(note => !linked.has(note.noteId))
      .filter(note => !query || [note.title, note.body, note.diaryDate ?? ''].some(text => text.toLocaleLowerCase().includes(query)))
  })

  function resetDialogState(): void {
    state.error = ''
    state.notice = ''
    state.lastCreatedHref = ''
    state.anchorError = ''
    state.historyError = ''
  }

  async function loadStoryHistory(): Promise<void> {
    if (props.targetKind !== 'story') return
    const tellings = props.tellings ?? []
    const signature = tellings.map(telling => `${telling.tellingId}:${telling.revision}`).join('|')
    if (!tellings.length || state.historySignature === signature) return
    state.historyLoading = true
    try {
      const revisions = await loadAllTellingRevisions(tellings, (tellingId, revision) =>
        callOperation('research.telling.read', { tellingId, revision }))
      if (disposed) return
      for (const item of revisions) {
        if (!allTellings.value.some(telling => telling.tellingId === item.tellingId && telling.revision === item.revision)) {
          state.extraTellings.push(item)
        }
      }
      state.historySignature = signature
    } catch (error) {
      if (disposed) return
      state.historyError = `部分历史修订未能读取：${describe(error)}`
    } finally {
      if (!disposed) state.historyLoading = false
    }
  }

  async function ensureTellingRevision(tellingId: string, revision: number): Promise<void> {
    if (!tellingId) return
    const exists = allTellings.value.some(telling =>
      telling.tellingId === tellingId && (revision === 0 || telling.revision === revision),
    )
    if (exists) return
    state.anchorLoading = true
    state.anchorError = ''
    try {
      const telling = await callOperation('research.telling.read', {
        tellingId,
        ...(revision > 0 ? { revision } : {}),
      })
      if (disposed) return
      if (!allTellings.value.some(item => item.tellingId === telling.tellingId && item.revision === telling.revision)) {
        state.extraTellings.push(telling)
      }
      if (state.anchor.tellingId === tellingId && state.anchor.tellingRevision === 0) {
        state.anchor.tellingRevision = telling.revision
      }
    } catch (error) {
      if (disposed) return
      state.anchorError = `无法读取所选讲述的出处信息：${describe(error)}`
    } finally {
      if (!disposed) state.anchorLoading = false
    }
  }

  function resolveInitialAnchor(tellingId?: string, tellingRevision?: number, sourceId?: string): void {
    state.anchor = {
      tellingId: tellingId ?? '',
      tellingRevision: tellingRevision ?? 0,
      sourceId: sourceId ?? '',
    }
    if (!tellingId) return
    const match = allTellings.value.find(telling =>
      telling.tellingId === tellingId && (tellingRevision === undefined || telling.revision === tellingRevision),
    ) ?? allTellings.value.find(telling => telling.tellingId === tellingId)
    if (match && (tellingRevision === undefined || match.revision === tellingRevision)) {
      state.anchor.tellingRevision = match.revision
      return
    }
    void ensureTellingRevision(tellingId, tellingRevision ?? 0)
  }

  function openWrite(tellingId?: string, tellingRevision?: number, sourceId?: string): void {
    resetDialogState()
    state.dialog = 'write'
    state.writeTitle = ''
    state.writeBody = ''
    if (props.targetKind === 'story') {
      void loadStoryHistory()
      resolveInitialAnchor(tellingId, tellingRevision, sourceId)
    } else state.anchor = emptyAnchor()
  }

  function openLink(tellingId?: string, tellingRevision?: number, sourceId?: string): void {
    resetDialogState()
    state.dialog = 'link'
    state.linkQuery = ''
    state.linkSelected = []
    if (props.targetKind === 'story') {
      void loadStoryHistory()
      resolveInitialAnchor(tellingId, tellingRevision, sourceId)
    } else state.anchor = emptyAnchor()
    void loadLinkNotes()
  }

  function closeDialog(): void {
    if (state.busy) return
    state.dialog = null
    state.error = ''
    state.anchorError = ''
  }

  function handleDialogOpen(open: boolean): void {
    if (!open) closeDialog()
  }

  async function loadLinkNotes(force = false): Promise<void> {
    if (!force && (state.linkNotesState === 'loading' || state.linkNotesState === 'ready')) return
    state.linkNotesState = 'loading'
    state.linkNotesError = ''
    try {
      const notes = await all<Diary>('diary.list', {}, () => !disposed)
      if (disposed) return
      state.linkNotes = notes
      state.linkNotesState = 'ready'
    } catch (error) {
      if (disposed) return
      state.linkNotesError = describe(error)
      state.linkNotesState = 'error'
    }
  }

  function toggleLinkNote(noteId: string): void {
    if (state.busy) return
    state.linkSelected = state.linkSelected.includes(noteId)
      ? state.linkSelected.filter(id => id !== noteId)
      : [...state.linkSelected, noteId]
    state.error = ''
  }

  function setAnchorTelling(value: string): void {
    const parsed = parseTellingOption(value)
    state.anchor.tellingId = parsed.tellingId
    state.anchor.tellingRevision = parsed.tellingRevision
    state.anchor.sourceId = ''
    state.anchorError = ''
  }

  function setAnchorSource(value: string): void {
    state.anchor.sourceId = value
  }

  function anchorPayload(): ReturnType<typeof anchorInput> | null {
    if (props.targetKind !== 'story' || !state.anchor.tellingId) return {}
    if (state.anchor.sourceId && !selectedSource.value) return null
    return anchorInput(state.anchor)
  }

  async function submitWrite(): Promise<void> {
    if (state.busy) return
    const body = state.writeBody.trim()
    if (!body) {
      state.error = '感想内容不能为空。'
      return
    }
    const anchor = anchorPayload()
    if (!anchor) {
      state.error = '所选出处没有可固定的摘录，请改选其他出处或设为不固定出处。'
      return
    }
    state.busy = true
    state.error = ''
    state.notice = ''
    state.lastCreatedHref = ''
    try {
      const created = await researchWrite('research.reflection.create', {
        ...(state.writeTitle.trim() ? { title: state.writeTitle.trim() } : {}),
        body,
        targetKind: props.targetKind,
        targetId: props.targetId,
        ...anchor,
      })
      if (disposed) return
      state.dialog = null
      state.writeTitle = ''
      state.writeBody = ''
      state.lastCreatedHref = created.href || `/diaries/${encodeURIComponent(created.noteId)}`
      state.notice = '已保存，并关联到这里。'
      onChanged()
    } catch (error) {
      if (disposed) return
      state.error = writeErrorText(error)
    } finally {
      if (!disposed) state.busy = false
    }
  }

  async function submitLink(): Promise<void> {
    if (state.busy) return
    const selected = [...state.linkSelected]
    if (!selected.length) {
      state.error = '请至少选择一条记录。'
      return
    }
    const anchor = anchorPayload()
    if (!anchor) {
      state.error = '所选出处没有可固定的摘录，请改选其他出处或设为不固定出处。'
      return
    }
    state.busy = true
    state.error = ''
    state.notice = ''
    state.lastCreatedHref = ''
    const succeeded: string[] = []
    let failure = ''
    try {
      for (const noteId of selected) {
        try {
          await researchWrite('research.note.link', {
            noteId,
            targetKind: props.targetKind,
            targetId: props.targetId,
            action: 'add',
            ...anchor,
          })
          succeeded.push(noteId)
        } catch (error) {
          failure = writeErrorText(error)
          break
        }
      }
      if (disposed) return
      if (succeeded.length) {
        state.linkSelected = state.linkSelected.filter(id => !succeeded.includes(id))
        onChanged()
      }
      if (failure) {
        state.error = succeeded.length
          ? `已关联 ${succeeded.length} 条记录；其余未完成：${failure}。未成功的记录仍保留在勾选中。`
          : failure
        return
      }
      state.dialog = null
      state.notice = `已关联 ${succeeded.length} 条记录。`
    } finally {
      if (!disposed) state.busy = false
    }
  }

  function toggleNoteStories(noteId: string): void {
    state.expandedNoteId = state.expandedNoteId === noteId ? '' : noteId
  }

  function go(path: string): void {
    navigate(path)
  }

  function recordHref(note: Pick<NoteLink, 'noteId' | 'href'>): string {
    return note.href || `/diaries/${encodeURIComponent(note.noteId)}`
  }

  watch(() => [props.targetKind, props.targetId] as const, () => {
    state.dialog = null
    state.error = ''
    state.notice = ''
    state.lastCreatedHref = ''
    state.anchor = emptyAnchor()
    state.extraTellings = []
    state.anchorError = ''
    state.historyLoading = false
    state.historyError = ''
    state.historySignature = ''
    state.expandedNoteId = ''
    state.linkNotes = []
    state.linkNotesState = 'idle'
    state.linkSelected = []
  }, { immediate: true })

  return {
    state,
    tellingOptions,
    anchorValue,
    sourceOptions,
    selectedSource,
    availableLinkNotes,
    openWrite,
    openLink,
    closeDialog,
    handleDialogOpen,
    loadLinkNotes,
    toggleLinkNote,
    setAnchorTelling,
    setAnchorSource,
    submitWrite,
    submitLink,
    toggleNoteStories,
    go,
    recordHref,
  }
}
