import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useVisit } from '../layouts/visits'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { useRouter } from '../navigation/context'
import type { ArtSource } from '../navigation/art-source'
import {
  friendlyError,
  generateArt,
  imageHrefFor,
  openArtBranch,
  readArtBranch,
  readArtSettings,
  retryArtGroup,
  saveArtDraft,
  sendArtChat,
  type ArtBranchState,
  type ArtCandidateCount,
  type ArtGroup,
  type ArtMethod,
  type ArtServiceId,
  type ArtSettings,
} from './api'
import {
  readLocalDraft,
  readLocalPreview,
  removeLocalDraftIfMatch,
  writeLocalDraft,
  writeLocalPreview,
} from './draft'

export interface ArtStudioProps {
  imageKey?: string
  initialText?: string
  branchId?: string
  origin?: ArtSource
}

export interface ArtStudioCallbacks {
  getMessagesEl: () => HTMLElement | null
  onBranch: (id: string) => void
  onBack: () => void
  onOpenImage: (key: string) => void
}

export function deriveArtMethod(referenceKey: string | undefined, imageMode: 'edit' | 'redraw'): ArtMethod {
  if (!referenceKey) return 'generate'
  return imageMode
}

export function isArtServiceSupported(
  settings: ArtSettings | null,
  selectedService: 'auto' | ArtServiceId,
  method: ArtMethod,
): boolean {
  const services = settings?.services ?? []
  const candidates = selectedService === 'auto'
    ? services
    : services.filter(item => item.id === selectedService)
  return candidates.some(item => item.available && item.capabilities[method])
}

export function formatArtCompactOptionsLabel(
  refine: boolean,
  previewOpen: boolean,
  comfyAvailable: boolean,
  selectedService: 'auto' | ArtServiceId,
  selectedServiceLabel: string | undefined,
  candidateCount: ArtCandidateCount,
): string {
  const parts = [refine && !previewOpen ? 'AI 整理' : '原文']
  if (comfyAvailable && selectedService !== 'auto' && selectedServiceLabel) {
    parts.push(selectedServiceLabel)
  }
  parts.push(`${candidateCount} 张`)
  return parts.join(' · ')
}

export function useArtStudio(props: ArtStudioProps, callbacks: ArtStudioCallbacks) {
  const { navigate } = useRouter()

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
  const refiningMessageId = ref('')
  const promptJob = ref<string>()
  const activeGeneration = ref<{ groupId: string; branchId: string; token: number } | null>(null)
  const draftConflict = ref(false)
  const draftResolving = ref(false)
  const optionsOpen = ref(false)
  const refine = ref(false)

  let restoredMessageScroll = false
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let draftSuppressed = false
  let interactionToken = 0
  let saving = Promise.resolve()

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
  const currentMethod = computed<ArtMethod>(() => deriveArtMethod(referenceKey.value, imageMode.value))
  const referenceHref = computed(() => {
    if (!referenceKey.value) return ''
    const branch = state.value?.branch
    if (branch?.imageKey === referenceKey.value && branch.href) return branch.href
    return imageHrefFor(referenceKey.value)
  })
  const selectedServiceInfo = computed(() =>
    selectedService.value === 'auto' ? null : settings.value?.services.find(item => item.id === selectedService.value) ?? null,
  )
  const compactOptionsLabel = computed(() =>
    formatArtCompactOptionsLabel(
      refine.value,
      previewOpen.value,
      comfyAvailable.value,
      selectedService.value,
      selectedServiceInfo.value?.label,
      candidateCount.value,
    ),
  )
  const serviceSupported = computed(() =>
    isArtServiceSupported(settings.value, selectedService.value, currentMethod.value),
  )
  const serviceWarning = computed(() => {
    if (!settings.value) return '正在读取生图配置…'
    if (serviceSupported.value) return ''
    if (selectedServiceInfo.value) {
      if (!selectedServiceInfo.value.available) return selectedServiceInfo.value.message
      return `${selectedServiceInfo.value.label} 不支持当前方式，请切换通道或改用按词重画。`
    }
    return '当前没有可用生图模型，请先前往「AI 模型」配置。'
  })
  const hasPending = computed(() => {
    if (!state.value) return false
    return state.value.messages.some(message => message.status === 'pending')
      || state.value.groups.some(group => group.status === 'queued' || group.status === 'running')
  })
  const canGenerate = computed(() => {
    if (!state.value || !settings.value || busy.value || draftConflict.value || hasPending.value || !serviceSupported.value) return false
    return Boolean((previewOpen.value ? previewPrompt.value : composer.value).trim())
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

  function scrollToBottom() {
    const element = callbacks.getMessagesEl()
    if (!element) return
    element.scrollTop = element.scrollHeight
  }

  function schedulePoll() {
    if (pollTimer) clearTimeout(pollTimer)
    if (disposed || !hasPending.value) return
    pollTimer = setTimeout(() => { void refreshBranch() }, 1_000)
  }

  async function applyBranch(next: ArtBranchState, options: { preserveComposer?: boolean; preservePreview?: boolean } = {}) {
    draftSuppressed = true
    state.value = next
    const { branchId } = next.branch
    callbacks.onBranch(branchId)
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
        : await generateArt({
            branchId,
            prompt,
            ...options,
            thought: original,
            promptJob: previewOpen.value ? promptJob.value : undefined,
          })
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
    callbacks.onBack()
  }

  function openImage(key: string | undefined) {
    if (!key) return
    callbacks.onOpenImage(key)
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
      if (latest && ['queued', 'running'].includes(latest.status)) {
        activeGeneration.value = { groupId: latest.groupId, branchId: next.branch.branchId, token: interactionToken }
      }
      if (latest?.count === 1 && latest.status === 'succeeded' && latest.items[0]?.imageKey) {
        referenceKey.value = latest.items[0].imageKey
        imageMode.value = 'edit'
      }
      if (props.initialText && !composer.value.trim()) composer.value = props.initialText
      const savedPosition = sessionStorage.getItem('sth.art.scroll.' + next.branch.branchId)
      if (savedPosition !== null) {
        restoredMessageScroll = true
        await nextTick()
        const messagesEl = callbacks.getMessagesEl()
        if (messagesEl) messagesEl.scrollTop = Number(savedPosition) || 0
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
      const messagesEl = callbacks.getMessagesEl()
      if (messagesEl) sessionStorage.setItem('sth.art.scroll.' + state.value.branch.branchId, String(messagesEl.scrollTop))
      void persistDraftNow()
    }
  })

  return {
    state,
    settings,
    loading,
    busy,
    polling,
    error,
    notice,
    composer,
    previewPrompt,
    previewOpen,
    referenceKey,
    imageMode,
    selectedService,
    candidateCount,
    draftConflict,
    draftResolving,
    optionsOpen,
    refine,
    comfyAvailable,
    serviceSegOptions,
    timeline,
    referenceHref,
    compactOptionsLabel,
    serviceSupported,
    serviceWarning,
    hasPending,
    canGenerate,
    goToSettings,
    dismissMobileKeyboard,
    serviceLabel,
    methodLabel,
    resolveDraftConflict,
    refreshBranch,
    sendChat,
    submitGenerate,
    insertPrompt,
    openPreview,
    fillPreviewFromComposer,
    chooseService,
    switchToImageBranch,
    useAsReference,
    clearReference,
    retry,
    goBack,
    openImage,
  }
}
