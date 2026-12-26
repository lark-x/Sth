<script setup lang="ts">
import { computed } from 'vue'
import { EyeIcon as Eye, ClockIcon as History } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useLabStore } from './lab-store'

const store = useLabStore()
const { prompt, skill, state, job, reviewCases } = store

const targetKind = computed(() => state.trial.targetKind)
const target = computed(() => targetKind.value === 'skill' ? skill.value : prompt.value)
const activeVersion = computed(() => target.value?.activeVersion ?? null)
const viewingVersion = computed(() => target.value?.version ?? null)

function statusLabel(status: string) {
  if (status === 'queued') return '排队中'
  if (status === 'running') return '运行中'
  if (status === 'succeeded') return '已完成'
  if (status === 'budget_exhausted') return '预算耗尽'
  if (status === 'failed') return '失败'
  return status
}
</script>

<template>
  <aside class="flex w-60 shrink-0 flex-col border-l border-line bg-paper xl:w-68 2xl:w-80" aria-label="独立复查">
    <div class="border-b border-line px-4 py-5">
      <p class="text-meta font-medium text-ink-3">独立复查</p>
      <h2 class="mt-1 line-clamp-2 text-head font-semibold text-ink [overflow-wrap:anywhere]">{{ target?.title ?? '尚未选择对象' }}</h2>
      <p class="mt-1 text-meta text-ink-3">
        {{ targetKind === 'skill' ? 'Skill' : '提示词' }}
        <template v-if="activeVersion"> · 启用第 {{ activeVersion }} 版</template>
        <template v-if="viewingVersion && viewingVersion !== activeVersion"> · 正在查看第 {{ viewingVersion }} 版</template>
      </p>
    </div>

    <div class="min-h-0 flex-1 divide-y divide-line overflow-auto px-4">
      <section class="py-5">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-ui font-semibold text-ink">复查集</h3>
          <span v-if="reviewCases.length" class="text-meta text-ink-3">{{ reviewCases.length }} 例</span>
        </div>
        <p class="mt-1 text-meta text-ink-3">复查集专用于最终评估。</p>
        <p v-if="!reviewCases.length" class="mt-3 text-meta text-ink-3">在「测试案例」里启用复查案例后即可运行。</p>
        <ul v-else class="mt-2 space-y-1.5">
          <li v-for="item in reviewCases" :key="item.caseId" class="rounded-lg bg-side px-2.5 py-2">
            <span class="block truncate text-ui font-medium text-ink">{{ item.title }}</span>
            <span class="mt-0.5 block truncate text-meta text-ink-3">{{ item.input }}</span>
          </li>
        </ul>
        <Button
          type="button"
          variant="outline"
          class="mt-3 w-full"
          :disabled="state.saving || !reviewCases.length || !target"
          @click="store.runTrial('review')"
        >
          <Eye class="size-4" aria-hidden="true" />运行独立复查
        </Button>
        <p v-if="reviewCases.length" class="mt-2 text-meta text-ink-3">对比当前选择的起始版与候选版。</p>
      </section>

      <section class="py-5">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-ui font-semibold text-ink">最近任务</h3>
          <Button type="button" variant="ghost" size="sm" @click="store.openSection('reports')">
            <History class="size-3.5" aria-hidden="true" />报告
          </Button>
        </div>
        <div v-if="job" class="mt-2 rounded-lg bg-side p-3">
          <p class="text-ui font-medium text-ink">{{ statusLabel(job.status) }} · {{ job.progress }}%</p>
          <p class="mt-1 text-meta text-ink-3">调用 {{ job.callsUsed }}/{{ job.budgetCalls }} 次</p>
          <p v-if="job.error" class="mt-1 text-meta text-ink-2">{{ job.error }}</p>
          <Button type="button" variant="ghost" size="sm" class="mt-1 px-0" @click="store.loadJob(job.jobId); store.openSection('reports')">
            查看完整结果
          </Button>
        </div>
        <p v-else class="mt-2 text-meta text-ink-3">还没有运行过任务。</p>
      </section>

      <p class="py-4 text-meta leading-relaxed text-ink-3">优化结果会保存为候选版本，可在提示词或 Skill 页查看和启用。</p>
    </div>
  </aside>
</template>
