<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { kList, kListItem } from 'konsta/vue'
import { ArrowRightIcon as ArrowRight, BookOpenIcon as BookOpen, ChevronRightIcon as ChevronRight, PlusIcon as Plus, MagnifyingGlassIcon as Search } from '@/components/icons/solar'
import { KONSTA_LIST_COLORS, KONSTA_LIST_ITEM_COLORS } from '../components/atelier/konsta-colors'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import BookCover from '../workbench/BookCover.vue'
import { useRouter } from '../navigation/context'
import { openCreation } from '../library/creation'
import { LIBRARY, loadLibrary } from '../library/library'
import { workbenchHref } from '../router'
import { all } from '../api/paginate'
import type { ProjectSummary } from '../api/types'
import { formatRelativeTime } from '../lib/time'
import MobileSettingsButton from './MobileSettingsButton.vue'
import { STUDIO_SHELL } from './studio-state'

const { navigate } = useRouter()
const query = ref('')
const progress = ref<Record<string, ProjectProgress>>({})
let progressRequested = false

interface ProjectProgress extends ProjectSummary {
  sceneCount?: number
  recentScene?: { sceneId: string; chapterTitle: string; title: string; updatedAt: number }
}

const projects = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  const rows = needle
    ? LIBRARY.projects.filter(project => project.title.toLocaleLowerCase().includes(needle))
    : LIBRARY.projects
  return [...rows].sort((left, right) =>
    (progress.value[right.projectId]?.recentScene?.updatedAt ?? -1)
    - (progress.value[left.projectId]?.recentScene?.updatedAt ?? -1),
  )
})
const featuredProject = computed(() => query.value.trim() ? undefined : projects.value[0])
const otherProjects = computed(() => featuredProject.value ? projects.value.slice(1) : projects.value)
const otherHeading = computed(() => query.value.trim() ? '匹配作品' : '其他作品')
const featuredHeading = computed(() => (
  featuredProject.value && progress.value[featuredProject.value.projectId]?.recentScene
    ? '最近编辑'
    : '作品'
))

onMounted(() => {
  if (LIBRARY.state !== 'ready') void loadLibrary().catch(() => {})
})

async function loadProgress() {
  if (progressRequested) return
  progressRequested = true
  try {
    const items = await all<ProjectProgress>('project.list', { includeProgress: true })
    progress.value = Object.fromEntries(items.map(item => [item.projectId, item]))
  } catch {
    progressRequested = false
  }
}

watch(() => STUDIO_SHELL.desktop, desktop => {
  if (!desktop) void loadProgress()
}, { immediate: true })

function openProject(projectId: string) {
  navigate(workbenchHref(projectId, STUDIO_SHELL.desktop ? 'story' : 'hub'), { transition: 'push' })
}

function projectSubtitle(project: ProjectSummary, recent = false) {
  const info = progress.value[project.projectId]
  if (recent) {
    const recentChapter = info?.recentScene?.chapterTitle || LIBRARY.chapters[project.projectId]?.[0]?.title
    if (recentChapter) return recentChapter
  }
  const sceneCount = info?.sceneCount
    ?? LIBRARY.chapters[project.projectId]?.reduce((total, chapter) => total + chapter.sceneCount, 0)
  if (sceneCount) return `${sceneCount} 幕`
  return LIBRARY.chapters[project.projectId]?.[0]?.title || '还没有章节'
}

function projectUpdated(project: ProjectSummary) {
  const updatedAt = progress.value[project.projectId]?.recentScene?.updatedAt
  return updatedAt ? formatRelativeTime(new Date(updatedAt).toISOString()) : ''
}
</script>

<template>
  <section data-books-page class="flex min-h-0 flex-1 flex-col bg-canvas text-ink md:bg-paper">
    <div v-if="STUDIO_SHELL.desktop" class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div class="mx-auto w-full max-w-4xl space-y-6 px-4 pb-10 pt-5 sm:px-8 sm:pt-8">
        <header class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p class="text-cap font-semibold tracking-[0.16em] text-ink-3">WORKS</p>
            <h1 class="mt-1 page-title tracking-tight">作品</h1>
          </div>
          <Button type="button" class="min-h-11 rounded-full px-4" @click="openCreation('project')">
            <Plus class="size-4" aria-hidden="true" />新建作品
          </Button>
        </header>

        <label class="relative block">
          <Search class="pointer-events-none absolute top-3.5 left-3.5 size-5 text-ink-3" aria-hidden="true" />
          <Input v-model="query" type="search" aria-label="搜索作品" placeholder="搜索作品" class="h-12 rounded-2xl border-0 bg-side pl-11 text-field shadow-none focus-visible:ring-2" />
        </label>

        <div v-if="LIBRARY.state === 'loading' && !LIBRARY.projects.length" role="status" class="space-y-3">
          <span class="sr-only">正在读取作品…</span>
          <div class="atelier-skeleton h-28 w-full animate-pulse rounded-2xl" aria-hidden="true" />
          <div class="atelier-skeleton h-28 w-full animate-pulse rounded-2xl" aria-hidden="true" />
        </div>
        <div v-else-if="LIBRARY.state === 'error'" role="alert" class="space-y-3 rounded-2xl bg-side p-5 text-ui text-ink-2">
          <p>作品列表没有读出来。</p>
          <Button type="button" variant="outline" class="min-h-11 rounded-full" @click="loadLibrary().catch(() => {})">重新读取</Button>
        </div>
        <div v-else-if="!projects.length" class="rounded-2xl bg-side/70 p-6 text-ui text-ink-2">
          <BookOpen class="mb-3 size-6 text-ink-3" aria-hidden="true" />
          <p class="font-medium text-ink">{{ query ? '没有匹配的作品' : '还没有作品' }}</p>
          <p class="mt-1 text-meta text-ink-3">{{ query ? '换个关键词试试。' : '新建一部作品，把记录慢慢写成完整故事。' }}</p>
        </div>
        <ul v-else role="list" class="grid gap-3 sm:grid-cols-2">
          <li v-for="project in projects" :key="project.projectId">
            <button
              type="button"
              :aria-label="'打开作品：' + project.title"
              class="group flex min-h-32 w-full items-center gap-4 rounded-2xl border border-line bg-side/55 p-4 text-left shadow-xs transition hover:border-input hover:bg-side active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-ring"
              @click="openProject(project.projectId)"
            >
              <BookCover :id="project.projectId" :title="project.title" class="w-16 shrink-0 rounded-lg shadow-book" />
              <span class="min-w-0 flex-1">
                <span class="block break-words text-head font-semibold tracking-tight text-ink group-hover:text-accent-brand">{{ project.title }}</span>
                <span class="mt-1 block text-meta text-ink-3">进入作品工作台</span>
              </span>
              <ArrowRight class="size-5 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </div>
    </div>

    <template v-else>
      <header class="mobile-header">
        <h1 class="mobile-root-title">作品</h1>
        <div class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" aria-label="新建作品" @click="openCreation('project')">
            <Plus class="size-5" aria-hidden="true" />
          </Button>
          <MobileSettingsButton />
        </div>
      </header>

      <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        <label class="relative mt-1.5 block">
          <Search class="pointer-events-none absolute top-3 left-3.5 size-5 text-ink-3" aria-hidden="true" />
          <Input v-model="query" type="search" aria-label="搜索作品" placeholder="搜索作品" class="mobile-search" />
        </label>

        <div v-if="LIBRARY.state === 'loading' && !LIBRARY.projects.length" role="status" class="mt-8 space-y-5">
          <span class="sr-only">正在读取作品…</span>
          <div v-for="index in 2" :key="index" class="flex items-center gap-4 py-2" aria-hidden="true">
            <div class="atelier-skeleton h-20 w-15 shrink-0 animate-pulse rounded-md" />
            <div class="min-w-0 flex-1 space-y-2.5">
              <div class="atelier-skeleton h-5 w-2/3 animate-pulse rounded-md" />
              <div class="atelier-skeleton h-4 w-1/2 animate-pulse rounded-md" />
            </div>
          </div>
        </div>

        <div v-else-if="LIBRARY.state === 'error'" role="alert" class="mt-12 text-center">
          <p class="text-ui text-ink-2">作品列表没有读出来。</p>
          <Button type="button" variant="outline" class="mt-4 min-h-11 rounded-full" @click="loadLibrary().catch(() => {})">重新读取</Button>
        </div>

        <div v-else-if="!projects.length" class="mt-14 text-center">
          <BookOpen class="mx-auto size-6 text-ink-3" aria-hidden="true" />
          <p class="mt-3 text-row font-medium text-ink">{{ query ? '没有匹配的作品' : '还没有作品' }}</p>
          <p class="mt-1 text-meta text-ink-3">{{ query ? '换个关键词试试。' : '新建一部作品，把记录慢慢写成完整故事。' }}</p>
        </div>

        <div v-else class="mt-5 space-y-[var(--section-gap)]">
          <section v-if="featuredProject" aria-labelledby="mobile-recent-project" class="space-y-2">
            <h2 id="mobile-recent-project" class="mobile-section px-4">{{ featuredHeading }}</h2>
            <button
              type="button"
              :aria-label="'打开作品：' + featuredProject.title"
              class="ios-group group flex w-full items-center gap-3.5 rounded-[var(--card-radius)] p-[var(--card-pad)] text-left transition-[transform,background-color] duration-150 active:scale-[0.985] active:bg-sel-paper/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              @click="openProject(featuredProject.projectId)"
            >
              <BookCover :id="featuredProject.projectId" :title="featuredProject.title" class="w-16 shrink-0 rounded-md shadow-book" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-head font-semibold tracking-tight text-ink">{{ featuredProject.title }}</span>
                <span class="mt-0.5 block truncate text-meta text-ink-2">{{ projectSubtitle(featuredProject, true) }}</span>
                <span v-if="projectUpdated(featuredProject)" class="mt-0.5 block truncate text-cap text-ink-3">{{ projectUpdated(featuredProject) }}</span>
              </span>
              <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-3" aria-hidden="true">
                <ChevronRight class="size-4.5" />
              </span>
            </button>
          </section>

          <section v-if="otherProjects.length" aria-labelledby="mobile-other-projects" class="space-y-2">
            <h2 id="mobile-other-projects" class="mobile-section px-4">{{ otherHeading }}</h2>
            <k-list strong inset :colors="KONSTA_LIST_COLORS" class="!mx-0 !my-0 !rounded-[var(--card-radius)]">
              <k-list-item
                v-for="project in otherProjects"
                :key="project.projectId"
                link
                link-component="button"
                :link-props="{ type: 'button', 'aria-label': '打开作品：' + project.title }"
                :colors="KONSTA_LIST_ITEM_COLORS"
                :strong-title="false"
                title-font-size-ios="text-row"
                title-wrap-class="font-medium"
                inner-class="!py-[var(--row-py)]"
                :title="project.title"
                content-class="w-full text-left"
                @click="openProject(project.projectId)"
              >
                <template #subtitle>
                  <span class="mt-0.5 block truncate text-meta text-ink-2">{{ projectSubtitle(project) }}</span>
                </template>
                <template v-if="projectUpdated(project)" #text>
                  <span class="mt-0.5 block truncate text-cap text-ink-3">{{ projectUpdated(project) }}</span>
                </template>
                <template #media>
                  <BookCover :id="project.projectId" :title="project.title" class="w-11 shrink-0 rounded-sm shadow-book" />
                </template>
              </k-list-item>
            </k-list>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>

