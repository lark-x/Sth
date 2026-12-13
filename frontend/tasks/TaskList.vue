<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, Filter } from '@lucide/vue'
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
  <section data-col="editor" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回首页" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="navigate('/')"><ArrowLeft class="size-4" /></Button>
      <h2 class="page-title truncate">{{ props.presetKind === 'research' ? '研究' : '任务' }}</h2>
      <span data-count class="ml-2 flex-none text-ui text-ink-3">{{ list.length }}</span>
      <span class="ml-auto flex-none">
        <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen"><Filter class="size-4" />筛选</Button>
      </span>
    </header>

    <div v-if="mobileSync.enabled" class="flex flex-wrap items-center justify-between gap-1 border-b border-line px-5 py-2">
      <span class="text-meta text-ink-2">前台检查最近 50 个任务的状态变化</span>
      <Button variant="outline" size="sm" :aria-pressed="mobileSync.notifications" @click="toggleNotifications">
        {{ mobileSync.notifications ? '关闭任务提醒' : '开启任务提醒' }}
      </Button>
    </div>
    <div v-if="filtersOpen" class="flex-none border-b border-line/70 px-5 py-2">
      <select :value="TASKS.kind ?? ''" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:h-9 sm:text-ui coarse:h-11" aria-label="类型" @change="setKind">
        <option value="">全部类型</option>
        <option value="media">媒体</option>
        <option value="batch">文本批次</option>
        <option value="writing">文字委托</option>
        <option value="research">外部研究</option>
      </select>
    </div>

    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>任务列表没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ TASKS.error }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="reload()">重试</Button>
      </div>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">还没有任务。</p>
      <div v-else role="listbox" aria-label="任务" class="pb-8">
        <a
          v-for="task in list" :key="`${task.kind}:${task.id}`"
          :href="task.href"
          role="option" data-nav
          :aria-selected="TASKS.selectedHref === task.href"
          :data-current="TASKS.selectedHref === task.href"
          :tabindex="TASKS.selectedHref === task.href ? 0 : -1"
          :class="cn('relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 coarse:min-h-11',
            TASKS.selectedHref === task.href ? 'bg-sel-paper-strong' : 'hover:bg-sel-paper/60')"
          @click.prevent="pick(task)"
        >
          <h3 class="truncate text-row font-semibold">{{ task.title }}</h3>
          <p class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ task.createdAt }}</p>
          <div class="mt-1.5 flex gap-1.5">
            <span class="rounded-sm bg-chip px-1.5 text-cap text-ink-2">{{ task.kind === 'media' ? '媒体' : task.kind === 'batch' ? '批次' : task.kind === 'writing' ? '文字' : '研究' }}</span>
            <span class="rounded-sm bg-chip px-1.5 text-cap text-ink-2">{{ task.status }}</span>
          </div>
        </a>
      </div>
      <div v-if="TASKS.nextOffset !== undefined" class="px-5 pb-8">
        <Button variant="outline" class="h-11 sm:h-9" :disabled="state === 'loading'" @click="loadMore">继续读取</Button>
      </div>
    </ScrollArea>
  </section>
</template>
