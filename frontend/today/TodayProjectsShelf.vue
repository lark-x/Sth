<script lang="ts">
export type ProjectProgressCounts = {
  scenes: number
  adoptedScenes: number
  pendingDecisions: number
  openQuestions: number
}

export function formatMobileProgress(value?: ProjectProgressCounts): string {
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
import { ArrowRightIcon as ArrowRight, PlusIcon as IconPlus } from '@/components/icons/solar'
import { Button } from '../components/ui/button'
import { Progress } from '../components/ui/progress'
import { workbenchHref } from '../router'
import BookCover from '../workbench/BookCover.vue'
import { resumeHref } from '../workbench/reading'

type ProjectItem = { projectId: string; title: string }
type LoadState = 'loading' | 'ready' | 'error'

const props = defineProps<{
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

function adoptedPercent(projectId: string) {
  const value = props.progress[projectId]
  if (!value || value.scenes <= 0) return 0
  return Math.round((value.adoptedScenes / value.scenes) * 100)
}

function mobileProgress(projectId: string) {
  return formatMobileProgress(props.progress[projectId])
}

function progressLine(projectId: string) {
  const value = props.progress[projectId]
  if (!value) return '打开作品查看详情'
  return `已采用 ${value.adoptedScenes}/${value.scenes} 幕 · 待拍板 ${value.pendingDecisions} · 待决问题 ${value.openQuestions}`
}
</script>

<template>
  <section
    data-today-section="projects"
    aria-labelledby="today-projects"
    class="hidden shrink-0 space-y-3 md:block md:col-start-2 md:row-span-3 md:row-start-1 md:sticky md:top-8"
  >
    <div class="flex flex-wrap items-center justify-between gap-2 px-1">
      <h2
        id="today-projects"
        class="text-head font-semibold tracking-tight text-ink"
      >我的作品</h2>
      <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2.5 text-accent-brand hover:bg-accent-brand-soft sm:min-h-8" @click="emit('createProject')">
        <IconPlus class="size-3.5" />新建作品
      </Button>
    </div>
    <div v-if="projectsState === 'loading'" role="status" class="space-y-3">
      <span class="sr-only">正在读取…</span>
      <div class="space-y-3 rounded-2xl bg-side/70 p-4">
        <div class="flex gap-3.5">
          <div class="atelier-skeleton h-20 w-14 shrink-0 animate-pulse" aria-hidden="true" />
          <div class="flex-1 space-y-2">
            <div class="atelier-skeleton h-5 w-2/3 animate-pulse" aria-hidden="true" />
            <div class="atelier-skeleton h-4 w-full animate-pulse" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
    <div v-else-if="projectsState === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
      <p class="text-ui text-brand">{{ projectsError }}</p>
      <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="emit('retry')">重新读取</Button>
    </div>
    <p v-else-if="!projects.length" class="hidden rounded-2xl bg-side/70 p-4 text-ui text-ink-2 md:block">还没有作品。记录可以先放着，随时建一部新作品再让助手编进去。</p>
    <ul v-else role="list" class="space-y-3">
      <li
        v-for="project in projects"
        :key="project.projectId"
        class="flex min-w-0 flex-col transition md:rounded-[var(--card-radius)] md:bg-grouped-card md:shadow-[var(--grouped-shadow)] md:hover:brightness-[0.99]"
      >
        <button
          type="button"
          :aria-label="`打开作品：${project.title}`"
          class="group flex min-h-11 w-full flex-col gap-3 rounded-[var(--card-radius)] py-2 text-left md:p-[var(--card-pad)] transition active:scale-[0.99] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
          @click="emit('navigate', workbenchHref(project.projectId))"
        >
          <div class="flex w-full min-w-0 items-start gap-4">
            <BookCover
              :id="project.projectId"
              :title="project.title"
              class="w-14 shrink-0 rounded-md md:w-16 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:-rotate-1 motion-reduce:group-hover:translate-y-0 motion-reduce:group-hover:rotate-0"
            />
            <div class="min-w-0 flex-1 space-y-1.5">
              <div class="flex items-start justify-between gap-2">
                <h3 class="break-words text-head font-semibold tracking-tight text-ink transition-colors group-hover:text-accent-brand">
                  {{ project.title }}
                </h3>
                <ArrowRight
                  class="mt-1 size-4 shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink"
                  aria-hidden="true"
                />
              </div>
              <p v-if="projectSummary[project.projectId]" class="line-clamp-2 break-words text-meta text-ink-2">
                {{ projectSummary[project.projectId] }}
              </p>
              <p class="text-ui text-ink-2 md:hidden">{{ mobileProgress(project.projectId) }}</p>
            </div>
          </div>
          <div class="hidden w-full space-y-1.5 md:block">
            <Progress :model-value="adoptedPercent(project.projectId)" class="h-1 bg-chip [--primary:var(--accent-brand)]" />
            <p class="text-cap tabular-nums text-ink-3">{{ progressLine(project.projectId) }}</p>
          </div>
        </button>
        <div
          v-if="resumeHref(project.projectId)"
          class="flex items-center justify-between gap-2 border-line md:border-t md:px-4 md:py-2.5"
        >
          <span class="hidden truncate text-cap text-ink-3 md:block">接续上次阅读进度</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="min-h-11 shrink-0 rounded-lg px-3 max-md:ml-16 max-md:border-0 max-md:px-0 max-md:text-row max-md:text-accent-brand max-md:shadow-none md:min-h-8"
            :aria-label="`继续阅读：${project.title}`"
            @click.stop="emit('navigate', resumeHref(project.projectId))"
          >
            继续阅读
          </Button>
        </div>
      </li>
    </ul>
  </section>
</template>
