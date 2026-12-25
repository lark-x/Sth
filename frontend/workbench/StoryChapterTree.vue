<script setup lang="ts">
// 故事章节目录：桌面嵌入 StudioShell 动态侧栏，手机独占一页展示分组目录。
import { ChevronRightIcon as ChevronRight, PlusIcon as Plus, ArrowPathIcon as RefreshCw } from '@/components/icons/solar'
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
        : 'scroll-sth min-h-0 flex-1 overflow-y-auto bg-canvas px-4 pt-1 pb-6'
    "
    :aria-label="'章节目录'"
  >
    <div v-if="!embedded" class="flex items-center justify-between gap-2 px-1 pb-1">
      <h1 class="min-w-0 flex-1 truncate text-title font-semibold tracking-[-0.025em] text-ink">章节目录</h1>
      <div class="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新目录"
          title="刷新目录"
          class="text-ink-2 hover:text-ink"
          :disabled="project.loading || locked"
          @click="emit('refreshTree')"
        >
          <RefreshCw class="size-5" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-full px-2.5 text-row font-medium text-accent-brand hover:bg-accent-brand-soft"
          :disabled="!!project.creating || locked"
          @click="emit('showChapterForm')"
        >
          <Plus class="size-4" aria-hidden="true" />新建章节
        </Button>
      </div>
    </div>

    <div v-else class="flex items-center justify-between gap-2 px-1">
      <h2 class="text-head font-semibold text-ink md:text-ui">章节目录</h2>
      <div class="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="刷新目录"
          title="刷新目录"
          class="text-ink-3 hover:text-ink"
          :disabled="project.loading || locked"
          @click="emit('refreshTree')"
        >
          <RefreshCw class="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-lg px-2 text-row font-medium text-accent-brand hover:bg-accent-brand-soft md:min-h-7 md:text-meta"
          :disabled="!!project.creating || locked"
          @click="emit('showChapterForm')"
        >
          <Plus class="size-3.5" aria-hidden="true" />新建章节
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
    <div v-if="project.loaded && !project.chapters.length" class="atelier-inset mt-3 space-y-3 rounded-2xl px-3.5 py-5">
      <p class="text-ui text-ink-2">从第一章开始，把故事写成一幕一幕。</p>
      <Button variant="default" size="sm" class="rounded-full" :disabled="!!project.creating" @click="emit('showChapterForm')">新建第一章</Button>
    </div>
    <ol v-else class="mt-2 space-y-5">
      <li v-for="chapter in project.chapters" :key="chapter.chapterId" class="min-w-0">
        <div class="mb-1 flex items-center justify-between gap-1 px-3 md:px-1">
          <h3
            class="min-w-0 flex-1 truncate"
            :class="embedded ? 'text-meta font-semibold text-ink-2' : 'mobile-section text-head font-semibold text-ink md:text-meta md:text-ink-2'"
          >
            {{ chapter.title }}
          </h3>
          <Button
            :id="`${uid}-add-${chapter.chapterId}`"
            variant="ghost"
            size="sm"
            class="min-h-11 shrink-0 rounded-full px-2.5 text-row text-ink-2 hover:text-ink md:min-h-7 md:text-meta"
            :disabled="!!project.creating || locked"
            :aria-label="`在${chapter.title}加一幕`"
            @click="emit('addScene', chapter)"
          >
            <Plus class="size-3.5" aria-hidden="true" />{{ project.creating === chapter.chapterId ? '创建中…' : '加一幕' }}
          </Button>
        </div>
        <p v-if="!chapter.scenes.length" class="px-3 py-2 text-ui text-ink-3 md:px-2 md:py-1.5">还没有幕</p>
        <ol v-else :class="embedded ? 'space-y-1' : 'ios-group ios-list overflow-hidden rounded-[20px] [--ios-divider-inset:2rem]'">
          <li v-for="row in chapter.scenes" :key="row.sceneId">
            <button
              :id="`${uid}-scene-${row.sceneId}`"
              type="button"
              class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition duration-150 active:bg-sel-paper motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring md:min-h-9 md:gap-2 md:rounded-xl md:px-2.5 md:py-1.5 md:active:scale-[0.985]"
              :class="activeSceneId === row.sceneId ? (embedded ? 'bg-chip font-semibold text-ink' : 'bg-accent-brand-soft/40 font-semibold text-ink') : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
              :aria-current="activeSceneId === row.sceneId ? 'true' : undefined"
              :disabled="locked"
              @click="emit('selectScene', row.sceneId)"
            >
              <span
                class="size-2 shrink-0 rounded-full"
                :class="row.adopted ? 'bg-prov-ai' : activeSceneId === row.sceneId ? 'bg-accent-brand' : 'bg-ink-3/40'"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate text-cmp md:text-ui">{{ row.title }}</span>
              <span
                class="shrink-0 text-ui md:hidden"
                :class="row.adopted ? 'text-prov-ai font-medium' : 'text-ink-3'"
              >
                {{ sceneStatus(row) }}
              </span>
              <span
                class="hidden shrink-0 text-cap md:inline"
                :class="row.adopted ? 'text-prov-ai font-medium' : 'text-ink-3'"
              >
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
