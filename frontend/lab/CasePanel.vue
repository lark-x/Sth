<script setup lang="ts">
import { computed } from 'vue'
import { CheckIcon as Check, BeakerIcon as FlaskConical, PlusIcon as Plus, ArrowDownOnSquareIcon as Save, SparklesIcon as Sparkles, XMarkIcon as X } from '@heroicons/vue/24/outline'
import { AtelierSegmented, AtelierSelect, type SelectOption } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useLabStore } from './lab-store'
import type { CaseSplit, CaseSource, LabCase } from './types'

const store = useLabStore()
const { bootstrap, state, caseDraft, suggestedCases, tuningCases, reviewCases } = store

const splitOptions = [
  { value: 'tuning' as const, label: '调优集' },
  { value: 'review' as const, label: '独立复查集' },
]

const sourceOptions = [
  { value: 'manual' as const, label: '手工案例' },
  { value: 'failure' as const, label: '标记失败并导入' },
]

const countOptions: SelectOption[] = [1, 2, 3, 4, 5].map(value => ({ value: String(value), label: `${value} 个` }))

const sourceLabel = computed(() => {
  if (caseDraft.sourceKind === 'failure') return '来自明确标记的失败结果'
  if (caseDraft.sourceKind === 'ai') return 'AI 建议'
  return '手工创建'
})

function setSplit(value: CaseSplit) {
  caseDraft.split = value
}

function setSource(value: CaseSource) {
  caseDraft.sourceKind = value
}

function statusLabel(item: LabCase) {
  if (item.status === 'suggested') return '待确认'
  return item.split === 'review' ? '复查集' : '调优集'
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl space-y-6 px-7 py-6" aria-labelledby="cases-heading">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-cap font-semibold tracking-wide text-ink-3">测试案例</p>
        <h2 id="cases-heading" class="page-title mt-1 text-ink">固定输入与可核对结果</h2>
        <p class="mt-1 text-meta text-ink-3">调优集可参与试跑与自动优化；复查集只用于最终独立复查。</p>
      </div>
      <div class="flex gap-2">
        <Button type="button" variant="outline" size="sm" @click="store.newCase('tuning', 'manual')">
          <Plus class="size-3.5" aria-hidden="true" />手工添加
        </Button>
        <Button type="button" variant="outline" size="sm" @click="store.newCase('review', 'failure')">
          <FlaskConical class="size-3.5" aria-hidden="true" />导入失败
        </Button>
      </div>
    </header>

    <div class="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside class="space-y-4">
        <section v-if="suggestedCases.length" class="rounded-xl border border-line bg-paper p-3">
          <h3 class="mb-2 text-ui font-semibold text-ink">AI 建议 · 待确认</h3>
          <ul class="space-y-2">
            <li v-for="item in suggestedCases" :key="item.caseId" class="rounded-lg border border-line p-2.5">
              <button type="button" class="w-full text-left" @click="store.editCase(item)">
                <span class="block truncate text-ui font-medium text-ink">{{ item.title }}</span>
                <span class="mt-1 block text-meta text-ink-3">{{ item.split === 'review' ? '复查集' : '调优集' }} · AI 建议</span>
              </button>
              <div class="mt-2 flex gap-2">
                <Button type="button" size="sm" class="flex-1" :disabled="state.saving" @click="store.reviewSuggestedCase(item.caseId, item.revision, 'accept')">
                  <Check class="size-3.5" aria-hidden="true" />采用
                </Button>
                <Button type="button" variant="outline" size="sm" class="flex-1" :disabled="state.saving" @click="store.reviewSuggestedCase(item.caseId, item.revision, 'dismiss')">
                  <X class="size-3.5" aria-hidden="true" />不用
                </Button>
              </div>
            </li>
          </ul>
        </section>

        <section class="rounded-xl border border-line bg-paper p-3">
          <h3 class="mb-2 text-ui font-semibold text-ink">已启用案例</h3>
          <p v-if="!tuningCases.length && !reviewCases.length" class="text-meta text-ink-3">还没有已启用案例。</p>
          <ul v-else class="space-y-1.5">
            <li v-for="item in [...tuningCases, ...reviewCases]" :key="item.caseId">
              <button
                type="button"
                class="w-full rounded-lg px-2.5 py-2 text-left outline-none hover:bg-side focus-visible:ring-2 focus-visible:ring-ring/30"
                :class="state.selectedCaseId === item.caseId ? 'bg-side' : ''"
                @click="store.editCase(item)"
              >
                <span class="flex items-center justify-between gap-2">
                  <span class="truncate text-ui font-medium text-ink">{{ item.title }}</span>
                  <span class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">{{ statusLabel(item) }}</span>
                </span>
                <span class="mt-0.5 block truncate text-meta text-ink-3">{{ item.input }}</span>
              </button>
            </li>
          </ul>
        </section>

        <section class="rounded-xl border border-line bg-paper p-3">
          <h3 class="flex items-center gap-2 text-ui font-semibold text-ink">
            <Sparkles class="size-4" aria-hidden="true" />AI 扩写案例
          </h3>
          <p class="mt-1 text-meta text-ink-3">模型只提出建议，采用前不会进入试跑。</p>
          <div class="mt-3 space-y-3">
            <label class="block space-y-1">
              <span class="text-meta text-ink-2">主题</span>
              <Input v-model="store.state.expand.topic" placeholder="例如：空渡口与人物约束" />
            </label>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <span class="mb-1 block text-meta text-ink-2">数量</span>
                <AtelierSelect
                  :model-value="String(store.state.expand.count)"
                  :options="countOptions"
                  aria-label="扩写数量"
                  @update:model-value="value => store.state.expand.count = Number(value)"
                />
              </div>
              <div>
                <span class="mb-1 block text-meta text-ink-2">归属</span>
                <AtelierSegmented
                  :model-value="store.state.expand.split"
                  :options="splitOptions"
                  aria-label="扩写案例归属"
                  @update:model-value="value => store.state.expand.split = value"
                />
              </div>
            </div>
            <Button type="button" variant="outline" class="w-full" :disabled="state.saving || !store.state.expand.topic.trim()" @click="store.expandCases">
              生成建议
            </Button>
          </div>
        </section>
      </aside>

      <div class="space-y-4 rounded-xl border border-line bg-paper p-4">
        <div class="flex items-center justify-between">
          <h3 class="text-ui font-semibold text-ink">{{ caseDraft.id ? '编辑案例' : '新案例' }}</h3>
          <span class="text-meta text-ink-3">{{ sourceLabel }}</span>
        </div>

        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">标题</span>
          <Input v-model="caseDraft.title" maxlength="200" placeholder="例如：空渡口不应出现行人" />
        </label>

        <div v-if="!caseDraft.id" class="grid gap-4 sm:grid-cols-2">
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">来源</span>
            <AtelierSegmented :model-value="caseDraft.sourceKind" :options="sourceOptions" aria-label="案例来源" @update:model-value="setSource" />
          </div>
          <div>
            <span class="mb-1.5 block text-meta font-medium text-ink-2">归属</span>
            <AtelierSegmented :model-value="caseDraft.split" :options="splitOptions" aria-label="案例归属" @update:model-value="setSplit" />
          </div>
        </div>
        <div v-else>
          <span class="mb-1.5 block text-meta font-medium text-ink-2">归属</span>
          <AtelierSegmented :model-value="caseDraft.split" :options="splitOptions" aria-label="案例归属" @update:model-value="setSplit" />
        </div>

        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">固定输入</span>
          <Textarea v-model="caseDraft.input" class="min-h-28" maxlength="20000" placeholder="测试时原样交给模型的内容。" />
        </label>

        <div class="grid gap-4 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">必须出现</span>
            <Textarea v-model="caseDraft.expected" class="min-h-20" maxlength="4000" placeholder="留空表示不自动判断。" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">禁止出现</span>
            <Textarea v-model="caseDraft.forbidden" class="min-h-20" maxlength="4000" placeholder="例如：撑伞的行人" />
          </label>
        </div>

        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">允许动作</span>
          <Textarea v-model="caseDraft.allowedActions" class="min-h-16" maxlength="4000" placeholder="写清允许的工具或动作，防止越权。" />
        </label>

        <label v-if="caseDraft.sourceKind === 'failure' && !caseDraft.id" class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">失败结果快照</span>
          <Textarea v-model="caseDraft.sourceSnapshot" class="min-h-24" maxlength="20000" placeholder="保留原始要求、实际提示词或失败输出的可核对片段。" />
        </label>
        <div v-else-if="caseDraft.sourceKind === 'failure' && caseDraft.sourceSnapshot" class="rounded-lg bg-side p-3">
          <span class="block text-meta font-medium text-ink-2">失败结果快照（已固定）</span>
          <p class="mt-1 whitespace-pre-wrap break-words text-meta text-ink-3">{{ caseDraft.sourceSnapshot }}</p>
        </div>

        <div class="flex justify-end">
          <Button type="button" :disabled="state.saving" @click="store.saveCase">
            <Save class="size-3.5" aria-hidden="true" />{{ state.saving ? '保存中…' : caseDraft.id ? '保存修改' : '保存案例' }}
          </Button>
        </div>
      </div>
    </div>
  </section>
</template>
