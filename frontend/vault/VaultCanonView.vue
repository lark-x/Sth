<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { canonFor, confirmDecision, retryCanonWrite, type ProposedDecision } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { VAULT, getProvenance, matchesSourceFilter, openInspector, refreshVaultSection } from './store'

const emit = defineEmits<{ openCreate: [kind: 'fact'] }>()
const uid = useId()
const state = computed(() => canonFor(VAULT.activeProjectId))
const refreshing = ref(false)
const feedback = ref<HTMLDivElement>()
const pendingDecisions = computed(() => VAULT.snapshot.pendingDecisions.filter(item => matchesSourceFilter(getProvenance('decision', item.decisionId), VAULT.sourceFilter)))
const confirmedDecisions = computed(() => VAULT.snapshot.confirmedDecisions.filter(item => matchesSourceFilter(getProvenance('decision', item.decisionId), VAULT.sourceFilter)))
const openQuestions = computed(() => VAULT.snapshot.openQuestions.filter(item => matchesSourceFilter(getProvenance('question', item.questionId), VAULT.sourceFilter)))
const facts = computed(() => VAULT.snapshot.facts.filter(item => matchesSourceFilter(getProvenance('fact', item.factId), VAULT.sourceFilter)))
const hasItems = computed(() => pendingDecisions.value.length + confirmedDecisions.value.length + openQuestions.value.length + facts.value.length > 0)
const hasUnfilteredItems = computed(() => {
  const snapshot = VAULT.snapshot
  return snapshot.pendingDecisions.length + snapshot.confirmedDecisions.length + snapshot.openQuestions.length + snapshot.facts.length > 0
})
const locked = computed(() => !VAULT.activeProjectId || VAULT.loading || refreshing.value || state.value.busy || state.value.uncertain)
let view = 0
watch(() => VAULT.activeProjectId, () => { view++; refreshing.value = false })
onBeforeUnmount(() => { view++ })

async function act(work: (projectId: string) => Promise<unknown>) {
  const projectId = VAULT.activeProjectId, ticket = view, origin = document.activeElement
  if (!projectId || refreshing.value || state.value.busy) return
  refreshing.value = true
  try {
    await work(projectId)
  } catch {
    // The shared decision store preserves uncertain writes and explains conflicts.
  } finally {
    // Includes provenance refresh; also reread after a conflict before another confirmation.
    await refreshVaultSection(projectId, 'canon')
    if (ticket === view) {
      refreshing.value = false
      await nextTick()
      if (!VAULT.inspectorTarget && (document.activeElement === origin || document.activeElement === document.body)) feedback.value?.focus({ preventScroll: true })
    }
  }
}

function confirm(decision: ProposedDecision) {
  if (locked.value) return
  // confirmDecision invokes decision.confirm with both exact revisions and a durable receipt log.
  void act(projectId => confirmDecision(projectId, decision))
}
function recover() { void act(projectId => retryCanonWrite(projectId)) }
function factValue(fact: StoryFact): string {
  return typeof fact.value === 'boolean' ? (fact.value ? '是' : '否') : String(fact.value) || '未填写'
}
</script>

<template>
  <div class="min-w-0 space-y-8" :aria-busy="VAULT.loading || refreshing">
    <div
      v-if="state.message || state.notice || state.uncertain" ref="feedback" tabindex="-1"
      class="space-y-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
    >
      <p v-if="state.message" role="alert" class="text-meta leading-relaxed text-brand">{{ state.message }}</p>
      <p v-else-if="state.notice" role="status" class="text-meta leading-relaxed text-ink-2">{{ state.notice }}</p>
      <template v-if="state.uncertain">
        <p v-if="!state.message" role="status" class="text-meta text-ink-2">上次操作的结果尚未确认，请先核对结果。</p>
        <Button type="button" variant="outline" size="sm" class="text-ui" :disabled="state.busy || refreshing" @click="recover">
          {{ state.busy || refreshing ? '正在核对…' : '核对上次操作结果' }}
        </Button>
      </template>
    </div>

    <template v-if="hasItems">
      <section v-if="pendingDecisions.length" class="space-y-2">
        <h2 class="border-b border-line pb-3 text-head font-semibold text-ink">待拍板提案</h2>
        <ul role="list" class="divide-y divide-line">
          <li v-for="d in pendingDecisions" :key="d.decisionId" class="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:gap-5">
            <Button
              type="button" variant="ghost" data-vault-card="decision" :aria-label="`查看提案：${d.title}`"
              class="h-auto w-full min-w-0 flex-1 flex-col items-start gap-2 rounded-lg px-3 py-2 text-left text-ui font-normal whitespace-normal transition-colors sm:h-auto coarse:h-auto motion-reduce:transition-none"
              @click="openInspector({ kind: 'decision', id: d.decisionId })"
            >
              <span class="break-words font-semibold text-ink">{{ d.title }}</span>
              <span class="line-clamp-2 break-words text-meta leading-relaxed text-ink-2">{{ d.body }}</span>
              <ProvenanceBadge :state="getProvenance('decision', d.decisionId)" compact />
            </Button>
            <Button
              type="button" size="sm" class="ml-3 text-ui sm:ml-0"
              :disabled="locked" :aria-label="`确认生效：${d.title}`"
              @click="confirm(d)"
            >{{ state.action === `decision.confirm:${d.decisionId}` ? '正在确认…' : '确认生效' }}</Button>
          </li>
        </ul>
      </section>

      <div class="grid grid-cols-1 items-start gap-8 md:grid-cols-2">
        <section class="min-w-0 space-y-2">
          <h2 class="border-b border-line pb-3 text-head font-semibold text-ink">已确认设定</h2>
          <ul v-if="confirmedDecisions.length" role="list" class="divide-y divide-line">
            <li v-for="d in confirmedDecisions" :key="`${d.decisionId}:${d.revision}`" class="py-2">
              <Button
                type="button" variant="ghost" data-vault-card="decision" :aria-label="`查看已确认设定：${d.title}`"
                class="h-auto w-full min-w-0 flex-col items-stretch gap-2 rounded-lg px-3 py-3 text-left text-ui font-normal whitespace-normal transition-colors sm:h-auto coarse:h-auto motion-reduce:transition-none"
                @click="openInspector({ kind: 'decision', id: d.decisionId })"
              >
                <span class="flex items-baseline gap-2">
                  <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-ink-3" />
                  <span class="min-w-0 break-words font-medium text-ink">{{ d.title }}</span>
                </span>
                <span class="line-clamp-2 break-words text-meta leading-relaxed text-ink-2">{{ d.body }}</span>
                <ProvenanceBadge :state="getProvenance('decision', d.decisionId)" compact />
              </Button>
            </li>
          </ul>
          <p v-else class="py-4 text-meta text-ink-2">{{ VAULT.snapshot.confirmedDecisions.length ? '当前筛选条件下没有已确认设定' : '还没有确认的设定' }}</p>
        </section>

        <section class="min-w-0 space-y-2">
          <h2 class="border-b border-line pb-3 text-head font-semibold text-ink">待决问题</h2>
          <ul v-if="openQuestions.length" role="list" class="divide-y divide-line">
            <li v-for="q in openQuestions" :key="q.questionId" class="py-2">
              <Button
                type="button" variant="ghost" data-vault-card="question" :aria-label="`查看待决问题：${q.title}`"
                class="h-auto w-full min-w-0 flex-col items-stretch gap-2 rounded-lg px-3 py-3 text-left text-ui font-normal whitespace-normal transition-colors sm:h-auto coarse:h-auto motion-reduce:transition-none"
                @click="openInspector({ kind: 'question', id: q.questionId })"
              >
                <span class="flex items-baseline gap-2">
                  <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full border border-ink-3" />
                  <span class="min-w-0 break-words font-medium text-ink">{{ q.title }}</span>
                </span>
                <span class="line-clamp-2 break-words text-meta leading-relaxed text-ink-2">{{ q.body }}</span>
                <ProvenanceBadge :state="getProvenance('question', q.questionId)" compact />
              </Button>
            </li>
          </ul>
          <p v-else class="py-4 text-meta text-ink-2">{{ VAULT.snapshot.openQuestions.length ? '当前筛选条件下没有待决问题' : '暂时没有悬而未决的问题' }}</p>
        </section>
      </div>

      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <h2 :id="`${uid}-facts`" class="text-head font-semibold text-ink">世界事实</h2>
          <Button type="button" variant="outline" size="sm" class="text-ui" @click="emit('openCreate', 'fact')">
            <Plus aria-hidden="true" />新建事实
          </Button>
        </div>
        <ul v-if="facts.length" role="list" class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <li v-for="fact in facts" :key="fact.factId" class="min-w-0 border-b border-line/80 pb-4">
            <Button
              type="button" variant="ghost" data-vault-card="fact" :aria-label="`查看事实：${fact.note || fact.key}`"
              class="h-auto w-full min-w-0 flex-col items-stretch gap-3 rounded-lg px-3 py-3 text-left text-ui font-normal whitespace-normal transition-colors sm:h-auto coarse:h-auto motion-reduce:transition-none"
              @click="openInspector({ kind: 'fact', id: fact.factId })"
            >
              <span class="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <span class="min-w-0 flex-1 break-words font-medium text-ink">{{ fact.note || fact.key }}</span>
                <Badge variant="secondary" class="max-w-full shrink text-left text-meta font-medium whitespace-normal text-ink">
                  <span class="line-clamp-2 min-w-0 break-words">{{ factValue(fact) }}</span>
                </Badge>
              </span>
              <ProvenanceBadge :state="getProvenance('fact', fact.factId)" compact />
            </Button>
          </li>
        </ul>
        <p v-else class="py-4 text-meta text-ink-2">{{ VAULT.snapshot.facts.length ? '当前筛选条件下没有世界事实' : '把故事中已经确定的细节记在这里。' }}</p>
      </section>
    </template>

    <div v-else class="space-y-3 py-12 text-center">
      <p v-if="VAULT.loading" class="text-ui text-ink-2">正在整理提案与事实…</p>
      <p v-else-if="VAULT.error && !hasUnfilteredItems" class="text-ui text-ink-2">设定暂未读到，请在上方重新加载。</p>
      <template v-else>
        <h3 class="text-ui font-medium text-ink">{{ hasUnfilteredItems ? '当前筛选条件下没有内容' : '还没有提案与事实' }}</h3>
        <p class="text-meta text-ink-2">{{ hasUnfilteredItems ? '换个筛选条件，看看其他设定。' : '先记下一条确定的事实，让故事有所依据。' }}</p>
        <Button type="button" variant="outline" class="text-ui" @click="emit('openCreate', 'fact')">
          <Plus aria-hidden="true" />新建事实
        </Button>
      </template>
    </div>
  </div>
</template>
