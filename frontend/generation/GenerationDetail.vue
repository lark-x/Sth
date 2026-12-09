<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { GENERATION, loadGenerationDetail } from './store'
import type { GenerationDetail, GenerationPrompt, GenerationResult } from './types'

const props = defineProps<{ generationId: string, page?: 'detail' | 'prompt' | 'result', resultId?: string }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })

const detail = computed(() => GENERATION.detail as GenerationDetail | GenerationPrompt | GenerationResult | null)
const state = computed(() => GENERATION.detailState)
const isPrompt = computed(() => props.page === 'prompt')
const isResult = computed(() => props.page === 'result')
const status = computed(() => 'status' in (detail.value ?? {}) ? (detail.value as GenerationDetail | GenerationPrompt).status : undefined)

function collectionHref() {
  return '/generations'
}
function detailHref() {
  return `/generations/${encodeURIComponent(props.generationId)}`
}
function promptHref() {
  return `${detailHref()}/prompt`
}
function resultHref() {
  // 后端 result.href 是 /generations/:generationId/result；resultId 只用于 generations.result.get 请求
  const result = (detail.value as GenerationDetail | null)?.result?.href
  return result ?? `${detailHref()}/result`
}
function back() {
  navigate(collectionHref())
}

watch(() => [props.generationId, props.page], () => {
  if (props.page === 'prompt') void loadGenerationDetail('prompt', props.generationId).catch(() => { /* 错误状态由模板展示 */ })
  // 结果页的路径 id 是 generationId：store 内部先 generations.get 拿真实 resultId 再读结果
  else if (props.page === 'result') void loadGenerationDetail('result', props.generationId).catch(() => { /* 错误状态由模板展示 */ })
  else void loadGenerationDetail('generation', props.generationId).catch(() => { /* 错误状态由模板展示 */ })
}, { immediate: true })
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回生成记录" class="-ml-2 flex-none text-ink-2" data-nav data-current="true" @click="back()"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">{{ detail?.title ?? '生成记录' }}</h1>
      <span v-if="status" class="flex-none rounded-sm bg-chip px-2 py-1 text-meta text-ink-2">{{ status }}</span>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-10 pt-4 sm:px-14">
        <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="state === 'error'" class="text-ui text-ink-2">
          <p>生成记录没有读出来。</p>
          <p class="mt-1 text-meta text-ink-3">{{ GENERATION.detailError }}</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="props.page === 'prompt' ? loadGenerationDetail('prompt', props.generationId) : props.page === 'result' ? loadGenerationDetail('result', props.generationId) : loadGenerationDetail('generation', props.generationId)">重试</Button>
        </div>

        <template v-else-if="detail">
          <div class="mx-auto max-w-[36em] space-y-5">
            <div class="flex gap-2 text-ui">
              <a :href="detailHref()" class="text-ink underline">详情</a>
              <a :href="promptHref()" class="text-ink underline">提示词</a>
              <a :href="resultHref()" class="text-ink underline">结果</a>
            </div>

            <template v-if="isPrompt && 'messages' in detail">
              <section v-for="(message, mi) in (detail as GenerationPrompt).messages" :key="`${message.role}:${mi}`" class="rounded-md border border-line p-3">
                <h3 class="text-ui font-semibold text-ink">{{ message.role === 'system' ? '系统' : '作者' }}</h3>
                <div v-for="(part, pi) in message.parts" :key="pi" class="mt-2">
                  <p v-if="part.type === 'text'" class="whitespace-pre-wrap text-ui text-ink-2">{{ part.text }}</p>
                  <p v-else class="text-ui text-ink-2">[{{ part.type === 'image' ? '图片' : '音频' }}] {{ part.asset.href }}</p>
                </div>
              </section>
            </template>

            <template v-else-if="isResult && 'output' in detail">
              <pre class="whitespace-pre-wrap rounded-md border border-line p-3 text-ui text-ink-2">{{ JSON.stringify((detail as GenerationResult).output, null, 2) }}</pre>
            </template>

            <template v-else-if="'composition' in detail">
              <pre class="whitespace-pre-wrap rounded-md border border-line p-3 text-ui text-ink-2">{{ JSON.stringify((detail as GenerationDetail).composition, null, 2) }}</pre>
            </template>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
