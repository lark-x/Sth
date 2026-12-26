<script lang="ts">
export type ProjectProgressCounts = {
  scenes: number
  adoptedScenes: number
  pendingDecisions: number
  openQuestions: number
}

export function formatProjectProgress(value?: ProjectProgressCounts): string {
  if (!value) return ''
  const parts: string[] = []
  if (value.scenes) parts.push(`${value.scenes} 幕`)
  if (value.adoptedScenes) parts.push(`已采用 ${value.adoptedScenes} 幕`)
  if (value.pendingDecisions) parts.push(`${value.pendingDecisions} 项待拍板`)
  if (value.openQuestions) parts.push(`${value.openQuestions} 个待决问题`)
  return parts.join(' · ')
}
</script>

<script setup lang="ts">
import { ChevronRightIcon as ChevronRight, PlusIcon as IconPlus } from '@/components/icons'
import { Button } from '../components/ui/button'
import { workbenchHref } from '../router'
import BookCover from '../workbench/BookCover.vue'
import { resumeHref } from '../workbench/reading'

type ProjectItem = { projectId: string; title: string }
type LoadState = 'loading' | 'ready' | 'error'

defineProps<{
  projectsState: LoadState
  projectsError: string
  projects: readonly ProjectItem[]
  projectSummary: Readonly<Record<string, string>>
  progress: Readonly<Record<string, ProjectProgressCounts>>
}>()

const emit = defineEmits<{
  createProject: []
  retry: []
  navigate: [path: string]
}>()

</script>

<template>
  <section data-today-section="projects" aria-labelledby="today-projects" class="min-w-0 space-y-3 md:sticky md:top-8">
    <div class="flex items-center justify-between gap-2">
      <h2 id="today-projects" class="text-head font-semibold text-ink">我的作品</h2>
      <Button type="button" variant="ghost" size="sm" class="text-accent-brand hover:bg-accent-brand-soft" @click="emit('createProject')">
        <IconPlus />新建作品
      </Button>
    </div>
    <div v-if="projectsState === 'loading'" role="status" class="space-y-3">
      <span class="sr-only">正在读取作品…</span>
      <div v-for="i in 2" :key="i" class="atelier-skeleton h-20 animate-pulse rounded-xl" aria-hidden="true" />
    </div>
    <div v-else-if="projectsState === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
      <p class="text-ui text-brand">{{ projectsError }}</p>
      <Button type="button" variant="ghost" size="sm" @click="emit('retry')">重新读取</Button>
    </div>
    <p v-else-if="!projects.length" class="text-ui leading-relaxed text-ink-2">还没有作品。可以先记下想法，稍后再整理成书。</p>
    <div v-else class="ios-group">
      <ul role="list" class="ios-list [--ios-divider-inset:4.75rem]">
        <li v-for="project in projects.slice(0, 6)" :key="project.projectId" class="group">
          <button type="button" :aria-label="`打开作品：${project.title}`"
            class="flex min-h-11 w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sel-side focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            @click="emit('navigate', workbenchHref(project.projectId))">
            <BookCover :id="project.projectId" :title="project.title" compact class="w-12" />
            <span class="min-w-0 flex-1 space-y-1">
              <span class="line-clamp-2 text-row font-semibold text-ink [overflow-wrap:anywhere]">{{ project.title }}</span>
              <span v-if="projectSummary[project.projectId]" class="line-clamp-2 text-excerpt text-ink-2 [overflow-wrap:anywhere]">
                {{ projectSummary[project.projectId] }}
              </span>
              <span v-if="progress[project.projectId]" class="block text-meta tabular-nums text-ink-3">
                {{ formatProjectProgress(progress[project.projectId]) || '尚未写正文' }}
              </span>
            </span>
            <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
          </button>
          <Button v-if="resumeHref(project.projectId)" type="button" variant="ghost" size="sm" class="ml-17 mb-2 text-accent-brand"
            :aria-label="`继续阅读：${project.title}`" @click="emit('navigate', resumeHref(project.projectId))">
            继续阅读
          </Button>
        </li>
      </ul>
      <Button as="a" href="/books" variant="ghost" class="min-h-11 w-full rounded-none border-t border-line text-ui text-accent-brand" @click.prevent="emit('navigate', '/books')">
        全部作品 <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  </section>
</template>
