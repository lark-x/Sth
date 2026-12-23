<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { ExclamationCircleIcon as AlertCircle, BookmarkIcon as BookmarkPlus, CheckIcon as Check, PhotoIcon as ImageIcon, ArrowPathIcon as LoaderCircle, HandThumbDownIcon as ThumbsDown } from '@heroicons/vue/24/outline'
import { AtelierSegmented, type SegmentOption } from '../components/atelier'
import { Button } from '../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip'
import { useSheetDrag } from '../lib/sheet-drag'
import { friendlyError } from './api'
import {
  buildFailureSnapshot,
  defaultFailureInput,
  failureCaseTitle,
  MAX_FAILURE_SNAPSHOT,
  type PromptDetail,
} from './inspiration'
import { writeWithRecovery, type PendingWrite } from './pending-write'

type Mode = 'prompt' | 'failure'
type Step = 'form' | 'confirm' | 'done'
type CaseSplit = 'tuning' | 'review'

interface ImportedCase {
  caseId: string
  title: string
}

const props = withDefaults(defineProps<{
  prompt: string
  imageKey?: string
  sourceText?: string
  imageHref?: string
}>(), {
  imageKey: '',
  sourceText: '',
  imageHref: '',
})

const splitOptions: SegmentOption<CaseSplit>[] = [
  { value: 'tuning', label: '调优集' },
  { value: 'review', label: '独立复查集' },
]

const open = ref(false)
const mode = ref<Mode>('prompt')
const step = ref<Step>('form')
const busy = ref(false)
const error = ref('')
const returnFocus = ref<HTMLElement | null>(null)

const promptTitle = ref('')
const promptNote = ref('')
const savedText = ref('')
const selectionStart = ref(0)
const selectionEnd = ref(0)
const promptPending = ref<PendingWrite | null>(null)
const savedPromptTitle = ref('')
const savedPromptVersion = ref(1)

const failureTitle = ref('')
const failureInput = ref('')
const expected = ref('')
const forbidden = ref('')
const split = ref<CaseSplit>('tuning')
const failurePending = ref<PendingWrite | null>(null)
const importedCaseTitle = ref('')
const importedCaseId = ref('')

const failureFormAnchor = ref<HTMLElement | null>(null)
const confirmHeading = ref<HTMLElement | null>(null)
const doneHeading = ref<HTMLElement | null>(null)

let disposed = false

const selectedSlice = computed(() => {
  const start = Math.max(0, Math.min(props.prompt.length, selectionStart.value))
  const end = Math.max(start, Math.min(props.prompt.length, selectionEnd.value))
  return props.prompt.slice(start, end)
})

const hasSelection = computed(() => selectedSlice.value.trim().length > 0)
const hasPreviewMaterial = computed(() => Boolean(
  props.prompt.trim() || props.sourceText?.trim() || props.imageKey || props.imageHref,
))
const snapshot = computed(() => buildFailureSnapshot({
  prompt: props.prompt,
  sourceText: props.sourceText,
  imageKey: props.imageKey,
  imageHref: props.imageHref,
}))

const dialogTitle = computed(() => {
  if (mode.value === 'prompt') return step.value === 'done' ? '已存入提示词库' : '存入提示词库'
  if (step.value === 'done') return '已导入失败案例'
  if (step.value === 'confirm') return '确认导入失败案例'
  return '标记不满意'
})

const dialogDescription = computed(() => {
  if (mode.value === 'prompt') {
    return step.value === 'done'
      ? '这段提示词已保存为新的启用版本。'
      : '从实际提示词中选取全文或片段，填写名称与用途。'
  }
  if (step.value === 'done') return '来源、提示词与图片快照已保留，案例状态为启用。'
  if (step.value === 'confirm') return '请核对来源快照、固定输入与判定条件，确认后才写入失败案例。'
  return '保留来源选段、实际提示词与当前图，填写期望与禁项后导入。'
})

const canSavePrompt = computed(() => !busy.value && Boolean(promptTitle.value.trim() && savedText.value.trim()))
const canPreviewFailure = computed(() => !busy.value
  && hasPreviewMaterial.value
  && Boolean(failureTitle.value.trim() && failureInput.value.trim())
  && Boolean(expected.value.trim() || forbidden.value.trim()))

function captureSelection(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLTextAreaElement)) return
  selectionStart.value = target.selectionStart ?? 0
  selectionEnd.value = target.selectionEnd ?? 0
}

function resetPromptForm() {
  promptTitle.value = ''
  promptNote.value = ''
  savedText.value = props.prompt
  selectionStart.value = 0
  selectionEnd.value = 0
  error.value = ''
  step.value = 'form'
}

function resetFailureForm() {
  failureTitle.value = failureCaseTitle(props.prompt, props.sourceText)
  failureInput.value = defaultFailureInput(props.prompt, props.sourceText)
  expected.value = ''
  forbidden.value = ''
  split.value = 'tuning'
  error.value = ''
  step.value = 'form'
}

function rememberTrigger(event: MouseEvent) {
  returnFocus.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
}

function openPromptSave(event: MouseEvent) {
  rememberTrigger(event)
  mode.value = 'prompt'
  resetPromptForm()
  open.value = true
}

function openFailure(event: MouseEvent) {
  rememberTrigger(event)
  mode.value = 'failure'
  resetFailureForm()
  open.value = true
}

function setOpen(value: boolean) {
  const wasOpen = open.value
  open.value = value
  if (!value && wasOpen) {
    const target = returnFocus.value
    returnFocus.value = null
    void nextTick(() => {
      if (target?.isConnected) target.focus({ preventScroll: true })
    })
  }
}

function closeDialog() {
  setOpen(false)
}

function useFullPrompt() {
  savedText.value = props.prompt
  error.value = ''
}

function useSelectedPrompt() {
  if (!hasSelection.value) {
    error.value = '先在提示词中选中一段文字。'
    return
  }
  savedText.value = selectedSlice.value
  error.value = ''
}

function setSplit(value: CaseSplit) {
  split.value = value
}

async function savePrompt() {
  if (busy.value) return
  error.value = ''
  const title = promptTitle.value.trim()
  const text = savedText.value.trim()
  const note = promptNote.value.trim()
  if (!title) {
    error.value = '请填写名称。'
    return
  }
  if (!text) {
    error.value = '请选择或填写要保存的内容。'
    return
  }
  if (title.length > 200 || text.length > 40_000 || note.length > 2_000) {
    error.value = '内容超过长度限制，请缩短后再保存。'
    return
  }

  busy.value = true
  try {
    const saved = await writeWithRecovery<PromptDetail>('lab.prompts.save', {
      title,
      system: '',
      template: text,
      variables: [],
      ...(note ? { note } : {}),
    }, promptPending.value, value => { promptPending.value = value })
    if (disposed) return
    savedPromptTitle.value = saved.title
    savedPromptVersion.value = saved.activeVersion
    step.value = 'done'
    void nextTick(() => doneHeading.value?.focus({ preventScroll: true }))
  } catch (cause) {
    if (!disposed) error.value = friendlyError(cause)
  } finally {
    if (!disposed) busy.value = false
  }
}

function toFailureConfirm() {
  if (busy.value) return
  error.value = ''
  const title = failureTitle.value.trim()
  const input = failureInput.value.trim()
  const expectedText = expected.value.trim()
  const forbiddenText = forbidden.value.trim()
  if (!hasPreviewMaterial.value) {
    error.value = '请至少提供提示词、来源文字或当前图。'
    return
  }
  if (!title) {
    error.value = '请填写案例名称。'
    return
  }
  if (!input) {
    error.value = '请填写固定输入。'
    return
  }
  if (!expectedText && !forbiddenText) {
    error.value = '至少填写一项期望或禁项。'
    return
  }
  if (title.length > 200 || input.length > 20_000 || expectedText.length > 4_000 || forbiddenText.length > 4_000) {
    error.value = '内容超过长度限制，请缩短后再继续。'
    return
  }
  step.value = 'confirm'
  void nextTick(() => confirmHeading.value?.focus({ preventScroll: true }))
}

function backToFailureForm() {
  error.value = ''
  step.value = 'form'
  void nextTick(() => failureFormAnchor.value?.focus({ preventScroll: true }))
}

async function importFailure() {
  if (busy.value) return
  error.value = ''
  const title = failureTitle.value.trim()
  const input = failureInput.value.trim()
  const expectedText = expected.value.trim()
  const forbiddenText = forbidden.value.trim()
  if (!title || !input || (!expectedText && !forbiddenText)) {
    step.value = 'form'
    error.value = '请补全案例名称、固定输入，以及至少一项期望或禁项。'
    return
  }
  if (title.length > 200 || input.length > 20_000 || expectedText.length > 4_000 || forbiddenText.length > 4_000) {
    error.value = '内容超过长度限制，请返回修改。'
    return
  }

  busy.value = true
  try {
    const saved = await writeWithRecovery<ImportedCase>('lab.cases.import_failure', {
      title,
      input,
      expected: expectedText,
      forbidden: forbiddenText,
      allowedActions: '',
      split: split.value,
      sourceSnapshot: snapshot.value.text,
    }, failurePending.value, value => { failurePending.value = value })
    if (disposed) return
    importedCaseTitle.value = saved.title
    importedCaseId.value = saved.caseId
    step.value = 'done'
    void nextTick(() => doneHeading.value?.focus({ preventScroll: true }))
  } catch (cause) {
    if (!disposed) error.value = friendlyError(cause)
  } finally {
    if (!disposed) busy.value = false
  }
}

onBeforeUnmount(() => {
  disposed = true
})

const sheetDrag = useSheetDrag({
  onClose: () => setOpen(false),
  disabled: () => busy.value,
})
</script>

<template>
  <div class="inline-flex flex-wrap items-center gap-1">
    <Tooltip>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-9 min-h-9 coarse:h-9 min-w-9 rounded-full px-2 text-ink-3 hover:bg-chip hover:text-ink active:bg-chip sm:h-8 sm:min-h-8 sm:min-w-0 sm:px-2.5"
          aria-label="存入提示词库"
          aria-haspopup="dialog"
          :aria-expanded="open && mode === 'prompt'"
          @click.stop="openPromptSave"
        >
          <BookmarkPlus class="size-4" aria-hidden="true" />
          <span class="hidden sm:inline">存入提示词库</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>存入提示词库</TooltipContent>
    </Tooltip>

    <Tooltip>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-9 min-h-9 coarse:h-9 min-w-9 rounded-full px-2 text-ink-3 hover:bg-chip hover:text-ink active:bg-chip sm:h-8 sm:min-h-8 sm:min-w-0 sm:px-2.5"
          aria-label="标记不满意"
          aria-haspopup="dialog"
          :aria-expanded="open && mode === 'failure'"
          @click.stop="openFailure"
        >
          <ThumbsDown class="size-4" aria-hidden="true" />
          <span class="hidden sm:inline">标记不满意</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>标记不满意</TooltipContent>
    </Tooltip>

    <Dialog :open="open" @update:open="setOpen">
      <DialogContent
        class="mobile-sheet flex max-h-[88dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-2xl md:rounded-2xl md:border md:border-line md:bg-paper"
        :aria-busy="busy"
        @touchstart.passive="sheetDrag.onTouchStart"
        @touchmove="sheetDrag.onTouchMove"
        @touchend="sheetDrag.onTouchEnd()"
        @touchcancel="sheetDrag.onTouchCancel"
        @pointer-down-outside="event => { if (busy) event.preventDefault() }"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <DialogHeader class="border-b border-line px-5 py-3 pr-12 text-left">
            <DialogTitle>{{ dialogTitle }}</DialogTitle>
            <DialogDescription>{{ dialogDescription }}</DialogDescription>
          </DialogHeader>
        </div>
        <div class="scroll-sth min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6">

        <div v-if="error" role="alert" class="flex items-start gap-2 rounded-xl bg-side px-3 py-2 text-meta text-brand">
          <AlertCircle class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words">{{ error }}</span>
        </div>

        <div v-if="step === 'done'" class="space-y-4">
          <div class="flex items-start gap-3 rounded-xl border border-line bg-side p-4">
            <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-chip text-ink-2">
              <Check class="size-4" aria-hidden="true" />
            </span>
            <div class="min-w-0">
              <h3 ref="doneHeading" tabindex="-1" class="break-words text-ui font-semibold text-ink outline-none">
                {{ mode === 'prompt' ? `已存入「${savedPromptTitle}」` : `已导入「${importedCaseTitle}」` }}
              </h3>
              <p class="mt-1 break-all text-meta text-ink-3">
                {{ mode === 'prompt'
                  ? `当前启用第 ${savedPromptVersion} 版，可直接从提示词库引用。`
                  : `案例编号 ${importedCaseId}，已按失败来源保留。` }}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" @click="closeDialog">完成</Button>
          </DialogFooter>
        </div>

        <div v-else-if="mode === 'prompt'" class="space-y-4">
          <div class="space-y-2">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <span class="text-meta font-medium text-ink-2">实际提示词</span>
              <span class="text-cap text-ink-3">{{ hasSelection ? `已选 ${selectedSlice.length} 字` : '可直接选中一段文字' }}</span>
            </div>
            <Textarea
              :model-value="props.prompt"
              readonly
              class="min-h-28 font-mono"
              aria-label="实际提示词"
              @select="captureSelection"
            />
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-7" @click="useFullPrompt">使用全文</Button>
              <Button type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-7" :disabled="!hasSelection" @click="useSelectedPrompt">
                取用所选
              </Button>
            </div>
          </div>

          <form class="space-y-4" @submit.prevent="savePrompt">
            <label class="block space-y-1.5">
              <span class="text-meta font-medium text-ink-2">名称</span>
              <Input v-model="promptTitle" maxlength="200" placeholder="例如：雨夜渡口 · 低机位" />
            </label>
            <label class="block space-y-1.5">
              <span class="text-meta font-medium text-ink-2">用途 / 说明</span>
              <Input v-model="promptNote" maxlength="2000" placeholder="例如：人物、画风、镜头；留作版本说明" />
            </label>
            <label class="block space-y-1.5">
              <span class="text-meta font-medium text-ink-2">保存内容</span>
              <Textarea v-model="savedText" class="min-h-32 font-mono" maxlength="40000" />
              <span class="block text-meta text-ink-3">可继续修改；保存后成为第 1 版并立即启用。</span>
            </label>
            <p v-if="promptPending && !busy" class="text-meta text-ink-3">
              上次保存结果未确认，再次保存会先核对回执，不会重复创建。
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" @click="closeDialog">取消</Button>
              <Button type="submit" :disabled="!canSavePrompt">
                <LoaderCircle v-if="busy" class="size-3.5 animate-spin" aria-hidden="true" />
                <BookmarkPlus v-else class="size-3.5" aria-hidden="true" />
                {{ busy ? '保存中…' : '保存到提示词库' }}
              </Button>
            </DialogFooter>
          </form>
        </div>

        <div v-else-if="mode === 'failure' && step === 'form'" class="space-y-4">
          <div class="space-y-2">
            <p class="text-meta font-medium text-ink-2">来源预览</p>
            <div class="max-h-52 space-y-3 overflow-y-auto rounded-xl border border-line bg-side p-3">
              <div v-if="props.sourceText?.trim()">
                <p class="text-cap font-semibold text-ink-3">来源选段</p>
                <p class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ props.sourceText }}</p>
              </div>
              <div v-if="props.prompt.trim()">
                <p class="text-cap font-semibold text-ink-3">实际提示词</p>
                <p class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ props.prompt }}</p>
              </div>
              <div v-if="props.imageHref || props.imageKey">
                <p class="text-cap font-semibold text-ink-3">当前图</p>
                <img
                  v-if="props.imageHref"
                  :src="props.imageHref"
                  :alt="props.imageKey ? `当前图 ${props.imageKey}` : '当前图'"
                  class="mt-2 max-h-40 w-auto max-w-full rounded-lg bg-paper object-contain"
                />
                <p v-if="props.imageKey" class="mt-1 break-all text-cap text-ink-3">{{ props.imageKey }}</p>
              </div>
              <p v-if="!hasPreviewMaterial" class="text-ui text-ink-3">没有可预览的来源材料，请至少提供提示词、来源文字或当前图。</p>
            </div>
            <p v-if="snapshot.truncated" class="text-cap text-ink-3">
              来源快照最多保存 {{ MAX_FAILURE_SNAPSHOT.toLocaleString() }} 字符，过长部分会截断。
            </p>
          </div>

          <form ref="failureFormAnchor" tabindex="-1" class="space-y-4 outline-none" @submit.prevent="toFailureConfirm">
            <label class="block space-y-1.5">
              <span class="text-meta font-medium text-ink-2">案例名称</span>
              <Input v-model="failureTitle" maxlength="200" placeholder="例如：空渡口不应出现行人" />
            </label>
            <label class="block space-y-1.5">
              <span class="text-meta font-medium text-ink-2">固定输入</span>
              <Textarea v-model="failureInput" class="min-h-28" maxlength="20000" placeholder="测试时原样交给模型的内容。" />
            </label>
            <div class="grid gap-4 sm:grid-cols-2">
              <label class="block space-y-1.5">
                <span class="text-meta font-medium text-ink-2">期望</span>
                <Textarea v-model="expected" class="min-h-24" maxlength="4000" placeholder="例如：保留暖灯和渡口构图。" />
              </label>
              <label class="block space-y-1.5">
                <span class="text-meta font-medium text-ink-2">禁项</span>
                <Textarea v-model="forbidden" class="min-h-24" maxlength="4000" placeholder="例如：画面中出现人物。" />
              </label>
            </div>
            <div>
              <span class="mb-1.5 block text-meta font-medium text-ink-2">归属</span>
              <AtelierSegmented
                :model-value="split"
                :options="splitOptions"
                aria-label="案例归属"
                full-width
                @update:model-value="setSplit"
              />
            </div>
            <p v-if="failurePending && !busy" class="text-meta text-ink-3">
              上次导入结果未确认，再次确认会先核对回执，不会重复创建。
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" @click="closeDialog">取消</Button>
              <Button type="submit" :disabled="!canPreviewFailure">
                <ImageIcon class="size-3.5" aria-hidden="true" />
                预览并确认
              </Button>
            </DialogFooter>
          </form>
        </div>

        <div v-else-if="mode === 'failure' && step === 'confirm'" class="space-y-4">
          <h3 ref="confirmHeading" tabindex="-1" class="text-head font-semibold text-ink outline-none">确认导入失败案例</h3>

          <div class="space-y-3 rounded-xl border border-line bg-side p-3">
            <div v-if="props.imageHref || props.imageKey" class="flex items-start gap-3">
              <img
                v-if="props.imageHref"
                :src="props.imageHref"
                :alt="props.imageKey ? `当前图 ${props.imageKey}` : '当前图'"
                class="size-20 shrink-0 rounded-lg bg-paper object-cover"
              />
              <div class="min-w-0">
                <p class="text-cap font-semibold text-ink-3">当前图</p>
                <p v-if="props.imageKey" class="mt-1 break-all text-meta text-ink-2">{{ props.imageKey }}</p>
              </div>
            </div>
            <div v-if="props.sourceText?.trim()">
              <p class="text-cap font-semibold text-ink-3">来源选段</p>
              <p class="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-ui text-ink-2">{{ props.sourceText }}</p>
            </div>
            <div v-if="props.prompt.trim()">
              <p class="text-cap font-semibold text-ink-3">实际提示词</p>
              <p class="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-ui text-ink-2">{{ props.prompt }}</p>
            </div>
            <p v-if="!hasPreviewMaterial" class="text-ui text-ink-3">未提供来源材料。</p>
          </div>

          <dl class="grid gap-3 rounded-xl border border-line p-3 text-ui sm:grid-cols-2">
            <div class="min-w-0">
              <dt class="text-cap font-medium text-ink-3">名称</dt>
              <dd class="mt-1 break-words text-ink">{{ failureTitle }}</dd>
            </div>
            <div class="min-w-0">
              <dt class="text-cap font-medium text-ink-3">归属</dt>
              <dd class="mt-1 text-ink">{{ split === 'review' ? '独立复查集' : '调优集' }}</dd>
            </div>
            <div class="min-w-0 sm:col-span-2">
              <dt class="text-cap font-medium text-ink-3">固定输入</dt>
              <dd class="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-ink-2">{{ failureInput }}</dd>
            </div>
            <div class="min-w-0">
              <dt class="text-cap font-medium text-ink-3">期望</dt>
              <dd class="mt-1 whitespace-pre-wrap break-words text-ink-2">{{ expected || '未填写' }}</dd>
            </div>
            <div class="min-w-0">
              <dt class="text-cap font-medium text-ink-3">禁项</dt>
              <dd class="mt-1 whitespace-pre-wrap break-words text-ink-2">{{ forbidden || '未填写' }}</dd>
            </div>
          </dl>

          <div class="rounded-xl border border-line p-3">
            <p class="text-meta font-semibold text-ink-2">来源快照</p>
            <div class="mt-1 max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-meta text-ink-3">{{ snapshot.text }}</div>
            <p v-if="snapshot.truncated" class="mt-1 text-cap text-ink-3">来源快照已按 20,000 字符上限截断。</p>
          </div>

          <p v-if="failurePending && !busy" class="text-meta text-ink-3">
            上次导入结果未确认，再次确认会先核对回执，不会重复创建。
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" :disabled="busy" @click="backToFailureForm">返回修改</Button>
            <Button type="button" :disabled="busy" @click="importFailure">
              <LoaderCircle v-if="busy" class="size-3.5 animate-spin" aria-hidden="true" />
              <Check v-else class="size-3.5" aria-hidden="true" />
              {{ busy ? '导入中…' : '确认导入' }}
            </Button>
          </DialogFooter>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
