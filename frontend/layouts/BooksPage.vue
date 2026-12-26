<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRightIcon as ArrowRight, BookOpenIcon as BookOpen, ChevronRightIcon as ChevronRight, PlusIcon as Plus, MagnifyingGlassIcon as Search } from '@/components/icons'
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
const featuredProject = computed(() => {
  const project = projects.value[0]
  if (!project || query.value.trim()) return
  const scene = progress.value[project.projectId]?.recentScene
  if (scene) return { ...project, scene }
})

const directory = computed(() => featuredProject.value ? projects.value.slice(1) : projects.value)

onMounted(async () => {
  if (LIBRARY.state !== 'ready') void loadLibrary().catch(() => {})
  try {
    const items = await all<ProjectProgress>('project.list', { includeProgress: true })
    progress.value = Object.fromEntries(items.map(item => [item.projectId, item]))
  } catch {
    // The local catalogue remains usable when the progress query is offline.
  }
})

function openProject(projectId: string) {
  navigate(workbenchHref(projectId, STUDIO_SHELL.desktop ? 'story' : 'hub'), { transition: 'push' })
}

function projectSubtitle(project: ProjectSummary) {
  const info = progress.value[project.projectId]
  const chapters = LIBRARY.chapters[project.projectId]
  const sceneCount = info?.sceneCount ?? chapters?.reduce((total, chapter) => total + chapter.sceneCount, 0)
  const parts: string[] = []
  if (chapters?.length) parts.push(`${chapters.length} 章`)
  if (sceneCount === 0) parts.push('尚未写正文')
  else if (sceneCount) parts.push(`${sceneCount} 幕`)
  if (info?.recentScene) parts.push(info.recentScene.title)
  return parts.join(' · ') || (chapters ? '还没有章节' : '')
}

function projectUpdated(project: ProjectSummary) {
  const updatedAt = progress.value[project.projectId]?.recentScene?.updatedAt
  return updatedAt ? formatRelativeTime(new Date(updatedAt).toISOString()) : ''
}
</script>

<template>
  <section data-books-page class="flex min-h-0 flex-1 flex-col bg-canvas text-ink">
    <header class="mobile-header md:hidden">
      <div class="flex min-w-0 items-baseline gap-2.5">
        <h1 class="mobile-root-title shrink-0">作品</h1>
        <span v-if="LIBRARY.projects.length" class="truncate text-meta tabular-nums text-ink-3">{{ LIBRARY.projects.length }} 部</span>
      </div>
      <div class="mobile-pill">
        <Button type="button" variant="ghost" size="icon" aria-label="新建作品" title="新建作品" @click="openCreation('project')">
          <Plus aria-hidden="true" />
        </Button>
        <MobileSettingsButton />
      </div>
    </header>

    <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div class="mx-auto w-full max-w-5xl space-y-[var(--section-gap)] px-4 pt-1 pb-6 sm:px-8 md:px-10 md:py-9">
        <div class="min-w-0 items-center gap-4 md:flex" :class="LIBRARY.projects.length ? 'flex' : 'hidden'">
          <div class="mr-auto hidden items-baseline gap-3 md:flex">
            <h1 class="page-title">作品</h1>
            <span v-if="LIBRARY.projects.length" class="text-ui tabular-nums text-ink-3">{{ LIBRARY.projects.length }} 部</span>
          </div>
          <label v-if="LIBRARY.projects.length" class="relative flex min-w-0 flex-1 items-center md:max-w-xs">
            <Search class="pointer-events-none absolute left-3 size-5 text-ink-3 md:size-4.5" aria-hidden="true" />
            <Input v-model="query" type="search" aria-label="搜索作品" placeholder="搜索作品"
              class="mobile-search bg-paper pl-10 md:min-h-10" />
          </label>
          <Button type="button" class="hidden min-h-10 md:inline-flex" @click="openCreation('project')">
            <Plus aria-hidden="true" />新建作品
          </Button>
        </div>

        <div v-if="LIBRARY.state === 'loading' && !LIBRARY.projects.length" role="status" class="space-y-5">
          <span class="sr-only">正在读取作品…</span>
          <div v-for="index in 2" :key="index" class="flex items-center gap-4 py-2" aria-hidden="true">
            <div class="atelier-skeleton h-20 w-15 shrink-0 rounded-md" />
            <div class="min-w-0 flex-1 space-y-2.5">
              <div class="atelier-skeleton h-5 w-2/3 animate-pulse rounded-md" />
              <div class="atelier-skeleton h-4 w-1/2 animate-pulse rounded-md" />
            </div>
          </div>
        </div>
        <div v-else-if="LIBRARY.state === 'error'" role="alert" class="py-10 text-center">
          <p class="text-ui text-ink-2">作品列表没有读出来。</p>
          <Button type="button" variant="outline" class="mt-4 min-h-11" @click="loadLibrary().catch(() => {})">重新读取</Button>
        </div>
        <div v-else-if="!projects.length" class="workspace-empty">
          <BookOpen aria-hidden="true" />
          <p class="text-head font-semibold">{{ query.trim() ? '没有匹配的作品' : '还没有作品' }}</p>
          <p v-if="!query.trim()" class="text-ui text-ink-2">新建一部作品，把记录写成故事。</p>
          <Button v-if="query.trim()" variant="outline" @click="query = ''">清除搜索</Button>
          <Button v-else variant="default" class="md:hidden" @click="openCreation('project')"><Plus />新建第一部作品</Button>
        </div>

        <template v-else>
          <section v-if="featuredProject" aria-labelledby="continue-heading" class="space-y-3">
            <div class="flex items-baseline justify-between">
              <h2 id="continue-heading" class="text-head font-semibold">最近编辑</h2>
              <span class="text-meta tabular-nums text-ink-3">{{ projectUpdated(featuredProject) }}</span>
            </div>
            <div class="ios-group relative flex min-w-0 items-center gap-4 p-4 sm:gap-6 sm:p-6">
              <BookCover :id="featuredProject.projectId" :title="featuredProject.title" class="w-20 shrink-0 sm:w-24" />
              <div class="flex min-w-0 flex-1 flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button type="button" class="group min-h-11 min-w-0 max-w-full rounded-md text-left after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  :aria-label="'打开作品：' + featuredProject.title" @click="openProject(featuredProject.projectId)">
                  <span class="flex items-center gap-1">
                    <span class="line-clamp-2 text-head font-semibold text-balance text-ink group-hover:text-accent-brand sm:text-title [overflow-wrap:anywhere]">{{ featuredProject.title }}</span>
                    <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </span>
                  <span class="mt-1 block truncate text-meta text-ink-3 sm:mt-2">{{ featuredProject.scene.chapterTitle }}</span>
                  <span class="mt-0.5 line-clamp-2 text-ui text-ink-2 [overflow-wrap:anywhere] sm:text-row">{{ featuredProject.scene.title }}</span>
                </button>
                <Button type="button" variant="default" class="relative min-h-11 px-4 text-ui"
                  :aria-label="'继续写作：' + featuredProject.title"
                  @click="navigate(workbenchHref(featuredProject.projectId, 'story', { sceneId: featuredProject.scene.sceneId }), { transition: 'push' })">
                  继续写作 <ArrowRight class="size-4.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </section>

          <section v-if="directory.length" aria-labelledby="project-directory-heading" class="space-y-3">
            <h2 id="project-directory-heading" class="text-head font-semibold">
              {{ query.trim() ? '搜索结果' : featuredProject ? '其他作品' : '全部作品' }}
              <span v-if="query.trim()" class="ml-2 text-meta font-normal tabular-nums text-ink-3">{{ directory.length }} 部</span>
            </h2>
            <ul role="list" class="ios-group ios-list [--ios-divider-inset:4.75rem] sm:[--ios-divider-inset:6rem]">
              <li v-for="project in directory" :key="project.projectId">
                <button
                  type="button" :aria-label="'打开作品：' + project.title"
                  class="group flex min-h-18 w-full items-center gap-3 px-4 py-[var(--row-py)] text-left transition-colors hover:bg-sel-side active:bg-sel-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-4 sm:px-6 sm:py-4"
                  @click="openProject(project.projectId)"
                >
                  <BookCover :id="project.projectId" :title="project.title" compact class="w-12 shrink-0 sm:w-14" />
                  <span class="min-w-0 flex-1">
                    <span class="mobile-list-title text-ink group-hover:text-accent-brand md:line-clamp-2 md:text-head md:font-semibold md:[overflow-wrap:anywhere]">{{ project.title }}</span>
                    <span class="mt-1 block truncate text-meta text-ink-2 sm:text-ui">{{ projectSubtitle(project) }}</span>
                  </span>
                  <span v-if="projectUpdated(project)" class="hidden text-meta tabular-nums text-ink-3 sm:inline">{{ projectUpdated(project) }}</span>
                  <ChevronRight class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>
  </section>
</template>
