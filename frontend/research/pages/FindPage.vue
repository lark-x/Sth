<script setup lang="ts">
import { computed, ref } from 'vue'
import { BookmarkIcon as Bookmark, ChevronRightIcon as ChevronRight, ArrowUturnRightIcon as CornerDownRight, ArrowTopRightOnSquareIcon as ExternalLink, PencilSquareIcon as FilePenLine, ArrowUturnLeftIcon as RotateCcw, MagnifyingGlassIcon as Search, SparklesIcon as Sparkles } from '@heroicons/vue/24/outline'
import { AtelierCheckbox, AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import ExternalSearch from '../ExternalSearch.vue'
import QuestionComposerDialog from './QuestionComposerDialog.vue'
import { useFindPage } from './useFind'
import { useQuestionComposer } from './useQuestionComposer'
import { sourceMeta } from '../records/anchor'
import { isImeComposing, safeHttpHref, sourceStatusLabel } from './useResearch'
import type { SearchMode } from './types'

const scrollEl = ref<HTMLElement | null>(null)
const find = useFindPage(scrollEl)
const {
  state,
  context,
  hasSelectionContext,
  isQuestionContext,
  isNoteContext,
  isAlreadyInQuestion,
  isLinkedToNote,
  search,
  loadMore,
  setMode,
  toggleSelect,
  selectAllVisible,
  clearSelection,
  addSelectedToQuestion,
  linkSelectedToNote,
  dropContext,
  togglePreview,
  retryPreview,
  saveQueryAsRecord,
  openStory,
  openQuestion,
  openRecord,
  openExternalSaved,
  onExternalSaved,
} = find

const composer = useQuestionComposer({
  onCreated(question) {
    openQuestion(question.questionId)
  },
  onOpenExisting(question) {
    openQuestion(question.questionId)
  },
})

const modeOptions: Array<{ value: SearchMode; label: string }> = [
  { value: 'recall', label: '找回故事' },
  { value: 'discover', label: '发现故事' },
]

const savedQueryRecord = computed(() =>
  state.savedRecord && state.savedRecord.query === state.query.trim() ? state.savedRecord : null,
)

const contextTitle = computed(() => {
  if (isQuestionContext.value) {
    return state.question?.title || (state.questionError ? '原问题暂不可用' : '正在读取原问题…')
  }
  if (isNoteContext.value) {
    if (state.note) {
      return state.note.untitled
        ? (state.note.body.slice(0, 28) || '原记录')
        : state.note.title
    }
    return state.noteError ? '原记录暂不可用' : '正在读取原记录…'
  }
  return ''
})

const contextMetaError = computed(() => (isQuestionContext.value ? state.questionError : state.noteError))
const modeHint = computed(() =>
  state.mode === 'recall'
    ? '用标题、别名、人物、原句或记得的情节，查自己的收藏。'
    : '围绕问题或主题，看看收藏中的故事如何回应；只使用本地收藏。',
)
const placeholder = computed(() =>
  state.mode === 'recall' ? '还记得哪些情节、人物或原句？' : '最近在想什么？试着从一个问题开始。',
)
const resultHeading = computed(() =>
  state.resultMode === 'recall' ? '收藏中的核对结果' : '收藏中的回应线索',
)
const externalReady = computed(() =>
  state.attempted
  && !state.loading
  && !state.error
  && Boolean(state.query.trim())
  && state.query.trim() === state.submittedQuery,
)

function onQueryEnter(event: KeyboardEvent): void {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || isImeComposing(event)) return
  event.preventDefault()
  search()
}

function onModeChange(mode: SearchMode): void {
  setMode(mode)
}

function openComposer(): void {
  composer.openWith(state.query.trim())
}

function openContextQuestion(): void {
  if (state.contextQuestionId) openQuestion(state.contextQuestionId)
}

function openContextRecord(): void {
  if (state.contextNoteId) openRecord(state.contextNoteId)
}

function previewOf(storyId: string) {
  return state.preview[storyId]
}

function previewTellings(storyId: string) {
  return state.preview[storyId]?.story?.tellings ?? []
}
</script>

<template>
  <div ref="scrollEl" class="scroll-sth min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-5xl px-4 pb-28 pt-5 sm:px-6 sm:pb-16 lg:px-10 lg:pt-8">
      <header class="mb-4">
        <p class="text-cap font-semibold uppercase tracking-[0.16em] text-accent-brand">FIND STORIES</p>
        <h1 class="page-title mt-1">查故事</h1>
        <p class="mt-1 max-w-2xl text-ui leading-relaxed text-ink-2">先查自己的收藏；需要时再确认查询文字，查外部资料。</p>
      </header>

      <section
        v-if="hasSelectionContext"
        class="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-line bg-side/60 p-3.5"
      >
        <div class="flex min-w-0 items-start gap-2">
          <CornerDownRight class="mt-0.5 size-4 shrink-0 text-accent-brand" aria-hidden="true" />
          <div class="min-w-0">
            <p class="text-meta text-ink-2">{{ isQuestionContext ? '正在为问题找故事' : '从记录查找故事' }}</p>
            <p class="mt-0.5 break-words text-ui font-semibold text-ink">{{ contextTitle }}</p>
            <p v-if="contextMetaError" role="status" class="mt-1 text-cap text-ink-3">{{ contextMetaError }}</p>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <Button
            v-if="isQuestionContext && state.contextQuestionId"
            variant="outline"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            @click="openContextQuestion"
          >
            打开原问题
          </Button>
          <Button
            v-if="isNoteContext && state.contextNoteId"
            variant="outline"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            @click="openContextRecord"
          >
            打开原记录
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            title="离开当前问题或记录，单独查找"
            @click="dropContext"
          >
            单独查找
          </Button>
        </div>
      </section>

      <section class="rounded-2xl border border-line bg-canvas p-4 shadow-xs sm:p-5">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <AtelierSegmented
            :model-value="state.mode"
            :options="modeOptions"
            aria-label="查找方式"
            @update:model-value="onModeChange"
          />
          <p class="text-meta leading-relaxed text-ink-3">{{ modeHint }}</p>
        </div>
        <div class="mt-3">
          <label for="research-query" class="mb-1.5 block text-meta font-medium text-ink-2">想找什么？</label>
          <Textarea
            id="research-query"
            v-model="state.query"
            rows="2"
            maxlength="500"
            :placeholder="placeholder"
            class="min-h-20 bg-paper text-base sm:text-ui"
            @keydown.enter="onQueryEnter"
          />
          <p class="mt-1.5 text-cap leading-relaxed text-ink-3">
            本地查找只使用输入框中的文字，不会把记录或作品内容发给外部。Enter 查找，Shift+Enter 换行。
          </p>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <Button :disabled="state.loading || !state.query.trim()" @click="search">
            <Search class="size-4" aria-hidden="true" />查本地收藏
          </Button>
          <Button v-if="!isQuestionContext" variant="outline" :disabled="!state.query.trim()" @click="openComposer">
            <Bookmark class="size-4" aria-hidden="true" />保留问题
          </Button>
          <Button
            v-if="state.query.trim() && !savedQueryRecord"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            :disabled="state.recordBusy"
            @click="saveQueryAsRecord"
          >
            <FilePenLine class="size-3.5" aria-hidden="true" />
            {{ state.recordBusy ? '正在另存…' : '另存为独立记录' }}
          </Button>
          <Button
            v-else-if="savedQueryRecord"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-lg sm:min-h-8"
            @click="openRecord(savedQueryRecord.noteId)"
          >
            打开刚另存的记录<ChevronRight class="size-3.5" aria-hidden="true" />
          </Button>
        </div>
        <p v-if="state.recordError" role="alert" class="mt-2 text-meta text-destructive">{{ state.recordError }}</p>
      </section>

      <div
        v-if="state.error"
        role="alert"
        class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-ui text-destructive"
      >
        <span>{{ state.error }}</span>
        <Button
          v-if="state.query.trim()"
          variant="outline"
          size="sm"
          class="min-h-11 rounded-lg sm:min-h-8"
          @click="search"
        >
          <RotateCcw class="size-3.5" aria-hidden="true" />重试
        </Button>
      </div>

      <section v-if="state.loading || state.searched" class="mt-6" aria-live="polite">
        <div
          v-if="state.loading"
          role="status"
          class="rounded-2xl border border-line bg-canvas/50 px-4 py-10 text-center text-ui text-ink-3"
        >
          正在本地收藏中查找…
        </div>
        <template v-else-if="state.searched && state.items.length">
          <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="text-row font-semibold text-ink">{{ resultHeading }}</h2>
              <p class="mt-0.5 text-meta text-ink-3">
                查询「{{ state.resultQuery }}」 · 已显示 {{ state.items.length }} 则{{ state.hasMore ? '，可继续加载' : '' }}
              </p>
            </div>
            <div v-if="hasSelectionContext" class="flex flex-wrap items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.actionBusy"
                @click="selectAllVisible"
              >
                全选本页
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.actionBusy"
                @click="clearSelection"
              >
                清除选择
              </Button>
              <Button
                v-if="isQuestionContext"
                size="sm"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.actionBusy || !state.selected.length"
                @click="addSelectedToQuestion"
              >
                {{ state.actionBusy ? '正在加入…' : `加入当前问题（${state.selected.length}）` }}
              </Button>
              <Button
                v-else
                size="sm"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.actionBusy || !state.selected.length"
                @click="linkSelectedToNote"
              >
                {{ state.actionBusy ? '正在关联…' : `关联原记录（${state.selected.length}）` }}
              </Button>
            </div>
          </div>
          <p v-if="hasSelectionContext" class="mb-3 text-meta leading-relaxed text-ink-3">
            {{ isQuestionContext ? '只加入勾选的故事，不会自动关联问题下的感想。' : '只关联勾选的故事，不改原记录。之后可以在记录中指定讲述与出处。' }}
          </p>
          <p
            v-if="state.actionError"
            role="alert"
            class="mb-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-meta text-destructive"
          >
            {{ state.actionError }}
          </p>
          <div class="space-y-3">
            <article
              v-for="item in state.items"
              :key="item.story.storyId"
              class="rounded-2xl border border-line bg-canvas p-4 shadow-xs sm:p-5"
            >
              <div class="flex items-start gap-3">
                <AtelierCheckbox
                  v-if="hasSelectionContext"
                  class="mt-0.5 shrink-0"
                  :model-value="state.selected.includes(item.story.storyId)"
                  :disabled="state.actionBusy || isAlreadyInQuestion(item.story.storyId) || isLinkedToNote(item.story.storyId)"
                  :aria-label="`选择${item.story.title}`"
                  @update:model-value="toggleSelect(item.story.storyId)"
                />
                <div class="min-w-0 flex-1 space-y-2.5">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <button
                      type="button"
                      class="group min-w-0 text-left"
                      @click="openStory(item.story.storyId)"
                    >
                      <h3 class="break-words text-row font-semibold text-ink group-hover:text-accent-brand">
                        {{ item.story.title }}
                      </h3>
                    </button>
                    <span
                      v-if="isQuestionContext && isAlreadyInQuestion(item.story.storyId)"
                      class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-cap text-accent-brand"
                    >
                      已加入当前问题
                    </span>
                    <span
                      v-else-if="isNoteContext && isLinkedToNote(item.story.storyId)"
                      class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-cap text-accent-brand"
                    >
                      已关联原记录
                    </span>
                  </div>
                  <p v-if="item.story.summary" class="text-ui leading-relaxed text-ink-2">{{ item.story.summary }}</p>
                  <div class="rounded-xl border border-line bg-side/60 px-3 py-2 text-meta leading-relaxed text-ink-2">
                    <div class="mb-1 flex flex-wrap items-center gap-2">
                      <span class="font-semibold text-ink">{{ state.resultMode === 'recall' ? '核对线索' : '与问题的关系' }}</span>
                      <span class="rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-3">
                        {{ item.matchKind === 'exact' ? '直接吻合' : '相关线索' }}
                      </span>
                    </div>
                    <p class="break-words">
                      {{ item.matchReason || (state.resultMode === 'discover' ? '尚无可核对依据说明它如何回应；请打开故事核对原文。' : '尚未提供吻合或差异说明；请打开故事核对原文。') }}
                    </p>
                  </div>
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3">
                    <span>{{ item.story.tellingCount }} 种讲述</span>
                    <span v-if="item.story.aliases.length">别名：{{ item.story.aliases.slice(0, 4).join('、') }}</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      class="min-h-11 rounded-lg sm:min-h-8"
                      @click="openStory(item.story.storyId)"
                    >
                      打开故事<ChevronRight class="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="min-h-11 rounded-lg sm:min-h-8"
                      :aria-expanded="Boolean(previewOf(item.story.storyId)?.open)"
                      @click="togglePreview(item.story.storyId)"
                    >
                      {{ previewOf(item.story.storyId)?.open ? '收起讲述与出处' : '预览讲述与出处' }}
                    </Button>
                  </div>
                  <div
                    v-if="previewOf(item.story.storyId)?.open"
                    class="rounded-xl border border-line bg-paper p-3"
                  >
                    <p v-if="previewOf(item.story.storyId)?.loading" role="status" class="text-meta text-ink-3">
                      正在读取讲述与出处…
                    </p>
                    <div
                      v-else-if="previewOf(item.story.storyId)?.error"
                      role="alert"
                      class="flex flex-wrap items-center justify-between gap-2 text-meta text-destructive"
                    >
                      <span>{{ previewOf(item.story.storyId)?.error }}</span>
                      <Button
                        variant="outline"
                        size="sm"
                        class="min-h-11 rounded-lg sm:min-h-8"
                        @click="retryPreview(item.story.storyId)"
                      >
                        重试
                      </Button>
                    </div>
                    <div v-else-if="previewOf(item.story.storyId)?.story" class="space-y-3">
                      <p class="text-cap text-ink-3">预览不会收录、关联或改动任何内容。</p>
                      <p v-if="!previewTellings(item.story.storyId).length" class="text-meta text-ink-3">还没有讲述。</p>
                      <article
                        v-for="telling in previewTellings(item.story.storyId)"
                        :key="telling.tellingId"
                        class="rounded-lg bg-side/50 p-2.5"
                      >
                        <div class="flex flex-wrap items-center gap-2 text-meta">
                          <strong class="font-semibold text-ink">{{ telling.title }}</strong>
                          <span class="text-cap text-ink-3">修订 {{ telling.revision }} · {{ telling.sources.length }} 条出处</span>
                        </div>
                        <p class="mt-1.5 whitespace-pre-wrap break-words text-meta leading-relaxed text-ink-2">
                          {{ telling.body }}
                        </p>
                        <ul v-if="telling.sources.length" class="mt-2 space-y-1.5">
                          <li
                            v-for="source in telling.sources"
                            :key="source.sourceId"
                            class="rounded-lg border border-line bg-paper px-2.5 py-2 text-meta"
                          >
                            <div class="flex flex-wrap items-center gap-2">
                              <span class="break-words font-medium text-ink">{{ source.title }}</span>
                              <span class="rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-3">{{ sourceStatusLabel(source) }}</span>
                            </div>
                            <p v-if="sourceMeta(source)" class="mt-0.5 text-cap leading-relaxed text-ink-3">
                              {{ sourceMeta(source) }}
                            </p>
                            <p v-if="source.excerpt" class="mt-1 text-excerpt leading-relaxed text-ink-2">
                              “{{ source.excerpt }}”
                            </p>
                            <a
                              v-if="safeHttpHref(source.href)"
                              :href="safeHttpHref(source.href)"
                              target="_blank"
                              rel="noopener noreferrer"
                              class="mt-1 inline-flex items-center gap-1 text-cap font-medium text-accent-brand hover:underline"
                            >
                              打开原文<ExternalLink class="size-3" aria-hidden="true" />
                            </a>
                          </li>
                        </ul>
                      </article>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </div>
          <div v-if="state.hasMore || state.loadMoreError" class="mt-4 flex flex-col items-center gap-2">
            <p v-if="state.loadMoreError" role="alert" class="text-meta text-destructive">{{ state.loadMoreError }}</p>
            <Button variant="outline" :disabled="state.loadingMore" @click="loadMore">
              {{ state.loadingMore ? '正在加载更多…' : state.loadMoreError ? '重试加载更多' : '加载更多' }}
            </Button>
          </div>
        </template>
        <div
          v-else-if="state.searched"
          class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-10 text-center"
        >
          <Sparkles class="mx-auto size-6 text-accent-brand" aria-hidden="true" />
          <p class="mt-3 text-row font-semibold text-ink">
            {{ state.resultMode === 'recall' ? '收藏里还没找到这则故事' : '收藏里还没有足够依据回应这个问题' }}
          </p>
          <p class="mt-1 text-ui leading-relaxed text-ink-2">
            {{ state.resultMode === 'recall'
              ? '可以换几个词再查，或在下方确认查询文字后查外部资料；也可以把这次查询另存为独立记录。'
              : '不会用关键词硬凑推荐；可以换种问法，或在下方确认查询文字后查外部资料。' }}
          </p>
        </div>
      </section>
      <section
        v-else-if="!state.error && !state.attempted"
        class="mt-6 rounded-2xl border border-dashed border-line bg-canvas/30 px-5 py-10 text-center"
      >
        <p class="text-row font-semibold text-ink">
          {{ state.query.trim() ? '先查本地收藏' : '先写下一点记得的线索' }}
        </p>
        <p class="mt-1 text-ui text-ink-2">
          {{ state.query.trim()
            ? '本地收藏查完后，再决定是否确认查询文字查外部资料。'
            : (state.mode === 'recall' ? '人物、原句或情节都可以。' : '一个正在追问的问题，也能成为线索。') }}
        </p>
      </section>

      <div v-if="state.searched" v-show="externalReady" class="mt-6">
        <ExternalSearch
          :key="state.resultQuery"
          :query="state.query"
          :mode="state.mode"
          :question-id="context.questionId"
          :note-id="context.noteId"
          @saved="onExternalSaved"
        />
      </div>

      <div
        v-if="state.externalSaved"
        role="status"
        class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-side px-3 py-2 text-meta text-ink-2"
      >
        <span>已收录{{ state.externalSaved.title ? `「${state.externalSaved.title}」` : '这则故事' }}。</span>
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-lg px-2 text-cap text-accent-brand sm:min-h-7"
          @click="openExternalSaved"
        >
          打开刚收录的故事<ChevronRight class="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <QuestionComposerDialog :controller="composer" />
    </div>
  </div>
</template>
