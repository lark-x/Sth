<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, ref, watch } from 'vue'
import { AlertCircle, ArrowDown, ArrowUpRight, Check, ChevronRight, Loader2, Paperclip, Plus, Send, Square, X } from '@lucide/vue'
import { ASSET_ACCEPT, assetContentHref } from '../api/assets'
import { Button } from '../components/ui/button'
import {
  STUDIO, clearStudioFocus, selectThread, sendChatMessage, startNewThread, stopStreaming, uploadStudioAttachment,
} from './store'
import type { StudioAttachment, StudioCanvasSection, StudioToolEvent } from './types'

defineProps<{ projectTitle?: string }>()
const emit = defineEmits<{ focusCanvasSection: [section: StudioCanvasSection, resourceId?: string] }>()

const starters = [
  '我想做一个温暖的东方河谷奇幻世界，帮我先定下世界观和视觉基调',
  '帮我设计一位性格倔强但心软的年轻主角，写出外貌约束和背景',
  '帮我起草第一章的第一幕，先铺陈人物初登场和环境氛围',
]

interface ComposerDraft { text: string; attachments: StudioAttachment[]; error: string; uploadError: string }
const newDraft = (): ComposerDraft => reactive({ text: '', attachments: [], error: '', uploadError: '' })
const composer = shallowRef(newDraft())
const drafts = new Map<string, ComposerDraft>()
const draftText = computed({ get: () => composer.value.text, set: value => { composer.value.text = value } })
const pendingAttachments = computed(() => composer.value.attachments)
const uploading = ref(false)
const sending = ref(false)
const dragDepth = ref(0)
const fileInput = ref<HTMLInputElement | null>(null)
const textInput = ref<HTMLTextAreaElement | null>(null)
const stream = ref<HTMLElement | null>(null)
const streamContent = ref<HTMLElement | null>(null)
const followLatest = ref(true)
const dismissedError = ref('')
let mounted = false
let scrollFrame = 0
let lastScrollTop = 0
let resizeObserver: ResizeObserver | undefined

const busy = computed(() => STUDIO.streaming || STUDIO.loadingThread || sending.value)
const canSend = computed(() => !busy.value && !uploading.value && !!(draftText.value.trim() || pendingAttachments.value.length))
const hasLiveMessage = computed(() => !!(STUDIO.streaming || STUDIO.streamingText || STUDIO.streamingTools.length))
const empty = computed(() => !STUDIO.activeThread?.messages.length && !hasLiveMessage.value && !STUDIO.loadingThread)
const modelNotice = computed(() => !!STUDIO.modelsState.error || (!STUDIO.modelsState.configured && !STUDIO.loadingModels))

// Only authored prose is rendered verbatim. Service diagnostics and action metadata
// fall back to readable copy when they contain implementation names or identifiers.
function readable(value: string | undefined | null, fallback: string): string {
  const text = value?.trim()
  if (!text || !/\p{Script=Han}/u.test(text)) return fallback
  if (/\b(?:revision|slug|json|[a-z][\w-]*(?:\.[a-z][\w-]*)+|[a-z]+_[\w-]+)\b|[a-f\d]{8}-[a-f\d-]{27,}|[a-f\d]{24,}/i.test(text)) return fallback
  return text
}

const errorText = computed(() => [
  STUDIO.threadError && readable(STUDIO.threadError, '暂时无法打开对话，请稍后重新选择对话。'),
  STUDIO.chatError && readable(STUDIO.chatError, '这次回复未能完成，请稍后再试。'),
  composer.value.error,
].filter(Boolean).join(' '))
watch(errorText, () => { dismissedError.value = '' })

const conversation = computed(() => {
  const messages = (STUDIO.activeThread?.messages ?? []).map(message => ({
    key: message.messageId, role: message.role, text: message.text,
    attachments: message.attachments ?? [], tools: message.toolEvents ?? [], live: false,
  }))
  if (hasLiveMessage.value) messages.push({
    key: 'live-assistant', role: 'assistant', text: STUDIO.streamingText,
    attachments: [], tools: STUDIO.streamingTools, live: true,
  })
  return messages
})

function toolStatus(tool: StudioToolEvent) { return tool.status ?? (tool.error ? 'error' : 'done') }
function toolLabel(tool: StudioToolEvent): string {
  const status = toolStatus(tool)
  const fallback = status === 'running' ? '正在整理画布' : status === 'error' ? '这一步尚未完成' : '已完成画布操作'
  return readable(tool.label, fallback)
}
function toolSummary(tool: StudioToolEvent): string {
  return readable(tool.summary || tool.error, toolStatus(tool) === 'error'
    ? '执行结果尚未确认，请查看画布后再继续。' : toolLabel(tool)).replaceAll('已挂载', '已添加')
}
function toolPreview(tool: StudioToolEvent): string {
  const text = tool.summary ? toolSummary(tool) : toolLabel(tool)
  return text.length > 64 ? `${text.slice(0, 64)}…` : text
}
function focusTool(tool: StudioToolEvent) {
  const update = tool.canvasUpdates?.[0]
  if (update && toolStatus(tool) === 'done') emit('focusCanvasSection', update.section, update.resourceId)
}
function isImage(attachment: StudioAttachment) {
  return attachment.kind !== 'audio' && (!attachment.contentType || attachment.contentType.startsWith('image/'))
}

function scheduleScroll(force = false, smooth = true) {
  if (!mounted || (!force && !followLatest.value)) return
  if (force) followLatest.value = true
  cancelAnimationFrame(scrollFrame)
  scrollFrame = requestAnimationFrame(() => {
    if (!stream.value || !followLatest.value) return
    stream.value.scrollTo({
      top: stream.value.scrollHeight,
      behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto',
    })
  })
}
function onScroll() {
  const element = stream.value
  if (!element) return
  const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 96
  if (nearBottom) followLatest.value = true
  else if (element.scrollTop < lastScrollTop) followLatest.value = false
  lastScrollTop = element.scrollTop
}
function onWheel(event: WheelEvent) {
  if (event.deltaY < 0) followLatest.value = false
}
function jumpToLatest() {
  scheduleScroll(true)
  stream.value?.focus({ preventScroll: true })
}

watch(() => [STUDIO.activeProjectId, STUDIO.activeThread?.threadId ?? ''] as const, (next, previous) => {
  // A first send may create its project and thread. Keep the next draft attached
  // to that same conversation while the store establishes its identity.
  const completingFirstSend = sending.value && STUDIO.streaming && !previous[1]
  if (completingFirstSend) drafts.delete(previous.join('/'))
  else {
    drafts.set(previous.join('/'), composer.value)
    composer.value = drafts.get(next.join('/')) ?? newDraft()
  }
  dragDepth.value = 0
  lastScrollTop = 0
  void nextTick(() => scheduleScroll(true, false))
})
watch(() => [
  STUDIO.activeThread?.messages.length, STUDIO.streaming, STUDIO.streamingText,
  ...STUDIO.streamingTools.map(tool => `${tool.status}:${tool.summary ?? ''}`), errorText.value,
], () => scheduleScroll(), { flush: 'post' })

onMounted(() => {
  mounted = true
  scheduleScroll(true, false)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => scheduleScroll())
    if (streamContent.value) resizeObserver.observe(streamContent.value)
    if (stream.value) resizeObserver.observe(stream.value)
  }
})
onBeforeUnmount(() => {
  mounted = false
  cancelAnimationFrame(scrollFrame)
  resizeObserver?.disconnect()
})

async function handleSend() {
  if (!canSend.value) return
  const source = composer.value
  const text = draftText.value
  const attachments = [...pendingAttachments.value]
  source.text = ''; source.attachments = []; source.error = ''
  sending.value = true
  scheduleScroll(true)
  textInput.value?.focus({ preventScroll: true })
  let saved = false
  try { saved = await sendChatMessage(text, attachments) }
  catch { source.error = '消息暂未确认送达，内容已保留，请稍后再试。' }
  finally {
    // Restore into the originating draft, even if the author changed threads or
    // started typing a follow-up. A saved message must never be restored/re-sent.
    if (!saved) {
      source.text = source.text ? `${text}${text ? '\n\n' : ''}${source.text}` : text
      const currentIds = new Set(source.attachments.map(attachment => attachment.assetId))
      source.attachments = [...attachments.filter(attachment => !currentIds.has(attachment.assetId)), ...source.attachments]
      source.error ||= '消息尚未确认送达，已保留在输入框中。'
    }
    sending.value = false
  }
}
function sendStarter(prompt: string) {
  if (busy.value || uploading.value) return
  if (draftText.value.trim() || pendingAttachments.value.length) {
    draftText.value = draftText.value ? `${draftText.value}\n${prompt}` : prompt
    textInput.value?.focus({ preventScroll: true })
    return
  }
  draftText.value = prompt
  void handleSend()
}
function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return
  event.preventDefault()
  void handleSend()
}
function changeThread(event: Event) {
  const threadId = (event.target as HTMLSelectElement).value
  if (!busy.value && threadId !== STUDIO.activeThread?.threadId) void selectThread(threadId)
}

async function uploadFiles(files: File[]) {
  if (!files.length || uploading.value || STUDIO.loadingThread) return
  const source = composer.value
  uploading.value = true
  source.uploadError = ''
  let failures = 0
  try {
    for (const file of files) {
      try {
        const attachment = await uploadStudioAttachment(file)
        if (!source.attachments.some(item => item.assetId === attachment.assetId)) source.attachments.push(attachment)
      } catch (error) {
        failures++
        source.uploadError = readable(error instanceof Error ? error.message : '', '参考图上传失败，请稍后重试。')
      }
    }
    if (failures > 1) source.uploadError = `${failures} 张参考图未能上传。${source.uploadError}`
  } finally { uploading.value = false }
}
function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  void uploadFiles(files)
}
function isFileDrag(event: DragEvent) { return event.dataTransfer?.types.includes('Files') ?? false }
function onDragEnter(event: DragEvent) {
  if (!isFileDrag(event)) return
  event.preventDefault()
  dragDepth.value++
}
function onDragOver(event: DragEvent) {
  if (!isFileDrag(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = uploading.value || STUDIO.loadingThread ? 'none' : 'copy'
}
function onDrop(event: DragEvent) {
  if (!isFileDrag(event)) return
  event.preventDefault()
  dragDepth.value = 0
  void uploadFiles(Array.from(event.dataTransfer?.files ?? []))
}
function removeAttachment(assetId: string) {
  composer.value.attachments = pendingAttachments.value.filter(attachment => attachment.assetId !== assetId)
}
</script>

<template>
  <section data-studio-chat-pane class="flex h-full min-h-0 min-w-0 flex-col bg-side/40" :aria-label="projectTitle ? `${projectTitle}的创作对话` : '创作对话'">
    <header class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
      <select
        v-if="STUDIO.threads.length" :value="STUDIO.activeThread?.threadId ?? ''"
        aria-label="选择对话" :disabled="busy"
        class="min-h-11 min-w-0 flex-1 truncate rounded-md border border-input bg-paper px-2 text-body text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45 disabled:opacity-50 sm:min-h-9 sm:text-ui coarse:min-h-11"
        @change="changeThread"
      >
        <option v-if="!STUDIO.activeThread" value="" disabled>{{ STUDIO.loadingThread ? '正在打开对话…' : '选择对话' }}</option>
        <option v-for="thread in STUDIO.threads" :key="thread.threadId" :value="thread.threadId">{{ thread.title || '未命名对话' }}</option>
      </select>
      <h2 v-else class="min-w-0 truncate text-ui font-medium text-ink-2">与 AI 一起创作</h2>
      <Button type="button" variant="outline" size="sm" class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" :disabled="!STUDIO.activeProjectId || busy" @click="startNewThread(STUDIO.activeProjectId)">
        <Plus class="size-4" aria-hidden="true" />新对话
      </Button>
    </header>

    <p v-if="modelNotice" role="status" class="shrink-0 border-b border-line px-4 py-3 text-meta leading-relaxed text-ink-2">
      AI 模型服务暂未就绪。{{ readable(STUDIO.modelsState.error, '请检查本机模型服务配置。') }}你仍可直接在画布中编辑内容。
    </p>

    <div ref="stream" tabindex="0" role="region" aria-label="对话记录" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/45" @scroll.passive="onScroll" @wheel.passive="onWheel">
      <div ref="streamContent" class="space-y-4">
        <p v-if="STUDIO.loadingThread && !STUDIO.streaming" role="status" class="flex items-center gap-2 py-4 text-ui text-ink-2">
          <Loader2 class="size-4 motion-safe:animate-spin" aria-hidden="true" />正在打开对话…
        </p>

        <div v-if="empty" class="mx-auto max-w-md space-y-5 py-6 sm:py-10">
          <div class="space-y-3">
            <h3 class="text-head font-medium leading-relaxed text-ink">聊聊你想写的故事，画布会跟着一起长出来</h3>
            <p class="text-ui leading-relaxed text-ink-2">描述世界氛围、人物性格，或直接让我帮你写一幕正文；需要参考图时直接开口说一声。</p>
          </div>
          <div class="space-y-2">
            <Button v-for="prompt in starters" :key="prompt" data-starter-prompt type="button" variant="outline" class="h-auto min-h-11 w-full justify-start whitespace-normal rounded-lg border-line bg-paper p-3 text-left text-ui font-normal leading-relaxed transition-colors hover:border-ink-2 sm:h-auto" :disabled="busy || uploading" @click="sendStarter(prompt)">{{ prompt }}</Button>
          </div>
        </div>

        <article v-for="message in conversation" :key="message.key" :aria-label="message.role === 'user' ? '你的消息' : 'AI 的回复'" :data-streaming-assistant="message.live || undefined" :class="message.role === 'user' ? 'ml-8 space-y-2.5 rounded-lg border border-line bg-paper px-3.5 py-2.5' : 'mr-4 space-y-2.5'">
          <div v-if="message.role === 'assistant' && message.tools.length" class="space-y-2">
            <details v-for="(tool, index) in message.tools" :key="tool.id ?? tool.toolCallId ?? index" class="group rounded-md border border-line bg-paper text-meta text-ink" :data-tool-status="toolStatus(tool)">
              <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-2.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-9 coarse:min-h-11" @click="focusTool(tool)">
                <Loader2 v-if="toolStatus(tool) === 'running'" class="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                <AlertCircle v-else-if="toolStatus(tool) === 'error'" class="size-4 shrink-0 text-brand" aria-hidden="true" />
                <Check v-else class="size-4 shrink-0" aria-hidden="true" />
                <span class="sr-only">{{ toolStatus(tool) === 'running' ? '进行中：' : toolStatus(tool) === 'error' ? '未完成：' : '已完成：' }}</span>
                <span class="min-w-0 flex-1 break-words">{{ toolPreview(tool) }}</span>
                <ChevronRight class="size-3.5 shrink-0 text-ink-2 group-open:rotate-90" aria-hidden="true" />
              </summary>
              <div class="space-y-2 border-t border-line px-3 py-2.5">
                <p class="whitespace-pre-wrap break-words leading-relaxed text-ink-2">{{ toolSummary(tool) }}</p>
                <Button v-if="tool.canvasUpdates?.[0] && toolStatus(tool) === 'done'" type="button" variant="outline" size="sm" class="min-h-11 text-meta sm:min-h-9 coarse:min-h-11" @click="focusTool(tool)">在画布中查看<ArrowUpRight class="size-3.5" aria-hidden="true" /></Button>
              </div>
            </details>
          </div>
          <p v-if="message.text" class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink">{{ message.text }}<span v-if="message.live && STUDIO.streaming" aria-hidden="true" class="ml-1 inline-block h-3.5 w-0.5 bg-ink align-middle motion-safe:animate-pulse" /></p>
          <p v-else-if="message.live && STUDIO.streaming && !message.tools.length" class="flex items-center gap-2 text-ui text-ink-2"><Loader2 class="size-4 motion-safe:animate-spin" aria-hidden="true" />正在思考与整理画布…</p>
          <ul v-if="message.attachments.length" aria-label="消息附件" class="grid grid-cols-2 gap-2">
            <li v-for="(attachment, index) in message.attachments" :key="`${attachment.assetId}-${index}`" class="min-w-0">
              <a :href="assetContentHref(attachment.assetId)" target="_blank" rel="noopener noreferrer" :aria-label="`打开${attachment.name || '参考素材'}（新窗口）`" :title="attachment.name || '参考素材'" class="flex min-h-11 items-center rounded-md border border-line bg-paper outline-none focus-visible:ring-2 focus-visible:ring-ring/45">
                <img v-if="isImage(attachment)" :src="assetContentHref(attachment.assetId)" :alt="attachment.name || '参考图'" loading="lazy" decoding="async" width="160" height="112" class="h-28 w-full rounded-md object-contain" />
                <span v-else class="break-words p-3 text-meta text-ink-2">{{ attachment.name || '查看附件' }}</span>
              </a>
            </li>
          </ul>
        </article>

        <div v-if="errorText && dismissedError !== errorText" role="alert" class="flex items-start gap-2 rounded-md border border-brand/40 bg-paper px-3.5 py-2.5 text-ui text-brand">
          <p class="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed">{{ errorText }}</p>
          <Button type="button" variant="ghost" size="sm" aria-label="关闭错误提示" class="min-h-11 text-meta sm:min-h-9 coarse:min-h-11" @click="dismissedError = errorText">关闭</Button>
        </div>
      </div>
    </div>

    <div v-if="!followLatest && conversation.length" class="flex shrink-0 justify-center pb-2">
      <Button type="button" variant="outline" size="sm" class="min-h-11 text-meta sm:min-h-9 coarse:min-h-11" @click="jumpToLatest"><ArrowDown class="size-3.5" aria-hidden="true" />回到最新消息</Button>
    </div>
    <p class="sr-only" role="status" aria-live="polite">{{ STUDIO.streaming ? 'AI 正在回复' : '可以继续发送消息' }}</p>

    <form class="shrink-0 space-y-2.5 border-t border-line bg-paper p-3" :class="{ 'ring-2 ring-inset ring-ring/45': dragDepth > 0 }" aria-label="发送创作消息" @submit.prevent="handleSend" @dragenter="onDragEnter" @dragover="onDragOver" @dragleave="dragDepth = Math.max(0, dragDepth - 1)" @drop="onDrop">
      <div v-if="STUDIO.focus" data-focus-chip class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-side py-1 pl-3 pr-1 text-meta text-ink">
        <span class="min-w-0 break-words">围绕「{{ STUDIO.focus.label }}」聊</span>
        <Button type="button" variant="ghost" size="icon" aria-label="取消聚焦上下文" title="取消聚焦上下文" class="min-h-11 min-w-11 rounded-full sm:min-h-9 sm:min-w-9 coarse:min-h-11 coarse:min-w-11" @click="clearStudioFocus"><X class="size-3.5" aria-hidden="true" /></Button>
      </div>
      <ul v-if="pendingAttachments.length" aria-label="待发送的参考图" class="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
        <li v-for="attachment in pendingAttachments" :key="attachment.assetId" class="flex items-center gap-1 rounded-md border border-line bg-side p-1" :title="attachment.name || '参考图'">
          <img :src="assetContentHref(attachment.assetId)" :alt="attachment.name || '待发送的参考图'" width="48" height="48" class="size-12 rounded object-cover" />
          <Button type="button" variant="ghost" size="icon" :aria-label="`移除${attachment.name || '参考图'}`" :title="`移除${attachment.name || '参考图'}`" class="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 coarse:min-h-11 coarse:min-w-11" @click="removeAttachment(attachment.assetId)"><X class="size-3.5" aria-hidden="true" /></Button>
        </li>
      </ul>
      <p v-if="composer.uploadError" role="alert" class="text-meta leading-relaxed text-brand">{{ composer.uploadError }}</p>
      <p v-if="dragDepth > 0" role="status" class="text-meta text-ink-2">{{ uploading ? '请等待当前参考图上传完成' : '松开以添加参考图' }}</p>
      <textarea ref="textInput" v-model="draftText" data-studio-composer aria-label="告诉 AI 你想创作的内容" :disabled="STUDIO.loadingThread" rows="3" placeholder="聊聊世界观、角色、剧情，或说“帮我画一张角色参考图”…（Enter 发送，Shift+Enter 换行）" class="block min-h-24 w-full resize-none rounded-lg border border-input bg-paper px-3 py-2.5 text-body leading-relaxed text-ink outline-none placeholder:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring/45 disabled:opacity-50 sm:text-ui" @keydown="onComposerKeydown" />
      <input ref="fileInput" type="file" :accept="ASSET_ACCEPT.image" multiple tabindex="-1" aria-label="选择参考图" class="sr-only" :disabled="uploading || STUDIO.loadingThread" @change="onFileChange" />
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <Button type="button" variant="ghost" size="sm" aria-label="添加参考图" class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" :disabled="uploading || STUDIO.loadingThread" @click="fileInput?.click()"><Loader2 v-if="uploading" class="size-4 motion-safe:animate-spin" aria-hidden="true" /><Paperclip v-else class="size-4" aria-hidden="true" />{{ uploading ? '上传中…' : '添加参考图' }}</Button>
          <span class="hidden text-meta text-ink-2 sm:inline">Enter 发送</span>
        </div>
        <Button v-if="STUDIO.streaming" data-stop-streaming type="button" variant="outline" class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @click="stopStreaming"><Square class="size-3.5" aria-hidden="true" />停止生成</Button>
        <Button v-else data-send-chat type="submit" variant="default" class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" :disabled="!canSend"><Send class="size-4" aria-hidden="true" />发送</Button>
      </div>
    </form>
  </section>
</template>
