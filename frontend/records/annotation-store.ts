import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { annotationNumber, relocateAnchor, validRange, type TextRange } from '../../src/annotations/anchors'
import {
  ApiError, callOperation, describe, loggedPending, onceLoggedOperation, UncertainError,
  type OperationInput, type OperationOutput,
} from '../api/invoke'
import { registerLeaveGuard } from '../navigation/guards'
import { acceptRecordRefresh, advanceAnnotationRevision, hasUnsavedRecords, RECORDS, saveCurrentRecord } from './store'

export type Annotation = OperationOutput<'diary.annotations.read'>['items'][number]
type Content = Annotation['original']
export function annotationSource({ source, url }: Content) {
  if (source.trim() && !/^(?:n\/?a|untitled|null|undefined)$/i.test(source.trim())) return source
  if (!url) return ''
  try { return new URL(url).hostname.replace(/^www\./, '') || '查看出处' }
  catch { return '查看出处' }
}
type Job = OperationOutput<'diary.annotations.get'>
type Write = OperationInput<'diary.annotations.change'>
type Lookup = OperationInput<'diary.annotations.find'>
type Change = Write['change']
const countKey = 'sth.annotation-count'
const jobKey = (id: string) => 'sth.annotation-job:' + id
const chosenKey = (id: string) => 'sth.annotation-chosen:' + id
const queryLog = (id: string) => 'annotation-find:' + id
const changeLog = (id: string) => 'annotation-write:' + id

function lastCount() {
  try {
    const n = Number(localStorage.getItem(countKey))
    if (Number.isInteger(n) && n >= 1 && n <= 10) return n
  } catch { /* Private browsing can disallow storage. */ }
  return 2
}

function message(error: unknown) {
  if (error instanceof UncertainError) return '上次操作的结果尚未确认，请先核对。'
  if (error instanceof ApiError && /^(annotation_|model_)/.test(error.code)) return error.message
  return describe(error)
}

export function displayAnnotations(items: Annotation[], before: string, after: string) {
  return items.filter(item => !item.deleted).map(item => ({
    ...item, range: relocateAnchor(before, after, item.range),
  })).sort((a, b) => (a.range?.end ?? Infinity) - (b.range?.end ?? Infinity))
    .map((item, index) => ({ ...item, number: annotationNumber(index + 1) }))
}

export function useRecordAnnotations(target: () => string | undefined, created: (id: string) => void) {
  const root = ref<HTMLElement | null>(null)
  const s = reactive({
    items: [] as Annotation[], savedBody: '', loaded: false, readError: '', busy: false, revision: 0,
    activeId: '', draft: null as Content | null, draftConflict: false, error: '', trash: false,
    range: null as TextRange | null, selectionBody: '', searching: false, queryError: '', count: lastCount(),
    job: null as Job | null, chosen: [] as number[], needsModel: false, queryPending: false, writePending: false,
    openResults: false, retryPolling: false, activeJob: '', copied: false, copyFallback: '', conflict: false,
  })
  let disposed = false
  let readTicket = 0
  let queryTicket = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let scrollPosition: number | null = null
  let initialTarget = target()
  const declared = computed(() => displayAnnotations(s.items, s.savedBody, RECORDS.body))
  const active = computed(() => declared.value.find(item => item.annotationId === s.activeId))
  const deleted = computed(() => s.items.filter(item => item.deleted))
  const blocked = computed(() => s.busy || s.writePending || s.conflict || RECORDS.write.conflict || RECORDS.readonly)
  const dirty = computed(() => !!s.draft && (!active.value || changed(s.draft, active.value)))
  const release = registerLeaveGuard({
    id: 'record-annotation', isDirty: () => dirty.value || s.busy || s.writePending,
    discard: () => { s.draft = null },
  })

  function changed(a: Content, b: Content) {
    return a.title !== b.title || a.note !== b.note || (a.quote || null) !== (b.quote || null) || a.source !== b.source || a.url !== b.url
  }

  function select(range: TextRange | null) {
    s.range = range
    s.selectionBody = range ? RECORDS.body : ''
  }

  function setCount(value: string | number) {
    const n = Number(value)
    s.count = Number.isFinite(n) ? n : 0
    if (Number.isInteger(n) && n >= 1 && n <= 10) {
      try { localStorage.setItem(countKey, String(n)) } catch { /* Keep this session's preference. */ }
    }
  }

  function show(id: string, fromLink = false) {
    if (s.busy || dirty.value || s.writePending) return
    if (s.activeId === id && !fromLink) { close(); return }
    const scroller = root.value?.closest('main')
    if (scroller && !s.activeId) scrollPosition = scroller.scrollTop
    s.activeId = id
    s.draft = null
    s.error = ''
    s.copied = false
    s.copyFallback = ''
    s.trash = false
    void nextTick(() => {
      const heading = root.value?.querySelector<HTMLElement>('[data-annotation-heading]')
      heading?.focus({ preventScroll: true })
      const detail = heading?.closest('section')
      if (detail && getComputedStyle(detail).position === 'sticky' && scroller) {
        detail.scrollTop = 0
        const marker = Array.from(root.value?.querySelectorAll<HTMLElement>('[data-annotation-id]') ?? [])
          .find(button => button.dataset.annotationId === id)
        const rect = marker?.getBoundingClientRect()
        const top = scroller.querySelector('[data-record-header]')?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top
        const bottom = detail.getBoundingClientRect().top
        if (rect && (rect.top < top || rect.bottom > bottom)) {
          scroller.scrollTop += rect.top - top - Math.max(0, (bottom - top - rect.height) / 2)
        }
      } else {
        detail?.scrollIntoView({ block: 'nearest' })
      }
    })
  }

  function close() {
    if (s.busy || s.writePending || dirty.value) return
    const id = s.activeId
    s.activeId = ''
    s.draft = null
    s.error = ''
    s.conflict = false
    void nextTick(() => {
      const marker = Array.from(root.value?.querySelectorAll<HTMLElement>('[data-annotation-id]') ?? [])
        .find(button => button.dataset.annotationId === id)
      marker?.focus({ preventScroll: true })
      const scroller = root.value?.closest('main')
      if (scroller && scrollPosition !== null) scroller.scrollTop = scrollPosition
      if (marker && scroller) {
        const rect = marker.getBoundingClientRect()
        const bounds = scroller.getBoundingClientRect()
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) marker.scrollIntoView({ block: 'nearest' })
      }
      scrollPosition = null
    })
  }

  async function load() {
    const note = RECORDS.loaded
    if (!note) { s.loaded = true; return false }
    const { noteId, revision, body } = note
    const mine = ++readTicket
    s.readError = ''
    try {
      const items: Annotation[] = []
      let offset: number | undefined = 0
      do {
        const page: OperationOutput<'diary.annotations.read'> = await callOperation('diary.annotations.read', { noteId, revision, offset })
        if (disposed || mine !== readTicket || noteId !== RECORDS.loaded?.noteId || revision !== RECORDS.baselineRevision) return false
        items.push(...page.items)
        offset = page.nextOffset
      } while (offset !== undefined)
      const prior = active.value
      s.items = items
      s.revision = revision
      s.savedBody = body
      s.loaded = true
      if (s.draft && (!active.value || !prior || changed(active.value, prior))) s.draftConflict = true
      if (s.activeId && !active.value && !s.draft) s.activeId = ''
      if (initialTarget) {
        if (items.some(item => item.annotationId === initialTarget && !item.deleted)) show(initialTarget, true)
        else s.error = '这条注释已移除或不在当前修订中。'
        initialTarget = undefined
      }
      return true
    } catch (error) {
      if (!disposed && mine === readTicket) s.readError = '注释暂时无法读取。' + message(error)
      return false
    }
  }

  function dismiss() {
    clearTimeout(timer)
    queryTicket++
    s.openResults = false
    s.job = null
    s.chosen = []
    s.searching = false
    s.queryError = ''
    s.retryPolling = false
    s.needsModel = false
    s.activeJob = ''
    if (RECORDS.loaded) {
      try {
        sessionStorage.removeItem(jobKey(RECORDS.loaded.noteId))
        sessionStorage.removeItem(chosenKey(RECORDS.loaded.noteId))
      } catch { /* no storage */ }
    }
  }

  async function poll(jobId: string, mine: number) {
    const noteId = RECORDS.loaded?.noteId
    if (!noteId || disposed || mine !== queryTicket) return
    s.searching = true
    s.activeJob = jobId
    s.retryPolling = false
    s.queryError = ''
    try {
      const job = await callOperation('diary.annotations.get', { jobId })
      if (disposed || mine !== queryTicket || noteId !== RECORDS.loaded?.noteId || noteId !== job.noteId) return
      s.job = job
      if (job.status === 'running' || job.status === 'queued') {
        timer = setTimeout(() => { void poll(jobId, mine) }, 900)
        return
      }
      s.searching = false
      if (job.items.length) {
        try {
          const selection = JSON.parse(sessionStorage.getItem(chosenKey(noteId)) || 'null')
          if (selection?.jobId === jobId && Array.isArray(selection.indexes)) {
            s.chosen = job.items.flatMap((_, i) => selection.indexes.includes(i) ? [i] : [])
          }
        } catch { /* Invalid or unavailable session state cannot affect the query. */ }
      }
      if (job.status === 'failed') s.queryError = job.message || '没能完成查询。'
    } catch (error) {
      if (disposed || mine !== queryTicket) return
      s.queryError = message(error)
      s.searching = false
      s.retryPolling = !(error instanceof ApiError && error.kind === 'missing')
    }
  }

  async function find() {
    if (s.searching || blocked.value || dirty.value || !RECORDS.body.trim()) return
    const body = RECORDS.body
    const selection = s.range && { ...s.range }
    const count = s.count
    const pending = RECORDS.loaded ? loggedPending(queryLog(RECORDS.loaded.noteId)) : undefined
    dismiss()
    s.openResults = true
    s.error = ''
    if (!pending && selection && (s.selectionBody !== body || !validRange(body, selection))) {
      s.queryError = '请重新选择一段有效文字。'
      return
    }
    if (!pending && (!Number.isInteger(count) || count < 1 || count > 10)) {
      s.queryError = '返回条数请填 1 到 10 之间的整数。'
      return
    }
    const mine = ++queryTicket
    s.searching = true
    try {
      const ready = await saveCurrentRecord(created)
      if (disposed || mine !== queryTicket) return
      if (!ready || !RECORDS.loaded || body !== RECORDS.baselineBody) {
        s.queryError = '正文有变动，请保存后重新查询。'
        s.searching = false
        return
      }
      const { noteId, revision } = RECORDS.loaded
      if (!pending && !(await callOperation('generation.models.read', {})).defaultId) {
        if (disposed || mine !== queryTicket) return
        s.needsModel = true
        s.queryError = '添加一个免费文字模型，就能查找注释。'
        s.searching = false
        return
      }
      if (disposed || mine !== queryTicket) return
      const input: Lookup = pending ? pending.input as Lookup : { noteId, expectedRevision: revision, count, ...(selection ? { selection } : {}) }
      const { result } = await onceLoggedOperation(queryLog(noteId), pending, 'diary.annotations.find', input)
      if (disposed || mine !== queryTicket) return
      s.queryPending = false
      try { sessionStorage.setItem(jobKey(noteId), result.jobId) } catch { /* no storage */ }
      s.job = result
      await poll(result.jobId, mine)
    } catch (error) {
      if (disposed || mine !== queryTicket) return
      s.queryPending = error instanceof UncertainError
      s.queryError = message(error)
      s.needsModel = error instanceof ApiError && error.code === 'model_not_configured'
      s.searching = false
    }
  }

  function edit() {
    if (!active.value || blocked.value) return
    const { title, quote, note, source, url } = active.value
    s.draft = { title, quote: quote ?? '', note, source, url }
    s.error = ''
    s.draftConflict = false
  }

  function cancelEdit() {
    s.draft = null
    s.draftConflict = false
    s.conflict = false
    s.error = ''
  }

  async function refresh() {
    if (!RECORDS.loaded || s.busy || hasUnsavedRecords()) return
    s.busy = true
    try {
      const latest = await callOperation('diary.read', { noteId: RECORDS.loaded.noteId })
      if (disposed || !acceptRecordRefresh(latest)) return
      if (!await load()) return
      s.conflict = false
      s.error = ''
      if (s.draft) s.draftConflict = true
    } catch (error) { s.error = message(error) }
    finally { s.busy = false }
  }

  async function commit(change?: Change) {
    if (s.busy || s.conflict || RECORDS.readonly || !RECORDS.loaded || RECORDS.write.conflict) return
    const noteId = RECORDS.loaded.noteId
    const log = changeLog(noteId)
    const pending = loggedPending(log)
    if (!pending && !change) return
    s.busy = true
    s.error = ''
    try {
      if (!(await saveCurrentRecord()) || disposed || RECORDS.loaded?.noteId !== noteId) return
      if (!pending && change && change.action !== 'add' && s.revision !== RECORDS.baselineRevision) {
        const previous = s.items.find(item => item.annotationId === change.annotationId)
        if (!await load()) return
        const current = s.items.find(item => item.annotationId === change.annotationId)
        if (!previous || !current || current.deleted !== previous.deleted || changed(current, previous)) {
          s.error = '注释已更新，请核对最新内容后再操作。'
          return
        }
      }
      // The body save may have advanced the revision. Live refresh is suspended while editing.
      const snapshot: Write = pending ? pending.input as Write : {
        noteId, expectedRevision: RECORDS.baselineRevision, change: change!,
      }
      const { result } = await onceLoggedOperation(log, pending, 'diary.annotations.change', snapshot)
      if (disposed || RECORDS.loaded?.noteId !== noteId) return
      s.writePending = false
      s.draft = null
      s.draftConflict = false
      s.conflict = false
      const action = snapshot.change.action
      const added = action === 'add'
      if (added) {
        dismiss()
        select(null)
      }
      if (action === 'delete') s.activeId = ''
      advanceAnnotationRevision(noteId, snapshot.expectedRevision, result.revision)
      await load()
      if (disposed) return
      s.busy = false
      if ((added || action === 'restore') && result.annotationIds[0]) show(result.annotationIds[0], true)
      if (action === 'delete') root.value?.querySelector<HTMLElement>('[data-deleted-notes]')?.focus()
    } catch (error) {
      if (disposed) return
      s.conflict = error instanceof ApiError && error.kind === 'conflict'
      s.writePending = error instanceof UncertainError
      s.error = s.conflict ? '记录已在别处更新，你的修改已保留。请读取最新版本后再操作。' : message(error)
    } finally { s.busy = false }
  }

  function add(indexes: number[]) {
    if (s.job && indexes.length) void commit({ action: 'add', jobId: s.job.jobId, indexes: [...indexes].sort((a, b) => a - b) })
  }

  function move() {
    if (!s.range || s.selectionBody !== RECORDS.body || !validRange(RECORDS.body, s.range)) {
      s.error = '先在正文里选中一段文字，再点「标到选段」。'
      return
    }
    void commit({ action: 'move', annotationId: s.activeId, range: { ...s.range } })
  }

  function saveEdited() {
    if (!s.draft) return
    const content = { ...s.draft, quote: s.draft.quote?.trim() ? s.draft.quote : null }
    void commit({ action: 'edit', annotationId: s.activeId, content })
  }

  async function copyReference() {
    if (!active.value) return
    const { title, quote, note, url } = active.value
    const text = [title, quote, note, annotationSource(active.value), url].filter(Boolean).join('\n')
    s.copied = false
    s.copyFallback = ''
    try { await navigator.clipboard.writeText(text); s.copied = true }
    catch { s.copyFallback = text }
  }

  watch(() => s.chosen, indexes => {
    if (!s.job || !RECORDS.loaded) return
    try {
      sessionStorage.setItem(chosenKey(RECORDS.loaded.noteId), JSON.stringify({ jobId: s.job.jobId, indexes }))
    } catch { /* No persistent selection in restricted browsers. */ }
  }, { flush: 'sync' })
  watch(() => RECORDS.loaded?.revision, () => {
    if (!s.busy) void load()
  }, { immediate: true })
  watch(target, id => {
    if (!id || id === s.activeId) return
    if (s.loaded && s.items.some(item => !item.deleted && item.annotationId === id)) show(id, true)
    else if (s.loaded) s.error = '这条注释已移除或不在当前修订中。'
    else initialTarget = id
  })
  const id = RECORDS.loaded?.noteId
  if (id && !RECORDS.readonly) {
    s.writePending = !!loggedPending(changeLog(id))
    s.queryPending = !!loggedPending(queryLog(id))
    try {
      const existing = sessionStorage.getItem(jobKey(id))
      if (existing && !s.queryPending && !target()) {
        s.openResults = true
        void poll(existing, ++queryTicket)
      }
    } catch { /* no storage */ }
  }
  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
    release()
  })

  return {
    s, root, declared, active, deleted, blocked, dirty, changed, load, refresh, find, dismiss, select,
    show, close, setCount, edit, cancelEdit, commit, add, move, saveEdited, copyReference,
    retryPolling: () => poll(s.activeJob, ++queryTicket),
  }
}
