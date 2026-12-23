<script setup lang="ts">
import { computed } from 'vue'
import { PlayIcon as Play } from '@heroicons/vue/24/outline'
import { AtelierSegmented, AtelierSelect, type SelectOption } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLabStore, versionChoices } from './lab-store'

const store = useLabStore()
const { prompt, skill, state, tuningCases } = store

const targetOptions = [
  { value: 'prompt' as const, label: '提示词' },
  { value: 'skill' as const, label: 'Skill' },
]

const repeatOptions: SelectOption[] = [1, 2, 3].map(value => ({ value: String(value), label: `${value} 次` }))

const versions = computed(() => state.trial.targetKind === 'skill'
  ? skill.value?.versions ?? []
  : prompt.value?.versions ?? [])

const versionOptions = computed(() => versionChoices(versions.value))

const candidateOptions = computed<SelectOption[]>(() => [
  { value: '', label: '只跑当前版' },
  ...versionOptions.value,
])

const targetTitle = computed(() => state.trial.targetKind === 'skill'
  ? skill.value?.title ?? '未选择 Skill'
  : prompt.value?.title ?? '未选择提示词')
</script>

<template>
  <section class="mx-auto w-full max-w-4xl space-y-6 px-7 py-6" aria-labelledby="trial-heading">
    <header>
      <p class="text-cap font-semibold tracking-wide text-ink-3">对比试跑</p>
      <h2 id="trial-heading" class="page-title mt-1 text-ink">固定案例，对照两版真实结果</h2>
      <p class="mt-1 text-meta text-ink-3">期望与禁止事项只用于检查输出，不会进入被测提示词。结果保存在实验室任务中。</p>
    </header>

    <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div class="space-y-4 rounded-xl border border-line bg-paper p-4">
        <div>
          <span class="mb-1.5 block text-meta font-medium text-ink-2">评测对象</span>
          <AtelierSegmented
            :model-value="state.trial.targetKind"
            :options="targetOptions"
            aria-label="评测对象类型"
            @update:model-value="value => store.prepareTarget(value)"
          />
        </div>
        <div class="rounded-lg bg-side px-3 py-2.5">
          <span class="block text-meta text-ink-3">当前对象</span>
          <span class="mt-0.5 block truncate text-ui font-semibold text-ink">{{ targetTitle }}</span>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">当前版</span>
            <AtelierSelect
              :model-value="String(state.trial.baseVersion)"
              :options="versionOptions"
              aria-label="当前版"
              @update:model-value="value => state.trial.baseVersion = Number(value)"
            />
          </div>
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">候选版</span>
            <AtelierSelect
              :model-value="state.trial.candidateVersion"
              :options="candidateOptions"
              aria-label="候选版"
              @update:model-value="value => state.trial.candidateVersion = value"
            />
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">每个案例重复</span>
            <AtelierSelect
              :model-value="String(state.trial.repeats)"
              :options="repeatOptions"
              aria-label="重复次数"
              @update:model-value="value => state.trial.repeats = Number(value)"
            />
          </div>
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">模型调用预算</span>
            <Input v-model="state.trial.budgetCalls" inputmode="numeric" placeholder="留空自动估算" />
          </label>
        </div>

        <div class="rounded-lg border border-line p-3">
          <span class="text-meta font-medium text-ink-2">本次使用调优集</span>
          <p class="mt-1 text-ui text-ink">
            {{ tuningCases.length ? `${tuningCases.length} 个已启用调优案例` : '还没有调优案例' }}
          </p>
          <p class="mt-1 text-meta text-ink-3">复查集不会进入这里的试跑；请在右侧单独发起独立复查。</p>
        </div>

        <div class="flex justify-end">
          <Button type="button" :disabled="state.saving || !tuningCases.length" @click="store.runTrial('trial')">
            <Play class="size-3.5" aria-hidden="true" />{{ state.saving ? '提交中…' : '运行对照' }}
          </Button>
        </div>
      </div>

      <aside class="space-y-3 rounded-xl border border-line bg-side p-4">
        <h3 class="text-ui font-semibold text-ink">判定口径</h3>
        <ul class="space-y-2 text-meta text-ink-2">
          <li>· 「必须出现」按原文包含判断，留空则标为未验证。</li>
          <li>· 「禁止出现」命中即判该项失败。</li>
          <li>· 模型实际回报的模型名、每步输出和耗时逐次保留。</li>
          <li>· 调用预算耗尽时保留已完成结果，不把未执行项算作通过。</li>
        </ul>
      </aside>
    </div>
  </section>
</template>
