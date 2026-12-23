<script setup lang="ts">
import { computed } from 'vue'
import { SparklesIcon as Sparkles } from '@heroicons/vue/24/outline'
import { AtelierSegmented, AtelierSelect, type SelectOption } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLabStore, versionChoices } from './lab-store'

const store = useLabStore()
const { bootstrap, prompt, skill, state, tuningCases } = store

const targetOptions = [
  { value: 'prompt' as const, label: '提示词' },
  { value: 'skill' as const, label: 'Skill' },
]

const roundOptions: SelectOption[] = [1, 2, 3, 4, 5, 6, 8, 10, 12].map(value => ({
  value: String(value), label: `${value} 轮`,
}))

const versions = computed(() => state.optimize.targetKind === 'skill'
  ? skill.value?.versions ?? []
  : prompt.value?.versions ?? [])

const versionOptions = computed(() => versionChoices(versions.value))

const modelOptions = computed<SelectOption[]>(() => [
  { value: '', label: '默认文字模型' },
  ...bootstrap.value.models.map(item => ({ value: item.modelId, label: item.model })),
])

const targetTitle = computed(() => state.optimize.targetKind === 'skill'
  ? skill.value?.title ?? '未选择 Skill'
  : prompt.value?.title ?? '未选择提示词')
</script>

<template>
  <section class="mx-auto w-full max-w-4xl space-y-6 px-7 py-6" aria-labelledby="optimize-heading">
    <header>
      <p class="text-cap font-semibold tracking-wide text-ink-3">自动优化</p>
      <h2 id="optimize-heading" class="page-title mt-1 text-ink">在预算内多轮修改与验证</h2>
      <p class="mt-1 text-meta text-ink-3">每轮真实调用优化模型并试跑候选；只创建候选版本，绝不自动启用，也不读取复查集。</p>
    </header>

    <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_290px]">
      <div class="space-y-4 rounded-xl border border-line bg-paper p-4">
        <div>
          <span class="mb-1.5 block text-meta font-medium text-ink-2">优化对象</span>
          <AtelierSegmented
            :model-value="state.optimize.targetKind"
            :options="targetOptions"
            aria-label="优化对象类型"
            @update:model-value="value => store.prepareTarget(value)"
          />
        </div>
        <div class="rounded-lg bg-side px-3 py-2.5">
          <span class="block text-meta text-ink-3">当前对象</span>
          <span class="mt-0.5 block truncate text-ui font-semibold text-ink">{{ targetTitle }}</span>
        </div>

        <div>
          <span class="mb-1.5 block text-meta font-medium text-ink-2">起始版本</span>
          <AtelierSelect
            :model-value="String(state.trial.baseVersion)"
            :options="versionOptions"
            aria-label="优化起始版本"
            @update:model-value="value => state.trial.baseVersion = Number(value)"
          />
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">最多轮数</span>
            <AtelierSelect
              :model-value="String(state.optimize.rounds)"
              :options="roundOptions"
              aria-label="优化轮数"
              @update:model-value="value => state.optimize.rounds = Number(value)"
            />
          </div>
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">最多模型调用</span>
            <Input
              :model-value="String(state.optimize.maxCalls)"
              inputmode="numeric"
              @update:model-value="value => state.optimize.maxCalls = Math.max(1, Math.min(200, Number(value) || 1))"
            />
          </label>
        </div>

        <div>
          <span class="mb-1.5 block text-meta font-medium text-ink-2">优化器模型</span>
          <AtelierSelect
            :model-value="state.optimize.modelId"
            :options="modelOptions"
            aria-label="优化器模型"
            @update:model-value="value => state.optimize.modelId = value"
          />
        </div>

        <div class="rounded-lg border border-line p-3">
          <span class="text-meta font-medium text-ink-2">训练范围</span>
          <p class="mt-1 text-ui text-ink">{{ tuningCases.length }} 个调优案例</p>
          <p class="mt-1 text-meta text-ink-3">优化模型只看到这些调优案例和真实试跑结果。复查集保持独立。</p>
        </div>

        <div class="flex justify-end">
          <Button
            type="button"
            :disabled="state.saving || !tuningCases.length || state.optimize.maxCalls < 2"
            @click="store.runOptimize()"
          >
            <Sparkles class="size-3.5" aria-hidden="true" />{{ state.saving ? '提交中…' : '开始多轮优化' }}
          </Button>
        </div>
        <p v-if="state.optimize.maxCalls < 2" class="text-meta text-brand">至少需要 2 次调用：1 次提案和 1 次候选验证。</p>
      </div>

      <aside class="space-y-3 rounded-xl border border-line bg-side p-4">
        <h3 class="text-ui font-semibold text-ink">预算如何消耗</h3>
        <ul class="space-y-2 text-meta text-ink-2">
          <li>· 先对起始版跑一遍调优集，建立真实基线。</li>
          <li>· 每轮 1 次调用生成提案，再逐案例调用候选。</li>
          <li>· 多步骤 Skill 的每个模型步骤都单独计数。</li>
          <li>· 达到轮数或调用上限即停，保留已有候选和部分报告。</li>
          <li>· 不会调用启用操作；是否采用仍由你决定。</li>
        </ul>
      </aside>
    </div>
  </section>
</template>
