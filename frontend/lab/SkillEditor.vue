<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDownIcon as ArrowDown, ArrowUpIcon as ArrowUp, PlayIcon as Play, PlusIcon as Plus, ArrowUturnLeftIcon as RotateCcw, ArrowDownOnSquareIcon as Save, TrashIcon as Trash2 } from '@/components/icons'
import { AtelierSelect, type SelectOption } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useLabStore } from './lab-store'
import type { SkillStep } from './types'

const store = useLabStore()
const { bootstrap, skill, state, skillDraft } = store

const modelOptions = computed<SelectOption[]>(() => [
  {
    value: '__default__',
    label: `默认模型${bootstrap.value.models.find(item => item.isDefault)?.model ? ` · ${bootstrap.value.models.find(item => item.isDefault)!.model}` : '（尚未配置）'}`,
  },
  ...bootstrap.value.models.map(item => ({ value: item.modelId, label: item.model })),
])

const toolOptions: SelectOption[] = [
  { value: 'normalize_text', label: '整理空白与行' },
  { value: 'extract_constraints', label: '提取约束句' },
  { value: 'count_characters', label: '统计字符数' },
  { value: 'validate_json', label: '校验并格式化 JSON' },
]

function stepTemplate(step: SkillStep) {
  return step.kind === 'model' ? step.template : ''
}

function setStepTemplate(step: SkillStep, value: string | number) {
  if (step.kind === 'model') step.template = String(value)
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl space-y-5 px-5 py-6 xl:px-7" aria-labelledby="skill-heading">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
      <div class="min-w-0">
        <h2 id="skill-heading" class="page-title line-clamp-2 text-ink [overflow-wrap:anywhere]">{{ skillDraft.title || '新 Skill' }}</h2>
        <p class="mt-1 text-meta text-ink-3">
          <template v-if="skill">第 {{ skill.version }} 版 · {{ skill.version === skill.activeVersion ? '启用中' : '当前启用第 ' + skill.activeVersion + ' 版' }}</template>
          <template v-else>按顺序调用模型并执行本地工具。</template>
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" :disabled="!skillDraft.id" @click="store.openSection('trial')">
          <Play class="size-3.5" aria-hidden="true" />去试跑
        </Button>
        <Button type="button" variant="default" size="sm" class="min-h-9" :disabled="state.saving" @click="store.saveSkill">
          <Save class="size-3.5" aria-hidden="true" />{{ state.saving ? '保存中…' : '保存为新版本' }}
        </Button>
      </div>
    </header>

    <div class="grid items-start gap-6 min-[1380px]:grid-cols-[minmax(0,1fr)_13rem]">
      <div class="space-y-4">
        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">名称</span>
          <Input v-model="skillDraft.title" maxlength="200" placeholder="例如：从记录到画面提示词" />
        </label>
        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">用途说明</span>
          <Textarea v-model="skillDraft.description" class="min-h-20" maxlength="4000" placeholder="说明这个 Skill 负责什么，以及交付什么。" />
        </label>

        <div class="flex items-center justify-between">
          <h3 class="text-ui font-semibold text-ink">有序步骤</h3>
          <div class="flex gap-2">
            <Button type="button" variant="outline" size="sm" @click="store.addModelStep">
              <Plus class="size-3.5" aria-hidden="true" />模型步骤
            </Button>
            <Button type="button" variant="outline" size="sm" @click="store.addToolStep">
              <Plus class="size-3.5" aria-hidden="true" />工具步骤
            </Button>
          </div>
        </div>

        <ol class="space-y-3">
          <li v-for="(step, index) in skillDraft.steps" :key="index" class="rounded-xl border border-line bg-paper p-3.5">
            <div class="flex items-center gap-2">
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-chip text-cap font-semibold text-ink-2">{{ index + 1 }}</span>
              <Input v-model="step.title" class="h-9 flex-1" maxlength="160" aria-label="步骤名称" />
              <Button type="button" variant="ghost" size="icon-sm" aria-label="上移步骤" :disabled="index === 0" @click="store.moveStep(index, -1)">
                <ArrowUp class="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="下移步骤" :disabled="index === skillDraft.steps.length - 1" @click="store.moveStep(index, 1)">
                <ArrowDown class="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="删除步骤" :disabled="skillDraft.steps.length <= 1" @click="store.removeStep(index)">
                <Trash2 class="size-4" aria-hidden="true" />
              </Button>
            </div>

            <div v-if="step.kind === 'model'" class="mt-3 space-y-3">
              <div class="grid gap-3 xl:grid-cols-[minmax(0,1fr)_12rem]">
                <div>
                  <span class="mb-1 block text-meta text-ink-3">使用模型</span>
                  <AtelierSelect
                    :model-value="store.stepModelId(step)"
                    :options="modelOptions"
                    aria-label="步骤模型"
                    @update:model-value="value => store.setStepModelId(step, value)"
                  />
                </div>
                <div class="self-end rounded-lg bg-side px-3 py-2 text-meta text-ink-3">
                  可用变量：<code v-pre>{{input}}</code>、<code v-pre>{{previous}}</code>
                </div>
              </div>
              <label class="block space-y-1">
                <span class="text-meta text-ink-3">步骤提示词</span>
                <Textarea
                  :model-value="stepTemplate(step)"
                  class="min-h-24 font-mono"
                  maxlength="20000"
                  @update:model-value="value => setStepTemplate(step, value)"
                />
              </label>
            </div>

            <div v-else class="mt-3">
              <span class="mb-1 block text-meta text-ink-3">安全工具（无网络、无文件写入）</span>
              <AtelierSelect
                :model-value="step.tool"
                :options="toolOptions"
                aria-label="步骤工具"
                @update:model-value="value => store.setStepTool(step, value)"
              />
            </div>
          </li>
        </ol>

        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">版本说明</span>
          <Input v-model="skillDraft.note" maxlength="2000" placeholder="这次改了什么" />
        </label>
      </div>

      <aside class="space-y-3 border-t border-line pt-4 min-[1380px]:border-t-0 min-[1380px]:pt-0">
        <div class="flex items-center justify-between">
          <h3 class="text-ui font-semibold text-ink">版本</h3>
          <Button v-if="skill?.previousVersion" type="button" variant="ghost" size="sm" :disabled="state.saving" @click="store.rollbackSkillVersion">
            <RotateCcw class="size-3.5" aria-hidden="true" />回退
          </Button>
        </div>
        <p v-if="!skill" class="text-meta text-ink-3">保存第一版后显示版本历史。</p>
        <ol v-else class="space-y-1.5">
          <li v-for="item in skill.versions" :key="item.version" class="rounded-lg border border-line p-2.5">
            <button type="button" class="w-full text-left" @click="store.loadSkillVersion(item.version)">
              <span class="flex items-center justify-between gap-2 text-ui font-medium text-ink">
                第 {{ item.version }} 版
                <span v-if="item.isActive" class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2">启用中</span>
              </span>
              <span class="mt-1 block text-meta text-ink-3">{{ item.origin === 'optimize' ? '自动优化候选' : '手工保存' }}</span>
              <span v-if="item.note" class="mt-1 block break-words text-meta text-ink-2">{{ item.note }}</span>
            </button>
            <Button
              v-if="!item.isActive"
              type="button"
              variant="outline"
              size="sm"
              class="mt-2 w-full"
              :disabled="state.saving"
              @click="store.activateSkillVersion(item.version)"
            >启用第 {{ item.version }} 版</Button>
          </li>
        </ol>
      </aside>
    </div>
  </section>
</template>
