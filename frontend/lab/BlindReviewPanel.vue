<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { EyeIcon as Eye, ShieldCheckIcon as ShieldCheck } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { diffLines } from './diff'
import { useLabStore } from './lab-store'
import type { BlindReviewItem, ReviewDecision } from './types'

const store = useLabStore()
const { bootstrap, review, state } = store

const verdictCounts = computed(() => {
  let baseWins = 0
  let candidateWins = 0
  let ties = 0
  let unqualified = 0
  for (const item of review.value?.items ?? []) {
    if (!item.decision) continue
    if (item.decision === 'tie') ties += 1
    else if (item.decision === 'unqualified') unqualified += 1
    else {
      const side = item.decision === 'left' ? item.reveal?.leftSide : item.reveal?.rightSide
      if (side === 'base') baseWins += 1
      else if (side === 'candidate') candidateWins += 1
    }
  }
  return { baseWins, candidateWins, ties, unqualified }
})

function targetTitle(kind: 'prompt' | 'skill', targetId: string) {
  if (kind === 'skill') {
    return bootstrap.value.skills.find(item => item.skillId === targetId)?.title ?? targetId
  }
  return bootstrap.value.prompts.find(item => item.promptId === targetId)?.title ?? targetId
}

function decisionLabel(decision: ReviewDecision | null) {
  switch (decision) {
    case 'left': return '选左'
    case 'right': return '选右'
    case 'tie': return '相当'
    case 'unqualified': return '都不合格'
    default: return ''
  }
}

function statusLabel(status: BlindReviewItem['left']['status']) {
  if (status === 'succeeded') return '已完成'
  if (status === 'budget_exhausted') return '预算耗尽'
  return '失败'
}

function checkLabel(value: boolean | null) {
  return value === null ? '未验证' : value ? '通过' : '失败'
}

function versionLabel(item: BlindReviewItem, side: 'left' | 'right') {
  if (!item.reveal) return ''
  const sideName = side === 'left' ? item.reveal.leftSide : item.reveal.rightSide
  const version = side === 'left' ? item.reveal.leftVersion : item.reveal.rightVersion
  return `${sideName === 'base' ? '当前版' : '候选版'} · 第 ${version} 版`
}

function decide(item: BlindReviewItem, decision: ReviewDecision) {
  void store.decideBlindReview(item.itemIndex, decision, item.revision)
}

onMounted(() => {
  if (!review.value && state.reviews[0]) {
    void store.selectBlindReview(state.reviews[0].reviewId)
  }
})
</script>

<template>
  <section class="mx-auto w-full max-w-6xl space-y-5 px-7 py-6" aria-labelledby="reviews-heading">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-cap font-semibold tracking-wide text-ink-3">隔离评测区</p>
        <h2 id="reviews-heading" class="page-title mt-1 text-ink">先盲选，再揭晓版本与差异</h2>
        <p class="mt-1 max-w-3xl text-meta text-ink-3">
          按同一案例与重复次数配对试跑的两版结果，左右顺序随机隐藏。判定保存后显示版本和输出差异；盲评不会改变启用版本。
        </p>
      </div>
      <div class="flex items-center gap-2 rounded-full bg-side px-3 py-1.5 text-meta text-ink-2">
        <ShieldCheck class="size-4" aria-hidden="true" />只写实验室表
      </div>
    </header>

    <div v-if="state.reviewLoading && !review" class="rounded-xl border border-line p-6 text-ui text-ink-3">正在读取盲评记录…</div>
    <div v-else class="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside class="rounded-xl border border-line bg-paper p-2">
        <p v-if="!state.reviews.length" class="px-3 py-4 text-meta text-ink-3">
          还没有盲评记录。完成一次双版本试跑后，在历史报告里打开盲评。
        </p>
        <div v-else class="max-h-[65vh] space-y-1 overflow-auto">
          <button
            v-for="item in state.reviews"
            :key="item.reviewId"
            type="button"
            class="w-full rounded-lg px-3 py-2.5 text-left outline-none hover:bg-side focus-visible:ring-2 focus-visible:ring-ring/30"
            :class="state.selectedReviewId === item.reviewId ? 'bg-side' : ''"
            :aria-current="state.selectedReviewId === item.reviewId ? 'page' : undefined"
            @click="store.selectBlindReview(item.reviewId)"
          >
            <span class="flex items-center justify-between gap-2">
              <span class="truncate text-ui font-medium text-ink">{{ targetTitle(item.targetKind, item.targetId) }}</span>
              <span class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">{{ item.decided }}/{{ item.total }}</span>
            </span>
            <span class="mt-1 block text-meta text-ink-3">
              第 {{ item.baseVersion }} 版 ↔ 第 {{ item.candidateVersion }} 版 · {{ item.purpose === 'review' ? '独立复查' : '对比试跑' }}
            </span>
          </button>
        </div>
      </aside>

      <div v-if="!review" class="rounded-xl border border-line p-6 text-ui text-ink-3">从左侧选择一份盲评记录，或先在历史报告中创建。</div>
      <article v-else class="space-y-5 rounded-xl border border-line bg-paper p-5">
        <header class="border-b border-line pb-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p class="text-cap font-semibold tracking-wide text-ink-3">
                {{ review.targetKind === 'skill' ? 'Skill' : '提示词' }} · {{ review.purpose === 'review' ? '独立复查' : '对比试跑' }}
              </p>
              <h3 class="mt-1 text-head font-semibold text-ink">{{ targetTitle(review.targetKind, review.targetId) }}</h3>
              <p class="mt-1 text-meta text-ink-3">
                对照第 {{ review.baseVersion }} 版与第 {{ review.candidateVersion }} 版 · 已判定 {{ review.decided }}/{{ review.total }}
              </p>
            </div>
            <div class="flex items-center gap-2 rounded-full bg-chip px-3 py-1 text-meta text-ink-2">
              <Eye class="size-4" aria-hidden="true" />
              {{ review.decided === review.total ? '已全部揭晓' : '版本顺序隐藏中' }}
            </div>
          </div>
          <div class="mt-4 grid gap-3 sm:grid-cols-4">
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">当前版胜出</span>
              <strong class="mt-1 block text-head text-ink">{{ verdictCounts.baseWins }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">候选版胜出</span>
              <strong class="mt-1 block text-head text-ink">{{ verdictCounts.candidateWins }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">相当</span>
              <strong class="mt-1 block text-head text-ink">{{ verdictCounts.ties }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">都不合格</span>
              <strong class="mt-1 block text-head text-ink">{{ verdictCounts.unqualified }}</strong>
            </div>
          </div>
        </header>

        <section class="space-y-4">
          <article
            v-for="item in review.items"
            :key="item.itemIndex"
            :data-blind-review-item="item.itemIndex"
            class="rounded-xl border border-line p-4"
          >
            <header class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong class="text-ui text-ink">{{ item.caseTitle }}</strong>
                <span class="ml-2 text-meta text-ink-3">第 {{ item.repeat }} 次</span>
              </div>
              <span
                class="rounded-full px-2.5 py-0.5 text-cap"
                :class="item.decision ? 'bg-chip text-ink-2' : 'bg-side text-ink-3'"
              >
                {{ item.decision ? `已判定 · ${decisionLabel(item.decision)}` : '待盲评' }}
              </span>
            </header>
            <div class="mt-2 rounded-lg bg-side px-3 py-2">
              <span class="block text-cap text-ink-3">固定输入</span>
              <p class="mt-0.5 whitespace-pre-wrap break-words text-meta text-ink-2">{{ item.caseInput }}</p>
            </div>

            <div class="mt-4 grid gap-4 md:grid-cols-2">
              <article class="min-w-0 rounded-lg border border-line p-3">
                <header class="flex flex-wrap items-center justify-between gap-2">
                  <strong class="text-ui text-ink">左侧结果</strong>
                  <span v-if="item.reveal" class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2">{{ versionLabel(item, 'left') }}</span>
                </header>
                <p v-if="item.left.status !== 'succeeded'" class="mt-2 text-meta text-brand">
                  {{ item.left.error || statusLabel(item.left.status) }}
                </p>
                <pre v-if="item.left.output" tabindex="0" class="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-side p-3 font-sans text-ui leading-relaxed text-ink">{{ item.left.output }}</pre>
                <p v-else-if="item.left.status === 'succeeded'" class="mt-3 text-meta text-ink-3">没有返回文字输出。</p>
              </article>
              <article class="min-w-0 rounded-lg border border-line p-3">
                <header class="flex flex-wrap items-center justify-between gap-2">
                  <strong class="text-ui text-ink">右侧结果</strong>
                  <span v-if="item.reveal" class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2">{{ versionLabel(item, 'right') }}</span>
                </header>
                <p v-if="item.right.status !== 'succeeded'" class="mt-2 text-meta text-brand">
                  {{ item.right.error || statusLabel(item.right.status) }}
                </p>
                <pre v-if="item.right.output" tabindex="0" class="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-side p-3 font-sans text-ui leading-relaxed text-ink">{{ item.right.output }}</pre>
                <p v-else-if="item.right.status === 'succeeded'" class="mt-3 text-meta text-ink-3">没有返回文字输出。</p>
              </article>
            </div>

            <div v-if="!item.decision" class="mt-4 flex flex-wrap items-center gap-2">
              <span class="text-meta text-ink-3">你的判断</span>
              <Button type="button" variant="outline" size="sm" :disabled="state.reviewDeciding" @click="decide(item, 'left')">选左</Button>
              <Button type="button" variant="outline" size="sm" :disabled="state.reviewDeciding" @click="decide(item, 'right')">选右</Button>
              <Button type="button" variant="secondary" size="sm" :disabled="state.reviewDeciding" @click="decide(item, 'tie')">相当</Button>
              <Button type="button" variant="ghost" size="sm" :disabled="state.reviewDeciding" @click="decide(item, 'unqualified')">都不合格</Button>
              <span class="ml-auto text-meta text-ink-3">保存后才揭晓</span>
            </div>

            <div v-else-if="item.reveal" class="mt-4 space-y-3 rounded-lg bg-side p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-ui text-ink">已判定：{{ decisionLabel(item.decision) }}</strong>
                <span class="text-meta text-ink-3">已揭晓版本与差异</span>
              </div>
              <p class="text-meta text-ink-2">
                左侧 = {{ versionLabel(item, 'left') }}；右侧 = {{ versionLabel(item, 'right') }}。
              </p>
              <div class="grid gap-3 text-meta text-ink-2 md:grid-cols-2">
                <div>
                  左侧规则：必须出现 {{ checkLabel(item.reveal.left.checks.expected) }} · 禁止出现 {{ checkLabel(item.reveal.left.checks.forbidden) }}
                  <span v-if="item.reveal.left.reportedModels.length" class="block text-ink-3">实际模型：{{ item.reveal.left.reportedModels.join(' → ') }}</span>
                </div>
                <div>
                  右侧规则：必须出现 {{ checkLabel(item.reveal.right.checks.expected) }} · 禁止出现 {{ checkLabel(item.reveal.right.checks.forbidden) }}
                  <span v-if="item.reveal.right.reportedModels.length" class="block text-ink-3">实际模型：{{ item.reveal.right.reportedModels.join(' → ') }}</span>
                </div>
              </div>
              <div class="space-y-1.5 border-t border-line pt-3">
                <h5 class="text-meta font-semibold text-ink-2">输出差异</h5>
                <p v-if="item.reveal.left.output === item.reveal.right.output" class="text-meta text-ink-3">两侧输出一致。</p>
                <div v-else class="max-h-64 overflow-auto rounded-lg border border-line bg-paper p-2 font-mono text-meta">
                  <div
                    v-for="(line, index) in diffLines(item.reveal.left.output, item.reveal.right.output)"
                    :key="index"
                    class="flex gap-2 whitespace-pre-wrap break-words"
                    :class="line.kind === 'removed' ? 'text-brand' : line.kind === 'added' ? 'text-ink' : 'text-ink-3'"
                  >
                    <span aria-hidden="true">{{ line.kind === 'removed' ? '-' : line.kind === 'added' ? '+' : ' ' }}</span>
                    <span>{{ line.text || ' ' }}</span>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </section>
      </article>
    </div>
  </section>
</template>
