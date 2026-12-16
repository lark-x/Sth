<script setup lang="ts">
// Apple Atelier v4 统一工作台外壳：单一动态磨砂左侧栏（支持作品子模块嵌入）+ 极简顶栏 + 移动端底部胶囊栏。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  ArrowLeft, Check, ChevronDown, Compass, Download, FileText, Globe, Image as ImageIcon, Images, Link2,
  ListTodo, Menu, MoreHorizontal, NotebookPen, PanelLeftClose, PanelLeftOpen, Plus, Scale,
  Search, Settings, Sun, Users, Wifi, X,
} from '@lucide/vue'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { Kbd } from '../components/ui/kbd'
import { LIBRARY } from '../library/library'
import { openCreation } from '../library/creation'
import { useRouter } from '../navigation/context'
import { pendingDecisionCount } from '../projects/decisions'
import { workbenchHref, workbenchStep, type MatchedRoute, type WorkbenchStep } from '../router'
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

const { navigate, openSearch, routePath, requestExternalLeave } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const aiOpen = ref(false)
const coverOpen = ref(false)
const mobileNavOpen = ref(false)
const activeConnections = ref<number>()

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
const showDesktopSidebar = computed(() => desktop.value && !props.immersive && !sidebarCollapsed.value)

function setContextSlot(el: unknown) {
  STUDIO_SHELL.contextReady = Boolean(el)
}

watch(
  [desktop, showDesktopSidebar],
  ([isDesktop, isOpen]) => {
    STUDIO_SHELL.desktop = isDesktop
    STUDIO_SHELL.sidebarOpen = isOpen
    if (!isOpen) STUDIO_SHELL.contextReady = false
  },
  { immediate: true, flush: 'sync' },
)

STUDIO_SHELL.toggleSidebar = toggleSidebar
STUDIO_SHELL.openSidebar = openSidebar

const projectSections = [
  { id: 'story', label: '章节与正文', short: '正文', icon: FileText },
  { id: 'cast', label: '人物与地点', short: '人物', icon: Users },
  { id: 'world', label: '世界与画风', short: '世界', icon: Compass },
  { id: 'canon', label: '拍板与事实', short: '拍板', icon: Scale },
  { id: 'gallery', label: '素材画廊', short: '画廊', icon: Images },
  { id: 'export', label: '导出', short: '导出', icon: Download },
] as const

const primaryNav = [
  { id: 'today', label: '今天', short: '今天', path: '/', icon: Sun },
  { id: 'records', label: '全部记录', short: '记录', path: '/diaries', icon: NotebookPen },
  { id: 'tasks', label: '任务', short: '任务', path: '/jobs', icon: ListTodo },
] as const

const pageHeading = computed(() => {
  switch (props.route.name) {
    case 'legacy-resource': return '历史归档'
    case 'not-found': return '未找到页面'
    default: return 'Sth'
  }
})

const currentStepLabel = computed(
  () => projectSections.find(item => item.id === normalizedStep.value)?.label ?? '作品',
)
const currentStepShort = computed(
  () => projectSections.find(item => item.id === normalizedStep.value)?.short ?? '作品',
)

let drawerTouchStart: { x: number; y: number } | null = null
function onDrawerTouchStart(event: TouchEvent) {
  const touch = event.touches[0]
  drawerTouchStart = touch ? { x: touch.clientX, y: touch.clientY } : null
}
function onDrawerTouchEnd(event: TouchEvent) {
  const start = drawerTouchStart
  drawerTouchStart = null
  const touch = event.changedTouches[0]
  if (!start || !touch) return
  const deltaX = touch.clientX - start.x
  const deltaY = touch.clientY - start.y
  if (deltaX <= -56 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
    mobileNavOpen.value = false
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

function go(path: string) {
  mobileNavOpen.value = false
  navigate(path)
}

function openNewProject() {
  mobileNavOpen.value = false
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
  const inNestedOverlay = Boolean(target?.closest('[role="dialog"]:not([aria-label="工作区导航"]), [role="alertdialog"], [role="menu"]'))
  if (mobileNavOpen.value && event.key === 'Escape' && !inNestedOverlay) {
    event.preventDefault()
    mobileNavOpen.value = false
    void nextTick(() => document.getElementById('studio-mobile-nav-btn')?.focus({ preventScroll: true }))
    return
  }
  if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
  if (!props.immersive && (event.metaKey || event.ctrlKey) && event.key === '\\') {
    event.preventDefault()
    if (desktop.value) toggleSidebar()
    else mobileNavOpen.value = !mobileNavOpen.value
  }
}

watch(
  () => props.activeProjectId,
  id => {
    coverOpen.value = false
    if (!id) {
      STUDIO_SHELL.contextReady = false
      return
    }
    if (PROJECTS.state[id] !== 'loading' && !PROJECTS.profiles[id]) void loadProfile(id)
  },
  { immediate: true, flush: 'sync' },
)

watch(
  () => [props.route.name, props.activeProjectId, props.activeStep] as const,
  () => {
    mobileNavOpen.value = false
  },
)

onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  STUDIO_SHELL.sidebarOpen = false
  STUDIO_SHELL.contextReady = false
})

defineExpose({
  openAi: () => {
    aiOpen.value = true
  },
})
</script>

<template>
  <div class="flex h-dvh min-w-0 overflow-hidden bg-canvas text-ink">
    <!-- 桌面端单一动态左侧磨砂导航栏（在首页放全局/书架，进入作品后就地切换为作品与动态语境槽） -->
    <aside
      v-if="showDesktopSidebar"
      aria-label="工作区导航"
      data-studio-sidebar
      class="atelier-glass flex w-64 shrink-0 select-none flex-col border-r border-line"
    >
      <div class="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <a
          href="/"
          aria-label="Sth 首页"
          class="flex min-h-8 items-center gap-2 rounded-lg px-1.5 text-row font-semibold tracking-tight text-ink transition hover:bg-sel-side focus-visible:outline-2 focus-visible:outline-ring"
          @click.prevent="go('/')"
        >
          <span class="flex size-6 items-center justify-center rounded-md bg-accent-brand text-meta font-bold text-accent-brand-ink">S</span>
          <span>Sth</span>
        </a>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="收起侧栏"
          title="收起侧栏 (⌘\)"
          class="text-ink-3 hover:text-ink"
          @click="toggleSidebar"
        >
          <PanelLeftClose class="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div class="px-3 pt-2.5 pb-2">
        <button
          type="button"
          data-global-search-trigger
          aria-label="全站搜索"
          class="atelier-inset flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-meta text-ink-3 transition hover:border-input hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
          @click="openSearch()"
        >
          <Search class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 text-left">搜索或跳转…</span>
          <Kbd class="text-cap">⌘K</Kbd>
        </button>
      </div>

      <!-- 模式 A：首页 / 全局视图（全局入口 + 精装书架） -->
      <div v-if="!activeProjectId" class="scroll-sth min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 py-1">
        <nav aria-label="全局入口" class="space-y-0.5">
          <button
            v-for="item in primaryNav"
            :key="item.id"
            type="button"
            class="flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-ui transition focus-visible:outline-2 focus-visible:outline-ring"
            :class="route.name === item.id ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
            :aria-current="route.name === item.id ? 'page' : undefined"
            @click="go(item.path)"
          >
            <component :is="item.icon" class="size-4 shrink-0" :class="route.name === item.id ? 'text-accent-brand' : 'text-ink-3'" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
          </button>
        </nav>

        <section aria-label="我的作品" class="space-y-1.5">
          <div class="flex items-center justify-between px-2.5">
            <span class="text-cap font-semibold tracking-wide text-ink-3">我的书架</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="新建作品"
              title="新建作品"
              class="text-accent-brand hover:bg-accent-brand-soft"
              @click="openNewProject"
            >
              <Plus class="size-3.5" aria-hidden="true" />
            </Button>
          </div>

          <p v-if="!LIBRARY.projects.length && LIBRARY.state === 'loading'" class="px-2.5 py-1 text-meta text-ink-3">读取中…</p>
          <p v-else-if="!LIBRARY.projects.length" class="px-2.5 py-1 text-meta text-ink-3">还没有作品</p>
          <ul v-else role="list" class="space-y-0.5">
            <li v-for="project in LIBRARY.projects" :key="project.projectId">
              <button
                type="button"
                class="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-ui text-ink-2 transition hover:bg-sel-side hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
                @click="go(workbenchHref(project.projectId, 'story'))"
              >
                <BookCover :id="project.projectId" :title="project.title" compact class="w-5 rounded-xs" />
                <span class="min-w-0 flex-1 truncate font-medium text-ink">{{ project.title }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      <!-- 模式 B：作品语境（就地变形为作品下拉切换器 + 6 板块 + Teleport 章节/人物槽） -->
      <div v-else class="flex min-h-0 flex-1 flex-col px-2.5 py-1">
        <div class="flex items-center justify-between gap-1 px-0.5 pb-1.5">
          <button
            type="button"
            class="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 text-meta font-medium text-ink-2 transition hover:bg-sel-side hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
            @click="go('/')"
          >
            <ArrowLeft class="size-3.5" aria-hidden="true" />
            <span>返回今天</span>
          </button>
          <div class="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="全部记录"
              title="全部记录"
              class="text-ink-3 hover:text-ink"
              @click="go('/diaries')"
            >
              <NotebookPen class="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="新建作品"
              title="新建作品"
              class="text-accent-brand hover:bg-accent-brand-soft"
              @click="openNewProject"
            >
              <Plus class="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <DropdownMenu v-if="activeProject" :modal="false">
          <DropdownMenuTrigger as-child>
            <button
              type="button"
              aria-label="切换作品"
              class="atelier-inset flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:border-input hover:bg-paper focus-visible:outline-2 focus-visible:outline-ring"
            >
              <BookCover :id="activeProject.projectId" :title="activeProject.title" compact class="w-6 rounded-xs" />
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
              @select="go(workbenchHref(project.projectId, 'story'))"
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

        <nav aria-label="作品审阅流程" class="mt-2.5 space-y-0.5">
          <button
            v-for="section in projectSections"
            :key="section.id"
            type="button"
            :aria-current="normalizedStep === section.id ? 'step' : undefined"
            class="group flex min-h-8 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-ui transition-[background-color,color,transform] duration-150 active:scale-[0.985] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
            :class="
              normalizedStep === section.id
                ? 'bg-accent-brand-soft font-semibold text-accent-brand'
                : 'text-ink-2 hover:bg-sel-side hover:text-ink'
            "
            @click="go(workbenchHref(activeProjectId, section.id))"
          >
            <span
              aria-hidden="true"
              class="h-3.5 w-0.5 shrink-0 rounded-full transition-colors duration-150"
              :class="normalizedStep === section.id ? 'bg-accent-brand' : 'bg-transparent'"
            />
            <component
              :is="section.icon"
              class="size-3.5 shrink-0 transition-colors"
              :class="normalizedStep === section.id ? 'text-accent-brand' : 'text-ink-3 group-hover:text-ink-2'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{{ section.label }}</span>
            <span
              v-if="section.id === 'canon' && pendingDecisionCount(activeProjectId) > 0"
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
          class="scroll-sth mt-2 min-h-0 flex-1 overflow-y-auto border-t border-line pt-2"
        />
      </div>

      <footer class="space-y-0.5 border-t border-line p-2">
        <button
          type="button"
          class="flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-meta text-ink-2 transition hover:bg-sel-side hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
          @click="aiOpen = true"
        >
          <span class="size-2 shrink-0 rounded-full" :class="activeConnections ? 'bg-prov-ai' : 'bg-ink-3'" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate font-medium">{{ connectionText }}</span>
        </button>
        <Button
          v-if="originSwitch"
          type="button"
          variant="ghost"
          size="sm"
          data-origin-switch
          :data-origin-target="originSwitchUrl"
          :aria-label="originSwitchTitle"
          :title="originSwitchTitle"
          class="min-h-8 w-full justify-start gap-2 rounded-lg px-2.5 text-meta font-medium text-ink-2 hover:bg-sel-side hover:text-ink"
          @click="handleOriginSwitch"
        >
          <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-left">{{ originSwitch.label }}</span>
          <span v-if="originSwitch.isDefault" class="shrink-0 rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-3">默认</span>
        </Button>
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-meta transition focus-visible:outline-2 focus-visible:outline-ring"
            :class="route.name === 'settings' ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
            :aria-current="route.name === 'settings' ? 'page' : undefined"
            @click="go('/settings')"
          >
            <Settings class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">设置与连接</span>
          </button>
          <ReadingOptions />
        </div>
      </footer>
    </aside>

    <!-- 移动端抽屉式导航 -->
    <Transition name="view-fade">
      <button
        v-if="!desktop && mobileNavOpen && !immersive"
        type="button"
        aria-label="关闭导航"
        class="fixed inset-0 z-50 bg-ink/35 backdrop-blur-xs"
        @click="mobileNavOpen = false"
      />
    </Transition>
    <Transition name="drawer-left">
      <aside
        v-if="!desktop && mobileNavOpen && !immersive"
        role="dialog"
        aria-modal="true"
        aria-label="工作区导航"
        class="atelier-drawer fixed inset-y-0 left-0 z-50 flex h-full w-76 max-w-[86vw] select-none flex-col border-r border-line pt-safe safe-top-base-3 pb-safe"
        @touchstart.passive="onDrawerTouchStart"
        @touchend.passive="onDrawerTouchEnd"
      >
        <div class="flex items-center justify-between gap-2 px-3.5 pb-2">
          <a
            href="/"
            aria-label="Sth"
            class="flex min-h-11 items-center gap-2.5 px-1.5 text-row font-semibold text-ink"
            @click.prevent="go('/')"
          >
            <span class="flex size-7 items-center justify-center rounded-lg bg-accent-brand text-meta font-bold text-accent-brand-ink">S</span>
            <span>Sth</span>
          </a>
          <Button type="button" variant="ghost" size="icon" aria-label="关闭导航菜单" @click="mobileNavOpen = false">
            <X class="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div class="scroll-sth min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-1">
          <nav aria-label="移动端全局入口" class="space-y-1">
            <button
              v-for="item in primaryNav"
              :key="item.id"
              type="button"
              class="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-ui transition active:scale-[0.97] motion-reduce:active:scale-100"
              :class="route.name === item.id ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
              @click="go(item.path)"
            >
              <component :is="item.icon" class="size-4 shrink-0" :class="route.name === item.id ? 'text-accent-brand' : 'text-ink-3'" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </button>
          </nav>

          <section aria-label="移动端作品列表" class="space-y-2">
            <div class="flex items-center justify-between px-3">
              <span class="text-cap font-semibold tracking-wide text-ink-3">我的作品</span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="新建作品" class="text-accent-brand" @click="openNewProject">
                <Plus class="size-4" aria-hidden="true" />
              </Button>
            </div>
            <ul v-if="LIBRARY.projects.length" role="list" class="space-y-2">
              <li v-for="project in LIBRARY.projects" :key="project.projectId" class="atelier-card rounded-2xl p-2">
                <button
                  type="button"
                  class="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 text-left text-ui transition"
                  :class="activeProjectId === project.projectId ? 'font-semibold text-accent-brand' : 'text-ink'"
                  @click="go(workbenchHref(project.projectId, 'story'))"
                >
                  <BookCover :id="project.projectId" :title="project.title" compact class="w-6 rounded-xs" />
                  <span class="min-w-0 flex-1 truncate">{{ project.title }}</span>
                </button>

                <nav
                  v-if="project.projectId === activeProjectId || LIBRARY.projects.length === 1"
                  :aria-label="project.projectId === activeProjectId ? '作品审阅流程' : `${project.title}导航`"
                  class="mt-1.5 space-y-0.5 border-t border-line pt-1.5"
                >
                  <button
                    v-for="section in projectSections"
                    :key="section.id"
                    type="button"
                    :aria-current="project.projectId === activeProjectId && normalizedStep === section.id ? 'step' : undefined"
                    class="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-ui transition active:scale-[0.985] motion-reduce:active:scale-100"
                    :class="
                      project.projectId === activeProjectId && normalizedStep === section.id
                        ? 'bg-accent-brand-soft font-semibold text-accent-brand'
                        : 'text-ink-2 hover:bg-sel-side'
                    "
                    @click="go(workbenchHref(project.projectId, section.id))"
                  >
                    <component
                      :is="section.icon"
                      class="size-4 shrink-0"
                      :class="project.projectId === activeProjectId && normalizedStep === section.id ? 'text-accent-brand' : 'text-ink-3'"
                      aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ section.label }}</span>
                    <span
                      v-if="section.id === 'canon' && pendingDecisionCount(project.projectId) > 0"
                      class="shrink-0 rounded-full bg-paper px-1.5 py-0.5 text-cap font-semibold tabular-nums text-accent-brand"
                      :aria-label="`${pendingDecisionCount(project.projectId)} 条待确认提案`"
                    >
                      {{ pendingDecisionCount(project.projectId) }}
                    </span>
                  </button>
                </nav>

                <div v-if="project.projectId === activeProjectId" class="mt-1.5 flex flex-wrap items-center gap-1 border-t border-line pt-1.5">
                  <ActivityDialog :project-id="project.projectId" />
                  <Button variant="ghost" size="sm" aria-label="更换封面" class="min-h-11 gap-1.5 text-ink-2" @click="mobileNavOpen = false; coverOpen = true">
                    <ImageIcon class="size-4" aria-hidden="true" />
                    <span>更换封面</span>
                  </Button>
                </div>
              </li>
            </ul>
          </section>
        </div>

        <footer class="space-y-1 border-t border-line p-2.5">
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-ui text-ink-2 transition active:scale-[0.97] motion-reduce:active:scale-100"
            @click="mobileNavOpen = false; aiOpen = true"
          >
            <span class="size-2 shrink-0 rounded-full" :class="activeConnections ? 'bg-prov-ai' : 'bg-ink-3'" aria-hidden="true" />
            <span>{{ connectionText }}</span>
          </button>
          <Button
            v-if="originSwitch"
            type="button"
            variant="ghost"
            data-origin-switch-mobile
            :data-origin-target="originSwitchUrl"
            :aria-label="originSwitchTitle"
            :title="originSwitchTitle"
            class="min-h-11 w-full justify-start gap-3 rounded-xl px-3 text-ui font-normal text-ink-2 hover:bg-sel-side hover:text-ink"
            @click="mobileNavOpen = false; handleOriginSwitch()"
          >
            <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-left">{{ originSwitch.label }}</span>
            <span v-if="originSwitch.isDefault" class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">默认</span>
          </Button>
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-ui text-ink-2 transition active:scale-[0.97] motion-reduce:active:scale-100"
            @click="go('/settings')"
          >
            <Settings class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <span>设置与连接</span>
          </button>
        </footer>
      </aside>
    </Transition>

    <!-- 右侧主工作区 -->
    <div class="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
      <!-- 顶栏：桌面 48px 窗口齐平栏；手机端单行清爽无多余图标，保证作品名完整可读 -->
      <header
        :class="
          immersive
            ? 'hidden'
            : desktop && !sidebarCollapsed && !activeProjectId
              ? 'hidden'
              : 'atelier-glass flex min-h-12 flex-none select-none items-center justify-between gap-1 border-b border-line px-1.5 pb-1.5 pt-safe safe-top-base-3 md:h-12 md:min-h-12 md:px-5 md:py-0'
        "
        aria-label="工作台顶栏"
      >
        <div class="flex min-w-0 flex-1 items-center gap-0.5 md:gap-2">
          <Button
            v-if="!desktop"
            id="studio-mobile-nav-btn"
            type="button"
            variant="ghost"
            size="icon"
            aria-label="全局导航"
            class="shrink-0"
            @click="mobileNavOpen = true"
          >
            <Menu class="size-4" aria-hidden="true" />
          </Button>
          <Button
            v-else-if="sidebarCollapsed"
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
            v-if="!desktop || sidebarCollapsed"
            as="a"
            href="/"
            variant="ghost"
            size="icon"
            aria-label="Sth 首页"
            class="shrink-0"
            @click.prevent="go('/')"
          >
            <span class="flex size-6 items-center justify-center rounded-md bg-accent-brand text-meta font-bold text-accent-brand-ink">S</span>
          </Button>

          <div v-if="activeProjectId" class="flex min-w-0 flex-1 items-center gap-1.5 text-ui md:gap-2">
            <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="hidden w-5 rounded-xs md:block" />
            <span class="hidden min-w-0 truncate font-semibold text-ink md:inline md:max-w-60">{{ activeProject?.title ?? '当前作品' }}</span>
            <span class="hidden text-ink-3 md:inline" aria-hidden="true">/</span>
            <span class="hidden truncate text-ink-2 md:inline">{{ currentStepLabel }}</span>
            <DropdownMenu :modal="false">
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  aria-label="切换作品模块"
                  class="flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-lg px-1.5 text-left text-ui font-semibold text-ink transition hover:bg-sel-side active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring md:hidden"
                >
                  <span class="min-w-0 truncate">{{ activeProject?.title ?? '当前作品' }}</span>
                  <span class="shrink-0 text-meta font-normal text-ink-3">· {{ currentStepShort }}</span>
                  <ChevronDown class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" class="w-56 rounded-xl bg-paper p-1.5">
                <DropdownMenuItem
                  v-for="section in projectSections"
                  :key="section.id"
                  class="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-ui"
                  :class="normalizedStep === section.id ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
                  @select="go(workbenchHref(activeProjectId, section.id))"
                >
                  <component :is="section.icon" class="size-4 shrink-0" :class="normalizedStep === section.id ? 'text-accent-brand' : 'text-ink-3'" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate">{{ section.label }}</span>
                  <span
                    v-if="section.id === 'canon' && pendingDecisionCount(activeProjectId) > 0"
                    class="shrink-0 rounded-full bg-chip px-1.5 py-0.5 text-cap font-semibold tabular-nums text-accent-brand"
                  >
                    {{ pendingDecisionCount(activeProjectId) }}
                  </span>
                  <Check v-else-if="normalizedStep === section.id" class="size-4 shrink-0 text-accent-brand" aria-hidden="true" />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <span v-else class="min-w-0 flex-1 truncate text-ui font-semibold text-ink-2">{{ pageHeading }}</span>
        </div>

        <div class="flex shrink-0 items-center gap-0.5 md:gap-1.5">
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

          <ReadingOptions v-if="!desktop || sidebarCollapsed" />
          <Button
            v-if="desktop && sidebarCollapsed && originSwitch"
            type="button"
            variant="ghost"
            size="icon-sm"
            data-origin-switch-compact
            :data-origin-target="originSwitchUrl"
            :aria-label="originSwitchTitle"
            :title="originSwitchTitle"
            class="text-ink-2 hover:text-ink"
            @click="handleOriginSwitch"
          >
            <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4" aria-hidden="true" />
          </Button>
          <Button
            v-if="!desktop || sidebarCollapsed"
            type="button"
            variant="ghost"
            size="icon"
            data-global-search-trigger
            aria-label="全站搜索"
            @click="openSearch()"
          >
            <Search class="size-4" aria-hidden="true" />
          </Button>
          <Button
            v-if="!desktop"
            type="button"
            variant="ghost"
            size="icon"
            :aria-label="connectionText"
            :title="connectionText"
            @click="aiOpen = true"
          >
            <span class="relative flex items-center justify-center">
              <Link2 class="size-4" :class="activeConnections ? 'text-prov-ai' : 'text-ink-3'" aria-hidden="true" />
              <span v-if="activeConnections" class="absolute -top-1 -right-1 size-2 rounded-full bg-prov-ai" aria-hidden="true" />
            </span>
          </Button>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
        <slot />
      </div>

      <!-- 手机端全局页面底部毛玻璃 Tab Bar（非作品内页、非专注模式下常驻） -->
      <nav
        v-if="!desktop && !immersive && !activeProjectId"
        aria-label="移动端主导航"
        data-mobile-toolbar
        class="pointer-events-none fixed inset-x-4 bottom-3 z-30 flex select-none justify-center pb-safe-inset"
      >
        <div class="atelier-dock pointer-events-auto flex w-full max-w-sm items-center gap-1 rounded-full p-1">
          <button
            v-for="item in primaryNav"
            :key="item.id"
            type="button"
            class="flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-meta font-medium transition duration-150 active:scale-[0.97] motion-reduce:active:scale-100"
            :class="route.name === item.id ? 'bg-accent-brand-soft font-semibold text-accent-brand shadow-xs' : 'text-ink-2'"
            @click="go(item.path)"
          >
            <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />
            <span>{{ item.short }}</span>
          </button>
          <button
            v-if="LIBRARY.projects.length"
            type="button"
            class="flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-meta font-medium text-ink-2 transition active:scale-[0.97] motion-reduce:active:scale-100"
            @click="go(workbenchHref(LIBRARY.projects[0].projectId, 'story'))"
          >
            <FileText class="size-4 shrink-0" aria-hidden="true" />
            <span>作品</span>
          </button>
        </div>
      </nav>
    </div>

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
