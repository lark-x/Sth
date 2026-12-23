<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeftIcon as ArrowLeft, ChevronDownIcon as ChevronDown, ArrowPathIcon as RefreshCw } from '@heroicons/vue/24/outline'
import PromptShelf from './PromptShelf.vue'
import SaveInspiration from './SaveInspiration.vue'
import { useRouter } from '../navigation/context'
import { useVisit } from '../layouts/visits'
import type { ArtSource } from '../navigation/art-source'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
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
const refine = ref(false)
let disposed = false
let draftSuppressed = false
let interactionToken = 0

const candidateOptions: ArtCandidateCount[] = [1, 2, 4]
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
const serviceSupported = computed(() => {
  const method = currentMethod.value
  const services = settings.value?.services ?? []
  const candidates = selectedService.value === 'auto'
    ? services : services.filter(item => item.id === selectedService.value)
  return candidates.some(item => item.available && item.capabilities[method])
})
const serviceWarning = computed(() => {
  if (!settings.value) return '正在读取生图引擎配置…'
  if (serviceSupported.value) return ''
  if (selectedServiceInfo.value) {
    if (!selectedServiceInfo.value.available) return selectedServiceInfo.value.message
    return `${selectedServiceInfo.value.label} 不支持当前方式，请切换引擎或改用按词重画。`
  }
  return '当前没有可用生图引擎支持这个操作，请先配置 ComfyUI 或 GPT Image。'
})
function goToSettings() {
  navigate('/settings', { transition: 'push' })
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
    <header class="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 pt-safe safe-top-base-2 sm:px-4 lg:pt-2">
      <Button variant="ghost" size="icon-sm" aria-label="返回上一级" @click="goBack">
        <ArrowLeft class="size-4" aria-hidden="true" />
      </Button>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">

          <h1 class="truncate text-row font-semibold text-ink">{{ state?.concept.title ?? '图片创作' }}</h1>
        </div>
      </div>
      <Button variant="ghost" size="icon-sm" :disabled="polling || !state" aria-label="刷新当前对话" @click="refreshBranch(false)">
        <RefreshCw class="size-4" aria-hidden="true" />
      </Button>
    </header>

    <div v-if="draftConflict" role="alert" class="mx-3 mt-1 flex shrink-0 flex-wrap items-center gap-x-2 text-meta text-ink-2">
      <span>草稿版本冲突，本机内容已保留。</span>
      <Button size="sm" variant="outline" :disabled="draftResolving" @click="resolveDraftConflict('server')">改用服务器稿</Button>
      <Button size="sm" variant="outline" :disabled="draftResolving" @click="resolveDraftConflict('local')">用本机稿覆盖</Button>
    </div>
    <p v-if="error" role="alert" class="mx-3 mt-2 shrink-0 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-ui text-destructive sm:mx-4">
      {{ error }}
    </p>
    <p v-if="notice" role="status" aria-live="polite" class="mx-3 mt-2 shrink-0 rounded-lg border border-line bg-side px-3 py-2 text-ui text-ink-2 sm:mx-4">
      {{ notice }}
    </p>

    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,max-content)] overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(22rem,0.9fr)] lg:grid-rows-1">
      <div class="flex min-h-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
        <div ref="messagesEl" class="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-4" aria-live="polite">
          <div v-if="loading && !state" class="mx-auto max-w-md rounded-2xl border border-line bg-side px-4 py-6 text-center text-ui text-ink-3">
            正在打开构思…
          </div>
          <div v-else-if="state && !state.messages.length" class="art-empty mx-auto max-w-md px-5 py-8 text-center">
            <p class="text-head font-semibold text-ink">从一句感想开始</p>
            <p class="mt-2 text-ui leading-6 text-ink-2">
              写下你想象中的画面，或先聊聊构图。
            </p>
          </div>

          <template v-for="(entry, index) in timeline" :key="entry.message.messageId">
            <div v-if="entry.message.role === 'user'" class="flex justify-end">
              <div class="max-w-[88%] rounded-2xl bg-side px-3.5 py-2.5 text-ui leading-6 text-ink">
                <p class="whitespace-pre-wrap break-words">{{ entry.message.content }}</p>
                <p class="mt-1 text-cap opacity-60">{{ entry.message.kind === 'prompt' ? '整理提示词' : '聊聊' }}</p>
              </div>
            </div>

            <div v-else class="flex justify-start">
              <div class="w-full min-w-0 py-2 text-ui text-ink">
                <template v-if="entry.message.kind === 'result'">
                  <div class="mb-2 flex flex-wrap items-center gap-2">
                    <span class="text-meta font-medium text-ink-2">图片结果</span>
                    <Badge v-if="entry.group" variant="outline">{{ groupStatusText(entry.group.status) }}</Badge>
                    <span v-if="entry.group" class="text-meta text-ink-3">
                      {{ serviceLabel(entry.group.service) }} · {{ methodLabel(entry.group.method) }} · {{ entry.group.count }} 张
                    </span>
                  </div>
                  <template v-if="entry.group">
                    <p v-if="entry.group.prompt !== state?.messages[index - 1]?.content" class="whitespace-pre-wrap break-words text-ui leading-6 text-ink-2">{{ entry.group.prompt }}</p>
                    <div class="mt-3 grid gap-2" :class="entry.group.count === 1 ? 'grid-cols-1' : 'grid-cols-2'">
                      <article
                        v-for="item in entry.group.items"
                        :key="item.itemId"
                        class="min-w-0 overflow-hidden rounded-xl border border-line bg-paper"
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
                            class="max-h-[26rem] w-full object-contain"
                          />
                        </button>
                        <div v-else class="flex min-h-32 items-center justify-center px-3 py-6 text-center text-meta text-ink-3">
                          {{ item.status === 'queued' ? '等待生成…' : item.status === 'running' ? '正在生成…' : itemStatusText(item.status) }}
                        </div>
                        <div class="space-y-2 border-t border-line px-2.5 py-2">
                          <p v-if="item.error" class="text-meta leading-5 text-destructive">{{ item.error }}</p>
                          <div v-if="item.imageKey" class="flex flex-wrap gap-1.5">
                            <Button size="xs" variant="outline" :disabled="busy || draftConflict" @click="useAsReference(item.imageKey)">
                              用这张继续
                            </Button>
                            <Button size="xs" variant="ghost" @click="openImage(item.imageKey)">查看详情</Button>
                          </div>
                          <p v-else class="text-meta text-ink-3">{{ itemStatusText(item.status) }}</p>
                        </div>
                      </article>
                    </div>
                    <div v-if="entry.group.status === 'partial' || entry.group.status === 'failed' || entry.group.status === 'unknown'" class="mt-2">
                      <Button size="sm" variant="outline" :disabled="busy" @click="retry(entry.group)">
                        重试失败项
                      </Button>
                    </div>
                  </template>
                  <p v-else class="whitespace-pre-wrap text-ui text-ink-2">{{ entry.message.content }}</p>
                </template>
                <template v-else>
                  <p class="whitespace-pre-wrap break-words leading-6" :class="entry.message.status === 'failed' ? 'text-destructive' : 'text-ink'">
                    {{ entry.message.content }}
                  </p>
                  <SaveInspiration v-if="entry.message.status === 'complete'" :prompt="entry.message.content"
                    :source-text="state?.concept.sourceText" />
                </template>
              </div>
            </div>
          </template>
        </div>
      </div>

      <aside class="art-controls flex max-h-[55dvh] min-h-0 flex-col lg:max-h-none">
        <div class="art-options min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div v-if="referenceKey" class="flex items-center gap-2">
            <button type="button" class="shrink-0 overflow-hidden rounded-lg" aria-label="查看参考图" @click="openImage(referenceKey)">
              <img :src="referenceHref" alt="当前参考图" class="size-12 object-cover lg:size-20" />
            </button>
            <div class="flex flex-1 flex-wrap items-center gap-1" role="group" aria-label="生成方式">
              <Button v-for="option in (['edit','redraw'] as const)" :key="option" size="sm"
                :variant="imageMode === option ? 'secondary' : 'ghost'" :aria-pressed="imageMode === option"
                @click="imageMode = option">{{ methodLabel(option) }}</Button>
            </div>
            <Button size="xs" variant="ghost" @click="clearReference">清除</Button>
          </div>

          <div v-if="!previewOpen" class="art-input space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label for="art-composer" class="text-meta font-medium text-ink-2">写下感想或画面</label>
              <span class="text-meta text-ink-3">{{ draftConflict ? '本地草稿保留中' : '' }}</span>
            </div>
            <Textarea
              id="art-composer"
              :disabled="loading || !state || draftResolving"
              v-model="composer"
              rows="3"
              maxlength="12000"
              class="min-h-16 resize-y rounded-xl text-field lg:min-h-28"
              placeholder="例如：雨后旧车站，暖黄灯，人物背对镜头，远处有雾…"
            />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-1">
            <Button size="sm" variant="ghost" :aria-expanded="optionsOpen" @click="optionsOpen = !optionsOpen">
              {{ refine && !previewOpen ? 'AI 整理' : '原文' }} · {{ selectedServiceInfo?.label || '自动' }} · {{ candidateCount }} 张
              <ChevronDown class="size-4" />
            </Button>
            <PromptShelf @insert="insertPrompt" />
            <Button v-if="state?.branch.parentKey" size="xs" variant="ghost" @click="switchToImageBranch(state.branch.parentKey)">回到上一张</Button>
          </div>
          <div v-if="optionsOpen" class="grid gap-3">
            <Button v-if="settings?.textModelReady && !previewOpen" size="sm" variant="outline"
              :disabled="busy || hasPending || !composer.trim()" @click="optionsOpen = false; sendChat('prompt')">只整理提示词</Button>
            <div v-if="settings?.textModelReady && !previewOpen" class="flex gap-1" role="group" aria-label="提示词处理">
              <Button size="sm" :variant="refine ? 'secondary' : 'ghost'" :aria-pressed="refine" @click="refine = true">AI 整理</Button>
              <Button size="sm" :variant="refine ? 'ghost' : 'secondary'" :aria-pressed="!refine" @click="refine = false">原文出图</Button>
            </div>
            <div class="space-y-1.5">
              <div class="text-meta font-medium text-ink-2">候选数量</div>
              <div class="flex gap-1.5" role="group" aria-label="候选数量">
                <Button
                  v-for="amount in candidateOptions"
                  :key="amount"
                  size="sm"
                  :variant="candidateCount === amount ? 'default' : 'outline'"
                  :aria-pressed="candidateCount === amount"
                  @click="candidateCount = amount"
                >
                  {{ amount }} 张
                </Button>
              </div>
            </div>
            <div class="space-y-1.5">
              <div class="text-meta font-medium text-ink-2">生图引擎</div>
              <div class="flex flex-wrap gap-1.5" role="group" aria-label="生图引擎">
                <Button
                  size="sm"
                  :variant="selectedService === 'auto' ? 'default' : 'outline'"
                  :aria-pressed="selectedService === 'auto'"
                  @click="chooseService('auto')"
                >
                  自动
                </Button>
                <Button
                  v-for="service in settings?.services ?? []"
                  :key="service.id"
                  size="sm"
                  :variant="selectedService === service.id ? 'default' : 'outline'"
                  :aria-pressed="selectedService === service.id"
                  :disabled="!service.available"
                  :title="service.message"
                  @click="chooseService(service.id)"
                >
                  {{ service.label }}
                </Button>
              </div>
            </div>
          </div>
          <p v-if="serviceWarning" class="rounded-lg border border-line bg-side px-2.5 py-2 text-meta leading-5 text-ink-2">
            {{ serviceWarning }}
            <Button variant="link" size="sm" @click="goToSettings">前往设置</Button>
          </p>

          <div v-if="previewOpen" class="art-input space-y-2 rounded-2xl border border-line bg-side p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label for="art-preview-prompt" class="text-meta font-medium text-ink-2">本次实际提示词</label>
              <div class="flex gap-1">
                <Button size="xs" variant="ghost" @click="fillPreviewFromComposer">从输入框填入</Button>
                <Button size="xs" variant="ghost" @click="previewOpen = false">收起</Button>
              </div>
            </div>
            <Textarea
              id="art-preview-prompt"
              v-model="previewPrompt"
              rows="3"
              maxlength="12000"
              class="min-h-16 resize-y rounded-xl text-field lg:min-h-28"
              placeholder="这里是可以继续修改的完整提示词"
            />
            <p class="text-meta leading-5 text-ink-3">切换生图引擎或方式时，这段手改稿会保留。</p>
          </div>
        </div>
        <div class="art-actions flex shrink-0 gap-1 px-3 pb-3 sm:px-4 sm:pb-4">
          <Button v-if="previewOpen" class="w-full" size="lg" :disabled="!canGenerate" @click="submitGenerate">
            生成
          </Button>
          <template v-else>
            <Button v-if="settings?.textModelReady" variant="ghost" :disabled="busy || !state || hasPending || draftConflict" @click="sendChat('chat')">聊聊</Button>
            <Button v-if="!settings?.textModelReady" variant="ghost" @click="goToSettings">配置 AI 模型</Button>
            <Button
              v-if="!previewOpen && settings?.promptPreview"
              class="ml-auto"
              :disabled="busy || !state || hasPending || draftConflict || (!composer.trim() && !previewPrompt.trim())"
              @click="openPreview"
            >
              查看提示词
            </Button>
            <Button
              v-if="!previewOpen && settings && !settings.promptPreview"
              class="ml-auto"
              :disabled="!canGenerate"
              @click="submitGenerate"
            >
              {{ busy ? '提交中…' : '生成' }}
            </Button>
          </template>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
@media (width < 64rem) {
  [data-art-page] {
    container-type: size;
  }
}
@container (height < 490px) {
  header {
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: 0;
  }
  .art-empty {
    padding-block: 0;
  }
  .art-empty p + p {
    display: none;
  }
  .art-controls {
    max-height: min(60cqh, 12rem);
  }
  .art-options {
    display: flex;
    flex-direction: column;
    padding-block: 0.25rem;
  }
  .art-options > * {
    flex-shrink: 0;
    margin-block: 0;
  }
  .art-input {
    order: -1;
    padding-block: 0;
  }
  .art-input textarea {
    min-height: 2.75rem;
    max-height: 18cqh;
    resize: none;
  }
  .art-actions {
    padding-block: 0.25rem;
  }
}
</style>
