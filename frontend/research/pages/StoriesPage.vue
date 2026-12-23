<script setup lang="ts">
import { ref } from 'vue'
import { ChevronRightIcon as ChevronRight, DocumentPlusIcon as FilePlus2, ArrowUturnLeftIcon as RotateCcw, MagnifyingGlassIcon as Search, SparklesIcon as Sparkles, XMarkIcon as X } from '@heroicons/vue/24/outline'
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
    <div class="mx-auto w-full max-w-5xl px-4 pb-28 pt-5 sm:px-6 sm:pb-16 lg:px-10 lg:pt-8">
      <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-cap font-semibold uppercase tracking-[0.16em] text-accent-brand">STORY LIBRARY</p>
          <h1 class="page-title mt-1">故事库</h1>
          <p class="mt-1 max-w-2xl text-ui leading-relaxed text-ink-2">
            收录听来的故事、不同讲述与各自出处；来源暂缺时会标为待查。
          </p>
        </div>
        <Button class="min-h-11 rounded-lg sm:min-h-8" @click="openCreate">
          <FilePlus2 class="size-4" aria-hidden="true" />手动收录
        </Button>
      </header>

      <section class="mb-5 rounded-2xl border border-line bg-canvas p-3.5 shadow-xs sm:p-4">
        <label for="story-library-query" class="mb-1.5 block text-meta font-medium text-ink-2">查找故事</label>
        <div class="flex flex-wrap gap-2">
          <div class="relative min-w-0 flex-1">
            <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              id="story-library-query"
              v-model="state.query"
              type="search"
              maxlength="300"
              placeholder="按标题、别名、讲述或感想文字查找"
              class="min-h-11 bg-paper pl-9 text-base sm:min-h-8 sm:text-ui"
              @keydown.enter="onSearchEnter"
            />
          </div>
          <Button
            v-if="state.query.trim()"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            @click="onQueryClear"
          >
            <X class="size-3.5" aria-hidden="true" />清除
          </Button>
          <Button
            variant="outline"
            class="min-h-11 rounded-lg sm:min-h-8"
            :disabled="state.loading"
            @click="searchNow"
          >
            <Search class="size-3.5" aria-hidden="true" />查找
          </Button>
        </div>
        <p class="mt-2 text-cap text-ink-3">
          {{ state.resultQuery ? `当前筛选「${state.resultQuery}」` : '显示全部已收录故事' }} · 已显示 {{ state.items.length }} 则
        </p>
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
        <div class="grid gap-3 md:grid-cols-2">
          <button
            v-for="story in state.items"
            :key="story.storyId"
            type="button"
            class="group flex min-h-32 flex-col rounded-2xl border border-line bg-canvas p-4 text-left shadow-xs transition hover:border-accent-brand/40 hover:shadow-md"
            @click="openStory(story.storyId)"
          >
            <span class="flex items-start justify-between gap-3">
              <strong class="min-w-0 break-words text-row font-semibold text-ink group-hover:text-accent-brand">
                {{ story.title }}
              </strong>
              <ChevronRight class="mt-0.5 size-4 shrink-0 text-ink-3 transition group-hover:text-accent-brand" aria-hidden="true" />
            </span>
            <span class="mt-1.5 line-clamp-3 flex-1 text-ui leading-relaxed text-ink-2">
              {{ story.summary || '打开故事查看讲述与出处。' }}
            </span>
            <span v-if="story.aliases.length" class="mt-2 line-clamp-1 text-cap text-ink-3">
              别名：{{ story.aliases.join('、') }}
            </span>
            <span class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3">
              <span>{{ story.tellingCount }} 种讲述</span>
              <span>{{ story.noteCount }} 条感想</span>
              <span>{{ story.questionCount }} 个问题</span>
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

      <div
        v-else-if="!state.error"
        class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-12 text-center"
      >
        <Sparkles class="mx-auto size-6 text-accent-brand" aria-hidden="true" />
        <p class="mt-3 text-row font-semibold text-ink">
          {{ state.query.trim() ? '没有找到匹配的故事' : '故事库还是空的' }}
        </p>
        <p class="mx-auto mt-1 max-w-md text-ui leading-relaxed text-ink-2">
          {{ state.query.trim() ? '换几个词再试，或清除筛选查看全部故事。' : '可以手动收录听来的故事，也可以先去查故事再收录。' }}
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <Button v-if="state.query.trim()" variant="outline" @click="onQueryClear">清除筛选</Button>
          <Button v-else @click="openCreate"><FilePlus2 class="size-4" aria-hidden="true" />手动收录</Button>
          <Button v-if="!state.query.trim()" variant="outline" @click="openFind">去查故事</Button>
        </div>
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
