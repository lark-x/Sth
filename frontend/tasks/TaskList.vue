<script setup lang="ts">
import { computed, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { useRouter } from '../navigation/context'
import { mobileSync, toggleNotifications } from '../api/mobile-sync'
import { formatRelativeTime } from '../lib/time'
import { TASKS, filteredTasks, loadTasks, setTaskKind } from './store'
import type { TaskItem } from './types'

const { navigate } = useRouter()
const props = defineProps<{ presetKind?: TaskItem['kind'] }>()

const state = computed(() => TASKS.state)
const list = computed(() => filteredTasks())

// 地址里的 ?kind= 是集合筛选的唯一来源：路由变化（含前进后退）直接驱动列表筛选
watch(() => props.presetKind, kind => {
  setTaskKind(kind)
  void loadTasks(true).catch(() => { /* 错误状态由模板展示 */ })
}, { immediate: true })

watch(list, value => {
  if (state.value === 'ready' && !value.some(x => x.href === TASKS.selectedHref)) {
    TASKS.selectedHref = value[0]?.href ?? null
  }
}, { immediate: true })

function reload() {
  void loadTasks(true).catch(() => { /* 错误状态由模板展示 */ })
}
function pick(item: TaskItem) {
  TASKS.selectedHref = item.href
  navigate(item.href)
}
function setKind(value: string) {
  const params = new URLSearchParams()
  if (value) params.set('kind', value)
  navigate(`/jobs${params.size ? `?${params}` : ''}`, { replace: true })
}
const kindOptions = [
  { value: '', label: '全部' },
  { value: 'media', label: '媒体' },
  { value: 'batch', label: '批次' },
  { value: 'writing', label: '文字' },
  { value: 'research', label: '研究' },
] as const
const kindLabels: Record<TaskItem['kind'], string> = {
  media: '媒体',
  batch: '批次',
  writing: '文字',
  research: '研究',
}
function loadMore() {
  void loadTasks(false).catch(() => { /* 错误状态由模板展示 */ })
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink md:bg-paper">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-4 px-4 pt-4 pb-safe sm:px-8 sm:pt-8 sm:pb-12">
        <header class="hidden items-center gap-2.5 md:flex">
          <h2 class="page-title truncate">{{ props.presetKind === 'research' ? '研究' : '任务' }}</h2>
          <span data-count class="rounded-full bg-chip px-2.5 py-0.5 text-meta font-medium tabular-nums text-ink-2">{{ list.length }}</span>
        </header>

        <div class="flex items-center gap-2">
          <div class="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="类型">
            <button
              v-for="opt in kindOptions"
              :key="opt.value || 'all'"
              type="button"
              role="tab"
              :aria-selected="(TASKS.kind ?? '') === opt.value"
              class="shrink-0 rounded-full px-3 py-1.5 text-meta font-medium whitespace-nowrap transition active:opacity-75"
              :class="(TASKS.kind ?? '') === opt.value
                ? 'bg-primary text-primary-foreground'
                : 'bg-chip text-ink-2 hover:bg-sel-side hover:text-ink'"
              @click="setKind(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
          <span data-count class="shrink-0 rounded-full bg-chip px-2.5 py-0.5 text-cap font-medium tabular-nums text-ink-3 md:hidden">{{ list.length }}</span>
        </div>

        <div v-if="mobileSync.enabled" class="ios-group flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span class="text-meta text-ink-2">前台检查最近 50 个任务的状态变化</span>
          <Button variant="outline" size="sm" class="min-h-10 rounded-full px-3.5 sm:min-h-8" :aria-pressed="mobileSync.notifications" @click="toggleNotifications">
            {{ mobileSync.notifications ? '关闭任务提醒' : '开启任务提醒' }}
          </Button>
        </div>

        <div v-if="state === 'loading' && !list.length" role="status" class="ios-group space-y-3 p-4">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-12 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-12 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-12 w-4/5 animate-pulse" aria-hidden="true" />
        </div>

        <div v-else-if="state === 'error'" class="ios-group space-y-2 p-5 text-ui text-ink-2">
          <p class="font-medium text-ink">任务列表没有读出来。</p>
          <p class="text-meta text-ink-3">{{ TASKS.error }}</p>
          <Button variant="outline" size="sm" class="min-h-10 rounded-full px-4 sm:min-h-8" @click="reload()">重试</Button>
        </div>

        <div v-else-if="!list.length" class="ios-group space-y-1.5 px-5 py-6 text-ui text-ink-2">
          <p class="font-medium text-ink">还没有任务。</p>
          <p class="hidden text-meta text-ink-3 md:block">通过 AI 助手发起生图、批处理或外部研究后，进度与结果会出现在这里。</p>
        </div>

        <div v-else role="listbox" aria-label="任务" class="ios-group ios-list [--ios-divider-inset:1rem]">
          <a
            v-for="task in list"
            :key="`${task.kind}:${task.id}`"
            :href="task.href"
            role="option"
            data-nav
            :aria-selected="TASKS.selectedHref === task.href"
            :data-current="TASKS.selectedHref === task.href"
            :tabindex="TASKS.selectedHref === task.href ? 0 : -1"
            :class="cn('relative flex min-h-14 cursor-default items-center gap-3 px-4 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45',
              TASKS.selectedHref === task.href ? 'bg-accent-brand-soft/45' : 'hover:bg-side/60 active:bg-chip')"
            @click.prevent="pick(task)"
          >
            <div class="min-w-0 flex-1 space-y-0.5">
              <h3 class="truncate text-row font-medium text-ink">{{ task.title }}</h3>
              <p class="truncate text-meta tabular-nums text-ink-3">
                <span>{{ kindLabels[task.kind] }}</span>
                <span> · </span>
                <time :datetime="task.createdAt">{{ formatRelativeTime(task.createdAt) || task.createdAt }}</time>
              </p>
            </div>
            <span class="shrink-0 rounded-full bg-chip px-2.5 py-0.5 text-cap font-medium text-ink-2">{{ task.status }}</span>
          </a>
        </div>

        <div v-if="TASKS.nextOffset !== undefined" class="flex justify-center pt-1">
          <Button variant="outline" class="min-h-11 rounded-full px-5 sm:min-h-9" :disabled="state === 'loading'" @click="loadMore">继续读取</Button>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
