<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowPathIcon, ChevronDownIcon as ChevronDown, ChevronUpIcon as ChevronUp, PlusIcon as Plus } from '@/components/icons'
import { AtelierActionSheet, type ActionSheetItem } from '@/components/atelier'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { haptic } from '../lib/haptics'
import { useRouter } from '../navigation/context'
import FactsTab from './FactsTab.vue'
import {
  beginCanonDraft, cancelCanonDraft, canonFor, confirmDecision, loadCanon, pendingDecisionCount,
  proposeDecision, reopenQuestion, resolutionKey, resolveQuestion, retryCanonWrite, saveQuestion, selectedResolution,
  type CanonDraftKind, type DecisionSummary, type OpenQuestion, type ResolvedQuestion,
} from './decisions'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ changed: [] }>()
const { routePath } = useRouter()
const uid = useId()
const state = computed(() => canonFor(props.projectId))
const deepLink = computed(() => {
  const params = new URLSearchParams(new URL(routePath.value, location.origin).search)
  const proposal = params.get('proposal')
  if (proposal) return { kind: 'proposal' as const, id: proposal }
  const question = params.get('question')
  if (question) return { kind: 'question' as const, id: question }
  const focusId = params.get('focusId')
  const focusKind = params.get('focusKind')
  if (focusId && focusKind === 'decision') return { kind: 'proposal' as const, id: focusId }
  if (focusId && focusKind === 'question') return { kind: 'question' as const, id: focusId }
  return undefined
})
const locked = computed(() => state.value.busy || state.value.uncertain)
const showResolved = ref(false)
const showAllConfirmed = ref(false)
const activeQuestionIdForSheet = ref('')
const resolutionSheetOpen = computed({
  get: () => Boolean(activeQuestionIdForSheet.value),
  set: value => { if (!value) activeQuestionIdForSheet.value = '' },
})
const resolutionSheetQuestion = computed(() =>
  state.value.openQuestions.find(q => q.questionId === activeQuestionIdForSheet.value),
)
const resolutionSheetItems = computed<ActionSheetItem[]>(() => {
  const qid = activeQuestionIdForSheet.value
  return state.value.confirmedDecisions.map(decision => ({
    id: resolutionKey(decision),
    label: decision.title,
    description: `修订 ${decision.revision}`,
    active: state.value.resolutions[qid] === resolutionKey(decision),
  }))
})
function onResolutionSelect(key: string) {
  if (activeQuestionIdForSheet.value) state.value.resolutions[activeQuestionIdForSheet.value] = key
}
const confirmed = computed(() => showAllConfirmed.value ? state.value.confirmedDecisions : state.value.confirmedDecisions.slice(0, 5))
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
let view = 0
let revealSequence = 0
let lastRevealedTarget = ''
let mounted = false

watch(() => props.projectId, id => {
  view++
  showResolved.value = false; showAllConfirmed.value = false
  void loadCanon(id).catch(() => {})
}, { immediate: true })
async function revealDeepLink() {
  const target = deepLink.value
  const targetKey = target ? `${props.projectId}:${target.kind}:${target.id}` : ''
  if (!mounted || !state.value.loaded || !target || targetKey === lastRevealedTarget) return
  const sequence = ++revealSequence
  const ticket = view
  await nextTick()
  if (!mounted || ticket !== view || sequence !== revealSequence || !state.value.loaded
    || targetKey !== `${props.projectId}:${deepLink.value?.kind}:${deepLink.value?.id}`) return
  const element = document.querySelector<HTMLElement>(`[data-canon-target="${CSS.escape(target.id)}"]`)
  if (!element?.isConnected) return
  element.scrollIntoView({ block: 'center' })
  if (document.activeElement !== element) element.focus({ preventScroll: true })
  lastRevealedTarget = targetKey
}
watch(() => [props.projectId, state.value.loaded, deepLink.value?.kind, deepLink.value?.id] as const,
  ([projectId, loaded, kind, id], [previousProjectId, , previousKind, previousId]) => {
    const key = kind && id ? `${projectId}:${kind}:${id}` : ''
    const previousKey = previousKind && previousId ? `${previousProjectId}:${previousKind}:${previousId}` : ''
    if (key !== previousKey) {
      revealSequence++
      lastRevealedTarget = ''
    }
    if (loaded && key) void revealDeepLink()
  })
onMounted(() => { mounted = true; void revealDeepLink() })
onBeforeUnmount(() => { mounted = false; revealSequence++; view++ })

async function focus(suffix: string, ticket = view) {
  await nextTick()
  if (ticket === view) document.getElementById(`${uid}-${suffix}`)?.focus()
}
async function refresh() { await loadCanon(props.projectId).catch(() => {}) }
function begin(kind: CanonDraftKind) {
  beginCanonDraft(props.projectId, kind)
  if (state.value[kind]) void focus(`${kind}-title`)
}
function cancel(kind: CanonDraftKind) {
  cancelCanonDraft(props.projectId, kind)
  if (!state.value[kind]) void focus(`${kind}-add`)
}
async function act(work: (id: string) => Promise<unknown>, destination: string) {
  if (locked.value) return
  const id = props.projectId, ticket = view
  try {
    await work(id)
    if (ticket !== view) return
    emit('changed')
    await focus(destination, ticket)
  } catch { await focus('message', ticket) }
}
function submit(kind: CanonDraftKind) {
  const draft = state.value[kind]
  if (!draft) return
  const { title, body } = draft
  void act(id => kind === 'decisionDraft' ? proposeDecision(id, title, body) : saveQuestion(id, title, body), `${kind}-add`)
}
function confirm(decision: DecisionSummary) {
  void act(async id => {
    await confirmDecision(id, decision)
    haptic('success')
  }, 'pending-heading')
}
function resolve(question: OpenQuestion) {
  const decision = selectedResolution(props.projectId, question.questionId)
  if (!decision) return
  void act(id => resolveQuestion(id, question.questionId, question.revision, decision.decisionId, decision.revision), 'questions-heading')
}
function reopen(question: ResolvedQuestion) {
  void act(id => reopenQuestion(id, question.questionId, question.revision), 'questions-heading')
}
async function recover() {
  const id = props.projectId, ticket = view
  try {
    if (await retryCanonWrite(id) && ticket === view) {
      emit('changed')
      await focus('notice', ticket)
    }
  } catch { await focus('message', ticket) }
}
function resolutionLabel(question: ResolvedQuestion) {
  const decision = state.value.confirmedDecisions.find(item => item.decisionId === question.resolution.decisionId && item.revision === question.resolution.revision)
  return `${decision?.title ?? '历史确认决定'} · 修订 ${question.resolution.revision}`
}
function timestamp(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}
function stopImeSubmit(event: KeyboardEvent) { if (event.key === 'Enter' && event.isComposing) event.preventDefault() }
</script>

<template>
  <div class="min-w-0 space-y-5 text-ink md:space-y-7">
    <header class="flex items-center justify-between gap-3">
      <h1 class="page-title text-ink max-md:sr-only">拍板与事实</h1>
      <p class="text-meta text-ink-3 md:hidden">{{ state.pendingDecisions.length ? '确认提案后写入正史' : '决定、待决问题和故事事实' }}</p>
      <Button type="button" variant="ghost" size="sm" class="min-h-11 shrink-0 rounded-lg md:min-h-9" :disabled="state.state === 'loading' || state.busy" @click="refresh">
        <ArrowPathIcon class="size-4" aria-hidden="true" />{{ state.state === 'loading' ? '正在刷新…' : '刷新' }}
      </Button>
    </header>
    <p v-if="state.message" :id="`${uid}-message`" tabindex="-1" role="alert" class="text-ui leading-relaxed text-brand">{{ state.message }}</p>
    <div v-if="state.uncertain" class="space-y-2">
      <p class="text-ui text-ink-2">上次操作的结果尚未确认，核对后可以继续。表单内容仍保留。</p>
      <Button type="button" variant="outline" class="min-h-11 rounded-full sm:min-h-8" :disabled="state.busy" @click="recover">{{ state.busy ? '正在核对…' : '核对上次操作结果' }}</Button>
    </div>
    <p v-if="state.notice" :id="`${uid}-notice`" tabindex="-1" role="status" class="text-ui leading-relaxed text-ink-2">{{ state.notice }}</p>
    <p v-if="state.error" role="alert" class="text-ui leading-relaxed text-brand">列表未能刷新：{{ state.error }}。{{ state.loaded ? '下方保留上次读取的内容，请刷新后再核对。' : '请点击刷新重试。' }}</p>
    <p v-if="state.state === 'loading' && !state.loaded" role="status" class="text-ui text-ink-2">正在读取提案和问题…</p>

    <section class="space-y-2.5 md:space-y-4 md:border-t md:border-line md:pt-5" :aria-labelledby="`${uid}-pending-heading`">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex flex-wrap items-center gap-2.5">
          <h2 :id="`${uid}-pending-heading`" tabindex="-1" class="text-head font-semibold">待确认提案</h2>
          <Badge v-if="state.pendingDecisions.length" variant="secondary" class="rounded-full bg-accent-brand-soft text-accent-brand">{{ pendingDecisionCount(projectId) }} 条</Badge>
        </div>
        <Button v-if="!state.decisionDraft" :id="`${uid}-decisionDraft-add`" type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked" :aria-expanded="false" :aria-controls="`${uid}-decision-form`" @click="begin('decisionDraft')">
          <Plus class="size-4" aria-hidden="true" />手动提一条决定
        </Button>
      </div>
      <p v-if="state.pendingDecisions.length" class="hidden text-ui text-ink-2 md:block">核对提案后点「确认生效」，将决定写入正史。</p>
      <Transition name="inline-reveal">
        <form v-if="state.decisionDraft" :id="`${uid}-decision-form`" class="mt-4 space-y-4 border-t border-line pt-4" :aria-labelledby="`${uid}-decision-form-heading`" :aria-busy="state.busy" @submit.prevent="submit('decisionDraft')" @keydown="stopImeSubmit">
          <h3 :id="`${uid}-decision-form-heading`" class="text-row font-semibold">手动提一条决定</h3>
          <fieldset :disabled="locked" class="min-w-0 space-y-4">
            <legend class="sr-only">提案内容</legend>
            <div class="space-y-1.5">
              <label :for="`${uid}-decisionDraft-title`" class="block text-meta font-medium text-ink-2">标题（必填）</label>
              <Input :id="`${uid}-decisionDraft-title`" v-model="state.decisionDraft.title" name="title" required :maxlength="300" class="rounded-lg bg-paper text-body sm:text-ui" />
            </div>
            <div class="space-y-1.5">
              <label :for="`${uid}-decision-body`" class="block text-meta font-medium text-ink-2">决定内容（必填）</label>
              <Textarea :id="`${uid}-decision-body`" v-model="state.decisionDraft.body" name="body" required :maxlength="4000" :rows="4" class="rounded-lg bg-paper text-body sm:text-ui" placeholder="写下要确认的设定及理由…" />
            </div>
          </fieldset>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" variant="default" class="min-h-11 rounded-lg px-4 sm:min-h-8" :disabled="locked">{{ state.action === 'decision.propose:' ? '正在提交…' : '提交提案' }}</Button>
            <Button type="button" variant="ghost" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked" @click="cancel('decisionDraft')">取消</Button>
          </div>
        </form>
      </Transition>
      <p v-if="state.loaded && !state.pendingDecisions.length && !state.decisionDraft" class="text-ui text-ink-3">暂无提案。AI 整理的决定也会出现在这里。</p>
      <ul v-if="state.pendingDecisions.length" class="mt-3 overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
        <li v-for="decision in state.pendingDecisions" :key="decision.decisionId" :data-canon-target="decision.decisionId" tabindex="-1" class="min-w-0 space-y-3 border-l-2 border-l-accent-brand px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/45">
          <h3 class="whitespace-pre-wrap break-words text-row font-semibold">{{ decision.title }}</h3>
          <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ decision.body }}</p>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-meta text-ink-3">提案修订 {{ decision.revision }}</p>
            <Button type="button" variant="brand" class="min-h-11 rounded-lg px-4 font-semibold sm:min-h-8" :disabled="locked || state.state === 'loading'" :aria-label="`确认生效：${decision.title}，修订 ${decision.revision}`" @click="confirm(decision)">{{ state.action === `decision.confirm:${decision.decisionId}` ? '正在确认…' : '确认生效' }}</Button>
          </div>
        </li>
      </ul>
    </section>

    <section class="border-t border-line pt-4 md:pt-6" :aria-labelledby="`${uid}-questions-heading`">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex flex-wrap items-baseline gap-2.5">
          <h2 :id="`${uid}-questions-heading`" tabindex="-1" class="text-head font-semibold">待决问题</h2>
          <p v-if="state.openQuestions.length" class="text-meta text-ink-3">{{ state.openQuestions.length }} 个</p>
        </div>
        <Button v-if="!state.questionDraft" :id="`${uid}-questionDraft-add`" type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked" :aria-expanded="false" :aria-controls="`${uid}-question-form`" @click="begin('questionDraft')">
          <Plus class="size-4" aria-hidden="true" />记录待决问题
        </Button>
      </div>
      <Transition name="inline-reveal">
        <form v-if="state.questionDraft" :id="`${uid}-question-form`" class="mt-4 space-y-4 border-t border-line pt-4" :aria-labelledby="`${uid}-question-form-heading`" :aria-busy="state.busy" @submit.prevent="submit('questionDraft')" @keydown="stopImeSubmit">
          <h3 :id="`${uid}-question-form-heading`" class="text-row font-semibold">记录待决问题</h3>
          <fieldset :disabled="locked" class="min-w-0 space-y-4">
            <legend class="sr-only">问题内容</legend>
            <div class="space-y-1.5">
              <label :for="`${uid}-questionDraft-title`" class="block text-meta font-medium text-ink-2">标题（必填）</label>
              <Input :id="`${uid}-questionDraft-title`" v-model="state.questionDraft.title" name="title" required :maxlength="300" class="rounded-lg bg-paper text-body sm:text-ui" />
            </div>
            <div class="space-y-1.5">
              <label :for="`${uid}-question-body`" class="block text-meta font-medium text-ink-2">问题内容（必填）</label>
              <Textarea :id="`${uid}-question-body`" v-model="state.questionDraft.body" name="body" required :maxlength="4000" :rows="4" class="rounded-lg bg-paper text-body sm:text-ui" placeholder="记录还未想清楚、需要讨论的问题…" />
            </div>
          </fieldset>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" variant="default" class="min-h-11 rounded-lg px-4 sm:min-h-8" :disabled="locked">{{ state.action === 'question.save:' ? '正在保存…' : '保存问题' }}</Button>
            <Button type="button" variant="ghost" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked" @click="cancel('questionDraft')">取消</Button>
          </div>
        </form>
      </Transition>
      <p v-if="state.loaded && !state.openQuestions.length && !state.questionDraft" class="mt-2 text-ui text-ink-3">暂无待决问题。</p>
      <ul v-if="state.openQuestions.length" class="mt-3 overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
        <li v-for="question in state.openQuestions" :key="question.questionId" :data-canon-target="question.questionId" tabindex="-1" class="min-w-0 space-y-3 px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/45">
          <h3 class="whitespace-pre-wrap break-words text-row font-semibold">{{ question.title }}</h3>
          <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ question.body }}</p>
          <p class="text-meta text-ink-3">问题修订 {{ question.revision }}</p>
          <div v-if="state.confirmedDecisions.length" class="space-y-2">
            <label :for="`${uid}-answer-${question.questionId}`" class="block text-meta font-medium text-ink-2">关联已确认决定</label>
            <div class="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-center">
              <DropdownMenu v-if="STUDIO_SHELL.desktop" :modal="false">
                <DropdownMenuTrigger as-child>
                  <Button :id="`${uid}-answer-${question.questionId}`" type="button" variant="outline" :disabled="locked || state.state === 'loading'" class="min-h-9 w-full min-w-0 justify-between rounded-lg bg-paper sm:flex-1" :aria-label="`关联已确认决定：${question.title}`">
                    <span class="truncate">{{ selectedResolution(projectId, question.questionId)?.title ?? '选择一条已确认决定' }}</span>
                    <ChevronDown class="size-4 shrink-0" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="max-h-64 max-w-64 bg-paper">
                  <DropdownMenuRadioGroup v-model="state.resolutions[question.questionId]" :aria-label="`解决“${question.title}”的决定`">
                    <DropdownMenuRadioItem v-for="decision in state.confirmedDecisions" :key="resolutionKey(decision)" :value="resolutionKey(decision)" class="whitespace-normal break-words">
                      {{ decision.title }} · 修订 {{ decision.revision }}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                v-else
                :id="`${uid}-answer-${question.questionId}`"
                type="button"
                variant="outline"
                :disabled="locked || state.state === 'loading'"
                class="min-h-11 w-full min-w-0 justify-between rounded-lg bg-paper"
                aria-haspopup="dialog"
                :aria-expanded="activeQuestionIdForSheet === question.questionId"
                :aria-label="`关联已确认决定：${question.title}`"
                @click="activeQuestionIdForSheet = question.questionId"
              >
                <span class="truncate">{{ selectedResolution(projectId, question.questionId)?.title ?? '选择一条已确认决定' }}</span>
                <ChevronDown class="size-4 shrink-0" aria-hidden="true" />
              </Button>
              <Button type="button" variant="default" class="min-h-11 rounded-full px-4 sm:min-h-9" :disabled="locked || state.state === 'loading' || !selectedResolution(projectId, question.questionId)" :aria-label="`标记已解决：${question.title}`" @click="resolve(question)">{{ state.action === `question.resolve:${question.questionId}` ? '正在标记…' : '标记已解决' }}</Button>
            </div>
            <p v-if="selectedResolution(projectId, question.questionId)" class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ selectedResolution(projectId, question.questionId)?.body }}</p>
            <p v-else-if="state.resolutions[question.questionId]" class="text-meta text-brand">原先选择的决定已更新，请重新选择并核对内容。</p>
          </div>
          <p v-else class="text-ui text-ink-2">确认一条能回答这个问题的提案后，即可关联并标记为已解决。</p>
        </li>
      </ul>
      <div v-if="state.resolvedQuestions.length" class="mt-4 border-t border-line pt-3">
        <Button type="button" variant="ghost" class="min-h-11 rounded-full sm:min-h-8" :aria-expanded="showResolved" :aria-controls="`${uid}-resolved`" @click="showResolved = !showResolved">
          <ChevronUp v-if="showResolved" class="size-4" aria-hidden="true" /><ChevronDown v-else class="size-4" aria-hidden="true" />
          {{ showResolved ? '收起已解决问题' : '查看已解决问题' }}（{{ state.resolvedQuestions.length }}）
        </Button>
        <Transition name="inline-reveal">
          <ul v-if="showResolved" :id="`${uid}-resolved`" class="mt-2 overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
            <li v-for="question in state.resolvedQuestions" :key="question.questionId" class="min-w-0 space-y-3 px-4 py-4">
              <h3 class="whitespace-pre-wrap break-words text-row font-semibold">{{ question.title }}</h3>
              <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ question.body }}</p>
              <p class="break-words text-meta text-ink-3">问题修订 {{ question.revision }} · 解决依据：{{ resolutionLabel(question) }}</p>
              <Button type="button" variant="outline" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked || state.state === 'loading'" :aria-label="`重新打开：${question.title}`" @click="reopen(question)">{{ state.action === `question.reopen:${question.questionId}` ? '正在打开…' : '重新打开' }}</Button>
            </li>
          </ul>
        </Transition>
      </div>
    </section>

    <section class="border-t border-line pt-4 md:pt-6" :aria-labelledby="`${uid}-confirmed-heading`">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 :id="`${uid}-confirmed-heading`" class="text-head font-semibold">已确认正史决定</h2>
        <Badge v-if="state.confirmedDecisions.length" variant="secondary" class="rounded-full bg-chip text-ink-2">{{ state.confirmedDecisions.length }} 条</Badge>
      </div>
      <p v-if="state.loaded && !state.confirmedDecisions.length" class="mt-2 text-ui text-ink-3">确认后的提案会保存在这里。</p>
      <ul v-if="confirmed.length" :id="`${uid}-confirmed`" class="mt-3 overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
        <li v-for="decision in confirmed" :key="resolutionKey(decision)" class="min-w-0 space-y-2 px-4 py-4">
          <h3 class="whitespace-pre-wrap break-words text-row font-semibold">{{ decision.title }}</h3>
          <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ decision.body }}</p>
          <p class="break-words text-meta text-ink-3">
            修订 {{ decision.revision }} · {{ decision.confirmation.confirmedBy }} 确认于
            <time :datetime="decision.confirmation.confirmedAt">{{ timestamp(decision.confirmation.confirmedAt) }}</time>
          </p>
        </li>
      </ul>
      <Button v-if="state.confirmedDecisions.length > 5" type="button" variant="ghost" class="mt-3 min-h-11 rounded-full sm:min-h-8" :aria-expanded="showAllConfirmed" :aria-controls="`${uid}-confirmed`" @click="showAllConfirmed = !showAllConfirmed">
        <ChevronUp v-if="showAllConfirmed" class="size-4" aria-hidden="true" /><ChevronDown v-else class="size-4" aria-hidden="true" />
        {{ showAllConfirmed ? '收起' : `展开全部（${state.confirmedDecisions.length} 条）` }}
      </Button>
    </section>

    <FactsTab class="border-t border-line pt-4 md:pt-6" :project-id="projectId" />

    <AtelierActionSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="resolutionSheetOpen"
      :title="resolutionSheetQuestion ? `选择解决决定：${resolutionSheetQuestion.title}` : '选择已确认决定'"
      :items="resolutionSheetItems"
      @select="onResolutionSelect"
    />
  </div>
</template>
