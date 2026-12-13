<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, Filter } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { useRouter } from '../navigation/context'
import { mobileSync, toggleNotifications } from '../api/mobile-sync'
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
    if (!open && TASKS.kind !== undefined) navigate('/jobs')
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
function setKind(e: Event) {
  const value = (e.target as HTMLSelectElement).value
  const params = new URLSearchParams()
  if (value) params.set('kind', value)
  navigate(`/jobs${params.size ? `?${params}` : ''}`)
}
function loadMore() {
  void loadTasks(false).catch(() => { /* 错误状态由模板展示 */ })
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-canvas text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pt-5 pb-28 sm:px-8 sm:pt-8 md:pb-16">
        <header class="flex items-center gap-2.5">
          <h2 class="page-title truncate">{{ props.presetKind === 'research' ? '研究' : '任务' }}</h2>
          <span data-count class="rounded-full bg-chip px-2.5 py-0.5 text-meta font-medium tabular-nums text-ink-2">{{ list.length }}</span>
          <span class="ml-auto flex-none">
            <Button variant="outline" size="sm" class="min-h-11 rounded-full px-3.5 text-ui text-ink-2 sm:min-h-8" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
              <Filter class="size-4" />筛选
            </Button>
          </span>
        </header>

        <div v-if="mobileSync.enabled" class="atelier-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
          <span class="text-meta text-ink-2">前台检查最近 50 个任务的状态变化</span>
          <Button variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" :aria-pressed="mobileSync.notifications" @click="toggleNotifications">
            {{ mobileSync.notifications ? '关闭任务提醒' : '开启任务提醒' }}
          </Button>
        </div>

        <div v-if="filtersOpen" class="atelier-card rounded-2xl p-3">
          <div class="relative">
            <select
              :value="TASKS.kind ?? ''"
              class="h-11 w-full appearance-none rounded-xl border border-line bg-side pl-3.5 pr-9 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30 sm:h-9 sm:text-ui coarse:h-11"
              aria-label="类型"
              @change="setKind"
            >
              <option value="">全部类型</option>
              <option value="media">媒体</option>
              <option value="batch">文本批次</option>
              <option value="writing">文字委托</option>
              <option value="research">外部研究</option>
            </select>
            <ChevronDown class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          </div>
        </div>

        <div v-if="state === 'loading' && !list.length" role="status" class="atelier-card space-y-3 rounded-3xl p-4 sm:p-5">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-14 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-14 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-14 w-4/5 animate-pulse" aria-hidden="true" />
        </div>

        <div v-else-if="state === 'error'" class="atelier-card space-y-2 rounded-3xl p-5 text-ui text-ink-2">
          <p>任务列表没有读出来。</p>
          <p class="text-meta text-ink-3">{{ TASKS.error }}</p>
          <Button variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="reload()">重试</Button>
        </div>

        <p v-else-if="!list.length" class="atelier-inset rounded-2xl px-4 py-5 text-ui text-ink-2">还没有任务。</p>

        <div v-else role="listbox" aria-label="任务" class="atelier-card divide-y divide-line overflow-hidden rounded-3xl">
          <a
            v-for="task in list"
            :key="`${task.kind}:${task.id}`"
            :href="task.href"
            role="option"
            data-nav
            :aria-selected="TASKS.selectedHref === task.href"
            :data-current="TASKS.selectedHref === task.href"
            :tabindex="TASKS.selectedHref === task.href ? 0 : -1"
            :class="cn('relative block min-h-11 cursor-default px-4 py-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:px-5',
              TASKS.selectedHref === task.href ? 'bg-sel-paper-strong' : 'hover:bg-sel-paper/70 active:bg-sel-paper')"
            @click.prevent="pick(task)"
          >
            <h3 class="truncate text-row font-semibold text-ink">{{ task.title }}</h3>
            <p class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ task.createdAt }}</p>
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
