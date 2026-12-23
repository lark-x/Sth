<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FunnelIcon as Filter } from '@heroicons/vue/24/outline'
import { AtelierSelect } from '@/components/atelier'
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
const filtersVisible = ref(false)
const filtersOpen = computed({
  get: () => filtersVisible.value || TASKS.kind !== undefined,
  set: open => {
    filtersVisible.value = open
    if (!open && TASKS.kind !== undefined) navigate('/jobs', { replace: true })
  },
})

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
  { value: '', label: '全部类型' },
  { value: 'media', label: '媒体' },
  { value: 'batch', label: '文本批次' },
  { value: 'writing', label: '文字委托' },
  { value: 'research', label: '外部研究' },
] as const
function loadMore() {
  void loadTasks(false).catch(() => { /* 错误状态由模板展示 */ })
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pt-5 pb-safe sm:px-8 sm:pt-8 sm:pb-12">
        <header class="flex items-center gap-2.5">
          <h2 class="page-title hidden truncate md:block">{{ props.presetKind === 'research' ? '研究' : '任务' }}</h2>
          <span data-count class="rounded-full bg-chip px-2.5 py-0.5 text-meta font-medium tabular-nums text-ink-2">{{ list.length }}</span>
          <span class="ml-auto flex-none">
            <Button variant="outline" size="sm" class="min-h-11 rounded-lg px-3.5 text-ui text-ink-2 sm:min-h-8" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
              <Filter class="size-4" />筛选
            </Button>
          </span>
        </header>

        <div v-if="mobileSync.enabled" class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-side/70 px-4 py-3">
          <span class="text-meta text-ink-2">前台检查最近 50 个任务的状态变化</span>
          <Button variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :aria-pressed="mobileSync.notifications" @click="toggleNotifications">
            {{ mobileSync.notifications ? '关闭任务提醒' : '开启任务提醒' }}
          </Button>
        </div>

        <Transition name="inline-reveal">
          <div v-if="filtersOpen" class="rounded-xl bg-side/70 p-3">
            <AtelierSelect
              :model-value="TASKS.kind ?? ''"
              :options="kindOptions"
              aria-label="类型"
              @update:model-value="setKind"
            />
          </div>
        </Transition>

        <div v-if="state === 'loading' && !list.length" role="status" class="space-y-3 py-2">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-14 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-14 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-14 w-4/5 animate-pulse" aria-hidden="true" />
        </div>

        <div v-else-if="state === 'error'" class="space-y-2 rounded-xl bg-side/70 p-5 text-ui text-ink-2">
          <p>任务列表没有读出来。</p>
          <p class="text-meta text-ink-3">{{ TASKS.error }}</p>
          <Button variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="reload()">重试</Button>
        </div>

        <div v-else-if="!list.length" class="space-y-1.5 rounded-xl bg-side/60 px-5 py-6 text-ui text-ink-2">
          <p class="font-medium text-ink">还没有任务。</p>
          <p class="hidden text-meta text-ink-3 md:block">通过 AI 助手发起生图、批处理或外部研究后，进度与结果会出现在这里。</p>
        </div>

        <div v-else role="listbox" aria-label="任务" class="divide-y divide-line border-y border-line">
          <a
            v-for="task in list"
            :key="`${task.kind}:${task.id}`"
            :href="task.href"
            role="option"
            data-nav
            :aria-selected="TASKS.selectedHref === task.href"
            :data-current="TASKS.selectedHref === task.href"
            :tabindex="TASKS.selectedHref === task.href ? 0 : -1"
            :class="cn('relative block min-h-11 cursor-default border-l-2 px-3 py-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:px-4',
              TASKS.selectedHref === task.href ? 'border-l-accent-brand bg-accent-brand-soft/45' : 'border-l-transparent hover:bg-side/60 active:bg-side')"
            @click.prevent="pick(task)"
          >
            <h3 class="truncate text-row font-semibold text-ink">{{ task.title }}</h3>
            <p class="mt-0.5 line-clamp-2 text-excerpt text-ink-3">
              <time :datetime="task.createdAt">{{ formatRelativeTime(task.createdAt) || task.createdAt }}</time>
            </p>
            <div class="mt-2 flex flex-wrap gap-1.5">
              <span class="rounded-full bg-chip px-2.5 py-0.5 text-cap font-medium text-ink-2">{{ task.kind === 'media' ? '媒体' : task.kind === 'batch' ? '批次' : task.kind === 'writing' ? '文字' : '研究' }}</span>
              <span class="rounded-full bg-chip px-2.5 py-0.5 text-cap text-ink-2">{{ task.status }}</span>
            </div>
          </a>
        </div>

        <div v-if="TASKS.nextOffset !== undefined" class="flex justify-center pt-1">
          <Button variant="outline" class="min-h-11 rounded-full px-5 sm:min-h-9" :disabled="state === 'loading'" @click="loadMore">继续读取</Button>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
