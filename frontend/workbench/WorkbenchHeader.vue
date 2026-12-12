<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { ArrowLeft, ChevronDown, Link2, Plus, BookOpenText } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { openCreation } from '../library/creation'
import { workbenchHref } from '../router'
import ReadingOptions from './ReadingOptions.vue'
import AiConnectDialog from './AiConnectDialog.vue'

const props = defineProps<{ projectId?: string }>()
const emit = defineEmits<{ statusChange: [count: number] }>()
const navigate = inject<(path: string) => void>('navigate')!
const aiOpen = ref(false)
const activeConnections = ref<number>()
const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const tools = [
  ['日记', '/diaries'], ['资料库', '/sources'], ['全站角色', '/characters'], ['全站实体', '/entities'],
  ['外部研究', '/research'], ['后台任务', '/jobs'],
  ['最近写过（旧版写作页）', '/recent'], ['系统设置', '/settings'],
] as const
function statusChange(count: number) { activeConnections.value = count; emit('statusChange', count) }
function switchProject(event: Event) {
  const select = event.target as HTMLSelectElement
  const id = select.value
  // A cancelled navigation must not leave the native select showing the other project.
  select.value = props.projectId ?? ''
  if (id && id !== props.projectId) navigate(workbenchHref(id))
}
defineExpose({ openAi: () => { aiOpen.value = true } })
</script>

<template>
  <header class="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line bg-paper px-4 py-2 pt-safe safe-top-base-3 sm:px-8 sm:py-3" aria-label="工作台顶栏">
    <div class="flex min-w-16 flex-1 flex-wrap items-center gap-2 sm:gap-4" :class="{ 'basis-full md:basis-auto': projectId }">
      <Button as="a" href="/" variant="ghost" class="min-h-11 shrink-0 gap-1.5 px-0 text-head font-bold tracking-tight hover:bg-transparent has-[>svg]:px-0 sm:min-h-10" :aria-label="projectId ? 'Sth · 返回首页' : 'Sth 首页'" @click.prevent="navigate('/')"><BookOpenText class="size-6" aria-hidden="true" />Sth<span v-if="projectId" class="ml-2 hidden items-center gap-1 text-ui font-normal text-ink-2 sm:flex"><ArrowLeft class="size-4" aria-hidden="true" />首页</span></Button>
      <template v-if="projectId">
        <select :value="projectId" aria-label="切换作品" class="h-11 min-w-0 flex-1 rounded-md border border-input bg-paper px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-ring sm:h-9 sm:max-w-72 sm:text-ui coarse:h-11" @change="switchProject">
          <option v-if="!project" :value="projectId">{{ LIBRARY.state === 'loading' ? '正在读取作品…' : '当前作品' }}</option>
          <option v-for="item in LIBRARY.projects" :key="item.projectId" :value="item.projectId">{{ item.title }}</option>
        </select>
        <Button variant="outline" class="min-h-11 text-ui sm:min-h-10" @click="openCreation('project')"><Plus class="size-4" aria-hidden="true" />新建作品</Button>
      </template>
    </div>
    <div class="flex max-w-full flex-wrap items-center gap-1 sm:gap-2">
      <Button variant="ghost" class="min-h-11 text-ui text-ink-2 has-[>svg]:px-1 sm:min-h-10 sm:has-[>svg]:px-3" @click="aiOpen = true"><Link2 class="size-4" aria-hidden="true" />{{ activeConnections === undefined ? '正在读取 AI 连接…' : activeConnections > 0 ? `AI 已连接 (${activeConnections})` : '未连接 AI' }}<span v-if="activeConnections === 0" class="hidden sm:inline">· 点此配对</span></Button>
      <ReadingOptions />
      <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child><Button variant="ghost" aria-label="更多工具" class="min-h-11 text-ui has-[>svg]:px-1 sm:min-h-10 sm:has-[>svg]:px-3"><span class="hidden sm:inline">更多工具</span><span aria-hidden="true" class="sm:hidden">更多</span><ChevronDown class="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="max-h-[70dvh] max-w-[calc(100vw-2rem)] overflow-y-auto bg-paper">
          <DropdownMenuItem v-for="[label, path] in tools" :key="path" class="min-h-11 text-ui" @select="navigate(path)">{{ label }}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <AiConnectDialog v-model:open="aiOpen" :active-project-title="project?.title" @status-change="statusChange" />
  </header>
</template>
