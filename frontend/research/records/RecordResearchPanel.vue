<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { BookOpenIcon as BookOpen, PlusIcon as Plus, MagnifyingGlassIcon as Search, LinkSlashIcon as Unlink } from '@heroicons/vue/24/outline'
import { AtelierSelect } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { sourceMeta } from './anchor'
import { safeHttpHref } from '../pages/useResearch'
import type { NoteLink, QuestionStory } from '../pages/types'
import { useRecordResearch } from './useRecordResearch'

const props = defineProps<{
  legacyOnly?: boolean
  noteId: string
  recordBody?: string
  questionStories?: QuestionStory[]
}>()

const research = useRecordResearch(() => props.noteId, () => props.questionStories)
const {
  state,
  questionLinks,
  storyLinks,
  totalCount,
  availableQuestions,
  availableStories,
  linkKey,
  storyHref,
  questionHref,
  go,
  openResearch,
  loadLinks,
  loadCatalog,
  toggleQuestionPicker,
  toggleStoryPicker,
  addLink,
  removeLink,
  toggleLookup,
  captureSelection,
  useSnippet,
  startLookup,
  toggleEditAnchor,
  cancelEditAnchor,
  setEditTelling,
  setEditSource,
  editTellingValue,
  editTellingOptions,
  editSourceOptions,
  editSource,
  saveAnchor,
  toggleSourceView,
  retrySourceView,
  cachedTelling,
  cachedSource,
  isTellingLoading,
  tellingViewError,
} = research

const snippetBox = ref<HTMLElement | null>(null)

function onSelectionChange() {
  if (state.lookupOpen) captureSelection(snippetBox.value)
}

function sourceMetaFor(link: NoteLink): string {
  const source = cachedSource(link)
  return source ? sourceMeta(source) : ''
}

onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
})

onUnmounted(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
})
</script>

<template>
  <section v-if="!legacyOnly || totalCount > 0 || state.loadError" aria-label="故事与典故" data-record-research class="space-y-3">
    <div v-if="!questionStories" class="flex flex-wrap items-center justify-between gap-2">
      <h3 id="record-research-heading" class="flex items-center gap-1.5 text-cap font-semibold tracking-wide text-ink-3">
        <BookOpen class="size-3.5 text-accent-brand" aria-hidden="true" />故事与典故
        <span v-if="totalCount > 0" class="rounded-full bg-chip px-1.5 text-cap font-semibold tabular-nums text-ink">{{ totalCount }}</span>
      </h3>
      <div class="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          :aria-expanded="state.lookupOpen"
          class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7"
          @click="toggleLookup"
        >
          <Search class="size-3.5" aria-hidden="true" />{{ state.lookupOpen ? '收起查故事' : '查故事' }}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-lg px-2 text-meta text-ink-2 sm:min-h-7"
          @click="openResearch"
        >
          打开故事与典故
        </Button>
      </div>
    </div>

    <div v-if="state.lookupOpen" class="atelier-card space-y-2.5 rounded-2xl p-3" data-record-research-lookup>
      <p class="text-meta text-ink-2">
        从记录里选一段文字，或另写查询。没有选中时不会自动带入整条记录；是否外查由你在查故事页另行确认。
      </p>
      <div
        ref="snippetBox"
        tabindex="0"
        role="group"
        aria-label="记录正文，可选择其中一段作为查找文字"
        class="scroll-sth max-h-36 overflow-y-auto rounded-xl border border-line bg-side px-2.5 py-2 text-meta leading-relaxed whitespace-pre-wrap text-ink-2 select-text focus-visible:outline-2 focus-visible:outline-ring"
        @mouseup="captureSelection(snippetBox)"
        @keyup="captureSelection(snippetBox)"
        @touchend="captureSelection(snippetBox)"
      >
        {{ recordBody || '这条记录还没有正文，可直接在下面输入要查找的文字。' }}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="min-h-11 rounded-lg text-cap sm:min-h-7"
          :disabled="!state.selectedSnippet"
          @click="useSnippet(snippetBox)"
        >
          带入所选片段{{ state.selectedSnippet ? `（${state.selectedSnippet.length} 字）` : '' }}
        </Button>
        <span v-if="state.selectedSnippet" class="min-w-0 flex-1 truncate text-cap text-ink-3">已选：{{ state.selectedSnippet }}</span>
        <span v-else class="text-cap text-ink-3">可先在上方正文中拖选一段文字</span>
      </div>
      <div class="space-y-1.5">
        <label for="record-research-query" class="block text-meta font-medium text-ink-2">本次查找文字</label>
        <Textarea
          id="record-research-query"
          v-model="state.lookupQuery"
          rows="3"
          placeholder="选择片段后点「带入所选片段」，或直接写下要查的文字…"
          class="min-h-20 rounded-xl bg-side text-base sm:text-meta"
        />
        <p class="text-cap text-ink-3">只会把这一栏的文字带到「查故事」；原记录不会被改写。</p>
      </div>
      <p v-if="state.lookupError" role="alert" class="text-meta text-brand">{{ state.lookupError }}</p>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="toggleLookup">取消</Button>
        <Button type="button" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="!state.lookupQuery.trim()" @click="startLookup">
          <Search class="size-3.5" aria-hidden="true" />在本地查找
        </Button>
      </div>
    </div>

    <p v-if="state.actionError" role="alert" class="rounded-xl border border-brand/40 bg-paper px-3 py-2 text-meta text-brand">{{ state.actionError }}</p>
    <p v-if="state.notice" role="status" class="rounded-xl border border-line bg-side px-3 py-2 text-meta text-ink-2">{{ state.notice }}</p>

    <p v-if="state.loadState === 'loading' && !state.links.length" role="status" class="text-meta text-ink-3">正在读取关联的问题和故事…</p>
    <div v-else-if="state.loadState === 'error'" role="alert" class="space-y-2 rounded-2xl border border-line bg-paper p-3">
      <p class="text-meta text-brand">{{ state.loadError }}</p>
      <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="loadLinks">重试</Button>
    </div>

    <template v-else>
      <p v-if="questionStories && !storyLinks.length" class="text-meta text-ink-3">
        这条感想还没有直接关联故事。{{ questionStories.length ? '可从当前问题的故事中选择。' : '可先把故事加入问题，或打开记录关联其他故事。' }}
      </p>
      <p v-else-if="!questionLinks.length && !storyLinks.length" class="text-meta text-ink-3">
        这条记录还没有关联问题或故事。可以选片段查故事，或在下面手动关联。
      </p>

      <div v-if="!questionStories" class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-cap font-semibold tracking-wide text-ink-3">关联的问题 ({{ questionLinks.length }})</h4>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            :aria-expanded="state.questionPickerOpen"
            class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7"
            @click="toggleQuestionPicker"
          >
            <Plus class="size-3.5" aria-hidden="true" />{{ state.questionPickerOpen ? '收起' : '关联问题' }}
          </Button>
        </div>

        <div v-if="state.questionPickerOpen" class="atelier-card space-y-2 rounded-2xl p-3">
          <div class="relative">
            <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              v-model="state.pickerQuery"
              type="search"
              aria-label="筛选要关联的问题"
              placeholder="筛选问题…"
              class="min-h-11 rounded-xl bg-side pl-8 text-base sm:min-h-8 sm:text-meta"
            />
          </div>
          <p v-if="state.catalogState === 'loading'" role="status" class="text-meta text-ink-3">正在读取问题…</p>
          <div v-else-if="state.catalogState === 'error'" role="alert" class="space-y-1.5 text-meta text-brand">
            <p>{{ state.catalogError }}</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="loadCatalog(true)">重试</Button>
          </div>
          <p v-else-if="!availableQuestions.length" class="text-meta text-ink-3">
            {{ state.pickerQuery.trim() ? '没有匹配的问题。' : '没有可关联的其他问题。' }}
          </p>
          <ul v-else role="list" class="scroll-sth max-h-44 space-y-1.5 overflow-y-auto">
            <li
              v-for="question in availableQuestions"
              :key="question.questionId"
              class="flex items-start justify-between gap-2 rounded-xl bg-side/70 px-2.5 py-2"
            >
              <p class="min-w-0 flex-1 break-words text-meta text-ink">{{ question.title }}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                :aria-label="`关联问题：${question.title}`"
                class="min-h-11 shrink-0 rounded-full px-2.5 text-cap sm:min-h-7"
                :disabled="state.busyKey === `add:question:${question.questionId}`"
                @click="addLink('question', question.questionId)"
              >
                关联
              </Button>
            </li>
          </ul>
        </div>

        <ul v-if="questionLinks.length" role="list" class="space-y-2">
          <li
            v-for="link in questionLinks"
            :key="linkKey(link)"
            class="atelier-card flex items-start justify-between gap-2 rounded-2xl p-3"
          >
            <a
              :href="questionHref(link.targetId)"
              class="min-w-0 flex-1 break-words text-ui font-medium text-ink hover:underline"
              @click.prevent="go(questionHref(link.targetId))"
            >
              {{ link.targetTitle || '问题' }}
            </a>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              :aria-label="`解除与问题 ${link.targetTitle || ''} 的关联`"
              class="min-h-11 shrink-0 rounded-full px-2 text-cap text-ink-3 hover:text-brand sm:min-h-7"
              :disabled="state.busyKey === `remove:${linkKey(link)}`"
              @click="removeLink(link)"
            >
              <Unlink class="size-3" aria-hidden="true" />解除
            </Button>
          </li>
        </ul>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-cap font-semibold tracking-wide text-ink-3">关联的故事 ({{ storyLinks.length }})</h4>
          <Button
            v-if="!questionStories || questionStories.length"
            type="button"
            variant="ghost"
            size="sm"
            :aria-expanded="state.storyPickerOpen"
            class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7"
            @click="toggleStoryPicker"
          >
            <Plus class="size-3.5" aria-hidden="true" />{{ state.storyPickerOpen ? '收起' : '关联故事' }}
          </Button>
        </div>

        <div v-if="state.storyPickerOpen" class="atelier-card space-y-2 rounded-2xl p-3">
          <div class="relative">
            <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              v-model="state.pickerQuery"
              type="search"
              aria-label="筛选要关联的故事"
              placeholder="筛选故事…"
              class="min-h-11 rounded-xl bg-side pl-8 text-base sm:min-h-8 sm:text-meta"
            />
          </div>
          <p v-if="state.catalogState === 'loading'" role="status" class="text-meta text-ink-3">正在读取故事…</p>
          <div v-else-if="state.catalogState === 'error'" role="alert" class="space-y-1.5 text-meta text-brand">
            <p>{{ state.catalogError }}</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="loadCatalog(true)">重试</Button>
          </div>
          <p v-else-if="!availableStories.length" class="text-meta text-ink-3">
            {{ state.pickerQuery.trim() ? '没有匹配的故事。' : '没有可关联的其他故事。' }}
          </p>
          <ul v-else role="list" class="scroll-sth max-h-48 space-y-1.5 overflow-y-auto">
            <li
              v-for="story in availableStories"
              :key="story.storyId"
              class="flex items-start justify-between gap-2 rounded-xl bg-side/70 px-2.5 py-2"
            >
              <div class="min-w-0 flex-1">
                <p class="break-words text-meta font-medium text-ink">{{ story.title }}</p>
                <p v-if="story.summary" class="line-clamp-2 text-cap text-ink-3">{{ story.summary }}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                :aria-label="`关联故事：${story.title}`"
                class="min-h-11 shrink-0 rounded-full px-2.5 text-cap sm:min-h-7"
                :disabled="state.busyKey === `add:story:${story.storyId}`"
                @click="addLink('story', story.storyId)"
              >
                关联
              </Button>
            </li>
          </ul>
          <p class="text-cap text-ink-3">先建立普通关联，再在关联条目上选择讲述修订与出处。</p>
        </div>

        <ul v-if="storyLinks.length" role="list" class="space-y-2.5">
          <li v-for="link in storyLinks" :key="linkKey(link)" class="atelier-card space-y-2 rounded-2xl p-3">
            <div class="flex items-start justify-between gap-2">
              <a
                :href="storyHref(link.targetId)"
                class="min-w-0 flex-1 break-words text-ui font-medium text-ink hover:underline"
                @click.prevent="go(storyHref(link.targetId))"
              >
                {{ link.targetTitle || '故事' }}
              </a>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                :aria-label="`解除与故事 ${link.targetTitle || ''} 的关联`"
                class="min-h-11 shrink-0 rounded-full px-2 text-cap text-ink-3 hover:text-brand sm:min-h-7"
                :disabled="state.busyKey === `remove:${linkKey(link)}`"
                @click="removeLink(link)"
              >
                <Unlink class="size-3" aria-hidden="true" />解除
              </Button>
            </div>

            <div v-if="link.tellingId || link.sourceId || link.excerpt" class="space-y-1 rounded-xl bg-side/70 px-2.5 py-2 text-meta text-ink-2">
              <p v-if="link.tellingId" class="break-words">固定讲述：{{ link.tellingTitle || '讲述' }} · 修订 {{ link.tellingRevision ?? '—' }}</p>
              <p v-else class="break-words">{{ link.sourceId ? '固定出处' : '旧批注' }} · 未指定讲述</p>
              <p v-if="link.sourceId" class="break-words">出处：{{ link.sourceVersion || '已保存出处' }}</p>
              <p v-if="link.excerpt && state.viewingKey !== linkKey(link)" class="line-clamp-3 break-words text-excerpt leading-relaxed text-ink-2">“{{ link.excerpt }}”</p>
            </div>
            <p v-else class="text-meta text-ink-3">普通关联 · 未指定讲述或出处</p>

            <div class="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                :aria-expanded="state.editingKey === linkKey(link)"
                class="min-h-11 rounded-lg px-2.5 text-cap sm:min-h-7"
                @click="toggleEditAnchor(link)"
              >
                {{ state.editingKey === linkKey(link) ? '收起设置' : '设置讲述与出处' }}
              </Button>
              <Button
                v-if="link.tellingId || link.sourceId || link.excerpt"
                type="button"
                variant="ghost"
                size="sm"
                :aria-expanded="state.viewingKey === linkKey(link)"
                class="min-h-11 rounded-lg px-2.5 text-cap text-accent-brand sm:min-h-7"
                @click="toggleSourceView(link)"
              >
                {{ state.viewingKey === linkKey(link) ? '收起出处' : '回看原出处' }}
              </Button>
            </div>

            <div v-if="state.editingKey === linkKey(link)" class="space-y-2 rounded-xl border border-line bg-paper p-2.5">
              <p v-if="state.editLoadingKey === linkKey(link)" role="status" class="text-meta text-ink-3">正在读取这则故事的讲述与出处…</p>
              <p v-if="state.editError" role="alert" class="text-meta text-brand">{{ state.editError }}</p>
              <div class="space-y-1">
                <span class="block text-cap font-medium text-ink-2">固定讲述修订（可选）</span>
                <AtelierSelect
                  :model-value="editTellingValue()"
                  :options="editTellingOptions(link)"
                  aria-label="选择讲述修订"
                  :disabled="state.editLoadingKey === linkKey(link) || !!state.busyKey"
                  @update:model-value="setEditTelling(String($event))"
                />
              </div>
              <div class="space-y-1">
                <span class="block text-cap font-medium text-ink-2">固定出处摘录（可选）</span>
                <AtelierSelect
                  :model-value="state.editAnchor.sourceId"
                  :options="editSourceOptions(link)"
                  aria-label="选择出处摘录"
                  :disabled="!state.editAnchor.tellingId || state.editLoadingKey === linkKey(link) || !!state.busyKey"
                  @update:model-value="setEditSource(String($event))"
                />
              </div>
              <div v-if="editSource(link)" class="space-y-1 rounded-lg bg-side px-2.5 py-2 text-cap text-ink-2">
                <p class="font-medium text-ink">
                  {{ editSource(link)?.title }}
                  <span class="ml-1 rounded-full bg-paper px-1.5 py-0.5 text-cap text-ink-2">{{ editSource(link)?.status === 'checked' ? '可核对' : '待查' }}</span>
                </p>
                <p class="text-excerpt text-ink-2">“{{ editSource(link)?.excerpt || '尚未保存摘录' }}”</p>
              </div>
              <p class="text-cap text-ink-3">不选讲述时保存为普通关联。固定后只更新这条关系，不改记录正文和其他关联。</p>
              <div class="flex flex-wrap justify-end gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-11 rounded-lg sm:min-h-7"
                  :disabled="!!state.busyKey"
                  @click="cancelEditAnchor"
                >
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  class="min-h-11 rounded-lg sm:min-h-7"
                  :disabled="!!state.busyKey || state.editLoadingKey === linkKey(link)"
                  @click="saveAnchor(link)"
                >
                  {{ state.busyKey === `anchor:${linkKey(link)}` ? '正在保存…' : '保存选择' }}
                </Button>
              </div>
            </div>

            <div
              v-if="state.viewingKey === linkKey(link)"
              class="space-y-2 rounded-xl border border-line bg-side/60 p-2.5 text-meta"
              data-record-research-snapshot
            >
              <p class="text-cap font-semibold text-ink-2">{{ link.sourceId ? '当时固定的出处版本' : link.tellingId ? '当时固定的讲述' : '原关联批注' }}</p>
              <div class="space-y-1 rounded-lg bg-paper px-2.5 py-2">
                <p class="text-cap text-ink-3">关联时保存的摘录{{ link.sourceVersion ? ` · ${link.sourceVersion}` : '' }}</p>
                <p v-if="link.excerpt" class="text-excerpt leading-relaxed text-ink-2">“{{ link.excerpt }}”</p>
                <p v-else class="text-cap text-ink-3">当时没有保存摘录。</p>
              </div>
              <p v-if="isTellingLoading(link)" role="status" class="text-meta text-ink-3">正在读取当时的讲述修订…</p>
              <div v-else-if="tellingViewError(link)" role="alert" class="space-y-1.5">
                <p class="text-meta text-brand">{{ tellingViewError(link) }}</p>
                <p class="text-cap text-ink-3">上游讲述暂时无法读取；上面的版本与摘录是关联时的快照，仍可回看。</p>
                <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-7" @click="retrySourceView(link)">重新读取</Button>
              </div>
              <template v-else-if="cachedTelling(link)">
                <p class="text-cap text-ink-3">{{ cachedTelling(link)?.title }} · 修订 {{ cachedTelling(link)?.revision }}</p>
                <p class="max-h-28 overflow-y-auto rounded-lg bg-paper px-2.5 py-2 text-excerpt leading-relaxed whitespace-pre-wrap text-ink-2">{{ cachedTelling(link)?.body }}</p>
              </template>
              <div v-if="cachedSource(link)" class="space-y-1 rounded-lg bg-paper px-2.5 py-2">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <span class="font-medium text-ink">{{ cachedSource(link)?.title }}</span>
                  <span class="rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-2">{{ cachedSource(link)?.status === 'checked' ? '可核对' : '待查' }}</span>
                </div>
                <p class="text-cap text-ink-3">{{ sourceMetaFor(link) }}</p>
                <a
                  v-if="safeHttpHref(cachedSource(link)?.href)"
                  :href="safeHttpHref(cachedSource(link)?.href)"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex text-cap font-medium text-accent-brand hover:underline"
                >打开原出处</a>
              </div>
              <p v-else-if="link.sourceId && link.tellingId" class="text-cap text-ink-3">原出处条目当前未返回；关联时的版本与摘录仍保留在上面。</p>
              <p v-else-if="link.sourceId" class="text-cap text-ink-3">这条关联只固定了出处快照；关联时的版本与摘录保留在上面。</p>
            </div>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
