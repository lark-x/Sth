<script setup lang="ts">
import { ref } from 'vue'
import { BookmarkIcon as Bookmark, ChevronRightIcon as ChevronRight, PlusIcon as Plus, ArrowUturnLeftIcon as RotateCcw, SparklesIcon as Sparkles } from '@heroicons/vue/24/outline'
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
    <div class="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6 sm:pb-16 lg:px-10 lg:pt-8">
      <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-cap font-semibold uppercase tracking-[0.16em] text-accent-brand">MY QUESTIONS</p>
          <h1 class="page-title mt-1">我的问题</h1>
          <p class="mt-1 max-w-2xl text-ui leading-relaxed text-ink-2">
            先保留真正想追的问题；它可以没有故事，也可以没有感想。
          </p>
        </div>
        <Button class="min-h-11 rounded-lg sm:min-h-8" @click="openCreate">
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
        <div class="space-y-3">
          <button
            v-for="question in state.items"
            :key="question.questionId"
            type="button"
            class="group flex w-full items-start gap-3 rounded-2xl border border-line bg-canvas p-4 text-left shadow-xs transition hover:border-accent-brand/40 hover:shadow-md"
            @click="openQuestion(question.questionId)"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-brand-soft text-meta font-semibold text-accent-brand"
              aria-hidden="true"
            >
              ?
            </span>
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

      <div
        v-else-if="!state.error"
        class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-12 text-center"
      >
        <Sparkles class="mx-auto size-6 text-accent-brand" aria-hidden="true" />
        <p class="mt-3 text-row font-semibold text-ink">还没有保留的问题</p>
        <p class="mx-auto mt-1 max-w-md text-ui leading-relaxed text-ink-2">
          先把正在追问的一句话留下来；之后可以写感想，也可以继续查找故事。
        </p>
        <Button class="mt-4" @click="openCreate">
          <Bookmark class="size-4" aria-hidden="true" />保留第一个问题
        </Button>
      </div>

      <QuestionComposerDialog :controller="composer" />
    </div>
  </div>
</template>
