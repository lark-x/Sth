<script setup lang="ts">
// 故事章节目录：桌面嵌入 StudioShell 动态侧栏，手机独占一页展示分组目录。
import { computed } from 'vue'
import { BookOpenIcon, ChevronRightIcon as ChevronRight, PlusIcon as Plus, ArrowPathIcon as RefreshCw } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Chapter, SceneSummary } from '../api/types'
import { bodyDirty, type StoryProject } from './story-store'

const props = defineProps<{
  uid: string
  project: StoryProject
  activeSceneId: string
  showing: boolean
  locked: boolean
  embedded?: boolean
}>()

const emit = defineEmits<{
  showChapterForm: []
  createChapter: []
  addScene: [chapter: Chapter]
  selectScene: [sceneId: string]
  refreshTree: []
}>()

const chapterForm = defineModel<boolean>('chapterForm', { default: false })
const chapterTitle = defineModel<string>('chapterTitle', { default: '' })

const sceneCount = computed(() => props.project.chapters.reduce((count, chapter) => count + chapter.scenes.length, 0))

function sceneStatus(row: SceneSummary) {
  if (row.adopted) return '已定稿'
  const s = props.project.scenes[row.sceneId]
  if (s?.buffers.some(b => b.server || b.body.trim() || bodyDirty(b)) || props.project.hasDraft[row.sceneId]) return '待定稿'
  return props.project.hasDraft[row.sceneId] === false ? '空白' : '待核对'
}
</script>

<template>
  <nav
    :class="
      embedded
        ? 'w-full space-y-2'
        : 'scroll-sth mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain bg-canvas px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:px-8'
    "
    aria-label="章节目录"
  >
    <div class="flex min-w-0 items-center justify-between gap-2 md:px-1">
      <h2 v-if="embedded" class="text-ui font-semibold text-ink">章节目录</h2>
      <p v-else-if="project.chapters.length" class="min-w-0 truncate text-meta tabular-nums text-ink-2">
        {{ project.chapters.length }} 章 · {{ sceneCount }} 幕
      </p>
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新目录"
          title="刷新目录"
          class="size-11 text-ink-2 hover:text-ink md:size-8"
          :disabled="project.loading || locked"
          @click="emit('refreshTree')"
        >
          <RefreshCw class="size-5 md:size-4" aria-hidden="true" />
        </Button>
        <Button
          v-if="project.chapters.length && !chapterForm"
          :variant="embedded ? 'ghost' : 'default'"
          size="sm"
          class="min-h-11 rounded-xl px-3 text-ui md:min-h-8 md:rounded-lg md:px-2 md:text-meta"
          :disabled="!!project.creating || locked"
          @click="emit('showChapterForm')"
        >
          <Plus class="size-4" aria-hidden="true" />新建章节
        </Button>
      </div>
    </div>

    <Transition name="inline-reveal">
      <form v-if="chapterForm" class="atelier-surface-group mt-2 space-y-2.5 p-3" @submit.prevent="emit('createChapter')" @keydown.enter="($event.isComposing && $event.preventDefault())">
        <label :for="`${uid}-chapter-title`" class="block text-meta font-medium text-ink-2">章节标题</label>
        <Input :id="`${uid}-chapter-title`" v-model="chapterTitle" required :maxlength="300" :disabled="!!project.creating" class="rounded-xl bg-side text-body sm:text-ui" placeholder="例如：第一章 · 抵达" />
        <div class="flex flex-wrap gap-1.5">
          <Button type="submit" variant="default" size="sm" class="rounded-full" :disabled="!!project.creating || !chapterTitle.trim()">
            {{ project.creating === 'chapter' ? '正在创建…' : '创建章节' }}
          </Button>
          <Button type="button" variant="ghost" size="sm" class="rounded-full" :disabled="!!project.creating" @click="chapterForm = false">取消</Button>
        </div>
      </form>
    </Transition>

    <p v-if="project.creationError" role="alert" class="mt-3 px-1 text-ui text-brand">{{ project.creationError }}</p>
    <p v-if="project.loading && !project.loaded" role="status" class="mt-6 px-1 text-ui text-ink-2">正在读取章节目录…</p>
    <div v-if="project.error" class="mt-4 space-y-2 px-1">
      <p role="alert" class="text-ui text-brand">{{ project.error }}</p>
      <Button variant="outline" size="sm" class="rounded-full" :disabled="project.loading" @click="emit('refreshTree')">重新读取目录</Button>
    </div>
    <div v-if="project.loaded && !project.chapters.length && !chapterForm" :class="embedded ? 'mt-3 border-t border-line py-5 text-center' : 'workspace-empty'">
      <template v-if="!embedded">
        <BookOpenIcon aria-hidden="true" />
        <h2 class="text-head font-semibold">还没有章节</h2>
        <p class="text-ui text-ink-2">先建一章，再逐幕写下故事。</p>
      </template>
      <Button variant="default" class="min-h-11 rounded-xl md:min-h-9" :disabled="!!project.creating || locked" @click="emit('showChapterForm')">新建第一章</Button>
    </div>
    <ol v-else class="mt-3 space-y-4">
      <li v-for="chapter in project.chapters" :key="chapter.chapterId" class="min-w-0">
        <div class="mb-1 flex items-center justify-between gap-2 md:px-1">
          <h3
            class="min-w-0 flex-1 font-semibold"
            :class="embedded ? 'line-clamp-2 text-ui text-ink [overflow-wrap:anywhere]' : 'line-clamp-2 text-head text-balance text-ink [overflow-wrap:anywhere]'"
          >
            {{ chapter.title }}
          </h3>
          <Button
            :id="`${uid}-add-${chapter.chapterId}`"
            variant="ghost"
            size="sm"
            class="min-h-11 shrink-0 rounded-lg px-2 text-ui text-accent-brand hover:text-ink md:min-h-8 md:text-meta"
            :disabled="!!project.creating || locked"
            :aria-label="`在${chapter.title}加一幕`"
            @click="emit('addScene', chapter)"
          >
            <Plus class="size-3.5" aria-hidden="true" />{{ project.creating === chapter.chapterId ? '创建中…' : '加一幕' }}
          </Button>
        </div>
        <p v-if="!chapter.scenes.length" class="px-3 py-2 text-ui text-ink-3 md:px-2 md:py-1.5">还没有幕</p>
        <ol v-else :class="embedded ? 'space-y-1' : 'ios-group ios-list'">
          <li v-for="row in chapter.scenes" :key="row.sceneId">
            <button
              :id="`${uid}-scene-${row.sceneId}`"
              type="button"
              class="flex min-h-[var(--row-min-h)] w-full items-center gap-2 px-4 py-[var(--row-py)] text-left transition duration-150 active:bg-sel-paper motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring max-md:focus-visible:-outline-offset-2 md:min-h-9 md:rounded-xl md:px-2.5 md:py-1.5 md:active:scale-[0.985]"
              :class="activeSceneId === row.sceneId ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
              :aria-current="activeSceneId === row.sceneId ? 'true' : undefined"
              :disabled="locked"
              @click="emit('selectScene', row.sceneId)"
            >
              <span class="line-clamp-2 min-w-0 flex-1 text-row text-balance [overflow-wrap:anywhere] md:text-ui">{{ row.title }}</span>
              <span class="shrink-0 text-meta md:text-cap" :class="row.adopted ? 'text-prov-ai font-medium' : 'text-ink-3'">
                {{ sceneStatus(row) }}
              </span>
              <ChevronRight class="size-4 shrink-0 text-ink-3 md:hidden" aria-hidden="true" />
            </button>
          </li>
        </ol>
      </li>
    </ol>
  </nav>
</template>
