<script setup lang="ts">
import { PlayIcon as Play, ArrowUturnLeftIcon as RotateCcw, ArrowDownOnSquareIcon as Save, SparklesIcon as Sparkles } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useLabStore } from './lab-store'

const store = useLabStore()
const { prompt, state, promptDraft } = store
</script>

<template>
  <section class="mx-auto w-full max-w-5xl space-y-5 px-5 py-6 xl:px-7" aria-labelledby="prompt-heading">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
      <div class="min-w-0">
        <h2 id="prompt-heading" class="page-title line-clamp-2 text-ink [overflow-wrap:anywhere]">{{ promptDraft.title || '新提示词' }}</h2>
        <p class="mt-1 text-meta text-ink-3">
          <template v-if="prompt">第 {{ prompt.version }} 版 · {{ prompt.version === prompt.activeVersion ? '启用中' : '当前启用第 ' + prompt.activeVersion + ' 版' }}</template>
          <template v-else>首次保存将启用第 1 版。后续修改会存为候选版。</template>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" :disabled="!promptDraft.id" @click="store.openSection('trial')">
          <Play class="size-3.5" aria-hidden="true" />去试跑
        </Button>
        <Button type="button" variant="outline" size="sm" :disabled="!promptDraft.id" @click="store.openSection('optimize')">
          <Sparkles class="size-3.5" aria-hidden="true" />去优化
        </Button>
        <Button type="button" variant="default" size="sm" class="min-h-9" :disabled="state.saving" @click="store.savePrompt">
          <Save class="size-3.5" aria-hidden="true" />{{ state.saving ? '保存中…' : '保存为新版本' }}
        </Button>
      </div>
    </header>

    <div class="grid items-start gap-6 min-[1380px]:grid-cols-[minmax(0,1fr)_13rem]">
      <div class="space-y-4">
        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">标题</span>
          <Input v-model="promptDraft.title" maxlength="200" placeholder="例如：画面构思" />
        </label>
        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">系统指令</span>
          <Textarea v-model="promptDraft.system" class="min-h-36 text-ui leading-relaxed" maxlength="40000" placeholder="定义角色、边界和稳定规则。" />
        </label>
        <label class="block space-y-1.5">
          <span class="text-meta font-medium text-ink-2">任务模板</span>
          <Textarea v-model="promptDraft.template" class="min-h-36 font-mono text-ui leading-relaxed" maxlength="40000" placeholder="{{input}}" />
          <span class="block text-meta text-ink-3">用 <code v-pre>{{input}}</code> 放入案例的固定输入。期望和禁止事项只用于判定，不会泄露给被测模型。</span>
        </label>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">变量</span>
            <Input v-model="promptDraft.variables" placeholder="input, tone" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-meta font-medium text-ink-2">版本说明</span>
            <Input v-model="promptDraft.note" maxlength="2000" placeholder="这次改了什么" />
          </label>
        </div>
      </div>

      <aside class="space-y-3 border-t border-line pt-4 min-[1380px]:border-t-0 min-[1380px]:pt-0">
        <div class="flex items-center justify-between">
          <h3 class="text-ui font-semibold text-ink">版本</h3>
          <Button v-if="prompt?.previousVersion" type="button" variant="ghost" size="sm" :disabled="state.saving" @click="store.rollbackPromptVersion">
            <RotateCcw class="size-3.5" aria-hidden="true" />回退
          </Button>
        </div>
        <p v-if="!prompt" class="text-meta text-ink-3">保存第一版后显示版本历史。</p>
        <ol v-else class="space-y-1.5">
          <li v-for="item in prompt.versions" :key="item.version" class="rounded-lg border border-line p-2.5">
            <button type="button" class="w-full text-left" @click="store.loadPromptVersion(item.version)">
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
              @click="store.activatePromptVersion(item.version)"
            >启用第 {{ item.version }} 版</Button>
          </li>
        </ol>
      </aside>
    </div>
  </section>
</template>
