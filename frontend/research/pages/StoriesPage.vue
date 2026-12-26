<script setup lang="ts">
import { ref } from 'vue'
import { ChevronRightIcon as ChevronRight, DocumentPlusIcon as FilePlus2, ArrowUturnLeftIcon as RotateCcw, MagnifyingGlassIcon as Search, BooksIcon, XMarkIcon as X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import SourceFields from './SourceFields.vue'
import { useStoriesPage } from './useStories'
import { isImeComposing, preventImeSubmit } from './useResearch'

const scrollEl = ref<HTMLElement | null>(null)
const {
  state,
  load,
  loadMore,
  searchNow,
  openStory,
  openFind,
  openCreate,
  closeCreate,
  submitCreate,
} = useStoriesPage(scrollEl)

function onSearchEnter(event: KeyboardEvent): void {
  if (isImeComposing(event)) return
  event.preventDefault()
  searchNow()
}

function onDialogOpen(open: boolean): void {
  if (!open) closeCreate()
}

function onQueryClear(): void {
  state.query = ''
  searchNow()
}
</script>

<template>
  <div ref="scrollEl" class="scroll-sth min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-5xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-8 md:py-8 lg:px-10">
      <header class="mb-3 flex items-center justify-between gap-3 md:mb-5">
        <div class="flex min-w-0 items-baseline gap-3">
          <h1 class="page-title max-md:sr-only">故事库</h1>
          <span class="text-ui tabular-nums text-ink-2">{{ state.resultQuery ? '匹配' : '已收录' }} {{ state.items.length }} 则{{ state.hasMore ? '+' : '' }}</span>
        </div>
        <Button variant="default" class="min-h-11 rounded-xl md:min-h-10" @click="openCreate">
          <FilePlus2 class="size-4" aria-hidden="true" />手动收录
        </Button>
      </header>

      <section class="mb-4">
        <label for="story-library-query" class="sr-only">查找故事</label>
        <div class="flex flex-wrap gap-2">
          <div class="relative min-w-0 flex-1">
            <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              id="story-library-query"
              v-model="state.query"
              type="search"
              maxlength="300"
              placeholder="标题、别名或讲述"
              class="min-h-11 rounded-xl bg-paper pl-9 text-field md:min-h-10 md:text-ui"
              @keydown.enter="onSearchEnter"
            />
          </div>
          <Button
            variant="outline"
            class="min-h-11 rounded-lg sm:min-h-8"
            :disabled="state.loading"
            @click="searchNow"
          >
            查找
          </Button>
        </div>
        <Button v-if="state.resultQuery" variant="ghost" class="mt-1 min-h-11 max-w-full rounded-xl text-ui text-ink-2" @click="onQueryClear">
          <span class="truncate">清除「{{ state.resultQuery }}」</span><X aria-hidden="true" />
        </Button>
      </section>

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
        正在读取故事库…
      </div>

      <template v-else-if="state.items.length">
        <div class="divide-y divide-line">
          <button
            v-for="story in state.items"
            :key="story.storyId"
            type="button"
            class="group flex w-full min-w-0 flex-col py-4 text-left transition-colors hover:bg-sel-paper focus-visible:outline-2 focus-visible:outline-ring md:px-3"
            @click="openStory(story.storyId)"
          >
            <span class="flex w-full min-w-0 items-start justify-between gap-3">
              <strong class="min-w-0 break-words text-row font-semibold text-ink group-hover:text-accent-brand">
                {{ story.title }}
              </strong>
              <ChevronRight class="mt-0.5 size-4 shrink-0 text-ink-3 transition group-hover:text-accent-brand" aria-hidden="true" />
            </span>
            <span v-if="story.summary" class="mt-1.5 line-clamp-2 text-ui leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
              {{ story.summary }}
            </span>
            <span v-if="story.aliases.length" class="mt-2 line-clamp-1 text-cap text-ink-3">
              别名：{{ story.aliases.join('、') }}
            </span>
            <span class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3">
              <span>{{ story.tellingCount }} 种讲述</span>
              <span v-if="story.noteCount">{{ story.noteCount }} 条感想</span>
              <span v-if="story.questionCount">{{ story.questionCount }} 个问题</span>
            </span>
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
        <BooksIcon aria-hidden="true" />
        <h2 class="text-head font-semibold text-ink">{{ state.resultQuery ? '没有找到匹配的故事' : '故事库还是空的' }}</h2>
        <p class="max-w-sm text-ui leading-relaxed text-ink-2">{{ state.resultQuery ? '试试故事的别名或其中一句话。' : '手动收录听来的故事，或从查找结果中收藏。' }}</p>
        <Button v-if="!state.resultQuery" variant="outline" class="min-h-11 rounded-xl" @click="openFind">去查故事</Button>
      </div>

      <Dialog :open="state.createOpen" @update:open="onDialogOpen">
        <DialogContent
          class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper sm:max-w-2xl"
          :show-close-button="!state.createBusy"
        >
          <DialogHeader>
            <DialogTitle>手动收录故事</DialogTitle>
            <DialogDescription>把听来的故事先存进故事库；正文必填，出处暂缺会标为待查。</DialogDescription>
          </DialogHeader>
          <form class="space-y-4" @submit.prevent="submitCreate" @keydown.enter="preventImeSubmit">
            <div class="space-y-1.5">
              <label for="story-create-title" class="block text-meta font-medium text-ink-2">故事标题（必填）</label>
              <Input
                id="story-create-title"
                v-model="state.form.title"
                maxlength="300"
                placeholder="故事常用名"
                class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
                :disabled="state.createBusy"
              />
            </div>
            <div class="space-y-1.5">
              <label for="story-create-aliases" class="block text-meta font-medium text-ink-2">别名（可选）</label>
              <Input
                id="story-create-aliases"
                v-model="state.form.aliases"
                maxlength="1000"
                placeholder="用顿号、逗号或换行分隔"
                class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
                :disabled="state.createBusy"
              />
            </div>
            <div class="space-y-1.5">
              <label for="story-create-summary" class="block text-meta font-medium text-ink-2">一句话摘要（可选）</label>
              <Input
                id="story-create-summary"
                v-model="state.form.summary"
                maxlength="500"
                placeholder="这则故事大致讲了什么"
                class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
                :disabled="state.createBusy"
              />
            </div>
            <div class="space-y-1.5">
              <label for="story-create-telling-title" class="block text-meta font-medium text-ink-2">讲述名称（可选）</label>
              <Input
                id="story-create-telling-title"
                v-model="state.form.tellingTitle"
                maxlength="300"
                placeholder="默认用故事标题；也可以写成出处里的篇名"
                class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
                :disabled="state.createBusy"
              />
            </div>
            <div class="space-y-1.5">
              <label for="story-create-body" class="block text-meta font-medium text-ink-2">讲述正文（必填）</label>
              <Textarea
                id="story-create-body"
                v-model="state.form.body"
                rows="8"
                maxlength="100000"
                placeholder="先写下你听到或读到的一种讲法"
                class="min-h-44 bg-paper text-base sm:text-ui"
                :disabled="state.createBusy"
              />
              <p class="text-cap text-ink-3">正文必填。之后可在故事详情中添加另一种讲述或修订。</p>
            </div>
            <SourceFields
              :draft="state.form.source"
              id-prefix="story-create-source"
              legend="出处（可选）"
              hint="来源暂缺时会标为待查；摘录和讲述分开保存。"
              :disabled="state.createBusy"
            />
            <p v-if="state.createError" role="alert" class="text-ui text-destructive">{{ state.createError }}</p>
            <DialogFooter class="gap-2">
              <Button
                type="button"
                variant="ghost"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.createBusy"
                @click="closeCreate"
              >
                取消
              </Button>
              <Button
                type="submit"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.createBusy || !state.form.title.trim() || !state.form.body.trim()"
              >
                {{ state.createBusy ? '正在收录…' : '收录故事' }}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</template>
