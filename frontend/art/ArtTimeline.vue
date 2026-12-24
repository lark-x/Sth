<script setup lang="ts">
import { ref } from 'vue'
import { ArrowPathIcon as RefreshCw, SparklesIcon } from '@heroicons/vue/24/outline'
import SaveInspiration from './SaveInspiration.vue'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  groupStatusText,
  imageHrefFor,
  itemStatusText,
  type ArtBranchState,
  type ArtGroup,
  type ArtMessage,
  type ArtMethod,
  type ArtServiceId,
} from './api'

defineProps<{
  loading: boolean
  busy: boolean
  draftConflict: boolean
  state: ArtBranchState | null
  timeline: Array<{ message: ArtMessage; group?: ArtGroup }>
  serviceLabel: (id: ArtServiceId) => string
  methodLabel: (method: ArtMethod) => string
}>()

const emit = defineEmits<{
  dismissKeyboard: [event: Event]
  openImage: [key: string | undefined]
  useAsReference: [key: string | undefined]
  retry: [group: ArtGroup | undefined]
}>()

const scrollEl = ref<HTMLElement | null>(null)
defineExpose({ scrollEl })
</script>

<template>
  <div class="flex min-h-0 flex-col lg:border-r lg:border-line">
    <div
      ref="scrollEl"
      class="scroll-sth min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 lg:px-6"
      aria-live="polite"
      @click="emit('dismissKeyboard', $event)"
    >
      <div v-if="loading && !state" class="mx-auto flex max-w-md flex-col items-center justify-center gap-3 py-12 text-center text-ui text-ink-3">
        <RefreshCw class="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span>正在打开构思…</span>
      </div>
      <div v-else-if="state && !state.messages.length" class="art-empty mx-auto flex max-w-sm flex-col items-center px-5 py-12 text-center">
        <span class="mb-3 flex size-12 items-center justify-center rounded-2xl bg-accent-brand-soft text-accent-brand" aria-hidden="true">
          <SparklesIcon class="size-6" />
        </span>
        <p class="text-head font-semibold text-ink">从一句感想开始</p>
        <p class="mt-1.5 text-ui leading-6 text-ink-2">
          写下你想象中的画面，或先聊聊构图。
        </p>
      </div>

      <template v-for="(entry, index) in timeline" :key="entry.message.messageId">
        <div v-if="entry.message.role === 'user'" class="flex justify-end">
          <div class="max-w-[85%] rounded-[20px] rounded-br-md bg-side px-4 py-2.5 text-body leading-relaxed text-ink lg:text-ui">
            <p class="whitespace-pre-wrap break-words">{{ entry.message.content }}</p>
            <p v-if="entry.message.kind === 'prompt'" class="mt-1 text-cap text-ink-3">整理提示词</p>
          </div>
        </div>

        <div v-else class="flex justify-start">
          <div class="w-full min-w-0 text-body text-ink lg:text-ui">
            <template v-if="entry.message.kind === 'result'">
              <div v-if="entry.group && entry.group.status !== 'succeeded'" class="mb-2 flex flex-wrap items-center gap-2">
                <Badge variant="outline">{{ groupStatusText(entry.group.status) }}</Badge>
                <span class="text-meta text-ink-3">
                  {{ methodLabel(entry.group.method) }} · {{ entry.group.count }} 张
                </span>
              </div>
              <template v-if="entry.group">
                <p
                  v-if="entry.group.prompt !== state?.messages[index - 1]?.content"
                  class="mb-2 line-clamp-2 whitespace-pre-wrap break-words text-meta text-ink-3"
                >{{ entry.group.prompt }}</p>
                <template v-if="entry.group.count === 1">
                  <article v-for="item in entry.group.items" :key="item.itemId" class="min-w-0">
                    <button
                      v-if="item.imageKey"
                      type="button"
                      class="block w-full overflow-hidden rounded-2xl bg-side text-left shadow-xs transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      :aria-label="`查看生成图片 ${item.position + 1}`"
                      @click="emit('openImage', item.imageKey)"
                    >
                      <img
                        :src="item.href || imageHrefFor(item.imageKey ?? '')"
                        :alt="`候选图片 ${item.position + 1}`"
                        class="max-h-[26rem] w-full object-contain"
                      />
                    </button>
                    <div v-else class="flex min-h-36 items-center justify-center rounded-2xl bg-side px-4 py-6 text-center text-meta text-ink-3">
                      {{ item.status === 'queued' ? '等待生成…' : item.status === 'running' ? '正在生成…' : itemStatusText(item.status) }}
                    </div>
                    <p v-if="item.error" class="mt-2 text-meta leading-5 text-brand">{{ item.error }}</p>
                    <div v-if="item.imageKey" class="mt-2 flex items-center justify-between gap-2 px-0.5">
                      <span class="min-w-0 truncate text-cap text-ink-3">
                        {{ methodLabel(entry.group.method) }} · {{ serviceLabel(entry.group.service) }}
                      </span>
                      <div class="flex shrink-0 items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          class="h-8 min-h-8 coarse:h-8 rounded-full bg-chip px-3 text-meta font-medium text-ink hover:bg-sel-side"
                          :disabled="busy || draftConflict"
                          @click="emit('useAsReference', item.imageKey)"
                        >
                          用这张继续
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          class="h-8 min-h-8 coarse:h-8 rounded-full px-2.5 text-meta text-ink-2 hover:bg-chip"
                          @click="emit('openImage', item.imageKey)"
                        >
                          查看详情
                        </Button>
                      </div>
                    </div>
                    <p v-else-if="!item.error" class="mt-1.5 px-0.5 text-cap text-ink-3">{{ itemStatusText(item.status) }}</p>
                  </article>
                </template>
                <div v-else class="grid grid-cols-2 gap-2.5">
                  <article
                    v-for="item in entry.group.items"
                    :key="item.itemId"
                    class="min-w-0 overflow-hidden rounded-2xl bg-side/55"
                  >
                    <button
                      v-if="item.imageKey"
                      type="button"
                      class="block w-full overflow-hidden bg-chip text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      :aria-label="`查看生成图片 ${item.position + 1}`"
                      @click="emit('openImage', item.imageKey)"
                    >
                      <img
                        :src="item.href || imageHrefFor(item.imageKey ?? '')"
                        :alt="`候选图片 ${item.position + 1}`"
                        class="max-h-[20rem] w-full object-contain"
                      />
                    </button>
                    <div v-else class="flex min-h-32 items-center justify-center px-3 py-6 text-center text-meta text-ink-3">
                      {{ item.status === 'queued' ? '等待生成…' : item.status === 'running' ? '正在生成…' : itemStatusText(item.status) }}
                    </div>
                    <div class="space-y-1.5 px-2.5 py-2">
                      <p v-if="item.error" class="text-meta leading-5 text-brand">{{ item.error }}</p>
                      <div v-if="item.imageKey" class="flex flex-wrap items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          class="h-7 min-h-7 coarse:h-7 rounded-full bg-chip px-2.5 text-cap font-medium text-ink hover:bg-sel-side"
                          :disabled="busy || draftConflict"
                          @click="emit('useAsReference', item.imageKey)"
                        >
                          用这张继续
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          class="h-7 min-h-7 coarse:h-7 rounded-full px-2 text-cap text-ink-2 hover:bg-chip"
                          @click="emit('openImage', item.imageKey)"
                        >
                          详情
                        </Button>
                      </div>
                      <p v-else class="text-cap text-ink-3">{{ itemStatusText(item.status) }}</p>
                    </div>
                  </article>
                </div>
                <div v-if="entry.group.status === 'partial' || entry.group.status === 'failed' || entry.group.status === 'unknown'" class="mt-2.5">
                  <Button size="sm" variant="outline" class="h-9 min-h-9 coarse:h-9 rounded-full px-3.5 text-meta" :disabled="busy" @click="emit('retry', entry.group)">
                    重试失败项
                  </Button>
                </div>
              </template>
              <p v-else class="whitespace-pre-wrap text-ui text-ink-2">{{ entry.message.content }}</p>
            </template>
            <template v-else>
              <p class="whitespace-pre-wrap break-words leading-7 lg:leading-6" :class="entry.message.status === 'failed' ? 'text-brand' : 'text-ink'">
                {{ entry.message.content }}
              </p>
              <SaveInspiration
                v-if="entry.message.status === 'complete'"
                class="mt-1.5"
                :prompt="entry.message.content"
                :source-text="state?.concept.sourceText"
              />
            </template>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
