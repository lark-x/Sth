<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AdjustmentsHorizontalIcon,
  ArrowLeftIcon as ArrowLeft,
  ArrowUturnLeftIcon,
  ChevronLeftIcon as ChevronLeft,
  ArrowPathIcon as RefreshCw,
  SparklesIcon,
  XMarkIcon,
} from '@heroicons/vue/24/outline'
import PromptShelf from './PromptShelf.vue'
import SaveInspiration from './SaveInspiration.vue'
import { useRouter } from '../navigation/context'
import { useVisit } from '../layouts/visits'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { useSheetDrag } from '../lib/sheet-drag'
import type { ArtSource } from '../navigation/art-source'
import { AtelierSegmented } from '../components/atelier'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Textarea } from '../components/ui/textarea'
import {
  friendlyError, generateArt, groupStatusText, imageHrefFor, itemStatusText,
  openArtBranch, readArtBranch, readArtSettings, retryArtGroup, saveArtDraft, sendArtChat,
  type ArtBranchState, type ArtCandidateCount, type ArtGroup,
  type ArtMethod, type ArtServiceId, type ArtSettings,
} from './api'
import {
  readLocalDraft, readLocalPreview, removeLocalDraftIfMatch,
  writeLocalDraft, writeLocalPreview,
} from './draft'

const { navigate } = useRouter()
const props = defineProps<{ imageKey?: string; initialText?: string; branchId?: string; origin?: ArtSource }>()
const emit = defineEmits<{ back: []; branch: [id: string]; openImage: [key: string] }>()

const state = ref<ArtBranchState | null>(null)
useVisit(() => {
  const current = state.value
  if (!current) return
  const first = current.messages.find(message => message.role === 'user')
  return {
    kind: 'art',
    id: current.concept.conceptId,
    branchId: current.branch.branchId,
    title: first?.content.slice(0, 42) || current.concept.title,
  }
})
const settings = ref<ArtSettings | null>(null)
const loading = ref(true)
const busy = ref(false)
const polling = ref(false)
const error = ref('')
const notice = ref('')
const composer = ref(props.initialText ?? '')
const previewPrompt = ref('')
const previewOpen = ref(false)
const previewTouched = ref(false)
const referenceKey = ref<string | undefined>(props.imageKey)
const imageMode = ref<'edit' | 'redraw'>(props.imageKey ? 'edit' : 'redraw')
const selectedService = ref<'auto' | ArtServiceId>('auto')
const candidateCount = ref<ArtCandidateCount>(1)
const messagesEl = ref<HTMLElement | null>(null)
let restoredMessageScroll = false
const refiningMessageId = ref('')
const promptJob = ref<string>()
const activeGeneration = ref<{ groupId: string; branchId: string; token: number } | null>(null)

let pollTimer: ReturnType<typeof setTimeout> | undefined
let draftTimer: ReturnType<typeof setTimeout> | undefined
const draftConflict = ref(false)
const draftResolving = ref(false)
const optionsOpen = ref(false)
const optionsSheetDrag = useSheetDrag({ onClose: () => { optionsOpen.value = false } })
const refine = ref(false)
let disposed = false
let draftSuppressed = false
let interactionToken = 0

const imageModeOptions = [
  { value: 'edit', label: '原图修改' },
  { value: 'redraw', label: '按词重画' },
] as const
const refineOptions = [
  { value: 'refine', label: 'AI 整理' },
  { value: 'raw', label: '原文出图' },
] as const
const candidateSegOptions = [
  { value: '1', label: '1 张' },
  { value: '2', label: '2 张' },
  { value: '4', label: '4 张' },
] as const
const comfyAvailable = computed(() =>
  Boolean(settings.value?.services.find(item => item.id === 'comfyui')?.available),
)
const serviceSegOptions = computed(() => [
  { value: 'auto', label: '自动' },
  ...(settings.value?.services.filter(item => item.available).map(item => ({ value: item.id, label: item.label })) ?? []),
])
const groupById = computed(() => new Map((state.value?.groups ?? []).map(group => [group.groupId, group])))
const timeline = computed(() => (state.value?.messages ?? []).map(message => ({
  message,
  group: message.jobId ? groupById.value.get(message.jobId) : undefined,
})))
const currentMethod = computed<ArtMethod>(() => {
  if (!referenceKey.value) return 'generate'
  return imageMode.value
})
const referenceHref = computed(() => {
  if (!referenceKey.value) return ''
  const branch = state.value?.branch
  if (branch?.imageKey === referenceKey.value && branch.href) return branch.href
  return imageHrefFor(referenceKey.value)
})
const selectedServiceInfo = computed(() =>
  selectedService.value === 'auto' ? null : settings.value?.services.find(item => item.id === selectedService.value) ?? null)
const compactOptionsLabel = computed(() => {
  const parts = [refine.value && !previewOpen.value ? 'AI 整理' : '原文']
  if (comfyAvailable.value && selectedService.value !== 'auto' && selectedServiceInfo.value) {
    parts.push(selectedServiceInfo.value.label)
  }
  parts.push(`${candidateCount.value} 张`)
  return parts.join(' · ')
})
const serviceSupported = computed(() => {
  const method = currentMethod.value
  const services = settings.value?.services ?? []
  const candidates = selectedService.value === 'auto'
    ? services : services.filter(item => item.id === selectedService.value)
  return candidates.some(item => item.available && item.capabilities[method])
})
const serviceWarning = computed(() => {
  if (!settings.value) return '正在读取生图配置…'
  if (serviceSupported.value) return ''
  if (selectedServiceInfo.value) {
    if (!selectedServiceInfo.value.available) return selectedServiceInfo.value.message
    return `${selectedServiceInfo.value.label} 不支持当前方式，请切换通道或改用按词重画。`
  }
  return '当前没有可用生图模型，请先前往「AI 模型」配置。'
})
function goToSettings() {
  navigate('/settings/models', { transition: 'push' })
}
function dismissMobileKeyboard(event: Event) {
  if (STUDIO_SHELL.desktop || !STUDIO_SHELL.mobileKeyboard) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, textarea, [role="button"], [contenteditable]')) return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.matches('input, textarea, [contenteditable]')) {
    active.blur()
  }
}

const canGenerate = computed(() => {
  if (!state.value || !settings.value || busy.value || draftConflict.value || hasPending.value || !serviceSupported.value) return false
  return Boolean((previewOpen.value ? previewPrompt.value : composer.value).trim())
})
const hasPending = computed(() => {
  if (!state.value) return false
  return state.value.messages.some(message => message.status === 'pending')
    || state.value.groups.some(group => group.status === 'queued' || group.status === 'running')
})
function serviceLabel(id: ArtServiceId): string {
  return settings.value?.services.find(item => item.id === id)?.label ?? (id === 'comfyui' ? 'ComfyUI' : 'GPT Image')
}

function methodLabel(method: ArtMethod): string {
  if (method === 'edit') return '原图修改'
  if (method === 'redraw') return '按词重画'
  return '直接生成'
}

function scheduleDraftSave() {
  if (draftTimer) clearTimeout(draftTimer)
  if (disposed || !state.value || draftConflict.value) return
  draftTimer = setTimeout(() => { void persistDraftNow() }, 700)
}

let saving = Promise.resolve()
function persistDraftNow() {
  if (draftTimer) clearTimeout(draftTimer)
  const branchId = state.value?.branch.branchId
  if (!branchId || draftConflict.value || draftResolving.value) return saving
  const save = async () => {
    if (state.value?.branch.branchId !== branchId || draftConflict.value) return
    const text = composer.value
    const draft = state.value.draft
    if (text === draft.text) {
      removeLocalDraftIfMatch(branchId, text)
      return
    }
    try {
      const saved = await saveArtDraft(branchId, draft.revision, text)
      if (state.value?.branch.branchId !== branchId) return
      state.value.draft = saved
      if (composer.value === saved.text) removeLocalDraftIfMatch(branchId, saved.text)
      else writeLocalDraft(branchId, composer.value, saved.revision)
    } catch (cause) {
      if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'art_draft_conflict') {
        if (state.value?.branch.branchId !== branchId) return
        draftConflict.value = true
        writeLocalDraft(branchId, composer.value, draft.revision, true)
        if (draftTimer) clearTimeout(draftTimer)
      }
      // The local copy retains its original base revision after network failures.
    }
  }
  saving = saving.then(save)
  return saving
}

function savePreviewNow(branchId = state.value?.branch.branchId) {
  if (!branchId) return
  writeLocalPreview(branchId, {
    open: previewOpen.value,
    prompt: previewPrompt.value,
    touched: previewTouched.value,
    ...(promptJob.value ? { job: promptJob.value } : {}),
  })
}

async function applyBranch(next: ArtBranchState, options: { preserveComposer?: boolean; preservePreview?: boolean } = {}) {
  draftSuppressed = true
  state.value = next
  const { branchId } = next.branch
  emit('branch', branchId)
  referenceKey.value = next.branch.imageKey
  const local = readLocalDraft(branchId)
  const carry = options.preserveComposer && !local && !next.draft.text
  if (!carry) composer.value = local?.text ?? next.draft.text
  draftConflict.value = Boolean(local && local.text !== next.draft.text &&
    (local.conflict || local.baseRevision !== next.draft.revision))
  if (composer.value === next.draft.text) removeLocalDraftIfMatch(branchId, composer.value)
  else {
    writeLocalDraft(branchId, composer.value, next.draft.revision, draftConflict.value)
    if (local && !draftConflict.value) notice.value = '已恢复本机草稿。'
    scheduleDraftSave()
  }
  if (!options.preservePreview) {
    const savedPreview = readLocalPreview(branchId)
    previewPrompt.value = savedPreview?.prompt ?? ''
    previewOpen.value = savedPreview?.open ?? false
    previewTouched.value = savedPreview?.touched ?? false
    promptJob.value = savedPreview?.job
  }
  imageMode.value = next.branch.imageKey ? 'edit' : 'redraw'
  await nextTick()
  draftSuppressed = false
  savePreviewNow(branchId)
  scrollToBottom()
  schedulePoll()
}

async function resolveDraftConflict(mode: 'local' | 'server') {
  if (!state.value || draftResolving.value || !draftConflict.value) return
  const { branchId } = state.value.branch
  const text = composer.value
  draftResolving.value = true
  try {
    const { draft } = await readArtBranch(branchId)
    if (disposed || state.value?.branch.branchId !== branchId || text !== composer.value) return
    const saved = mode === 'local' && draft.text !== text
      ? await saveArtDraft(branchId, draft.revision, text)
      : draft
    if (disposed || state.value?.branch.branchId !== branchId) return
    state.value.draft = saved
    draftSuppressed = true
    composer.value = saved.text
    draftConflict.value = false
    removeLocalDraftIfMatch(branchId, text)
    error.value = ''
    notice.value = mode === 'server' ? '已改用最新草稿。' : '已保存本机草稿。'
    await nextTick()
    draftSuppressed = false
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    draftResolving.value = false
  }
}

async function ensureReferenceBranch(): Promise<string | null> {
  if (!state.value) return null
  const branchId = state.value.branch.branchId
  if (!referenceKey.value || state.value.branch.imageKey === referenceKey.value) return branchId
  const mode = imageMode.value
  await persistDraftNow()
  if (draftConflict.value) return null
  const next = await openArtBranch({ imageKey: referenceKey.value, conceptId: state.value.concept.conceptId })
  await applyBranch(next, { preserveComposer: true, preservePreview: true })
  imageMode.value = mode
  return next.branch.branchId
}

function scrollToBottom() {
  const element = messagesEl.value
  if (!element) return
  element.scrollTop = element.scrollHeight
}

function refreshFromState(next: ArtBranchState) {
  // Polling updates messages. A pending edit must still save against the revision it started from.
  const base = state.value?.draft
  if (base && (draftConflict.value || composer.value !== base.text || base.revision >= next.draft.revision)) {
    next.draft = base
  } else if (base) {
    composer.value = next.draft.text
  }
  state.value = next
  if (refiningMessageId.value) {
    const refined = next.messages.find(message => message.messageId === refiningMessageId.value)
    if (refined?.status === 'complete') {
      promptJob.value = refined.jobId
      previewPrompt.value = refined.content
      previewTouched.value = true
      previewOpen.value = true
      refiningMessageId.value = ''
      notice.value = '提示词已整理，可继续修改后再生成。'
      savePreviewNow(next.branch.branchId)
    } else if (refined?.status === 'failed') {
      refiningMessageId.value = ''
    }
  }
  const active = activeGeneration.value
  if (active && active.branchId === next.branch.branchId && active.token === interactionToken) {
    const group = next.groups.find(item => item.groupId === active.groupId)
    if (group && !['queued', 'running'].includes(group.status)) {
      if (group.status === 'succeeded' && group.count === 1) {
        const key = group.items.find(item => item.status === 'succeeded')?.imageKey
        if (key && !composer.value.trim()) {
          referenceKey.value = key
          imageMode.value = 'edit'
          notice.value = ''
        }
      } else if (group.status === 'partial') {
        notice.value = '部分图片已完成，可在候选里选择下一轮参考图。'
      } else if (group.status === 'unknown') {
        notice.value = '生成结果未确认，Sth 没有自动重复派发。'
      } else if (group.status === 'failed') {
        notice.value = '生成失败，请查看候选中的具体原因。'
      }
      activeGeneration.value = null
    }
  }
}

async function refreshBranch(silent = true) {
  if (!state.value || polling.value) return
  const branchId = state.value.branch.branchId
  polling.value = true
  try {
    const next = await readArtBranch(branchId)
    if (state.value?.branch.branchId === branchId) {
      refreshFromState(next)
      if (!silent) notice.value = '已刷新。'
    }
  } catch (cause) {
    if (!silent) error.value = friendlyError(cause)
  } finally {
    polling.value = false
    schedulePoll()
  }
}

function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer)
  if (disposed || !hasPending.value) return
  pollTimer = setTimeout(() => { void refreshBranch() }, 1_000)
}

async function sendChat(purpose: 'chat' | 'prompt') {
  if (!state.value || busy.value || draftConflict.value) return
  const text = composer.value.trim()
  if (!text) {
    error.value = '先写下想聊的内容或感想。'
    return
  }
  busy.value = true
  error.value = ''
  notice.value = ''
  interactionToken += 1
  activeGeneration.value = null
  try {
    const branchId = await ensureReferenceBranch()
    if (!branchId) return
    const result = await sendArtChat(branchId, text, purpose)
    if (state.value?.branch.branchId === branchId) {
      state.value = {
        ...state.value,
        messages: [...state.value.messages, result.userMessage, result.assistantMessage],
      }
    }
    if (purpose === 'chat' && composer.value.trim() === text) composer.value = ''
    if (purpose === 'prompt') refiningMessageId.value = result.assistantMessage.messageId
    notice.value = purpose === 'prompt' ? '已交给通用模型整理提示词。' : '已交给通用模型，正在回复。'
    scrollToBottom()
    schedulePoll()
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    busy.value = false
    schedulePoll()
  }
}

async function submitGenerate() {
  if (!state.value || busy.value || hasPending.value) return
  const original = composer.value
  const prompt = (previewOpen.value ? previewPrompt.value : composer.value).trim()
  if (!prompt) {
    error.value = '先写下想生成的画面，或整理一段提示词。'
    return
  }
  if (!serviceSupported.value) {
    error.value = serviceWarning.value || '当前服务不支持这个操作。'
    return
  }
  busy.value = true
  error.value = ''
  notice.value = ''
  interactionToken += 1
  activeGeneration.value = null
  try {
    const branchId = await ensureReferenceBranch()
    if (!branchId) return
    const options = {
      mode: currentMethod.value,
      ...(referenceKey.value ? { referenceKey: referenceKey.value } : {}),
      service: selectedService.value,
      count: candidateCount.value,
    }
    const automatic = refine.value && !previewOpen.value
    const group = automatic
      ? await sendArtChat(branchId, prompt, 'prompt', options)
      : await generateArt({ branchId, prompt, ...options, thought: original, promptJob: previewOpen.value ? promptJob.value : undefined })
    if (group.groupId) activeGeneration.value = { groupId: group.groupId, branchId, token: interactionToken }
    optionsOpen.value = false
    previewOpen.value = false
    previewTouched.value = false
    promptJob.value = undefined
    previewPrompt.value = ''
    savePreviewNow(branchId)
    if (composer.value === original) composer.value = ''
    const next = await readArtBranch(branchId)
    if (state.value?.branch.branchId === branchId) {
      refreshFromState(next)
    }
    notice.value = ''
    scrollToBottom()
    schedulePoll()
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    busy.value = false
    schedulePoll()
  }
}

function insertPrompt(text: string) {
  const target = previewOpen.value ? previewPrompt : composer
  target.value = [target.value.trim(), text].filter(Boolean).join('\n')
  if (previewOpen.value) previewTouched.value = true
  else refine.value = false
}

function openPreview() {
  if (refine.value && !previewTouched.value) {
    void sendChat('prompt')
    return
  }
  if (!previewPrompt.value.trim() || !previewTouched.value) previewPrompt.value = composer.value.trim()
  previewOpen.value = true
  previewTouched.value = true
}

function fillPreviewFromComposer() {
  promptJob.value = undefined
  previewPrompt.value = composer.value.trim()
  previewTouched.value = true
}

function chooseService(service: 'auto' | ArtServiceId) {
  selectedService.value = service
}

async function switchToImageBranch(key: string | undefined, preserveComposer = false) {
  if (!key || !state.value || busy.value || draftConflict.value) return
  busy.value = true
  error.value = ''
  try {
    await persistDraftNow()
    if (draftConflict.value) return
    const next = await openArtBranch({ imageKey: key, conceptId: state.value.concept.conceptId })
    interactionToken += 1
    activeGeneration.value = null
    await applyBranch(next, { preserveComposer })
    referenceKey.value = key
    notice.value = '已切换到这张图的对话分支。'
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    busy.value = false
  }
}

function useAsReference(key: string | undefined) {
  if (!key) return
  void switchToImageBranch(key, Boolean(composer.value.trim()))
}

function clearReference() {
  referenceKey.value = undefined
  imageMode.value = 'redraw'
}

async function retry(group: ArtGroup | undefined) {
  if (!group || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const next = await retryArtGroup(group.groupId)
    if (state.value) {
      state.value = { ...state.value, groups: state.value.groups.map(item => item.groupId === next.groupId ? next : item) }
    }
    notice.value = '失败项已重新加入队列。'
    schedulePoll()
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    busy.value = false
  }
}

function goBack() {
  emit('back')
}

function openImage(key: string | undefined) {
  if (!key) return
  emit('openImage', key)
}

watch(composer, value => {
  if (!state.value || draftSuppressed) return
  if (value.trim() && activeGeneration.value) interactionToken += 1
  if (!previewOpen.value && previewTouched.value) {
    previewTouched.value = false
    promptJob.value = undefined
  }
  writeLocalDraft(state.value.branch.branchId, value, state.value.draft.revision, draftConflict.value)
  scheduleDraftSave()
})

watch([previewPrompt, previewOpen, previewTouched, promptJob], () => {
  if (!draftSuppressed && !disposed) savePreviewNow()
})

watch(() => state.value?.messages.length, () => {
  if (restoredMessageScroll) {
    restoredMessageScroll = false
    return
  }
  void nextTick(scrollToBottom)
})
watch(() => state.value?.messages.map(message => `${message.messageId}:${message.status}:${message.content}`).join('|'), () => {
  void nextTick(scrollToBottom)
})

onMounted(async () => {
  loading.value = true
  error.value = ''
  try {
    settings.value = await readArtSettings()
    selectedService.value = settings.value.defaultService
    refine.value = settings.value.textModelReady
  } catch (cause) {
    error.value = friendlyError(cause)
  }
  try {
    const next = props.branchId ? await readArtBranch(props.branchId) : await openArtBranch({
      ...(props.origin ? { source: props.origin } : {}),
      ...(props.imageKey ? { imageKey: props.imageKey } : {}),
      ...(props.initialText ? { initialText: props.initialText } : {}),
    })
    if (disposed) return
    await applyBranch(next)
    const latest = next.groups.at(-1)
    if (latest && ['queued', 'running'].includes(latest.status)) activeGeneration.value = { groupId: latest.groupId, branchId: next.branch.branchId, token: interactionToken }
    if (latest?.count === 1 && latest.status === 'succeeded' && latest.items[0]?.imageKey) {
      referenceKey.value = latest.items[0].imageKey
      imageMode.value = 'edit'
    }
    if (props.initialText && !composer.value.trim()) composer.value = props.initialText
    const savedPosition = sessionStorage.getItem('sth.art.scroll.' + next.branch.branchId)
    if (savedPosition !== null) {
      restoredMessageScroll = true
      await nextTick()
      if (messagesEl.value) messagesEl.value.scrollTop = Number(savedPosition) || 0
      restoredMessageScroll = false
    }
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  disposed = true
  if (pollTimer) clearTimeout(pollTimer)
  if (draftTimer) clearTimeout(draftTimer)
  if (state.value) {
    if (messagesEl.value) sessionStorage.setItem('sth.art.scroll.' + state.value.branch.branchId, String(messagesEl.value.scrollTop))
    void persistDraftNow()
  }
})
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper" data-art-page aria-label="图片创作">
    <!-- Mobile header -->
    <header class="mobile-header border-b border-line/70 bg-paper lg:hidden">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="返回上一级"
        class="-ml-2 size-11 shrink-0 rounded-full text-ink hover:bg-chip/60 active:bg-chip sm:size-11"
        @click="goBack"
      >
        <ChevronLeft class="size-6" aria-hidden="true" />
      </Button>
      <h1 class="mobile-title">{{ state?.concept.title ?? '图片创作' }}</h1>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        :disabled="polling || !state"
        aria-label="刷新当前对话"
        class="-mr-2 size-11 shrink-0 rounded-full text-ink-2 hover:bg-chip/60 active:bg-chip sm:size-11"
        @click="refreshBranch(false)"
      >
        <RefreshCw class="size-4.5" :class="polling && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
      </Button>
    </header>

    <!-- Desktop header -->
    <header class="hidden h-12 shrink-0 items-center gap-2 border-b border-line px-4 lg:flex">
      <Button variant="ghost" size="icon-sm" aria-label="返回上一级" class="rounded-full text-ink-2" @click="goBack">
        <ArrowLeft class="size-4" aria-hidden="true" />
      </Button>
      <h1 class="min-w-0 flex-1 truncate text-row font-semibold text-ink">{{ state?.concept.title ?? '图片创作' }}</h1>
      <Button variant="ghost" size="icon-sm" :disabled="polling || !state" aria-label="刷新当前对话" class="rounded-full text-ink-2" @click="refreshBranch(false)">
        <RefreshCw class="size-4" :class="polling && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
      </Button>
    </header>

    <div v-if="draftConflict" role="alert" class="mx-4 mt-2 flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-brand/6 px-3.5 py-2.5 text-meta text-ink-2">
      <span class="min-w-0 flex-1">草稿版本冲突，本机内容已保留。</span>
      <div class="flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="outline" class="h-8 min-h-8 coarse:h-8 rounded-full px-3 text-meta" :disabled="draftResolving" @click="resolveDraftConflict('server')">改用服务器稿</Button>
        <Button size="sm" variant="outline" class="h-8 min-h-8 coarse:h-8 rounded-full px-3 text-meta" :disabled="draftResolving" @click="resolveDraftConflict('local')">用本机稿覆盖</Button>
      </div>
    </div>
    <p v-if="error" role="alert" class="mx-4 mt-2 shrink-0 rounded-2xl bg-brand/6 px-3.5 py-2 text-meta text-brand">
      {{ error }}
    </p>
    <p v-if="notice" role="status" aria-live="polite" class="mx-4 mt-2 shrink-0 rounded-2xl bg-side px-3.5 py-2 text-meta text-ink-2">
      {{ notice }}
    </p>

    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,max-content)] overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(22rem,0.9fr)] lg:grid-rows-1">
      <div class="flex min-h-0 flex-col lg:border-r lg:border-line">
        <div
          ref="messagesEl"
          class="scroll-sth min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 lg:px-6"
          aria-live="polite"
          @click="dismissMobileKeyboard"
        >
          <div v-if="loading && !state" class="mx-auto flex max-w-md flex-col items-center justify-center gap-3 py-12 text-center text-ui text-ink-3">
            <RefreshCw class="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span>正在打开构思…</span>
          </div>
          <div v-else-if="state && !state.messages.length" class="art-empty mx-auto flex max-w-sm flex-col items-center px-5 py-12 text-center">
            <span class="mb-3 flex size-12 items-center justify-center rounded-2xl bg-accent-brand-soft text-accent-brand" aria-hidden="true">
              <SparklesIcon class="size-6" />
            </span>
            <p class="text-head font-semibold text-ink">从一句感想开始</p>
            <p class="mt-1.5 text-ui leading-6 text-ink-2">
              写下你想象中的画面，或先聊聊构图。
            </p>
          </div>

          <template v-for="(entry, index) in timeline" :key="entry.message.messageId">
            <div v-if="entry.message.role === 'user'" class="flex justify-end">
              <div class="max-w-[85%] rounded-[20px] rounded-br-md bg-side px-4 py-2.5 text-body leading-relaxed text-ink lg:text-ui">
                <p class="whitespace-pre-wrap break-words">{{ entry.message.content }}</p>
                <p v-if="entry.message.kind === 'prompt'" class="mt-1 text-cap text-ink-3">整理提示词</p>
              </div>
            </div>

            <div v-else class="flex justify-start">
              <div class="w-full min-w-0 text-body text-ink lg:text-ui">
                <template v-if="entry.message.kind === 'result'">
                  <div v-if="entry.group && entry.group.status !== 'succeeded'" class="mb-2 flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{{ groupStatusText(entry.group.status) }}</Badge>
                    <span class="text-meta text-ink-3">
                      {{ methodLabel(entry.group.method) }} · {{ entry.group.count }} 张
                    </span>
                  </div>
                  <template v-if="entry.group">
                    <p
                      v-if="entry.group.prompt !== state?.messages[index - 1]?.content"
                      class="mb-2 line-clamp-2 whitespace-pre-wrap break-words text-meta text-ink-3"
                    >{{ entry.group.prompt }}</p>
                    <template v-if="entry.group.count === 1">
                      <article v-for="item in entry.group.items" :key="item.itemId" class="min-w-0">
                        <button
                          v-if="item.imageKey"
                          type="button"
                          class="block w-full overflow-hidden rounded-2xl bg-side text-left shadow-xs transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          :aria-label="`查看生成图片 ${item.position + 1}`"
                          @click="openImage(item.imageKey)"
                        >
                          <img
                            :src="item.href || imageHrefFor(item.imageKey ?? '')"
                            :alt="`候选图片 ${item.position + 1}`"
                            class="max-h-[26rem] w-full object-contain"
                          />
                        </button>
                        <div v-else class="flex min-h-36 items-center justify-center rounded-2xl bg-side px-4 py-6 text-center text-meta text-ink-3">
                          {{ item.status === 'queued' ? '等待生成…' : item.status === 'running' ? '正在生成…' : itemStatusText(item.status) }}
                        </div>
                        <p v-if="item.error" class="mt-2 text-meta leading-5 text-brand">{{ item.error }}</p>
                        <div v-if="item.imageKey" class="mt-2 flex items-center justify-between gap-2 px-0.5">
                          <span class="min-w-0 truncate text-cap text-ink-3">
                            {{ methodLabel(entry.group.method) }} · {{ serviceLabel(entry.group.service) }}
                          </span>
                          <div class="flex shrink-0 items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              class="h-8 min-h-8 coarse:h-8 rounded-full bg-chip px-3 text-meta font-medium text-ink hover:bg-sel-side"
                              :disabled="busy || draftConflict"
                              @click="useAsReference(item.imageKey)"
                            >
                              用这张继续
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              class="h-8 min-h-8 coarse:h-8 rounded-full px-2.5 text-meta text-ink-2 hover:bg-chip"
                              @click="openImage(item.imageKey)"
                            >
                              查看详情
                            </Button>
                          </div>
                        </div>
                        <p v-else-if="!item.error" class="mt-1.5 px-0.5 text-cap text-ink-3">{{ itemStatusText(item.status) }}</p>
                      </article>
                    </template>
                    <div v-else class="grid grid-cols-2 gap-2.5">
                      <article
                        v-for="item in entry.group.items"
                        :key="item.itemId"
                        class="min-w-0 overflow-hidden rounded-2xl bg-side/55"
                      >
                        <button
                          v-if="item.imageKey"
                          type="button"
                          class="block w-full overflow-hidden bg-chip text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          :aria-label="`查看生成图片 ${item.position + 1}`"
                          @click="openImage(item.imageKey)"
                        >
                          <img
                            :src="item.href || imageHrefFor(item.imageKey ?? '')"
                            :alt="`候选图片 ${item.position + 1}`"
                            class="max-h-[20rem] w-full object-contain"
                          />
                        </button>
                        <div v-else class="flex min-h-32 items-center justify-center px-3 py-6 text-center text-meta text-ink-3">
                          {{ item.status === 'queued' ? '等待生成…' : item.status === 'running' ? '正在生成…' : itemStatusText(item.status) }}
                        </div>
                        <div class="space-y-1.5 px-2.5 py-2">
                          <p v-if="item.error" class="text-meta leading-5 text-brand">{{ item.error }}</p>
                          <div v-if="item.imageKey" class="flex flex-wrap items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              class="h-7 min-h-7 coarse:h-7 rounded-full bg-chip px-2.5 text-cap font-medium text-ink hover:bg-sel-side"
                              :disabled="busy || draftConflict"
                              @click="useAsReference(item.imageKey)"
                            >
                              用这张继续
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              class="h-7 min-h-7 coarse:h-7 rounded-full px-2 text-cap text-ink-2 hover:bg-chip"
                              @click="openImage(item.imageKey)"
                            >
                              详情
                            </Button>
                          </div>
                          <p v-else class="text-cap text-ink-3">{{ itemStatusText(item.status) }}</p>
                        </div>
                      </article>
                    </div>
                    <div v-if="entry.group.status === 'partial' || entry.group.status === 'failed' || entry.group.status === 'unknown'" class="mt-2.5">
                      <Button size="sm" variant="outline" class="h-9 min-h-9 coarse:h-9 rounded-full px-3.5 text-meta" :disabled="busy" @click="retry(entry.group)">
                        重试失败项
                      </Button>
                    </div>
                  </template>
                  <p v-else class="whitespace-pre-wrap text-ui text-ink-2">{{ entry.message.content }}</p>
                </template>
                <template v-else>
                  <p class="whitespace-pre-wrap break-words leading-7 lg:leading-6" :class="entry.message.status === 'failed' ? 'text-brand' : 'text-ink'">
                    {{ entry.message.content }}
                  </p>
                  <SaveInspiration
                    v-if="entry.message.status === 'complete'"
                    class="mt-1.5"
                    :prompt="entry.message.content"
                    :source-text="state?.concept.sourceText"
                  />
                </template>
              </div>
            </div>
          </template>
        </div>
      </div>

      <aside
        class="art-controls shrink-0 bg-paper px-3 pt-1.5 lg:flex lg:flex-col lg:justify-end lg:p-4"
        :class="STUDIO_SHELL.mobileKeyboard ? 'pb-1.5 lg:pb-4' : 'pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] lg:pb-4'"
      >
        <div
          v-if="serviceWarning"
          class="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-side px-3.5 py-2 text-meta text-ink-2"
        >
          <span class="min-w-0 flex-1">{{ serviceWarning }}</span>
          <Button variant="ghost" size="sm" class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full px-2.5 text-meta font-medium text-accent-brand" @click="goToSettings">
            前往设置
          </Button>
        </div>

        <div class="art-card rounded-[22px] border border-line bg-grouped-card px-3.5 pt-2.5 pb-2 shadow-(--mobile-composer-shadow) transition-[border-color,box-shadow] focus-within:border-input lg:shadow-none">
          <!-- Integrated reference image bar -->
          <div v-if="referenceKey" class="mb-2 flex items-center gap-2 border-b border-line/60 pb-2">
            <button
              type="button"
              class="size-10 shrink-0 overflow-hidden rounded-xl bg-side focus-visible:outline-2 focus-visible:outline-ring lg:size-12"
              aria-label="查看参考图"
              @click="openImage(referenceKey)"
            >
              <img :src="referenceHref" alt="当前参考图" class="size-full object-cover" />
            </button>
            <AtelierSegmented
              :model-value="imageMode"
              :options="imageModeOptions"
              aria-label="生成方式"
              size="xs"
              @update:model-value="imageMode = $event"
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="清除参考图"
              class="ml-auto size-8 shrink-0 rounded-full text-ink-3 hover:bg-chip hover:text-ink sm:size-8 coarse:size-8"
              @click="clearReference"
            >
              <XMarkIcon class="size-4" aria-hidden="true" />
            </Button>
          </div>

          <!-- Preview prompt mode -->
          <template v-if="previewOpen">
            <div class="mb-1.5 flex items-center justify-between gap-2">
              <label for="art-preview-prompt" class="text-meta font-medium text-ink-2">本次实际提示词</label>
              <div class="flex items-center gap-1">
                <Button size="sm" variant="ghost" class="h-7 min-h-7 coarse:h-7 rounded-full px-2.5 text-cap text-ink-2 hover:bg-chip" @click="fillPreviewFromComposer">
                  从输入框填入
                </Button>
                <Button size="sm" variant="ghost" class="h-7 min-h-7 coarse:h-7 rounded-full px-2.5 text-cap text-ink-3 hover:bg-chip" @click="previewOpen = false">
                  收起
                </Button>
              </div>
            </div>
            <Textarea
              id="art-preview-prompt"
              v-model="previewPrompt"
              rows="2"
              maxlength="12000"
              class="art-textarea max-h-36 min-h-14 w-full resize-none rounded-none border-0 bg-transparent px-0.5 py-1 text-field leading-6 shadow-none focus-visible:ring-0 lg:max-h-56 lg:min-h-24"
              placeholder="可继续修改完整提示词…"
            />
            <div class="art-actions mt-1.5 flex items-center justify-between gap-2">
              <span class="truncate text-cap text-ink-3">修改后直接生成</span>
              <Button
                type="button"
                size="sm"
                class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
                :class="canGenerate ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
                :disabled="!canGenerate"
                @click="submitGenerate"
              >
                {{ busy ? '提交中…' : '生成' }}
              </Button>
            </div>
          </template>

          <!-- Normal composer mode -->
          <template v-else>
            <label for="art-composer" class="sr-only">写下感想或画面</label>
            <Textarea
              id="art-composer"
              v-model="composer"
              rows="1"
              enterkeyhint="enter"
              maxlength="12000"
              :disabled="loading || !state || draftResolving"
              class="art-textarea max-h-36 min-h-9 w-full resize-none rounded-none border-0 bg-transparent px-0.5 py-1 text-field leading-6 shadow-none focus-visible:ring-0 lg:max-h-56 lg:min-h-24"
              placeholder="描述画面或继续聊聊…"
            />
            <div class="art-actions mt-1.5 flex items-center justify-between gap-1.5">
              <div class="flex min-w-0 items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  class="h-9 min-h-9 coarse:h-9 min-w-0 rounded-full bg-chip/75 px-2.5 text-meta font-medium text-ink-2 hover:bg-chip"
                  :aria-expanded="optionsOpen"
                  @click="optionsOpen = true"
                >
                  <AdjustmentsHorizontalIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="truncate">{{ compactOptionsLabel }}</span>
                </Button>
                <PromptShelf @insert="insertPrompt" />
                <Button
                  v-if="state?.branch.parentKey"
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="回到上一张"
                  title="回到上一张"
                  class="size-9 shrink-0 rounded-full text-ink-3 hover:bg-chip hover:text-ink sm:size-9 coarse:size-9"
                  @click="switchToImageBranch(state.branch.parentKey)"
                >
                  <ArrowUturnLeftIcon class="size-4" aria-hidden="true" />
                </Button>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <Button
                  v-if="settings?.textModelReady"
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-9 min-h-9 coarse:h-9 rounded-full px-3 text-meta font-medium text-ink-2 hover:bg-chip"
                  :disabled="busy || !state || hasPending || draftConflict"
                  @click="sendChat('chat')"
                >
                  聊聊
                </Button>
                <Button
                  v-else
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-9 min-h-9 coarse:h-9 rounded-full px-3 text-meta font-medium text-accent-brand"
                  @click="goToSettings"
                >
                  配置模型
                </Button>
                <Button
                  v-if="settings?.promptPreview"
                  type="button"
                  size="sm"
                  class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
                  :class="!(busy || !state || hasPending || draftConflict || (!composer.trim() && !previewPrompt.trim())) ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
                  :disabled="busy || !state || hasPending || draftConflict || (!composer.trim() && !previewPrompt.trim())"
                  @click="openPreview"
                >
                  查看提示词
                </Button>
                <Button
                  v-else-if="settings"
                  type="button"
                  size="sm"
                  class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
                  :class="canGenerate ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
                  :disabled="!canGenerate"
                  @click="submitGenerate"
                >
                  {{ busy ? '提交中…' : '生成' }}
                </Button>
              </div>
            </div>
          </template>
        </div>
      </aside>
    </div>

    <!-- Creation options bottom sheet -->
    <Dialog v-model:open="optionsOpen">
      <DialogContent
        :show-close-button="false"
        class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-md md:rounded-2xl md:border md:border-line"
        @touchstart.passive="optionsSheetDrag.onTouchStart"
        @touchmove="optionsSheetDrag.onTouchMove"
        @touchend="optionsSheetDrag.onTouchEnd()"
        @touchcancel="optionsSheetDrag.onTouchCancel"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <header class="relative flex min-h-13 shrink-0 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">
              创作选项
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              class="size-10 rounded-full bg-transparent text-ink-2 hover:bg-chip/60 sm:size-10 md:size-8"
              aria-label="关闭创作选项"
              @click="optionsOpen = false"
            >
              <XMarkIcon class="size-4.5" aria-hidden="true" />
            </Button>
          </header>
        </div>
        <DialogDescription class="sr-only">调整提示词整理方式与候选图片数量。</DialogDescription>

        <div class="p-4">
          <div class="ios-group ios-list">
            <template v-if="settings?.textModelReady && !previewOpen">
              <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
                <span class="shrink-0 text-row font-medium text-ink md:text-ui">提示词处理</span>
                <AtelierSegmented
                  :model-value="refine ? 'refine' : 'raw'"
                  :options="refineOptions"
                  aria-label="提示词处理"
                  size="xs"
                  @update:model-value="refine = $event === 'refine'"
                />
              </div>
              <button
                type="button"
                class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-ui font-medium text-accent-brand transition active:bg-chip disabled:opacity-45"
                :disabled="busy || hasPending || !composer.trim()"
                @click="optionsOpen = false; sendChat('prompt')"
              >
                <span>只整理提示词</span>
                <span class="text-meta font-normal text-ink-3">仅润色，暂不出图</span>
              </button>
            </template>

            <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">候选数量</span>
              <AtelierSegmented
                :model-value="String(candidateCount)"
                :options="candidateSegOptions"
                aria-label="候选数量"
                size="xs"
                @update:model-value="candidateCount = Number($event) as ArtCandidateCount"
              />
            </div>

            <div v-if="comfyAvailable" class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">生图通道</span>
              <AtelierSegmented
                :model-value="selectedService"
                :options="serviceSegOptions"
                aria-label="生图通道"
                size="xs"
                @update:model-value="chooseService($event as 'auto' | ArtServiceId)"
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  </section>
</template>

<style scoped>
@media (width < 64rem) {
  [data-art-page] {
    container-type: size;
  }
}
@container (height < 490px) {
  .mobile-header {
    min-height: calc(48px + env(safe-area-inset-top, 0px));
  }
  .art-empty {
    padding-block: 0.75rem;
  }
  .art-empty p + p {
    display: none;
  }
  .art-card {
    padding-top: 0.5rem;
    padding-bottom: 0.375rem;
  }
  .art-textarea {
    min-height: 2.25rem;
    max-height: 16cqh;
  }
  .art-actions {
    margin-top: 0.25rem;
  }
}
</style>
