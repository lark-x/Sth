<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { invoke, describe } from '../api/invoke'
import TextDiffView from '../components/TextDiffView.vue'
import type { Draft } from '../api/types'
import type { ProvenanceActivityResult } from '../api/provenance-types'
import { diffTexts } from '../lib/text-diff'
import { formatRelativeTime } from '../lib/time'
import { useRouter } from '../navigation/context'
import { workbenchHref } from '../router'
import { feedbackFor, previousDraft, reviewDraft } from './reviews'
const props = defineProps<{ projectId: string, draft?: Draft, canReview?: boolean, compact?: boolean }>()
const { navigate } = useRouter()
const open = ref(false)
const result = ref<ProvenanceActivityResult>()
const previous = ref<Draft>()
const error = ref('')
const loading = ref(false)
const highlightDiff = ref(true)
const form = computed(() => props.draft && feedbackFor(props.projectId, props.draft))
const revisionDiff = computed(() => (props.draft && previous.value ? diffTexts(previous.value.body, props.draft.body) : null))
const revisionDiffSummary = computed(() => {
  const diff = revisionDiff.value
  if (!diff || !props.draft || !previous.value) return ''
  if (!diff.changed) return '与上一修订正文一致'
  if (!diff.addedChars && !diff.removedChars) return `修订 ${previous.value.revision} → ${props.draft.revision}：仅段落或空白有调整`
  return `修订 ${previous.value.revision} → ${props.draft.revision}：+${diff.addedChars} / -${diff.removedChars} 字`
})
let seq = 0
async function load() {
  const ticket = ++seq, d = props.draft
  result.value = undefined; previous.value = undefined; error.value = ''
  if (!open.value) return
  loading.value = true
  try {
    const query = d ? { resourceKind: 'draft', resourceId: d.draftId } : { actorKind: 'harness' }
    const data = await invoke<ProvenanceActivityResult>('provenance.activity.list', { projectId: props.projectId, ...query, limit: 50 })
    if (ticket !== seq) return
    result.value = data
    if (d && d.revision > 1) {
      const old = await previousDraft(d)
      if (ticket === seq) previous.value = old
    }
  } catch (e) { if (ticket === seq) error.value = describe(e) }
  finally { if (ticket === seq) loading.value = false }
}
watch([open, () => props.projectId, () => props.draft?.revision], load)
const events = computed(() => result.value?.events.filter(e => props.draft || (e.actorKind === 'harness' && e.projectId === props.projectId)) ?? [])
async function submit(status: 'discuss' | 'reviewed') {
  if (!props.draft || !props.canReview) return
  await reviewDraft(props.projectId, props.draft, status)
  if (!form.value?.error) await load()
}
</script>
<template>
  <Dialog v-model:open="open">
    <DialogTrigger as-child><Button size="sm" variant="ghost" :class="compact ? 'h-auto min-h-6 px-1.5 py-0.5 text-meta font-normal text-ink-3 hover:text-ink' : 'min-h-11 min-w-11 md:min-h-8 md:min-w-0'">{{ draft ? '修订与审阅' : 'AI 动态' }}</Button></DialogTrigger>
    <DialogContent class="max-h-[90dvh] overflow-y-auto bg-paper sm:max-w-3xl">
      <DialogTitle>{{ draft ? '修订与审阅' : 'AI 创作动态' }}</DialogTitle>
      <DialogDescription>{{ draft ? '审阅只记录意见。采用稿件仍需在正文页确认。' : '显示本作品最近 50 条助手参与的内容变动中的 AI 操作。' }}</DialogDescription>
      <p v-if="loading" role="status" class="text-ui">读取中…</p>
      <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>
      <div v-if="draft && previous && revisionDiff" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-meta text-ink-2" data-diff-summary>{{ revisionDiffSummary }}</p>
          <Button type="button" variant="outline" size="sm" :aria-pressed="highlightDiff" @click="highlightDiff = !highlightDiff">
            {{ highlightDiff ? '高亮差异' : '纯净对比' }}
          </Button>
        </div>
        <div class="grid min-w-0 gap-3 sm:grid-cols-2">
          <section v-for="(version, index) in [previous, draft]" :key="version.revision" class="min-w-0">
            <h3 class="mb-2 text-ui font-semibold">修订 {{ version.revision }}</h3>
            <div tabindex="0" class="max-h-64 overflow-auto rounded-md border border-line p-3 text-cmp focus-visible:outline-2 focus-visible:outline-ring">
              <TextDiffView
                :paragraphs="index === 0 ? revisionDiff.leftParagraphs : revisionDiff.rightParagraphs"
                :highlight="highlightDiff"
              />
            </div>
          </section>
        </div>
      </div>
      <p v-if="draft && result?.states[0]?.reviewNote" class="break-words text-ui">最新审阅意见 · {{ result.states[0].reviewNote }}</p>
      <section v-if="draft && form && canReview" class="space-y-3">
        <Textarea v-model="form.note" :disabled="form.busy || form.uncertain" :maxlength="2000" aria-label="审阅意见" placeholder="写下需要修改的地方，退回后会标记为待讨论" />
        <Button v-if="form.uncertain" :disabled="form.busy" @click="submit('discuss')">核对上次操作</Button>
        <div v-else class="flex flex-wrap gap-2">
          <Button variant="outline" :disabled="form.busy || !form.note.trim()" @click="submit('discuss')">退回修改</Button>
          <Button :disabled="form.busy" @click="submit('reviewed')">标记已审阅</Button>
        </div>
        <p v-if="form.error" role="alert" class="text-ui text-brand">{{ form.error }}</p>
        <p v-if="form.message" role="status" class="text-ui">{{ form.message }}</p>
      </section>
      <p v-if="!loading && !events.length && !error" class="text-ui text-ink-2">还没有可显示的动态。</p>
      <ol class="divide-y divide-line">
        <li v-for="event in events" :key="event.eventId" class="break-words py-3 text-ui">
          <p>{{ event.summary }}</p>
          <Button v-if="!draft && ['scene','draft','character','entity'].includes(event.resourceKind)" variant="link" size="sm"
            @click="open = false; navigate(workbenchHref(projectId, ['character','entity'].includes(event.resourceKind) ? 'cast' : 'story', event))">打开当前内容</Button>
          <span class="text-meta text-ink-2">{{ event.actorLabel }} · {{ formatRelativeTime(event.createdAt) }}{{ event.revision ? ' · 修订 ' + event.revision : '' }}</span>
        </li>
      </ol>
    </DialogContent>
  </Dialog>
</template>
