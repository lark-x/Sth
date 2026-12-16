<script setup lang="ts">
// Sth v7 统一工作台外壳：
// - 桌面端（>= 64rem）：三栏骨架（60px 常驻全局 Navigation Rail + 自适应可折起 272px 语境栏 + 全幅 `--paper` 工作区）。
// - 移动端（< 64rem）：单行极简顶栏 + 作品 6 模块横向条 + 方案 B 贴底 4 按钮一级 Tab Bar（今天 / 记录 / 作品 / 更多）+「更多」Sheet，深层编辑态自动沉降让位。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  BookOpen, Check, ChevronDown, Compass, Download, FileText, Globe, Image as ImageIcon, Images,
  LayoutGrid, Link2, ListTodo, MoreHorizontal, NotebookPen, PanelLeftClose, PanelLeftOpen, Plus,
  Scale, Search, Settings, Sun, Users, Wifi, X,
} from '@lucide/vue'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { openCreation } from '../library/creation'
import { useRouter, type NavDirection } from '../navigation/context'
import { prefetchRoute } from '../navigation/prefetch'
import { pendingDecisionCount } from '../projects/decisions'
import { routeTabOf, workbenchHref, workbenchStep, type MatchedRoute, type WorkbenchStep } from '../router'
import { PROJECTS, loadProfile } from '../settings/projects'
import ActivityDialog from '../workbench/ActivityDialog.vue'
import AiConnectDialog from '../workbench/AiConnectDialog.vue'
import BookCover from '../workbench/BookCover.vue'
import ReadingOptions from '../workbench/ReadingOptions.vue'
import { chooseCover } from '../workbench/reading'
import { ORIGINS, buildSwitchUrl, resolveSwitchTarget, switchToOrigin } from '../settings/origins'
import { STUDIO_SHELL } from './studio-state'

const SIDEBAR_KEY = 'sth.sidebar.v1'

const props = defineProps<{
  route: MatchedRoute
  activeProjectId?: string
  activeStep?: WorkbenchStep
  immersive?: boolean
}>()

const emit = defineEmits<{ statusChange: [count: number] }>()

const { navigate, openSearch, routePath, requestExternalLeave, tabMemory } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const aiOpen = ref(false)
const coverOpen = ref(false)
const moreSheetOpen = ref(false)
const moreSheetEl = ref<HTMLElement>()
const activeConnections = ref<number>()
const lastProjectId = ref('')

function readSidebarPref(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

const sidebarCollapsed = ref(readSidebarPref())

function toggleSidebar() {
  sidebarCollapsed.value = !sidebarCollapsed.value
  try {
    localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed.value ? '1' : '0')
  } catch {
    /* Restricted storage environments keep sidebar toggle in memory. */
  }
}

function openSidebar() {
  if (sidebarCollapsed.value) toggleSidebar()
}

const activeProject = computed(() =>
  props.activeProjectId ? LIBRARY.projects.find(item => item.projectId === props.activeProjectId) : undefined,
)
const normalizedStep = computed(() => (props.activeProjectId ? workbenchStep(props.activeStep) : undefined))
const hasProjectContext = computed(() => Boolean(props.activeProjectId))
const showDesktopSidebar = computed(() => desktop.value && !props.immersive && hasProjectContext.value && !sidebarCollapsed.value)
const showMobileTabBar = computed(() => !desktop.value && !props.immersive && STUDIO_SHELL.mobileChromeMode === 'tabs')
const showMobileProjectSteps = computed(() => !desktop.value && !props.immersive && hasProjectContext.value && STUDIO_SHELL.mobileChromeMode === 'tabs')

function setContextSlot(el: unknown) {
  STUDIO_SHELL.contextReady = Boolean(el)
}

function setHeaderSlot(el: unknown) {
  STUDIO_SHELL.headerSlotReady = Boolean(el)
}

watch(
  [desktop, showDesktopSidebar, hasProjectContext, () => props.immersive],
  ([isDesktop, isOpen, hasProject, isImmersive]) => {
    STUDIO_SHELL.desktop = isDesktop
    STUDIO_SHELL.sidebarOpen = isOpen
    if (!isDesktop || isImmersive) STUDIO_SHELL.contextReady = false
    if (!isDesktop || isImmersive || !hasProject) STUDIO_SHELL.headerSlotReady = false
  },
  { immediate: true, flush: 'sync' },
)

STUDIO_SHELL.toggleSidebar = toggleSidebar
STUDIO_SHELL.openSidebar = openSidebar

// 作品模块顺序严格对齐 PRODUCT.md：世界与画风 → 人物与地点 → 章节与正文 → 拍板与事实 → 素材画廊 → 导出
const projectSections = [
  { id: 'world', label: '世界与画风', short: '世界', icon: Compass },
  { id: 'cast', label: '人物与地点', short: '人物', icon: Users },
  { id: 'story', label: '章节与正文', short: '正文', icon: FileText },
  { id: 'canon', label: '拍板与事实', short: '拍板', icon: Scale },
  { id: 'gallery', label: '素材画廊', short: '画廊', icon: Images },
  { id: 'export', label: '导出', short: '导出', icon: Download },
] as const

type RailSection = 'today' | 'records' | 'projects' | 'tasks' | 'settings'

const activeRailSection = computed<RailSection>(() => {
  switch (props.route.name) {
    case 'records': return 'records'
    case 'projects': return 'projects'
    case 'tasks': return 'tasks'
    case 'settings': return 'settings'
    default: return 'today'
  }
})

const railPrimaryItems = [
  { id: 'today', label: '今天', short: '今天', path: '/', icon: Sun, prefetch: 'today' },
  { id: 'records', label: '全部记录', short: '记录', path: '/diaries', icon: NotebookPen, prefetch: 'records' },
  { id: 'projects', label: '作品', short: '作品', path: '', icon: BookOpen, prefetch: 'story' },
  { id: 'tasks', label: '任务', short: '任务', path: '/jobs', icon: ListTodo, prefetch: 'tasks' },
] as const

const mobileTabItems = [
  { id: 'today', label: '今天', icon: Sun },
  { id: 'records', label: '记录', icon: NotebookPen },
  { id: 'projects', label: '作品', icon: BookOpen },
  { id: 'more', label: '更多', icon: LayoutGrid },
] as const

const activeMobileTab = computed(() => {
  if (moreSheetOpen.value) return 'more'
  return routeTabOf(props.route)
})

const pageHeading = computed(() => {
  switch (props.route.name) {
    case 'records': return '全部记录'
    case 'tasks': return props.route.kind === 'research' ? '外部研究' : '任务'
    case 'settings': return props.route.path === '/settings/connections' ? '连接与配对' : '设置与连接'
    case 'legacy-resource': return '历史归档'
    case 'not-found': return '未找到页面'
    default: return '今天'
  }
})

const currentStepLabel = computed(
  () => projectSections.find(item => item.id === normalizedStep.value)?.label ?? '作品',
)

// 桌面 Navigation Rail 左侧滑动高亮指示条（纯 CSSOM 驱动，满足 style-src 'self'）
const railNavRef = ref<HTMLElement>()
const railBtnRefs = new Map<string, HTMLElement>()
const railIndicatorReady = ref(false)
const railIndicatorStyle = ref<{ transform: string; height: string }>({
  transform: 'translate3d(0, 0, 0)',
  height: '20px',
})

function setRailBtnRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) railBtnRefs.set(id, el)
  else railBtnRefs.delete(id)
}

function measureRailIndicator() {
  const active = railBtnRefs.get(activeRailSection.value)
  if (!active || !railNavRef.value || active.offsetHeight === 0) {
    railIndicatorReady.value = false
    return
  }
  const barH = Math.min(20, Math.max(14, Math.round(active.offsetHeight * 0.44)))
  const y = active.offsetTop + Math.round((active.offsetHeight - barH) / 2)
  railIndicatorStyle.value = {
    transform: `translate3d(0, ${y}px, 0)`,
    height: `${barH}px`,
  }
  railIndicatorReady.value = true
}

let railRo: ResizeObserver | undefined
watch([activeRailSection, desktop, () => props.immersive], () => {
  void nextTick(measureRailIndicator)
}, { immediate: true })

// 手机端作品模块横向条自动滚动到当前激活项
const mobileStepRefs = new Map<string, HTMLElement>()
function setMobileStepRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) mobileStepRefs.set(id, el)
  else mobileStepRefs.delete(id)
}
watch([normalizedStep, showMobileProjectSteps], ([step, shown]) => {
  if (!shown || !step) return
  void nextTick(() => {
    mobileStepRefs.get(step)?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  })
})

// 手机「更多」Bottom Sheet 向下轻扫关闭手势
let sheetTouchStart: { x: number; y: number; atTop: boolean } | null = null
function onMoreTouchStart(event: TouchEvent) {
  const touch = event.touches[0]
  sheetTouchStart = touch
    ? { x: touch.clientX, y: touch.clientY, atTop: (moreSheetEl.value?.scrollTop ?? 0) <= 0 }
    : null
}
function onMoreTouchEnd(event: TouchEvent) {
  const start = sheetTouchStart
  sheetTouchStart = null
  const touch = event.changedTouches[0]
  if (!start || !start.atTop || !touch) return
  const deltaY = touch.clientY - start.y
  const deltaX = touch.clientX - start.x
  if (deltaY >= 56 && deltaY > Math.abs(deltaX) * 1.4) {
    moreSheetOpen.value = false
  }
}

const connectionText = computed(() => {
  if (activeConnections.value === undefined) return '正在读取 AI 连接…'
  return activeConnections.value > 0 ? `AI 已连接 (${activeConnections.value})` : '未连接 AI'
})

const originSwitch = computed(() => (ORIGINS.loaded ? resolveSwitchTarget(ORIGINS) : null))
const originSwitchUrl = computed(() => {
  void routePath.value
  return originSwitch.value ? buildSwitchUrl(originSwitch.value.origin, location) : ''
})
const originSwitchTitle = computed(() =>
  originSwitch.value ? `${originSwitch.value.label}（${originSwitch.value.origin}）` : '',
)

function handleOriginSwitch() {
  if (!originSwitch.value) return
  switchToOrigin(originSwitch.value.kind, requestExternalLeave)
}

function statusChange(count: number) {
  activeConnections.value = count
  emit('statusChange', count)
}

function go(path: string, transition: NavDirection = 'lateral') {
  moreSheetOpen.value = false
  navigate(path, { transition })
}

function preferredProjectPath(): string | null {
  if (tabMemory.projects) {
    const remembered = LIBRARY.projects.find(p => tabMemory.projects.startsWith(`/projects/${encodeURIComponent(p.projectId)}`))
    if (remembered) return tabMemory.projects
  }
  const fallbackId = (lastProjectId.value && LIBRARY.projects.find(p => p.projectId === lastProjectId.value)?.projectId)
    || LIBRARY.projects[0]?.projectId
  return fallbackId ? workbenchHref(fallbackId, 'story') : null
}

function openProjectsDomain() {
  if (props.route.name === 'projects' && desktop.value) {
    if (sidebarCollapsed.value) openSidebar()
    return
  }
  const target = preferredProjectPath()
  if (target) go(target, 'lateral')
  else if (LIBRARY.state !== 'loading') openNewProject()
}

function onRailClick(id: 'today' | 'records' | 'projects' | 'tasks') {
  if (id === 'projects') {
    openProjectsDomain()
    return
  }
  if (id === 'records') {
    if (props.route.name === 'records' && props.route.id) {
      go('/diaries', 'pop')
    } else {
      go(tabMemory.records || '/diaries', 'lateral')
    }
    return
  }
  const item = railPrimaryItems.find(entry => entry.id === id)
  if (item) go(item.path, 'lateral')
}

function onMobileTabClick(id: 'today' | 'records' | 'projects' | 'more') {
  if (id === 'more') {
    moreSheetOpen.value = !moreSheetOpen.value
    return
  }
  moreSheetOpen.value = false
  if (id === 'today') {
    go('/', 'lateral')
    return
  }
  if (id === 'records') {
    if (props.route.name === 'records' && props.route.id) {
      go('/diaries', 'pop')
    } else {
      go(tabMemory.records || '/diaries', 'lateral')
    }
    return
  }
  const target = preferredProjectPath()
  if (target) go(target, 'lateral')
  else if (LIBRARY.state !== 'loading') openNewProject()
}

function onMobileTabPrefetch(id: 'today' | 'records' | 'projects' | 'more') {
  if (id === 'today') prefetchRail('today')
  else if (id === 'records') prefetchRail('records')
  else if (id === 'projects') prefetchRail('story')
  else if (id === 'more') {
    prefetchRail('tasks')
    prefetchRail('settings')
  }
}

function prefetchRail(target: 'today' | 'records' | 'story' | 'tasks' | 'settings') {
  if (target === 'story') {
    const pid = props.activeProjectId || LIBRARY.projects[0]?.projectId
    prefetchRoute('story', pid)
    return
  }
  prefetchRoute(target)
}

function openNewProject() {
  moreSheetOpen.value = false
  openCreation('project')
}

function applyCover(assetId: string) {
  if (!props.activeProjectId) return
  chooseCover(props.activeProjectId, assetId)
  coverOpen.value = false
}

function onGlobalKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  const target = event.target as HTMLElement | null
  const inNestedOverlay = Boolean(target?.closest('[role="dialog"]:not([aria-label="更多功能"]), [role="alertdialog"], [role="menu"]'))
  if (moreSheetOpen.value && event.key === 'Escape' && !inNestedOverlay) {
    event.preventDefault()
    moreSheetOpen.value = false
    void nextTick(() => document.getElementById('studio-mobile-more-btn')?.focus({ preventScroll: true }))
    return
  }
  if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
  if (!props.immersive && (event.metaKey || event.ctrlKey) && event.key === '\\') {
    event.preventDefault()
    if (desktop.value && hasProjectContext.value) toggleSidebar()
    else if (!desktop.value && showMobileTabBar.value) moreSheetOpen.value = !moreSheetOpen.value
  }
}

watch(
  () => props.activeProjectId,
  id => {
    coverOpen.value = false
    if (!id) return
    lastProjectId.value = id
    if (PROJECTS.state[id] !== 'loading' && !PROJECTS.profiles[id]) void loadProfile(id)
  },
  { immediate: true, flush: 'sync' },
)

watch(
  () => [props.route.name, props.activeProjectId, props.activeStep] as const,
  () => {
    moreSheetOpen.value = false
    STUDIO_SHELL.headerQuiet = false
  },
)

onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
  void nextTick(measureRailIndicator)
  if (typeof ResizeObserver !== 'undefined' && railNavRef.value) {
    railRo = new ResizeObserver(() => measureRailIndicator())
    railRo.observe(railNavRef.value)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  railRo?.disconnect()
  STUDIO_SHELL.sidebarOpen = false
  STUDIO_SHELL.contextReady = false
  STUDIO_SHELL.headerSlotReady = false
  STUDIO_SHELL.headerQuiet = false
  STUDIO_SHELL.mobileChromeMode = 'tabs'
})

defineExpose({
  openAi: () => {
    aiOpen.value = true
  },
})
</script>

<template>
  <div class="flex h-dvh min-w-0 overflow-hidden bg-paper text-ink">
    <!-- 列 1 · 桌面全局 Navigation Rail（60px 常驻空间锚点，仅专注写作时隐藏） -->
    <aside
      v-if="desktop && !immersive"
      aria-label="全局导航轨"
      data-studio-rail
      class="flex w-15 shrink-0 select-none flex-col items-center border-r border-line bg-canvas py-2.5"
    >
      <a
        href="/"
        aria-label="Sth 首页"
        title="Sth · 今天"
        class="flex size-9 items-center justify-center rounded-xl transition hover:bg-sel-side active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
        @pointerenter="prefetchRail('today')"
        @click.prevent="go('/', 'lateral')"
      >
        <span class="flex size-7 items-center justify-center rounded-lg bg-accent-brand text-ui font-bold text-accent-brand-ink shadow-xs">S</span>
      </a>

      <nav
        ref="railNavRef"
        aria-label="全局入口"
        class="relative mt-3 flex w-full flex-col items-center gap-1 px-1.5"
      >
        <span
          v-if="railIndicatorReady"
          aria-hidden="true"
          class="pointer-events-none absolute top-0 left-0.5 w-0.5 rounded-full bg-accent-brand transition-[transform,height] duration-200 ease-[var(--ease-spring)] motion-reduce:transition-none"
          :style="railIndicatorStyle"
        />
        <button
          v-for="item in railPrimaryItems"
          :key="item.id"
          :ref="el => setRailBtnRef(item.id, el)"
          type="button"
          :aria-label="item.label"
          :title="item.label"
          :aria-current="activeRailSection === item.id ? 'page' : undefined"
          class="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-cap font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
          :class="activeRailSection === item.id
            ? 'bg-paper font-semibold text-accent-brand shadow-xs ring-1 ring-line'
            : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
          @pointerenter="prefetchRail(item.prefetch)"
          @focus="prefetchRail(item.prefetch)"
          @click="onRailClick(item.id)"
        >
          <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />
          <span class="leading-none">{{ item.short }}</span>
        </button>
      </nav>

      <div class="mt-auto flex w-full flex-col items-center gap-1 px-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="新建作品"
          title="新建作品"
          class="size-10 rounded-xl text-ink-2 hover:bg-sel-side hover:text-accent-brand"
          @click="openNewProject"
        >
          <Plus class="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-global-search-trigger
          aria-label="全站搜索"
          title="全站搜索 (⌘K)"
          class="size-10 rounded-xl text-ink-2 hover:bg-sel-side hover:text-ink"
          @click="openSearch()"
        >
          <Search class="size-4" aria-hidden="true" />
        </Button>

        <ReadingOptions />

        <Button
          v-if="originSwitch"
          type="button"
          variant="ghost"
          size="icon"
          data-origin-switch
          :data-origin-target="originSwitchUrl"
          :aria-label="originSwitchTitle"
          :title="originSwitchTitle"
          class="size-10 rounded-xl text-ink-2 hover:bg-sel-side hover:text-ink"
          @click="handleOriginSwitch"
        >
          <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          :aria-label="connectionText"
          :title="connectionText"
          class="relative size-10 rounded-xl text-ink-2 hover:bg-sel-side hover:text-ink"
          @click="aiOpen = true"
        >
          <Link2 class="size-4" aria-hidden="true" />
          <span
            class="absolute top-2 right-2 size-2 rounded-full ring-2 ring-canvas"
            :class="activeConnections ? 'bg-prov-ai' : 'bg-ink-3'"
            aria-hidden="true"
          />
        </Button>

        <button
          :ref="el => setRailBtnRef('settings', el)"
          type="button"
          aria-label="设置与连接"
          title="设置与连接"
          :aria-current="activeRailSection === 'settings' ? 'page' : undefined"
          class="flex size-10 items-center justify-center rounded-xl transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
          :class="activeRailSection === 'settings'
            ? 'bg-paper text-accent-brand shadow-xs ring-1 ring-line'
            : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
          @pointerenter="prefetchRail('settings')"
          @focus="prefetchRail('settings')"
          @click="go('/settings', 'lateral')"
        >
          <Settings class="size-4" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <!-- 列 2 · 自适应语境二级栏（作品视图下平滑展开 272px；今天/记录/任务/设置时平滑收至 0px） -->
    <aside
      v-if="desktop && !immersive"
      aria-label="作品导航与目录"
      data-studio-sidebar
      class="atelier-sidebar-rail shrink-0 select-none bg-side/75"
      :class="!hasProjectContext || sidebarCollapsed ? 'pointer-events-none w-0 border-r-0 opacity-0' : 'w-68 border-r border-line opacity-100'"
      :inert="!hasProjectContext || sidebarCollapsed || undefined"
    >
      <div class="flex h-full w-68 flex-col">
        <div class="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-line px-2.5">
          <DropdownMenu v-if="activeProject" :modal="false">
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                aria-label="切换作品"
                class="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left transition hover:bg-sel-side focus-visible:outline-2 focus-visible:outline-ring"
              >
                <BookCover :id="activeProject.projectId" :title="activeProject.title" compact class="w-5 shrink-0 rounded-xs" />
                <span class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">{{ activeProject.title }}</span>
                <ChevronDown class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="w-60 rounded-xl bg-paper p-1.5">
              <DropdownMenuItem
                v-for="project in LIBRARY.projects"
                :key="project.projectId"
                class="flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-ui"
                :class="project.projectId === activeProjectId ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
                @select="go(workbenchHref(project.projectId, 'story'), 'lateral')"
              >
                <BookCover :id="project.projectId" :title="project.title" compact class="w-5 rounded-xs" />
                <span class="min-w-0 flex-1 truncate">{{ project.title }}</span>
                <Check v-if="project.projectId === activeProjectId" class="size-3.5 shrink-0 text-accent-brand" aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem class="flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-ui text-ink-2" @select="coverOpen = true">
                <ImageIcon class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                <span>更换封面</span>
              </DropdownMenuItem>
              <DropdownMenuItem class="flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-ui text-accent-brand" @select="openNewProject">
                <Plus class="size-3.5 shrink-0" aria-hidden="true" />
                <span>新建作品</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span v-else class="min-w-0 flex-1 truncate px-2 text-ui font-semibold text-ink">当前作品</span>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="收起侧栏"
            title="收起侧栏 (⌘\)"
            class="shrink-0 text-ink-3 hover:text-ink"
            @click="toggleSidebar"
          >
            <PanelLeftClose class="size-4" aria-hidden="true" />
          </Button>
        </div>

        <nav aria-label="作品审阅流程" class="grid grid-cols-2 gap-1 p-2">
          <button
            v-for="section in projectSections"
            :key="section.id"
            type="button"
            :aria-current="normalizedStep === section.id ? 'step' : undefined"
            class="group flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-left text-meta transition-[background-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
            :class="
              normalizedStep === section.id
                ? 'bg-accent-brand-soft font-semibold text-accent-brand'
                : 'text-ink-2 hover:bg-sel-side hover:text-ink'
            "
            @pointerenter="activeProjectId && prefetchRoute(section.id, activeProjectId)"
            @click="activeProjectId && go(workbenchHref(activeProjectId, section.id), 'lateral')"
          >
            <component
              :is="section.icon"
              class="size-3.5 shrink-0 transition-colors"
              :class="normalizedStep === section.id ? 'text-accent-brand' : 'text-ink-3 group-hover:text-ink-2'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{{ section.label }}</span>
            <span
              v-if="section.id === 'canon' && activeProjectId && pendingDecisionCount(activeProjectId) > 0"
              class="shrink-0 rounded-full bg-paper px-1.5 py-0.5 text-cap font-semibold tabular-nums text-accent-brand shadow-xs"
              :aria-label="`${pendingDecisionCount(activeProjectId)} 条待确认提案`"
            >
              {{ pendingDecisionCount(activeProjectId) }}
            </span>
          </button>
        </nav>

        <div
          id="studio-context-slot"
          :ref="setContextSlot"
          class="scroll-sth min-h-0 flex-1 overflow-y-auto border-t border-line px-2.5 pt-2 pb-3"
        />
      </div>
    </aside>

    <!-- 列 3 · 主工作区（全幅连续纸面 + 上下文顶栏 + 移动端二级横向导航与方案 B 底部 Tab Bar） -->
    <div class="flex min-w-0 flex-1 flex-col overflow-hidden bg-paper">
      <!-- 桌面仅在作品页显示 48px 统一上下文顶栏；手机端保持极简单行顶栏 -->
      <header
        :class="[
          immersive || (desktop && !activeProjectId)
            ? 'hidden'
            : 'flex min-h-12 flex-none select-none items-center justify-between gap-2 border-b border-line bg-paper/92 px-3 pb-1.5 pt-safe safe-top-base-3 backdrop-blur-xl md:h-12 md:min-h-12 md:px-5 md:py-0',
          STUDIO_SHELL.headerQuiet && desktop ? 'story-chrome-quiet' : '',
        ]"
        aria-label="工作台顶栏"
      >
        <div class="flex min-w-0 flex-1 items-center gap-1.5 md:gap-2">
          <Button
            v-if="desktop && sidebarCollapsed && hasProjectContext"
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="展开侧栏"
            title="展开侧栏 (⌘\)"
            class="shrink-0 text-ink-3 hover:text-ink"
            @click="toggleSidebar"
          >
            <PanelLeftOpen class="size-4" aria-hidden="true" />
          </Button>

          <Button
            v-if="!desktop && !activeProjectId"
            as="a"
            href="/"
            variant="ghost"
            size="icon-sm"
            aria-label="Sth 首页"
            class="shrink-0"
            @click.prevent="go('/', 'lateral')"
          >
            <span class="flex size-6 items-center justify-center rounded-md bg-accent-brand text-meta font-bold text-accent-brand-ink">S</span>
          </Button>

          <div v-if="activeProjectId" class="flex min-w-0 flex-1 items-center gap-1.5 text-ui md:gap-2">
            <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="hidden w-5 rounded-xs md:block" />
            <span class="hidden min-w-0 truncate font-semibold text-ink md:inline md:max-w-60">{{ activeProject?.title ?? '当前作品' }}</span>
            <span class="hidden text-ink-3 md:inline" aria-hidden="true">/</span>
            <span class="hidden truncate text-ink-2 md:inline">{{ currentStepLabel }}</span>

            <DropdownMenu v-if="!desktop" :modal="false">
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  aria-label="切换作品"
                  class="flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg px-1.5 text-left text-ui font-semibold text-ink transition hover:bg-sel-side active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring md:hidden"
                >
                  <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="w-4.5 shrink-0 rounded-xs" />
                  <span class="min-w-0 truncate">{{ activeProject?.title ?? '当前作品' }}</span>
                  <ChevronDown class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" class="w-60 rounded-xl bg-paper p-1.5">
                <DropdownMenuItem
                  v-for="project in LIBRARY.projects"
                  :key="project.projectId"
                  class="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-ui"
                  :class="project.projectId === activeProjectId ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
                  @select="go(workbenchHref(project.projectId, normalizedStep ?? 'story'), 'lateral')"
                >
                  <BookCover :id="project.projectId" :title="project.title" compact class="w-5 rounded-xs" />
                  <span class="min-w-0 flex-1 truncate">{{ project.title }}</span>
                  <Check v-if="project.projectId === activeProjectId" class="size-4 shrink-0 text-accent-brand" aria-hidden="true" />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem class="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-ui text-ink-2" @select="coverOpen = true">
                  <ImageIcon class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <span>更换封面</span>
                </DropdownMenuItem>
                <DropdownMenuItem class="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-ui text-accent-brand" @select="openNewProject">
                  <Plus class="size-4 shrink-0" aria-hidden="true" />
                  <span>新建作品</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <span v-else class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">{{ pageHeading }}</span>
        </div>

        <div class="flex shrink-0 items-center gap-1 md:gap-1.5">
          <div id="studio-header-slot" :ref="setHeaderSlot" class="hidden min-w-0 items-center gap-1.5 md:flex" />
          <template v-if="desktop && activeProjectId">
            <ActivityDialog :project-id="activeProjectId" />
            <DropdownMenu :modal="false">
              <DropdownMenuTrigger as-child>
                <Button variant="ghost" size="icon-sm" aria-label="作品更多操作" title="作品更多操作" class="text-ink-2 hover:text-ink">
                  <MoreHorizontal class="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-44 rounded-xl bg-paper p-1.5">
                <DropdownMenuItem class="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-ui" @select="coverOpen = true">
                  <ImageIcon class="size-4 text-ink-3" aria-hidden="true" />
                  <span>更换封面</span>
                </DropdownMenuItem>
                <DropdownMenuItem class="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-ui" @select="aiOpen = true">
                  <Link2 class="size-4 text-ink-3" aria-hidden="true" />
                  <span>配对 AI 助手</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </template>

          <ReadingOptions v-if="!desktop" />
          <Button
            v-if="!desktop"
            type="button"
            variant="ghost"
            size="icon"
            data-global-search-trigger
            aria-label="全站搜索"
            @click="openSearch()"
          >
            <Search class="size-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <!-- 手机端作品二级模块横向导览条（直达 6 模块，无需打开抽屉；深层编辑态收起释放竖屏高度） -->
      <nav
        v-if="showMobileProjectSteps && activeProjectId"
        aria-label="作品审阅流程"
        data-mobile-project-steps
        class="scroll-sth flex flex-none items-center gap-1 overflow-x-auto border-b border-line bg-paper px-2.5 py-1"
      >
        <button
          v-for="section in projectSections"
          :key="section.id"
          :ref="el => setMobileStepRef(section.id, el)"
          type="button"
          :aria-current="normalizedStep === section.id ? 'step' : undefined"
          class="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-meta whitespace-nowrap transition-[background-color,color,transform] duration-150 active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
          :class="
            normalizedStep === section.id
              ? 'bg-accent-brand-soft font-semibold text-accent-brand'
              : 'text-ink-2 hover:bg-sel-side hover:text-ink'
          "
          @pointerdown="prefetchRoute(section.id, activeProjectId)"
          @click="go(workbenchHref(activeProjectId, section.id), 'lateral')"
        >
          <component :is="section.icon" class="size-3.5 shrink-0" aria-hidden="true" />
          <span>{{ section.label }}</span>
          <span
            v-if="section.id === 'canon' && pendingDecisionCount(activeProjectId) > 0"
            class="rounded-full bg-paper px-1.5 py-0.5 text-cap font-semibold tabular-nums text-accent-brand ring-1 ring-line"
            :aria-label="`${pendingDecisionCount(activeProjectId)} 条待确认提案`"
          >
            {{ pendingDecisionCount(activeProjectId) }}
          </span>
        </button>
      </nav>

      <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
        <slot />
      </div>

      <!-- 手机端方案 B 底部常驻一级 Tab Bar（今天 / 记录 / 作品 / 更多）；深层编辑态由上下文栏接管让位 -->
      <Transition name="tabbar-slide">
        <nav
          v-if="showMobileTabBar"
          aria-label="移动端主导航"
          data-mobile-toolbar
          class="atelier-tabbar flex-none select-none pb-safe-inset"
        >
          <div class="flex w-full items-stretch justify-around px-1">
            <button
              v-for="tab in mobileTabItems"
              :id="tab.id === 'more' ? 'studio-mobile-more-btn' : undefined"
              :key="tab.id"
              type="button"
              :aria-current="activeMobileTab === tab.id ? 'page' : undefined"
              :aria-expanded="tab.id === 'more' ? moreSheetOpen : undefined"
              class="relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-cap font-medium transition-[color,transform] duration-150 active:scale-[0.95] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
              :class="activeMobileTab === tab.id ? 'font-semibold text-accent-brand' : 'text-ink-3'"
              @pointerdown="onMobileTabPrefetch(tab.id)"
              @click="onMobileTabClick(tab.id)"
            >
              <span class="relative flex items-center justify-center">
                <component :is="tab.icon" class="size-5 shrink-0" aria-hidden="true" />
                <span
                  v-if="tab.id === 'more' && activeConnections"
                  class="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-prov-ai"
                  aria-hidden="true"
                />
              </span>
              <span>{{ tab.label }}</span>
            </button>
          </div>
        </nav>
      </Transition>
    </div>

    <!-- 手机端「更多」功能面板（承接任务、设置与连接、AI 状态、访问入口、新建与作品动态） -->
    <Transition name="view-fade">
      <button
        v-if="!desktop && moreSheetOpen && !immersive"
        type="button"
        aria-label="关闭更多功能"
        class="fixed inset-0 z-40 bg-ink/30 backdrop-blur-xs"
        @click="moreSheetOpen = false"
      />
    </Transition>
    <Transition name="sheet-up">
      <section
        v-if="!desktop && moreSheetOpen && !immersive"
        ref="moreSheetEl"
        role="dialog"
        aria-modal="true"
        aria-label="更多功能"
        class="atelier-drawer fixed inset-x-0 bottom-0 z-50 max-h-[82dvh] select-none overflow-y-auto rounded-t-3xl border-t border-line p-5 pb-safe"
        @touchstart.passive="onMoreTouchStart"
        @touchend.passive="onMoreTouchEnd"
      >
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-input" aria-hidden="true" />
        <div class="mb-4 flex items-center justify-between gap-2">
          <h2 class="text-row font-semibold text-ink">更多</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="关闭" @click="moreSheetOpen = false">
            <X class="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div class="space-y-4">
          <div class="divide-y divide-line overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
            <button
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 text-left text-ui transition active:bg-sel-paper"
              :class="route.name === 'tasks' ? 'font-semibold text-accent-brand' : 'text-ink'"
              @click="go('/jobs', 'lateral')"
            >
              <ListTodo class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="min-w-0 flex-1">任务</span>
            </button>
            <button
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 text-left text-ui transition active:bg-sel-paper"
              :class="route.name === 'settings' ? 'font-semibold text-accent-brand' : 'text-ink'"
              @click="go('/settings', 'lateral')"
            >
              <Settings class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="min-w-0 flex-1">设置与连接</span>
            </button>
          </div>

          <div class="divide-y divide-line overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
            <button
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 text-left text-ui text-ink transition active:bg-sel-paper"
              @click="moreSheetOpen = false; aiOpen = true"
            >
              <span class="size-2.5 shrink-0 rounded-full" :class="activeConnections ? 'bg-prov-ai' : 'bg-ink-3'" aria-hidden="true" />
              <span class="min-w-0 flex-1">{{ connectionText }}</span>
            </button>
            <button
              v-if="originSwitch"
              type="button"
              data-origin-switch-mobile
              :data-origin-target="originSwitchUrl"
              :aria-label="originSwitchTitle"
              class="flex min-h-12 w-full items-center gap-3 px-4 text-left text-ui text-ink transition active:bg-sel-paper"
              @click="moreSheetOpen = false; handleOriginSwitch()"
            >
              <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ originSwitch.label }}</span>
              <span v-if="originSwitch.isDefault" class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">默认</span>
            </button>
            <button
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 text-left text-ui font-medium text-accent-brand transition active:bg-sel-paper"
              @click="openNewProject"
            >
              <Plus class="size-4 shrink-0" aria-hidden="true" />
              <span class="min-w-0 flex-1">新建作品</span>
            </button>
          </div>

          <div v-if="activeProjectId" class="flex flex-wrap items-center gap-2 rounded-2xl bg-paper p-2 ring-1 ring-line">
            <ActivityDialog :project-id="activeProjectId" />
            <Button variant="ghost" size="sm" aria-label="更换封面" class="min-h-11 gap-1.5 text-ink-2" @click="moreSheetOpen = false; coverOpen = true">
              <ImageIcon class="size-4" aria-hidden="true" />
              <span>更换封面</span>
            </Button>
          </div>
        </div>
      </section>
    </Transition>

    <Dialog v-model:open="coverOpen">
      <DialogContent class="max-h-[90dvh] overflow-auto bg-paper">
        <DialogTitle>作品封面</DialogTitle>
        <DialogDescription>封面选择同步保存在当前工作区。上传的图片进入共享素材库，作品画风保持不变。</DialogDescription>
        <AssetPickerUpload kind="image" mode="picker" label="选择封面图片" @select="applyCover($event.assetId)" />
        <Button variant="ghost" @click="applyCover('')">恢复默认封面</Button>
      </DialogContent>
    </Dialog>

    <AiConnectDialog v-model:open="aiOpen" :active-project-title="activeProject?.title" @status-change="statusChange" />
  </div>
</template>
