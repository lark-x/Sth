import { computed, onScopeDispose, ref, watch } from 'vue'
import { ApiError, callOperation, describe, type OperationOutput } from '@/api/invoke'
import { all } from '@/api/paginate'
import { researchWrite } from './write'

type Job = OperationOutput<'external.get'>
type Result = NonNullable<Job['result']>
type Hit = Extract<Result, { items: unknown }>['items'][number]
type DocumentPage = Extract<Result, { documents: unknown }>['documents'][number]
type Story = OperationOutput<'research.story.list'>['items'][number]
export type Lookup = { query: string; mode: 'recall' | 'discover'; questionId?: string; noteId?: string }

export function useExternalSearch(props: Lookup, saved: (id: string) => void) {
  const panel = ref<'confirm' | 'preview' | null>(null)
  const providers = ref<{ label: string; value: string }[]>([])
  const provider = ref('')
  const query = ref('')
  const busy = ref(false)
  const error = ref('')
  const search = ref<{ query: string; provider: string; label: string; items: Hit[]; cursor?: string }>()
  const preview = ref<{ jobId: string; date: string; pages: DocumentPage[] }>()
  const pageIndex = ref(0)
  const page = computed(() => preview.value?.pages[pageIndex.value])
  const stories = ref<Story[]>([])
  const reuse = ref('')
  const title = ref('')
  const body = ref('')
  const selection = ref({ start: 0, end: 0 })
  const drafts = new Map<number, { title: string; body: string; reuse: string; selection: { start: number; end: number } }>()
  const excerpt = computed(() => page.value?.body.slice(selection.value.start, selection.value.end) ?? '')
  const options = computed(() => [{ value: '', label: '另建故事' }, ...stories.value.map(story => ({
    value: story.storyId, label: `${story.title} · ${story.tellingCount} 种讲述${story.summary ? ` · ${story.summary.slice(0, 35)}` : ''}`,
  }))])
  let sequence = 0

  function reset() {
    sequence++
    busy.value = false
    panel.value = null
    preview.value = undefined
    drafts.clear()
    error.value = ''
  }
  onScopeDispose(reset)
  watch(() => [props.questionId, props.noteId, props.mode], () => { reset(); search.value = undefined })

  async function run(action: (active: () => boolean) => Promise<void>) {
    if (busy.value) return
    const ticket = ++sequence
    const active = () => ticket === sequence
    busy.value = true
    error.value = ''
    try { await action(active) }
    catch (cause) {
      if (active()) error.value = cause instanceof ApiError ? describe(cause) : (cause as Error).message
    } finally { if (active()) busy.value = false }
  }

  async function poll(jobId: string, active: () => boolean) {
    const deadline = Date.now() + 30_000
    while (active()) {
      const job = await callOperation('external.get', { jobId })
      if (job.status === 'succeeded' && job.result) return job
      if (job.status === 'failed') throw new Error('外部资料源暂时不可用。请稍后重试，已有结果仍可查看。')
      if (Date.now() > deadline) throw new Error('查询仍在进行，请到「任务」查看进度。')
      await new Promise(resolve => setTimeout(resolve, 500))
    }
  }

  function confirm() {
    query.value = props.query
    panel.value = 'confirm'
    providers.value = []
    provider.value = ''
    return run(async active => {
      const data = await callOperation('external.providers', {})
      if (!active()) return
      providers.value = data.items.map(item => ({ value: item.provider, label: item.label }))
      provider.value = data.defaultProvider ?? data.items[0]?.provider ?? ''
      if (!provider.value) error.value = '还没有可用的外部资料源。可以先查收藏或手动收录。'
    })
  }

  function lookup(more = false) {
    const previous = more ? search.value : undefined
    const text = previous?.query ?? query.value
    const recipient = previous?.provider ?? provider.value
    if (!text.trim() || !recipient || (more && !previous?.cursor)) return
    const label = previous?.label ?? providers.value.find(option => option.value === recipient)?.label ?? recipient
    return run(async active => {
      const queued = await researchWrite('external.search', { provider: recipient, query: text, cursor: previous?.cursor })
      const job = await poll(queued.jobId, active)
      if (!active() || !job?.result || !('items' in job.result)) return
      const items = new Map(previous?.items.map(item => [item.docId, item]))
      for (const item of job.result.items) items.set(item.docId, item)
      search.value = { query: text, provider: recipient, label, items: [...items.values()], cursor: job.result.nextCursor }
      panel.value = null
    })
  }

  function setPage(index: number, initial = false) {
    if (!initial) drafts.set(pageIndex.value, {
      title: title.value, body: body.value, reuse: reuse.value, selection: selection.value,
    })
    pageIndex.value = index
    const document = page.value
    if (!document) return
    const draft = drafts.get(index)
    title.value = draft?.title ?? document.title
    reuse.value = draft?.reuse ?? ''
    selection.value = draft?.selection ?? { start: 0, end: document.body.length }
    body.value = draft?.body ?? document.body
  }

  function select(event: Event) {
    const field = event.target as HTMLTextAreaElement
    const original = page.value?.body
    if (!original || field.selectionStart === field.selectionEnd) return
    const position = (offset: number) => {
      let result = offset
      for (const match of original.matchAll(/\r\n/g)) {
        if (match.index >= result) break
        result++
      }
      return result
    }
    const copy = body.value === excerpt.value
    selection.value = { start: position(field.selectionStart), end: position(field.selectionEnd) }
    if (copy) body.value = excerpt.value
  }

  function read(item: Hit) {
    return run(async active => {
      const queued = await researchWrite('external.read', { provider: item.provider, docId: item.docId })
      const job = await poll(queued.jobId, active)
      if (!active() || !job?.result || !('documents' in job.result)) return
      const choices = await all<Story>('research.story.list', {}, active)
      if (!active()) return
      stories.value = choices
      drafts.clear()
      preview.value = { jobId: job.jobId, date: job.updatedAt, pages: job.result.documents }
      setPage(Math.max(0, job.result.documents.findIndex(document => document.docId === item.docId)), true)
      panel.value = 'preview'
    })
  }

  function moreText() {
    const doc = page.value
    const reading = preview.value
    if (!reading || !doc || doc.nextOffset === undefined) return
    const existing = reading.pages.findIndex(part => part.docId === doc.docId && part.offset === doc.nextOffset)
    if (existing >= 0) return setPage(existing)
    return run(async active => {
      const job = await callOperation('external.get', { jobId: reading.jobId, docId: doc.docId, offset: doc.nextOffset })
      if (!active() || !job.result || !('documents' in job.result)) return
      const next = job.result.documents[0]
      reading.pages.push(next)
      setPage(reading.pages.length - 1)
    })
  }

  function save() {
    const doc = page.value
    if (!doc || !preview.value || !body.value.trim() || !excerpt.value.trim() || !title.value.trim()) return
    const input = {
      body: body.value.trim(), questionId: props.questionId, noteId: props.noteId,
      external: { jobId: preview.value.jobId, docId: doc.docId,
        start: doc.offset + selection.value.start, end: doc.offset + selection.value.end },
    }
    return run(async active => {
      const story = reuse.value
        ? await researchWrite('research.telling.create', { ...input, storyId: reuse.value, title: title.value.trim() })
        : await researchWrite('research.story.create', { ...input, title: title.value.trim(), tellingTitle: doc.title })
      if (!active()) return
      panel.value = null
      saved(story.storyId)
    })
  }

  return { panel, busy, error, providers, provider, query, search, preview, pageIndex, page, reuse, options,
    title, body, selection, excerpt, reset, confirm, lookup, select, read, setPage, moreText, save }
}
