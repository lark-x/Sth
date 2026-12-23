<script setup lang="ts">
import { computed } from 'vue'
import { EyeIcon as Eye, ArrowPathIcon as RefreshCw } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { useLabStore } from './lab-store'
import {
  isOptimizeReport,
  isTrialReport,
  type ExpandReport,
  type JobSummary,
  type TrialAttempt,
} from './types'

const store = useLabStore()
const { bootstrap, state, job } = store

const trialReport = computed(() => job.value && isTrialReport(job.value.result) ? job.value.result : null)
const optimizeReport = computed(() => job.value && isOptimizeReport(job.value.result) ? job.value.result : null)
const expandReport = computed(() => {
  const result = job.value?.result
  return result && 'suggestedCaseIds' in result ? result as ExpandReport : null
})
const reviewForJob = computed(() => job.value
  ? state.reviews.find(item => item.jobId === job.value?.jobId)
  : undefined)

function statusLabel(status: JobSummary['status']) {
  switch (status) {
    case 'queued': return '排队中'
    case 'running': return '运行中'
    case 'succeeded': return '已完成'
    case 'failed': return '失败'
    case 'budget_exhausted': return '预算耗尽'
    default: return '已取消'
  }
}

function kindLabel(kind: JobSummary['kind']) {
  if (kind === 'trial') return '试跑/复查'
  if (kind === 'optimize') return '自动优化'
  return 'AI 扩写案例'
}

function caseTitle(caseId: string) {
  return bootstrap.value.cases.find(item => item.caseId === caseId)?.title ?? caseId
}

function sideLabel(side: TrialAttempt['side']) {
  return side === 'candidate' ? '候选版' : '当前版'
}

function checkLabel(value: boolean | null) {
  return value === null ? '未验证' : value ? '通过' : '失败'
}

function checkClass(value: boolean | null) {
  return value === false ? 'text-brand' : value === true ? 'text-ink' : 'text-ink-3'
}

function attemptPassed(attempt: TrialAttempt) {
  const values = [attempt.checks.expected, attempt.checks.forbidden].filter((value): value is boolean => value !== null)
  return attempt.status === 'succeeded' && values.length > 0 && values.every(Boolean)
}

function formatTime(value: string | null) {
  if (!value) return '尚未结束'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

async function openCandidate(version: number | null) {
  if (!version || !optimizeReport.value) return
  if (optimizeReport.value.targetKind === 'skill') {
    await store.selectSkill(optimizeReport.value.targetId, version)
    store.openSection('skill')
  } else {
    await store.selectPrompt(optimizeReport.value.targetId, version)
    store.openSection('prompt')
  }
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl space-y-5 px-7 py-6" aria-labelledby="reports-heading">
    <header class="flex items-start justify-between gap-4">
      <div>
        <p class="text-cap font-semibold tracking-wide text-ink-3">历史报告</p>
        <h2 id="reports-heading" class="page-title mt-1 text-ink">每次执行都保留材料、结果和预算</h2>
      </div>
      <Button type="button" variant="outline" size="sm" :disabled="state.refreshing" @click="store.reloadAfterJob">
        <RefreshCw class="size-3.5" :class="{ 'animate-spin': state.refreshing }" aria-hidden="true" />刷新
      </Button>
    </header>

    <div class="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside class="rounded-xl border border-line bg-paper p-2">
        <p v-if="!bootstrap.jobs.length" class="px-3 py-4 text-meta text-ink-3">还没有实验室任务。</p>
        <div v-else class="max-h-[65vh] space-y-1 overflow-auto">
          <button
            v-for="item in bootstrap.jobs"
            :key="item.jobId"
            type="button"
            class="w-full rounded-lg px-3 py-2.5 text-left outline-none hover:bg-side focus-visible:ring-2 focus-visible:ring-ring/30"
            :class="state.selectedJobId === item.jobId ? 'bg-side' : ''"
            @click="store.loadJob(item.jobId)"
          >
            <span class="flex items-center justify-between gap-2">
              <span class="truncate text-ui font-medium text-ink">{{ kindLabel(item.kind) }}</span>
              <span class="shrink-0 text-cap text-ink-3">{{ statusLabel(item.status) }}</span>
            </span>
            <span class="mt-1 block text-meta text-ink-3">
              调用 {{ item.callsUsed }}/{{ item.budgetCalls }}
              <template v-if="item.budgetRounds"> · 轮次 {{ item.roundsUsed }}/{{ item.budgetRounds }}</template>
            </span>
            <span class="mt-0.5 block text-meta text-ink-3">{{ formatTime(item.createdAt) }}</span>
          </button>
        </div>
      </aside>

      <div v-if="state.jobLoading && !job" class="rounded-xl border border-line p-6 text-ui text-ink-3">正在读取报告…</div>
      <div v-else-if="!job" class="rounded-xl border border-line p-6 text-ui text-ink-3">从左侧选择一份报告。</div>
      <article v-else class="space-y-5 rounded-xl border border-line bg-paper p-5">
        <header class="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <p class="text-cap font-semibold tracking-wide text-ink-3">{{ kindLabel(job.kind) }}</p>
            <h3 class="mt-1 text-head font-semibold text-ink">{{ statusLabel(job.status) }}</h3>
            <p class="mt-1 text-meta text-ink-3">
              模型调用 {{ job.callsUsed }}/{{ job.budgetCalls }}
              <template v-if="job.budgetRounds"> · 轮次 {{ job.roundsUsed }}/{{ job.budgetRounds }}</template>
              · 开始 {{ formatTime(job.createdAt) }} · 结束 {{ formatTime(job.finishedAt) }}
            </p>
          </div>
          <div v-if="job.status === 'queued' || job.status === 'running'" class="w-40">
            <div class="mb-1 flex justify-between text-meta text-ink-3"><span>进度</span><span>{{ job.progress }}%</span></div>
            <div class="h-1.5 overflow-hidden rounded-full bg-chip">
              <div class="h-full bg-ink transition-[width]" :style="{ width: `${job.progress}%` }" />
            </div>
          </div>
        </header>

        <p v-if="job.error" role="status" class="rounded-lg bg-side px-3 py-2 text-ui text-ink-2">{{ job.error }}</p>

        <template v-if="trialReport">
          <div class="grid gap-3 sm:grid-cols-4">
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">尝试完成</span>
              <strong class="mt-1 block text-head text-ink">{{ trialReport.summary.completed }}/{{ trialReport.summary.total }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">当前版通过</span>
              <strong class="mt-1 block text-head text-ink">{{ trialReport.summary.basePassed.length }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">候选版通过</span>
              <strong class="mt-1 block text-head text-ink">{{ trialReport.summary.candidatePassed.length }}</strong>
            </div>
            <div class="rounded-lg bg-side p-3">
              <span class="block text-meta text-ink-3">退步 / 改善</span>
              <strong class="mt-1 block text-head text-ink">{{ trialReport.summary.regressions.length }} / {{ trialReport.summary.improvements.length }}</strong>
            </div>
          </div>

          <div v-if="trialReport.summary.regressions.length" class="rounded-lg border border-line p-3">
            <h4 class="text-ui font-semibold text-ink">变差的案例</h4>
            <p class="mt-1 text-ui text-ink-2">{{ trialReport.summary.regressions.map(caseTitle).join('、') }}</p>
          </div>

          <div v-if="trialReport.candidateVersion !== null" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3">
            <div>
              <h4 class="text-ui font-semibold text-ink">人工盲评</h4>
              <p class="mt-1 text-meta text-ink-3">按案例匹配两版输出，随机隐藏左右顺序；判定后揭晓版本与差异，不改变启用版本。</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="state.reviewLoading"
              @click="store.openBlindReview(job.jobId)"
            >
              <Eye class="size-3.5" aria-hidden="true" />{{ reviewForJob ? '回看盲评' : '开始盲评' }}
            </Button>
          </div>

          <section class="space-y-3">
            <h4 class="text-ui font-semibold text-ink">逐次结果</h4>
            <article v-for="(attempt, index) in trialReport.attempts" :key="`${attempt.caseId}-${attempt.side}-${attempt.repeat}-${index}`" class="rounded-xl border border-line p-4">
              <header class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong class="text-ui text-ink">{{ caseTitle(attempt.caseId) }}</strong>
                  <span class="ml-2 text-meta text-ink-3">{{ sideLabel(attempt.side) }} · 第 {{ attempt.repeat }} 次</span>
                </div>
                <span class="text-meta" :class="attempt.status === 'succeeded' ? 'text-ink-2' : 'text-brand'">
                  {{ attempt.status === 'succeeded' ? `${attempt.durationMs} ms` : attempt.error || '未完成' }}
                </span>
              </header>
              <div class="mt-2 flex flex-wrap gap-3 text-meta">
                <span :class="checkClass(attempt.checks.expected)">必须出现：{{ checkLabel(attempt.checks.expected) }}</span>
                <span :class="checkClass(attempt.checks.forbidden)">禁止出现：{{ checkLabel(attempt.checks.forbidden) }}</span>
                <span v-if="attempt.reportedModels.length" class="text-ink-3">实际模型：{{ attempt.reportedModels.join(' → ') }}</span>
                <span class="text-ink-3">模型调用：{{ attempt.calls }}</span>
              </div>
              <pre v-if="attempt.output" tabindex="0" class="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-side p-3 font-sans text-ui leading-relaxed text-ink">{{ attempt.output }}</pre>
              <ol v-if="attempt.trace.length" class="mt-3 space-y-2 border-t border-line pt-3">
                <li v-for="step in attempt.trace" :key="`${attempt.caseId}-${step.step}`" class="text-meta">
                  <span class="font-semibold text-ink-2">{{ step.step + 1 }}. {{ step.title }}</span>
                  <span class="ml-2 text-ink-3">{{ step.kind === 'tool' ? '安全工具' : step.modelId || '模型' }}{{ step.reportedModel ? ` → ${step.reportedModel}` : '' }}</span>
                  <p v-if="step.error" class="mt-1 text-brand">{{ step.error }}</p>
                  <pre v-else tabindex="0" class="mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words font-sans text-meta text-ink-2">{{ step.output }}</pre>
                </li>
              </ol>
            </article>
          </section>
        </template>

        <template v-else-if="optimizeReport">
          <div class="rounded-lg bg-side p-3">
            <p class="text-ui font-medium text-ink">
              起始第 {{ optimizeReport.baseVersion }} 版 · 最佳候选
              {{ optimizeReport.bestVersion ? `第 ${optimizeReport.bestVersion} 版` : '尚无' }} · 当前启用未改变
            </p>
            <Button v-if="optimizeReport.bestVersion" type="button" variant="outline" size="sm" class="mt-2" @click="openCandidate(optimizeReport.bestVersion)">
              查看候选版本
            </Button>
            <p class="mt-2 text-meta text-ink-3">
              起始版基线：{{ optimizeReport.baseline.filter(attemptPassed).length }}/{{ optimizeReport.baseline.length }} 个案例通过。
            </p>
          </div>
          <section class="space-y-3">
            <h4 class="text-ui font-semibold text-ink">每轮结果</h4>
            <article v-for="item in optimizeReport.rounds" :key="item.round" class="rounded-xl border border-line p-4">
              <header class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-ui text-ink">第 {{ item.round }} 轮</strong>
                <div class="flex items-center gap-2 text-meta text-ink-3">
                  <span>
                    {{ item.candidateVersion ? `候选第 ${item.candidateVersion} 版` : '未产出版本' }}
                    <template v-if="item.score !== null"> · 通过 {{ item.score }} 项</template>
                  </span>
                  <Button v-if="item.candidateVersion" type="button" variant="outline" size="sm" @click="openCandidate(item.candidateVersion)">
                    查看
                  </Button>
                </div>
              </header>
              <p v-if="item.error" class="mt-2 text-ui text-brand">{{ item.error }}</p>
              <div v-if="item.attempts.length" class="mt-3 space-y-2">
                <div v-for="attempt in item.attempts" :key="`${item.round}-${attempt.caseId}`" class="rounded-lg bg-side p-3">
                  <span class="block text-meta font-medium text-ink-2">{{ caseTitle(attempt.caseId) }}</span>
                  <span class="mt-1 block text-meta" :class="attempt.status === 'succeeded' ? 'text-ink-3' : 'text-brand'">
                    {{ attempt.status === 'succeeded' ? `必须出现 ${checkLabel(attempt.checks.expected)} · 禁止出现 ${checkLabel(attempt.checks.forbidden)}` : attempt.error }}
                  </span>
                  <pre v-if="attempt.output" tabindex="0" class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-sans text-ui text-ink">{{ attempt.output }}</pre>
                </div>
              </div>
            </article>
          </section>
        </template>

        <template v-else-if="expandReport">
          <p class="text-ui text-ink-2">已生成 {{ expandReport.suggestedCaseIds.length }} 条 AI 建议，归属{{ expandReport.split === 'review' ? '复查集' : '调优集' }}。采用前不会进入试跑。</p>
          <Button type="button" variant="outline" size="sm" @click="store.openSection('cases')">去案例页确认</Button>
        </template>

        <p v-else-if="job.result" class="text-ui text-ink-3">这次任务没有可展示的结果。</p>
      </article>
    </div>
  </section>
</template>
