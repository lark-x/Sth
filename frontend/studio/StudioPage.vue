<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ChevronDown, Plus } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { CREATION, openCreation } from '../library/creation'
import { LIBRARY, loadLibrary } from '../library/library'
import { workbenchHref } from '../router'
import AiConnectDialog from '../workbench/AiConnectDialog.vue'
import StudioChatPane from './StudioChatPane.vue'
import StudioCanvasPane from './StudioCanvasPane.vue'
import ExportModal from './ExportModal.vue'
import { STUDIO, loadStudioModels, selectStudioProject, setStudioModel } from './store'
import type { StudioCanvasSection } from './types'

const props = defineProps<{ projectId?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const uid = useId()
const root = ref<HTMLElement>()
const desktop = useMediaQuery('(min-width: 64rem)')
const mobileTab = ref<'chat' | 'canvas'>('chat')
const exportOpen = ref(false)
const connectOpen = ref(false)
const ready = ref(false)
const libraryError = ref(false)
const scrollTarget = ref<{ section: StudioCanvasSection; resourceId?: string; seq: number } | null>(null)
const activeProjectTitle = computed(() => LIBRARY.projects.find(project => project.projectId === STUDIO.activeProjectId)?.title ?? '')
const hasRecentCanvasUpdate = computed(() => Object.keys(STUDIO.recentHighlights).length > 0)
const models = computed(() => STUDIO.modelsState.models)
const views = [
  ['作品总览', '/home'], ['日记与笔记', '/diaries'], ['参考资料', '/sources'],
  ['角色库', '/characters'], ['实体与设定库', '/entities'], ['最近写过', '/recent'],
] as const
let alive = true
let jumpSeq = 0

function reconcileProject() {
  // First-send creation owns its thread and abort controller. Selecting it again
  // here would cancel that send while createProject refreshes the library.
  if (!ready.value || STUDIO.streaming || CREATION.busy || LIBRARY.state !== 'ready') return
  const id = props.projectId || (LIBRARY.projects.some(project => project.projectId === STUDIO.activeProjectId)
    ? STUDIO.activeProjectId : LIBRARY.projects[0]?.projectId) || ''
  if (id !== STUDIO.activeProjectId) void selectStudioProject(id)
}
async function initialize() {
  libraryError.value = false
  try {
    if (LIBRARY.state !== 'ready') await loadLibrary()
    if (!alive) return
    ready.value = true
    reconcileProject()
  } catch { if (alive) libraryError.value = true }
}
onMounted(() => { void loadStudioModels(); void initialize() })
onBeforeUnmount(() => { alive = false })
watch(() => [LIBRARY.projects.map(project => project.projectId), LIBRARY.state, CREATION.busy], reconcileProject)
watch(() => props.projectId, id => {
  if (!ready.value) return
  if (id && id !== STUDIO.activeProjectId) void selectStudioProject(id)
  else reconcileProject()
})
watch(() => STUDIO.activeProjectId, id => {
  mobileTab.value = 'chat'
  scrollTarget.value = null
  if (!ready.value || !id) return
  // Store-created projects acquire a bookmark without reloading the page or
  // adding an extra Back step. Explicit selections use navigate below.
  const url = new URL(location.href)
  if (url.pathname !== '/' || url.searchParams.get('projectId') === id) return
  history.replaceState(history.state, '', `/?projectId=${encodeURIComponent(id)}`)
  window.dispatchEvent(new CustomEvent('sth:navigate', { detail: { identified: true } }))
})
function changeProject(event: Event) {
  const select = event.target as HTMLSelectElement
  const id = select.value
  select.value = STUDIO.activeProjectId
  if (id && id !== STUDIO.activeProjectId) navigate(`/?projectId=${encodeURIComponent(id)}`)
}
function changeModel(event: Event) { setStudioModel((event.target as HTMLSelectElement).value) }
function openConnect() {
  // The selected menu item disappears; let the dialog remember a durable
  // invoker so Escape returns keyboard focus to the More views button.
  root.value?.querySelector<HTMLElement>('[data-studio-more]')?.focus({ preventScroll: true })
  connectOpen.value = true
}
async function handleJumpCanvas(section: StudioCanvasSection, resourceId?: string) {
  mobileTab.value = 'canvas'
  await nextTick()
  scrollTarget.value = { section, resourceId, seq: ++jumpSeq }
}
watch(() => STUDIO.focus, async focus => {
  if (!focus) return
  mobileTab.value = 'chat'
  await nextTick()
  root.value?.querySelector<HTMLTextAreaElement>('[data-studio-composer]')?.focus({ preventScroll: true })
})
async function tabKeydown(event: KeyboardEvent) {
  if (event.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  mobileTab.value = event.key === 'Home' ? 'chat' : event.key === 'End' ? 'canvas' : mobileTab.value === 'chat' ? 'canvas' : 'chat'
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-studio-tabs] [aria-selected="true"]')?.focus()
}
</script>

<template>
  <div ref="root" data-studio-page class="flex h-dvh flex-col overflow-hidden bg-paper text-ink">
    <header role="banner" aria-label="创作台顶栏" class="shrink-0 border-b border-line bg-paper px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 w-full items-center gap-2 md:w-auto md:flex-1">
        <h1 class="shrink-0 text-head font-semibold tracking-tight text-ink">Sth</h1>
        <select :value="STUDIO.activeProjectId" aria-label="切换作品" class="min-h-11 min-w-0 flex-1 truncate rounded-md border border-input bg-paper px-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9 sm:text-ui md:max-w-64 coarse:min-h-11" @change="changeProject">
          <option v-if="!STUDIO.activeProjectId" value="">{{ LIBRARY.state === 'loading' ? '正在读取作品…' : '聊聊你的第一个故事' }}</option>
          <option v-else-if="!activeProjectTitle" :value="STUDIO.activeProjectId">当前作品</option>
          <option v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">{{ project.title }}</option>
        </select>
        <Button variant="outline" size="sm" class="shrink-0 text-ui" @click="openCreation('project')"><Plus class="size-4" aria-hidden="true" />新建作品</Button>
      </div>
      <div class="flex min-w-0 w-full items-center gap-2 md:w-auto">
        <select :value="STUDIO.selectedModel" aria-label="选择对话模型" class="min-h-11 min-w-0 flex-1 truncate rounded-md border border-input bg-paper px-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9 sm:text-ui md:max-w-56 coarse:min-h-11" @change="changeModel">
          <option v-if="!models.some(model => model.id === STUDIO.selectedModel)" :value="STUDIO.selectedModel">{{ STUDIO.selectedModel || '默认模型' }}</option>
          <option v-for="model in models" :key="model.id" :value="model.id">{{ model.label || model.id }}</option>
        </select>
        <Button variant="default" size="sm" class="shrink-0 text-ui" :disabled="!STUDIO.activeProjectId" @click="exportOpen = true">导出给游戏</Button>
        <DropdownMenu :modal="false">
          <DropdownMenuTrigger as-child><Button data-studio-more variant="outline" size="sm" class="shrink-0 text-ui">更多视图<ChevronDown class="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="max-h-[70dvh] max-w-[calc(100vw-2rem)] overflow-y-auto bg-paper" @close-auto-focus="event => { if (connectOpen) event.preventDefault() }">
            <DropdownMenuItem class="min-h-11 text-ui" :disabled="!STUDIO.activeProjectId" @select="navigate(workbenchHref(STUDIO.activeProjectId))">分步审阅工作台</DropdownMenuItem>
            <DropdownMenuItem v-for="[label, path] in views" :key="path" class="min-h-11 text-ui" @select="navigate(path)">{{ label }}</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 text-ui" @select="openConnect">配对外部 AI（Claude / Codex）</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 text-ui" @select="navigate('/settings')">工作区设置</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
    <p v-if="libraryError" role="alert" class="shrink-0 px-4 py-2 text-ui text-brand">作品列表暂时无法读取。<Button variant="ghost" size="sm" @click="initialize">重试</Button></p>
    <main class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div data-studio-tabs role="tablist" aria-label="创作台视图" class="shrink-0 grid grid-cols-2 border-b border-line bg-side p-1 gap-1 md:hidden" @keydown="tabKeydown">
        <Button :id="`${uid}-chat-tab`" role="tab" :aria-selected="mobileTab === 'chat'" :aria-controls="`${uid}-chat`" :tabindex="mobileTab === 'chat' ? 0 : -1" :variant="mobileTab === 'chat' ? 'default' : 'ghost'" class="min-h-11 text-ui" @click="mobileTab = 'chat'">对话</Button>
        <Button :id="`${uid}-canvas-tab`" role="tab" :aria-selected="mobileTab === 'canvas'" :aria-controls="`${uid}-canvas`" :tabindex="mobileTab === 'canvas' ? 0 : -1" :variant="mobileTab === 'canvas' ? 'default' : 'ghost'" class="min-h-11 text-ui" @click="mobileTab = 'canvas'">画布<span v-if="hasRecentCanvasUpdate && mobileTab === 'chat'" class="rounded-full border border-line bg-paper px-2 text-meta text-ink-2">已更新</span></Button>
      </div>
      <!-- One instance of each pane preserves unsent text and canvas edits across
           mobile tabs and viewport changes. CSS alone owns the 5/7 split. -->
      <div class="flex flex-1 min-h-0 flex-col overflow-hidden md:grid md:grid-cols-12">
        <div :id="`${uid}-chat`" :role="desktop ? undefined : 'tabpanel'" :aria-labelledby="desktop ? undefined : `${uid}-chat-tab`" :inert="!desktop && mobileTab !== 'chat'" class="md:col-span-5 h-full min-h-0 min-w-0 md:border-r border-line overflow-hidden" :class="mobileTab === 'chat' ? 'block' : 'hidden md:block'">
          <StudioChatPane :project-title="activeProjectTitle" @focus-canvas-section="handleJumpCanvas" />
        </div>
        <div :id="`${uid}-canvas`" :role="desktop ? undefined : 'tabpanel'" :aria-labelledby="desktop ? undefined : `${uid}-canvas-tab`" :inert="!desktop && mobileTab !== 'canvas'" class="md:col-span-7 h-full min-h-0 min-w-0 overflow-hidden" :class="mobileTab === 'canvas' ? 'block' : 'hidden md:block'">
          <StudioCanvasPane :project-title="activeProjectTitle" :scroll-target="scrollTarget" @open-export="exportOpen = true" />
        </div>
      </div>
    </main>
    <ExportModal v-model:open="exportOpen" :project-id="STUDIO.activeProjectId" :project-title="activeProjectTitle" @jump-section="handleJumpCanvas" />
    <AiConnectDialog v-model:open="connectOpen" :active-project-title="activeProjectTitle" />
  </div>
</template>
