<script setup lang="ts">
import { computed, ref } from 'vue'
import { useVisit } from '../../layouts/visits'
import { ChevronLeftIcon as ChevronLeft, ChevronRightIcon as ChevronRight, ArrowTopRightOnSquareIcon as ExternalLink, ClockIcon as History, LinkIcon as Link2, PencilSquareIcon as PenLine, PlusIcon as Plus, ArrowUturnLeftIcon as RotateCcw } from '@heroicons/vue/24/outline'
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
import { useRouter } from '@/navigation/context'
import { sourceMeta } from '../records/anchor'
import Reflections from '../records/Reflections.vue'
import SourceFields from './SourceFields.vue'
import { clearFindReturn, findHasReturnTarget } from './useFind'
import { markStoriesDirty } from './useStories'
import { useStoryDetail } from './useStoryDetail'
import { preventImeSubmit, safeHttpHref, sourceStatusLabel } from './useResearch'
import type { ReflectionsHandle, Source, Telling } from './types'

const props = defineProps<{ storyId: string }>()
const router = useRouter()
const fromFind = findHasReturnTarget()
const reflectionsRef = ref<ReflectionsHandle | null>(null)
const {
  state,
  load,
  onReflectionsChanged,
  historyOpen,
  toggleHistory,
  retryHistory,
  openAddTelling,
  openReviseTelling,
  closeTellingDialog,
  refreshConflictLatest,
  keepMineAfterConflict,
  useLatestAfterConflict,
  submitTelling,
} = useStoryDetail(props.storyId)

const paper = ref<HTMLElement>()
useVisit(() => state.story
  ? { kind: 'story', id: props.storyId, title: state.story.title }
  : undefined, paper)

const backLabel = fromFind ? '返回查找' : '返回故事库'
const backPath = fromFind ? '/research/find' : '/research/stories'
const editingSources = computed(() => state.editingTelling?.sources ?? [])
const submitDisabled = computed(() =>
  state.saving
  || Boolean(state.conflict)
  || !state.form.body.trim()
  || (state.dialogMode === 'add' && !state.form.title.trim()),
)

function goBack(): void {
  router.navigate(backPath, { transition: 'pop' })
}

function openQuestion(questionId: string): void {
  clearFindReturn()
  router.navigate(`/research/questions/${encodeURIComponent(questionId)}`, { transition: 'push' })
}

function excerptSourceId(source: Source): string | undefined {
  return source.excerpt?.trim() ? source.sourceId : undefined
}

function writeFromSource(telling: Telling, source: Source): void {
  reflectionsRef.value?.write(telling.tellingId, telling.revision, excerptSourceId(source))
}

function linkFromSource(telling: Telling, source: Source): void {
  reflectionsRef.value?.link(telling.tellingId, telling.revision, excerptSourceId(source))
}

function onDialogOpen(open: boolean): void {
  if (!open) closeTellingDialog()
}

function sourceHref(source: Source): string {
  return safeHttpHref(source.href)
}

function historyFor(tellingId: string) {
  return state.history[tellingId]
}

function historyRevisions(tellingId: string): Telling[] {
  return state.history[tellingId]?.revisions ?? []
}
</script>

<template>
  <div ref="paper" class="scroll-sth min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pb-16 lg:px-10 lg:pt-8">
      <Button
        variant="ghost"
        size="sm"
        class="mb-3 hidden md:inline-flex min-h-11 rounded-lg px-2 sm:min-h-8"
        @click="goBack"
      >
        <ChevronLeft class="size-4" aria-hidden="true" />{{ backLabel }}
      </Button>

      <div
        v-if="state.loading && !state.story"
        role="status"
        class="rounded-2xl border border-line bg-canvas/50 px-4 py-10 text-center text-ui text-ink-3"
      >
        正在读取故事…
      </div>

      <div
        v-else-if="state.notFound"
        class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-12 text-center"
      >
        <p class="text-row font-semibold text-ink">找不到这则故事</p>
        <p class="mt-1 text-ui text-ink-2">它可能尚未收录，或者链接有误。</p>
        <Button class="mt-4" @click="goBack">{{ backLabel }}</Button>
      </div>

      <div
        v-else-if="state.error && !state.story"
        role="alert"
        class="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-6 text-center"
      >
        <p class="text-ui text-destructive">{{ state.error }}</p>
        <Button variant="outline" class="mt-3" @click="load()">
          <RotateCcw class="size-3.5" aria-hidden="true" />重试
        </Button>
      </div>

      <template v-else-if="state.story">
        <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="hidden text-cap font-semibold uppercase tracking-[0.16em] text-accent-brand md:block">STORY</p>
            <h1 class="page-title mt-1 break-words">{{ state.story.title }}</h1>
            <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3">
              <span>修订 {{ state.story.revision }}</span>
              <span>{{ state.story.tellingCount }} 种讲述</span>
              <span>{{ state.story.noteCount }} 条感想</span>
              <span>{{ state.story.questionCount }} 个问题</span>
            </div>
            <p v-if="state.story.summary" class="mt-3 max-w-3xl text-reading leading-relaxed text-ink-2">
              {{ state.story.summary }}
            </p>
            <div
              v-if="state.story.origin || state.story.aliases.length || safeHttpHref(state.story.sourceHref)"
              class="mt-3 flex flex-wrap items-center gap-1.5"
            >
              <span
                v-if="state.story.origin"
                class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2"
              >
                {{ state.story.origin }}
              </span>
              <span
                v-for="alias in state.story.aliases"
                :key="alias"
                class="rounded-full bg-side px-2 py-0.5 text-cap text-ink-2"
              >
                别名：{{ alias }}
              </span>
              <a
                v-if="safeHttpHref(state.story.sourceHref)"
                :href="safeHttpHref(state.story.sourceHref)"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-meta font-medium text-accent-brand hover:underline"
              >
                打开原资料<ExternalLink class="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
          <Button class="min-h-11 rounded-lg sm:min-h-8" @click="openAddTelling">
            <Plus class="size-4" aria-hidden="true" />添加讲述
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

        <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div class="min-w-0">
            <section aria-labelledby="tellings-heading">
              <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id="tellings-heading" class="text-row font-semibold text-ink">讲述与出处</h2>
                  <p class="mt-0.5 text-meta leading-relaxed text-ink-3">
                    不同讲述并列保存；修订只更新同一则讲述并保留历史。
                  </p>
                </div>
                <span class="text-meta text-ink-3">{{ state.story.tellings.length }} 种讲述</span>
              </div>

              <div
                v-if="!state.story.tellings.length"
                class="rounded-2xl border border-dashed border-line bg-canvas/40 px-5 py-10 text-center"
              >
                <p class="text-row font-semibold text-ink">还没有讲述</p>
                <p class="mt-1 text-ui text-ink-2">添加一种讲述，写下正文，并注明出处或暂缺。</p>
                <Button class="mt-4" @click="openAddTelling">
                  <Plus class="size-4" aria-hidden="true" />添加讲述
                </Button>
              </div>

              <div v-else class="space-y-4">
                <article
                  v-for="telling in state.story.tellings"
                  :key="telling.tellingId"
                  class="rounded-2xl border border-line bg-canvas p-4 shadow-xs sm:p-5"
                >
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="min-w-0">
                      <h3 class="break-words text-row font-semibold text-ink">{{ telling.title }}</h3>
                      <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3">
                        <span>修订 {{ telling.revision }}</span>
                        <span>{{ telling.sources.length }} 条出处</span>
                      </div>
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        class="min-h-11 rounded-lg sm:min-h-8"
                        @click="openReviseTelling(telling)"
                      >
                        修订这则讲述
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        class="min-h-11 rounded-lg sm:min-h-8"
                        :aria-expanded="historyOpen(telling.tellingId)"
                        @click="toggleHistory(telling)"
                      >
                        <History class="size-3.5" aria-hidden="true" />
                        {{ historyOpen(telling.tellingId) ? '收起历史修订' : '历史修订' }}
                      </Button>
                    </div>
                  </div>

                  <div class="mt-4 whitespace-pre-wrap break-words text-reading leading-loose text-ink">
                    {{ telling.body }}
                  </div>

                  <div class="mt-5 border-t border-line pt-4">
                    <div class="mb-2 flex items-center justify-between gap-2">
                      <h4 class="text-meta font-semibold text-ink-2">出处</h4>
                      <span class="text-cap text-ink-3">{{ telling.sources.length ? `${telling.sources.length} 条` : '待查' }}</span>
                    </div>
                    <div
                      v-if="!telling.sources.length"
                      class="rounded-xl border border-dashed border-line bg-paper px-3 py-3 text-meta leading-relaxed text-ink-3"
                    >
                      尚无出处 · 待查。来源暂缺不会被标为已核实；修订时可以补入出处。
                    </div>
                    <ul v-else class="grid gap-3 sm:grid-cols-2">
                      <li
                        v-for="source in telling.sources"
                        :key="source.sourceId"
                        class="flex flex-col gap-2 rounded-xl border border-line bg-paper p-3"
                      >
                        <div class="flex items-start justify-between gap-2">
                          <p class="min-w-0 break-words text-ui font-semibold text-ink">{{ source.title }}</p>
                          <span
                            class="shrink-0 rounded-full px-2 py-0.5 text-cap"
                            :class="source.status === 'checked' ? 'bg-accent-brand-soft text-accent-brand' : 'bg-chip text-ink-2'"
                          >
                            {{ sourceStatusLabel(source) }}
                          </span>
                        </div>
                        <p v-if="sourceMeta(source)" class="text-cap leading-relaxed text-ink-3">
                          {{ sourceMeta(source) }}
                        </p>
                        <p
                          v-if="source.excerpt"
                          class="rounded-lg bg-side/70 px-2.5 py-2 text-excerpt leading-relaxed text-ink-2"
                        >
                          “{{ source.excerpt }}”
                        </p>
                        <a
                          v-if="sourceHref(source)"
                          :href="sourceHref(source)"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="inline-flex items-center gap-1 text-meta font-medium text-accent-brand hover:underline"
                        >
                          打开原文<ExternalLink class="size-3.5" aria-hidden="true" />
                        </a>
                        <div v-if="source.excerpt?.trim()" class="mt-auto flex flex-wrap gap-1.5 pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            class="min-h-11 rounded-lg whitespace-normal sm:min-h-8"
                            @click="writeFromSource(telling, source)"
                          >
                            <PenLine class="size-3.5" aria-hidden="true" />就这段写
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            class="min-h-11 rounded-lg whitespace-normal sm:min-h-8"
                            @click="linkFromSource(telling, source)"
                          >
                            <Link2 class="size-3.5" aria-hidden="true" />关联已有记录并固定此处
                          </Button>
                        </div>
                      </li>
                    </ul>
                  </div>

                  <div v-if="historyOpen(telling.tellingId)" class="mt-4 border-t border-line pt-4">
                    <div class="flex items-center justify-between gap-2">
                      <h4 class="text-meta font-semibold text-ink-2">历史修订</h4>
                      <Button
                        v-if="historyFor(telling.tellingId)?.error"
                        variant="ghost"
                        size="sm"
                        class="min-h-11 rounded-lg sm:min-h-8"
                        @click="retryHistory(telling)"
                      >
                        重试
                      </Button>
                    </div>
                    <p
                      v-if="historyFor(telling.tellingId)?.loading"
                      role="status"
                      class="mt-2 text-meta text-ink-3"
                    >
                      正在读取历史修订…
                    </p>
                    <p
                      v-else-if="historyFor(telling.tellingId)?.error"
                      role="alert"
                      class="mt-2 text-meta text-destructive"
                    >
                      {{ historyFor(telling.tellingId)?.error }}
                    </p>
                    <div v-else class="mt-2 space-y-2">
                      <div
                        v-for="revision in historyRevisions(telling.tellingId)"
                        :key="revision.revision"
                        class="rounded-xl border border-line bg-side/50 p-3"
                      >
                        <div class="flex flex-wrap items-center gap-2 text-cap text-ink-3">
                          <span class="font-semibold text-ink-2">修订 {{ revision.revision }}</span>
                          <span
                            v-if="revision.revision === telling.revision"
                            class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-accent-brand"
                          >
                            当前
                          </span>
                          <span>{{ revision.sources.length }} 条出处</span>
                        </div>
                        <p class="mt-2 whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">
                          {{ revision.body }}
                        </p>
                        <p v-if="revision.sources.length" class="mt-2 text-cap leading-relaxed text-ink-3">
                          出处：{{ revision.sources.map(source => source.title).join('；') }}
                        </p>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </section>
          </div>

          <aside class="min-w-0 space-y-5">
            <Reflections
              ref="reflectionsRef"
              target-kind="story"
              :target-id="storyId"
              :notes="state.story.notes"
              :tellings="state.story.tellings"
              @changed="onReflectionsChanged"
            />
            <section class="rounded-2xl border border-line bg-canvas p-4 shadow-xs">
              <h2 class="text-row font-semibold text-ink">相关问题</h2>
              <p class="mt-0.5 text-meta leading-relaxed text-ink-3">只显示明确加入的问题，不推断记录关联。</p>
              <div v-if="state.story.relatedQuestions.length" class="mt-3 space-y-1">
                <button
                  v-for="question in state.story.relatedQuestions"
                  :key="question.questionId"
                  type="button"
                  class="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ui text-ink-2 transition hover:bg-sel-side hover:text-ink sm:min-h-8"
                  @click="openQuestion(question.questionId)"
                >
                  <Link2 class="size-3.5 shrink-0 text-accent-brand" aria-hidden="true" />
                  <span class="min-w-0 flex-1 break-words">{{ question.title }}</span>
                  <ChevronRight class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              </div>
              <p v-else class="mt-3 text-meta text-ink-3">还没有相关问题。</p>
            </section>
          </aside>
        </div>
      </template>

      <Dialog :open="state.dialogOpen" @update:open="onDialogOpen">
        <DialogContent
          class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper sm:max-w-2xl"
          :show-close-button="!state.saving"
        >
          <DialogHeader>
            <DialogTitle>{{ state.dialogMode === 'add' ? '添加另一种讲述' : '修订这则讲述' }}</DialogTitle>
            <DialogDescription>
              {{ state.dialogMode === 'add' ? '同一故事可以有多种并列讲述；这不会改写已有讲述或旧关联。' : '只更新这则讲述，并保留旧修订历史；其他讲述和已固定关联保持不变。' }}
            </DialogDescription>
          </DialogHeader>
          <form class="space-y-4" @submit.prevent="submitTelling" @keydown.enter="preventImeSubmit">
            <div v-if="state.dialogMode === 'add'" class="space-y-1.5">
              <label for="telling-title" class="block text-meta font-medium text-ink-2">讲述名称（必填）</label>
              <Input
                id="telling-title"
                v-model="state.form.title"
                maxlength="300"
                placeholder="例如：《吕氏春秋·本味》的记载"
                class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
                :disabled="state.saving"
              />
            </div>
            <div
              v-else
              class="rounded-xl border border-line bg-side/60 px-3 py-2 text-meta text-ink-2"
            >
              正在修订：<strong class="font-semibold text-ink">{{ state.editingTelling?.title }}</strong>
              · 基于修订 {{ state.expectedRevision }}
            </div>

            <div class="space-y-1.5">
              <label for="telling-body" class="block text-meta font-medium text-ink-2">讲述正文（必填）</label>
              <Textarea
                id="telling-body"
                v-model="state.form.body"
                rows="8"
                maxlength="100000"
                placeholder="写下这一种讲述的正文"
                class="min-h-48 bg-paper text-base sm:text-ui"
                :disabled="state.saving"
              />
            </div>

            <div
              v-if="state.dialogMode === 'revise' && editingSources.length"
              class="rounded-xl border border-line bg-side/50 px-3 py-2.5 text-meta text-ink-2"
            >
              <p class="font-semibold text-ink-2">已有出处（保留）</p>
              <ul class="mt-1.5 space-y-1">
                <li v-for="source in editingSources" :key="source.sourceId" class="flex flex-wrap items-center gap-2">
                  <span class="break-words">{{ source.title }}</span>
                  <span class="rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-3">{{ sourceStatusLabel(source) }}</span>
                </li>
              </ul>
              <p class="mt-1.5 text-cap text-ink-3">在下方补充出处会追加到新修订，不会删除旧出处。</p>
            </div>

            <SourceFields
              :draft="state.form.source"
              id-prefix="telling-source"
              legend="补充出处（可选）"
              hint="来源暂缺时会标为待查；摘录和讲述分开保存。"
              :disabled="state.saving"
            />

            <div
              v-if="state.conflict"
              role="alert"
              class="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3.5"
            >
              <div>
                <p class="text-ui font-semibold text-destructive">这则讲述已在别处更新</p>
                <p class="mt-1 text-meta leading-relaxed text-ink-2">{{ state.conflict.message }}</p>
              </div>
              <p v-if="state.conflict.loading" role="status" class="text-meta text-ink-3">
                正在读取最新版本…
              </p>
              <div v-else-if="state.conflict.error" class="space-y-2">
                <p class="text-meta text-destructive">{{ state.conflict.error }}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  class="min-h-11 rounded-lg sm:min-h-8"
                  @click="refreshConflictLatest"
                >
                  重试读取
                </Button>
              </div>
              <template v-else-if="state.conflict.latest">
                <div class="grid gap-3 sm:grid-cols-2">
                  <div class="rounded-lg border border-line bg-paper p-2.5">
                    <p class="text-cap font-semibold text-ink-3">最新修订 {{ state.conflict.latest.revision }}</p>
                    <p class="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-meta leading-relaxed text-ink-2">
                      {{ state.conflict.latest.body }}
                    </p>
                  </div>
                  <div class="rounded-lg border border-line bg-paper p-2.5">
                    <p class="text-cap font-semibold text-ink-3">你的草稿</p>
                    <p class="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-meta leading-relaxed text-ink">
                      {{ state.form.body }}
                    </p>
                  </div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    class="min-h-11 rounded-lg sm:min-h-8"
                    @click="keepMineAfterConflict"
                  >
                    保留我的改动
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    class="min-h-11 rounded-lg sm:min-h-8"
                    @click="useLatestAfterConflict"
                  >
                    改用最新版本
                  </Button>
                </div>
              </template>
            </div>

            <p
              v-if="state.saveNotice"
              role="status"
              class="rounded-xl border border-line bg-side px-3 py-2 text-meta text-ink-2"
            >
              {{ state.saveNotice }}
            </p>
            <p v-if="state.saveError" role="alert" class="text-ui text-destructive">{{ state.saveError }}</p>

            <DialogFooter class="gap-2">
              <Button
                type="button"
                variant="ghost"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="state.saving"
                @click="closeTellingDialog"
              >
                取消
              </Button>
              <Button
                type="submit"
                class="min-h-11 rounded-lg sm:min-h-8"
                :disabled="submitDisabled"
              >
                {{ state.saving ? '正在保存…' : state.dialogMode === 'add' ? '保存讲述' : '保存修订' }}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</template>
