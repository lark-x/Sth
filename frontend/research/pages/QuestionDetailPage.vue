<script setup lang="ts">
import { ref } from 'vue'
import { useVisit } from '../../layouts/visits'
import { ChevronLeftIcon as ChevronLeft, ChevronRightIcon as ChevronRight, BookOpenIcon as Library, MinusIcon as Minus, ArrowUturnLeftIcon as RotateCcw, MagnifyingGlassIcon as Search, SparklesIcon as Sparkles } from '@heroicons/vue/24/outline'
import { AtelierCheckbox } from '@/components/atelier'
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
import { useRouter } from '@/navigation/context'
import Reflections from '../records/Reflections.vue'
import { clearFindReturn, findHasReturnTarget } from './useFind'
import { useQuestionDetail } from './useQuestionDetail'
import { isImeComposing } from './useResearch'

const props = defineProps<{ questionId: string }>()
const router = useRouter()
const fromFind = findHasReturnTarget()
const {
  state,
  load,
  onReflectionsChanged,
  continueSearch,
  removeStory,
  openPicker,
  closePicker,
  loadMorePicker,
  searchPickerNow,
  retryPicker,
  alreadyInQuestion,
  togglePickerStory,
  addSelectedStories,
} = useQuestionDetail(props.questionId)

const paper = ref<HTMLElement>()
useVisit(() => state.question
  ? { kind: 'question', id: props.questionId, title: state.question.title }
  : undefined, paper)

const backLabel = fromFind ? '返回查找' : '返回我的问题'
const backPath = fromFind ? '/research/find' : '/research/questions'

function goBack(): void {
  router.navigate(backPath, { transition: 'pop' })
}

function openStory(storyId: string): void {
  clearFindReturn()
  router.navigate(`/research/stories/${encodeURIComponent(storyId)}`, { transition: 'push' })
}

function onPickerOpen(open: boolean): void {
  if (!open) closePicker()
}

function onPickerEnter(event: KeyboardEvent): void {
  if (isImeComposing(event)) return
  event.preventDefault()
  searchPickerNow()
}
</script>

<template>
  <div ref="paper" class="scroll-sth min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6 sm:pb-16 lg:px-10 lg:pt-8">
      <Button
        variant="ghost"
        size="sm"
        class="mb-3 hidden md:inline-flex min-h-11 rounded-lg px-2 sm:min-h-8"
        @click="goBack"
      >
        <ChevronLeft class="size-4" aria-hidden="true" />{{ backLabel }}
      </Button>

      <div
        v-if="state.loading && !state.question"
        role="status"
        class="rounded-2xl border border-line bg-canvas/50 px-4 py-10 text-center text-ui text-ink-3"
      >
        正在读取问题…
      </div>

      <div
        v-else-if="state.notFound"
        class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-12 text-center"
      >
        <p class="text-row font-semibold text-ink">找不到这个问题</p>
        <p class="mt-1 text-ui text-ink-2">它可能已被移除，或者链接有误。</p>
        <Button class="mt-4" @click="goBack">返回我的问题</Button>
      </div>

      <div
        v-else-if="state.error && !state.question"
        role="alert"
        class="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-6 text-center"
      >
        <p class="text-ui text-destructive">{{ state.error }}</p>
        <Button variant="outline" class="mt-3" @click="load()">
          <RotateCcw class="size-3.5" aria-hidden="true" />重试
        </Button>
      </div>

      <template v-else-if="state.question">
        <section class="rounded-2xl border border-line bg-accent-brand-soft/40 p-5 sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-cap font-semibold uppercase tracking-[0.14em] text-accent-brand">保留的问题</p>
              <h1 class="page-title mt-2 break-words">{{ state.question.title }}</h1>
              <p class="mt-2 text-meta text-ink-3">
                修订 {{ state.question.revision }} · {{ state.question.stories.length }} 则故事 · {{ state.question.notes.length }} 条感想
              </p>
            </div>
            <Button class="min-h-11 rounded-lg sm:min-h-8" @click="continueSearch">
              <Search class="size-4" aria-hidden="true" />继续查找
            </Button>
          </div>
        </section>

        <section class="mt-6" aria-label="我的感想">
          <Reflections
            target-kind="question"
            :target-id="questionId"
            :notes="state.question.notes"
            :question-stories="state.question.stories"
            @changed="onReflectionsChanged"
          />
        </section>

        <section class="mt-6" aria-labelledby="question-stories-title">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <h2 id="question-stories-title" class="text-row font-semibold text-ink">
                选入的故事
                <span class="ml-1 text-meta font-normal text-ink-3">{{ state.question.stories.length }} 则</span>
              </h2>
              <p class="mt-0.5 text-meta leading-relaxed text-ink-3">
                只表示放入这个问题的阅读集合；不会自动关联问题下的感想。
              </p>
            </div>
            <Button variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="openPicker">
              <Library class="size-3.5" aria-hidden="true" />从故事库选择
            </Button>
          </div>

          <p
            v-if="state.actionError"
            role="alert"
            class="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-meta text-destructive"
          >
            {{ state.actionError }}
          </p>

          <div v-if="state.question.stories.length" class="mt-3 space-y-2.5">
            <article
              v-for="story in state.question.stories"
              :key="story.storyId"
              class="flex items-start gap-2 rounded-2xl border border-line bg-canvas p-3.5 shadow-xs sm:p-4"
            >
              <button
                type="button"
                class="group min-w-0 flex-1 text-left"
                @click="openStory(story.storyId)"
              >
                <span class="flex items-start justify-between gap-2">
                  <strong class="break-words text-row font-semibold text-ink group-hover:text-accent-brand">
                    {{ story.title }}
                  </strong>
                  <ChevronRight class="mt-0.5 size-4 shrink-0 text-ink-3 transition group-hover:text-accent-brand" aria-hidden="true" />
                </span>
                <span class="mt-1 block text-ui leading-relaxed text-ink-2">
                  {{ story.summary || '还没有摘要。' }}
                </span>
              </button>
              <Button
                variant="ghost"
                size="sm"
                class="min-h-11 shrink-0 rounded-lg px-2 text-ink-3 sm:min-h-8"
                :disabled="Boolean(state.removingId)"
                :aria-label="`从问题移除${story.title}`"
                title="从问题移除，保留故事和记录"
                @click="removeStory(story.storyId)"
              >
                <Minus class="size-3.5" aria-hidden="true" />
                {{ state.removingId === story.storyId ? '移除中…' : '移除' }}
              </Button>
            </article>
          </div>

          <div
            v-else
            class="mt-3 rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-10 text-center"
          >
            <Sparkles class="mx-auto size-6 text-accent-brand" aria-hidden="true" />
            <p class="mt-3 text-row font-semibold text-ink">还没有选入故事</p>
            <p class="mt-1 text-ui text-ink-2">可以从故事库选择，也可以继续查找后勾选加入。</p>
          </div>
        </section>
      </template>

      <Dialog :open="state.pickerOpen" @update:open="onPickerOpen">
        <DialogContent
          class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper sm:max-w-xl"
          :show-close-button="!state.pickerBusy"
        >
          <DialogHeader>
            <DialogTitle>从故事库选择</DialogTitle>
            <DialogDescription>只新增问题与故事的关系；不会改动故事、记录或感想关联。</DialogDescription>
          </DialogHeader>
          <div class="space-y-3">
            <div class="relative">
              <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
              <Input
                v-model="state.pickerQuery"
                type="search"
                maxlength="300"
                placeholder="按标题、别名、讲述或感想查找"
                class="min-h-11 bg-paper pl-9 text-base sm:min-h-8 sm:text-ui"
                :disabled="state.pickerBusy"
                @keydown.enter="onPickerEnter"
              />
            </div>
            <div class="scroll-sth max-h-72 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
              <div
                v-if="state.pickerLoading && !state.pickerItems.length"
                role="status"
                class="px-2 py-3 text-meta text-ink-3"
              >
                正在读取故事库…
              </div>
              <div
                v-else-if="state.pickerError && !state.pickerItems.length"
                role="alert"
                class="space-y-2 px-2 py-3 text-meta text-destructive"
              >
                <p>{{ state.pickerError }}</p>
                <Button variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="retryPicker">
                  重试
                </Button>
              </div>
              <p v-else-if="!state.pickerItems.length" class="px-2 py-3 text-meta text-ink-3">
                {{ state.pickerQuery.trim() ? '没有匹配的故事。' : '故事库还是空的，可以先去故事库手动收录。' }}
              </p>
              <template v-else>
                <AtelierCheckbox
                  v-for="story in state.pickerItems"
                  :key="story.storyId"
                  :model-value="state.pickerSelected.includes(story.storyId)"
                  :disabled="state.pickerBusy || alreadyInQuestion(story.storyId)"
                  class="w-full items-start rounded-lg px-2 py-1.5 hover:bg-sel-paper"
                  @update:model-value="togglePickerStory(story.storyId)"
                >
                  <span class="min-w-0">
                    <span class="flex flex-wrap items-center gap-2">
                      <span class="break-words text-ui text-ink">{{ story.title }}</span>
                      <span
                        v-if="alreadyInQuestion(story.storyId)"
                        class="rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-3"
                      >
                        已在此问题中
                      </span>
                    </span>
                    <span class="mt-0.5 line-clamp-2 block text-excerpt text-ink-3">
                      {{ story.summary || '还没有摘要。' }}
                    </span>
                  </span>
                </AtelierCheckbox>
              </template>
            </div>
            <p v-if="state.pickerError && state.pickerItems.length" role="alert" class="text-meta text-destructive">
              {{ state.pickerError }}
            </p>
            <div v-if="state.pickerHasMore || state.pickerLoadMoreError" class="flex flex-col items-center gap-2">
              <p v-if="state.pickerLoadMoreError" role="alert" class="text-meta text-destructive">
                {{ state.pickerLoadMoreError }}
              </p>
              <Button
                variant="outline"
                size="sm"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.pickerLoadingMore"
                @click="loadMorePicker"
              >
                {{ state.pickerLoadingMore ? '正在加载更多…' : state.pickerLoadMoreError ? '重试加载更多' : '加载更多故事' }}
              </Button>
            </div>
            <p class="text-cap text-ink-3">已选 {{ state.pickerSelected.length }} 则；加入后不会追溯关联已有感想。</p>
            <p v-if="state.pickerActionError" role="alert" class="text-meta text-destructive">
              {{ state.pickerActionError }}
            </p>
            <DialogFooter class="gap-2">
              <Button
                type="button"
                variant="ghost"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.pickerBusy"
                @click="closePicker"
              >
                取消
              </Button>
              <Button
                type="button"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.pickerBusy || !state.pickerSelected.length"
                @click="addSelectedStories"
              >
                {{ state.pickerBusy ? '正在加入…' : `加入所选（${state.pickerSelected.length}）` }}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</template>
