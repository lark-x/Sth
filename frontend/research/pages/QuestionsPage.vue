<script setup lang="ts">
import { ref } from 'vue'
import { BookmarkIcon as Bookmark, ChevronRightIcon as ChevronRight, PlusIcon as Plus, ArrowUturnLeftIcon as RotateCcw, QuestionMarkCircleIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import QuestionComposerDialog from './QuestionComposerDialog.vue'
import { useQuestionsPage } from './useQuestions'

const scrollEl = ref<HTMLElement | null>(null)
const { state, load, loadMore, openQuestion, composer } = useQuestionsPage(scrollEl)

function openCreate(): void {
  composer.openWith('')
}
</script>

<template>
  <div ref="scrollEl" class="scroll-sth min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-4xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-8 md:py-8 lg:px-10">
      <header class="mb-3 flex items-center justify-between gap-3 md:mb-5">
        <div class="flex items-baseline gap-3">
          <h1 class="page-title max-md:sr-only">我的问题</h1>
          <span class="text-ui tabular-nums text-ink-2">{{ state.items.length }} 个问题{{ state.hasMore ? '+' : '' }}</span>
        </div>
        <Button variant="default" class="min-h-11 rounded-xl md:min-h-10" @click="openCreate">
          <Plus class="size-4" aria-hidden="true" />保留问题
        </Button>
      </header>

      <div
        v-if="state.error"
        role="alert"
        class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-ui text-destructive"
      >
        <span>{{ state.error }}</span>
        <Button variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="load(true)">
          <RotateCcw class="size-3.5" aria-hidden="true" />重试
        </Button>
      </div>

      <div
        v-if="state.loading && !state.items.length"
        role="status"
        class="rounded-2xl border border-line bg-canvas/50 px-4 py-10 text-center text-ui text-ink-3"
      >
        正在读取问题列表…
      </div>

      <template v-else-if="state.items.length">
        <div class="divide-y divide-line">
          <button
            v-for="question in state.items"
            :key="question.questionId"
            type="button"
            class="group flex w-full items-center gap-3 py-4 text-left transition-colors hover:bg-sel-paper focus-visible:outline-2 focus-visible:outline-ring md:px-3"
            @click="openQuestion(question.questionId)"
          >
            <QuestionMarkCircleIcon class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <strong class="block break-words text-row font-semibold text-ink group-hover:text-accent-brand">
                {{ question.title }}
              </strong>
              <span class="mt-1 block text-meta text-ink-3">
                {{ question.stories.length }} 则故事 · {{ question.notes.length }} 条感想
              </span>
            </span>
            <ChevronRight class="mt-1 size-4 shrink-0 text-ink-3 transition group-hover:text-accent-brand" aria-hidden="true" />
          </button>
        </div>
        <div v-if="state.hasMore || state.loadMoreError" class="mt-4 flex flex-col items-center gap-2">
          <p v-if="state.loadMoreError" role="alert" class="text-meta text-destructive">{{ state.loadMoreError }}</p>
          <Button variant="outline" :disabled="state.loadingMore" @click="loadMore">
            {{ state.loadingMore ? '正在加载更多…' : state.loadMoreError ? '重试加载更多' : '加载更多' }}
          </Button>
        </div>
      </template>

      <div v-else-if="!state.error" class="workspace-empty">
        <Bookmark aria-hidden="true" />
        <h2 class="text-head font-semibold text-ink">还没有保留的问题</h2>
        <p class="max-w-xs text-ui leading-relaxed text-ink-2">先记下想追问的事，之后可以写感想或关联故事。</p>
      </div>

      <QuestionComposerDialog :controller="composer" />
    </div>
  </div>
</template>
