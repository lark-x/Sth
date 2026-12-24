<script setup lang="ts">
// 桌面分栏；手机常驻四等分底栏，四个首页自绘顶栏，其余页面由壳层提供顶栏与最近访问抽屉。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  MapIcon as Compass,
  ArrowDownTrayIcon as Download,
  DocumentTextIcon as FileText,
  GlobeAltIcon as Globe,
  PhotoIcon as ImageIcon,
  PhotoIcon as Images,
  LinkIcon as Link2,
  EllipsisHorizontalIcon as MoreHorizontal,
  PanelLeftCloseIcon as PanelLeftClose,
  PanelLeftOpenIcon as PanelLeftOpen,
  PlusIcon as Plus,
  ScaleIcon as Scale,
  UsersIcon as Users,
  WifiIcon as Wifi,
  XMarkIcon as X,
  BookOpenIcon as IconBooks,
  ClipboardDocumentCheckIcon as IconTasks,
  Cog6ToothIcon as IconSettings,
  DocumentTextIcon as IconRecords,
  HomeIcon as IconToday,
  MagnifyingGlassIcon as IconSearch,
  PhotoIcon as IconGallery,
  BookOpenActiveIcon as IconBooksSolid,
  ClipboardDocumentCheckActiveIcon as IconTasksSolid,
  Cog6ToothActiveIcon as IconSettingsSolid,
  DocumentTextActiveIcon as IconRecordsSolid,
  HomeActiveIcon as IconTodaySolid,
  PhotoActiveIcon as IconGallerySolid,
} from '@/components/icons/solar'
import { AtelierSheet } from '../components/atelier'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { Button } from '../components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { openCreation } from '../library/creation'
import { useMobilePanel, useRouter, type NavDirection } from '../navigation/context'
import { blockingGuards } from '../navigation/guards'
import { prefetchRoute } from '../navigation/prefetch'
import { pendingDecisionCount } from '../projects/decisions'
import { routeDepthOf, routeTabOf, workbenchHref, workbenchStep, type MatchedRoute, type PrimaryTab, type WorkbenchStep } from '../router'
import { PROJECTS, loadProfile } from '../settings/projects'
import ActivityDialog from '../workbench/ActivityDialog.vue'
import AiConnectDialog from '../workbench/AiConnectDialog.vue'
import BookCover from '../workbench/BookCover.vue'
import ReadingOptions from '../workbench/ReadingOptions.vue'
import { chooseCover, reader, syncThemeMeta } from '../workbench/reading'
import { ORIGINS, buildSwitchUrl, resolveSwitchTarget, switchToOrigin } from '../settings/origins'
import { useDrawerScroll } from './use-drawer-scroll'
import { useEdgeGesture } from './use-edge-gesture'
import { useMobileKeyboard } from './use-mobile-keyboard'
import MobileHistory from './MobileHistory.vue'
import MobileBackButton from './MobileBackButton.vue'
import MobileTabBar from './MobileTabBar.vue'
import { STUDIO_SHELL } from './studio-state'

const SIDEBAR_KEY = 'sth.sidebar.v1'

const props = defineProps<{
  route: MatchedRoute
  activeProjectId?: string
  activeStep?: WorkbenchStep
  immersive?: boolean
  searching?: boolean
}>()

const emit = defineEmits<{ statusChange: [count: number] }>()

const { navigate, back, openSearch, routePath, requestExternalLeave, tabMemory } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const aiOpen = ref(false)
const coverOpen = ref(false)
const { mobileKeyboardOpen, keyboardBounds } = useMobileKeyboard(desktop)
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
const decisionCount = computed(() => props.activeProjectId ? pendingDecisionCount(props.activeProjectId) : 0)
const hasProjectContext = computed(() => Boolean(props.activeProjectId))
const showDesktopSidebar = computed(() => desktop.value && !props.immersive && hasProjectContext.value && !sidebarCollapsed.value)
const MOBILE_SELF_HEADER_ROUTES = new Set<MatchedRoute['name']>(['today', 'records', 'books', 'more', 'gallery'])
const showDesktopHeader = computed(() => desktop.value && !props.immersive && hasProjectContext.value)
const showMobileHeader = computed(() =>
  !desktop.value && !props.immersive && STUDIO_SHELL.mobileChromeMode === 'tabs',
)
const showShellMobileHeader = computed(() =>
  showMobileHeader.value && !MOBILE_SELF_HEADER_ROUTES.has(props.route.name),
)
const isStandaloneMobileRoute = computed(() =>
  !desktop.value && (props.route.name === 'settings' || props.route.name === 'tasks'),
)
const isGallerySubRoute = computed(() => {
  if (desktop.value || props.route.name !== 'gallery') return false
  const params = new URLSearchParams(props.route.search ?? '')
  return params.has('compose') || params.has('image') || params.has('compare')
})
const showMobileTabBar = computed(() =>
  !desktop.value && !isStandaloneMobileRoute.value && !isGallerySubRoute.value && !mobileKeyboardOpen.value,
)
const isStandaloneRoot = computed(() =>
  (props.route.name === 'settings' && props.route.path === '/settings')
  || (props.route.name === 'tasks' && !props.route.href),
)
const mobileBackKind = computed<'back' | 'close'>(() => isStandaloneRoot.value ? 'close' : 'back')
const mobileBackLabel = computed(() => {
  if (!isStandaloneRoot.value) return '返回'
  return props.route.name === 'settings' ? '关闭设置' : '关闭任务'
})
watch(
  [desktop, showMobileTabBar, mobileKeyboardOpen, isStandaloneMobileRoute],
  ([isDesktop, hasTabBar, kbOpen, standalone], _, onCleanup) => {
    const data = document.documentElement.dataset
    STUDIO_SHELL.mobileKeyboard = !isDesktop && kbOpen
    if (!isDesktop && !hasTabBar) data.mobileTabs = 'hidden'
    else delete data.mobileTabs
    if (!isDesktop && kbOpen) data.mobileKeyboard = 'open'
    else delete data.mobileKeyboard
    if (!isDesktop && standalone) data.mobileSurface = 'grouped'
    else delete data.mobileSurface
    syncThemeMeta(reader.theme, !isDesktop && standalone ? 'grouped' : 'paper')
    onCleanup(() => {
      delete data.mobileTabs
      delete data.mobileKeyboard
      delete data.mobileSurface
    })
  },
  { immediate: true, flush: 'sync' },
)
const activeMobileTab = computed<PrimaryTab | undefined>(() => {
  const current = routeTabOf(props.route)
  return current === 'more' ? undefined : current
})
const shellRef = ref<HTMLElement>()
const drawerTrackRef = ref<HTMLElement>()
const drawerPaneRef = ref<HTMLElement>()
const drawerScrimRef = ref<HTMLElement>()
const workspaceSheetRef = ref<HTMLElement>()
const backScrimRef = ref<HTMLElement>()
const mobileContent = ref<HTMLElement>()
const navigationOpen = useMobilePanel('history')
const {
  drawerReady,
  drawerLocked,
  closeDrawer,
  onDrawerScroll,
} = useDrawerScroll({
  desktop,
  immersive: () => Boolean(props.immersive),
  searching: () => Boolean(props.searching),
  mobileKeyboardOpen,
  route: () => props.route,
  routePath,
  navigationOpen,
  trackRef: drawerTrackRef,
  paneRef: drawerPaneRef,
  scrimRef: drawerScrimRef,
  mobileContent,
})
const {
  startMobileGesture,
} = useEdgeGesture({
  desktop,
  immersive: () => Boolean(props.immersive),
  searching: () => Boolean(props.searching),
  route: () => props.route,
  routePath,
  navigationOpen,
  mobileParent: () => mobileParent.value,
  shellRef,
  workspaceSheetRef,
  backScrimRef,
  mobileContent,
  onBack: (fallback, opts) => back(fallback, opts),
  hasBlockingLeave: target => blockingGuards(props.route, target).length > 0,
})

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

type RailSection = 'today' | 'records' | 'projects' | 'gallery' | 'tasks' | 'settings'

const activeRailSection = computed<RailSection>(() => {
  switch (props.route.name) {
    case 'research':
    case 'records': return 'records'
    case 'books':
    case 'projects': return 'projects'
    case 'gallery': return 'gallery'
    case 'tasks': return 'tasks'
    case 'settings': return 'settings'
    default: return 'today'
  }
})

const railPrimaryItems = [
  { id: 'today', label: '今天', short: '今天', path: '/', icon: IconToday, activeIcon: IconTodaySolid, prefetch: 'today' },
  { id: 'records', label: '全部记录', short: '记录', path: '/diaries', icon: IconRecords, activeIcon: IconRecordsSolid, prefetch: 'records' },
  { id: 'projects', label: '作品', short: '作品', path: '', icon: IconBooks, activeIcon: IconBooksSolid, prefetch: 'story' },
  { id: 'gallery', label: '图库', short: '图库', path: '/gallery', icon: IconGallery, activeIcon: IconGallerySolid, prefetch: 'libraryGallery' },
  { id: 'tasks', label: '任务', short: '任务', path: '/jobs', icon: IconTasks, activeIcon: IconTasksSolid, prefetch: 'tasks' },
] as const

const mobileParent = computed(() => {
  const route = props.route
  switch (route.name) {
    case 'projects': return '/books'
    case 'records': return '/diaries'
    case 'gallery': return '/gallery'
    case 'settings': return route.path === '/settings' ? '/' : '/settings'
    case 'tasks': return route.href ? '/jobs' : '/'
    case 'research':
      if (route.view === 'story') return '/research/stories'
      if (route.view === 'question') return '/research/questions'
      return '/diaries'
    default: return '/'
  }
})

const pageHeading = computed(() => {
  switch (props.route.name) {
    case 'books': return '作品'
    case 'more': return '更多'
    case 'records': return '全部记录'
    case 'research': return props.route.id ? (props.route.view === 'story' ? '故事详情' : '问题详情') : '故事与典故'
    case 'tasks': return props.route.href ? '任务详情' : props.route.kind === 'research' ? '外部研究' : '任务'
    case 'settings':
      if (props.route.path === '/settings/connections') return '连接'
      if (props.route.path === '/settings/models' || props.route.path === '/settings/art') return 'AI 模型'
      return '设置'
    case 'legacy-resource': return '历史归档'
    case 'not-found': return '未找到页面'
    default: return '今天'
  }
})

const currentSection = computed(() => projectSections.find(item => item.id === normalizedStep.value))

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

function onRailClick(id: 'today' | 'records' | 'projects' | 'gallery' | 'tasks') {
  if (id === 'projects') {
    openProjectsDomain()
    return
  }
  if (id === 'records') {
    if (props.route.name === 'research' || (props.route.name === 'records' && props.route.id)) {
      go('/diaries', 'pop')
    } else {
      go(tabMemory.records || '/diaries', 'lateral')
    }
    return
  }
  const item = railPrimaryItems.find(entry => entry.id === id)
  if (item) go(item.path, 'lateral')
}

const mobilePaths: Record<PrimaryTab, string> = {
  today: '/', records: '/diaries', projects: '/books', gallery: '/gallery', more: '/more',
}
function scrollActiveMobilePaneToTop() {
  const root = mobileContent.value
  if (!root) return
  const candidates = Array.from(root.querySelectorAll<HTMLElement>('.scroll-sth, [data-gallery-page], [data-workbench-body]'))
    .filter(el => {
      if (el.closest('[inert], [aria-hidden="true"], [data-stack-inactive="true"]')) return false
      return el.offsetParent !== null || window.getComputedStyle(el).position === 'fixed'
    })
  const scroller = candidates.find(el => el.scrollTop > 0)
  if (!scroller) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scroller.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
}
function onMobileTab(tab: PrimaryTab) {
  const sameTab = activeMobileTab.value === tab
  if (sameTab && !props.searching && routePath.value === mobilePaths[tab]) {
    scrollActiveMobilePaneToTop()
    return
  }
  const rememberedPath = tab === 'projects' ? tabMemory.projects : tabMemory[tab]
  const path = sameTab ? mobilePaths[tab] : (rememberedPath || mobilePaths[tab])
  navigate(path, {
    transition: sameTab ? 'pop' : 'lateral',
    popTo: sameTab,
    replace: props.searching || (!sameTab && routeDepthOf(props.route) === 0),
  })
}

function prefetchRail(target: 'today' | 'records' | 'story' | 'tasks' | 'settings' | 'libraryGallery') {
  if (target === 'story') {
    const pid = props.activeProjectId || LIBRARY.projects[0]?.projectId
    prefetchRoute('story', pid)
    return
  }
  prefetchRoute(target)
}

function openNewProject() {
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
  if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
  if (!props.immersive && (event.metaKey || event.ctrlKey) && event.key === '\\') {
    event.preventDefault()
    if (desktop.value && hasProjectContext.value) toggleSidebar()
    else if (!desktop.value && !props.immersive) {
      if (navigationOpen.value) closeDrawer()
      else navigationOpen.value = true
    }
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
  () => [props.route, desktop.value, props.immersive] as const,
  () => {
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
  STUDIO_SHELL.mobileKeyboard = false
})

defineExpose({
  openAi: () => {
    aiOpen.value = true
  },
})
</script>

<template>
  <div ref="shellRef" data-studio-shell class="relative flex h-dvh min-w-0 overflow-hidden bg-paper text-ink"
    :class="!desktop && keyboardBounds && 'fixed inset-x-0'"
    :style="!desktop ? keyboardBounds : undefined"
    @touchstart.passive="startMobileGesture">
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
        <img src="../../web/assets/app-icon.svg" alt="" class="size-8" />
      </a>

      <nav
        ref="railNavRef"
        aria-label="全局入口"
        class="relative mt-4 flex w-full flex-col items-center gap-1.5 px-1.5"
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
          class="flex min-h-13 w-full flex-col items-center justify-center gap-1.5 rounded-xl px-1 py-1 text-cap font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
          :class="activeRailSection === item.id
            ? 'bg-accent-brand-soft font-semibold text-accent-brand'
            : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
          @pointerenter="prefetchRail(item.prefetch)"
          @focus="prefetchRail(item.prefetch)"
          @click="onRailClick(item.id)"
        >
          <component :is="activeRailSection === item.id ? item.activeIcon : item.icon" class="size-5 shrink-0" aria-hidden="true" />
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
          <IconSearch class="size-4" />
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
            ? 'bg-accent-brand-soft text-accent-brand'
            : 'text-ink-2 hover:bg-sel-side hover:text-ink'"
          @pointerenter="prefetchRail('settings')"
          @focus="prefetchRail('settings')"
          @click="go('/settings', 'lateral')"
        >
          <component :is="activeRailSection === 'settings' ? IconSettingsSolid : IconSettings" class="size-4" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <!-- 列 2 · 自适应语境二级栏（作品视图下平滑展开 272px；今天/记录/任务/设置时平滑收至 0px） -->
    <aside
      v-if="desktop && !immersive"
      aria-label="作品导航与目录"
      data-studio-sidebar
      class="atelier-sidebar-rail shrink-0 select-none bg-side"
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
                <BookCover :id="activeProject.projectId" :title="activeProject.title" compact class="w-5 shrink-0 rounded-sm" />
                <span class="min-w-0 flex-1 truncate text-row font-semibold text-ink">{{ activeProject.title }}</span>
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

        <nav aria-label="作品审阅流程" class="grid grid-cols-2 gap-1 px-2 py-3">
          <button
            v-for="section in projectSections"
            :key="section.id"
            type="button"
            :aria-current="normalizedStep === section.id ? 'step' : undefined"
            class="group flex min-h-9 min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-left text-meta transition-[background-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring"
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
              class="size-4 shrink-0 transition-colors"
              :class="normalizedStep === section.id ? 'text-accent-brand' : 'text-ink-3 group-hover:text-ink-2'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{{ section.label }}</span>
            <span
              v-if="section.id === 'canon' && decisionCount > 0"
              class="shrink-0 text-cap font-semibold tabular-nums text-accent-brand"
              :aria-label="`${decisionCount} 条待确认提案`"
            >
              {{ decisionCount > 99 ? '99+' : decisionCount }}
            </span>
          </button>
        </nav>

        <div
          id="studio-context-slot"
          :ref="setContextSlot"
          class="scroll-sth min-h-0 flex-1 overflow-y-auto border-t border-line px-2.5 pt-3 pb-3"
        />
      </div>
    </aside>

    <div
      ref="drawerTrackRef"
      data-drawer-track
      :data-drawer-locked="drawerLocked || undefined"
      :data-drawer-ready="drawerReady || undefined"
      class="mobile-drawer-track"
      @scroll.passive="onDrawerScroll"
    >
      <div v-if="!desktop" class="mobile-drawer-snap-open" aria-hidden="true" />
      <div v-if="!desktop" class="mobile-drawer-snap-closed" aria-hidden="true" />
      <div
        v-if="!desktop"
        ref="backScrimRef"
        aria-hidden="true"
        class="mobile-back-scrim"
      />

      <div ref="workspaceSheetRef" class="mobile-main-pane workspace-sheet flex min-w-0 flex-1 flex-col overflow-hidden bg-paper"
        :data-mobile-layer="!desktop ? (isStandaloneMobileRoute ? 'standalone' : 'tabs') : undefined"
        :inert="!desktop && navigationOpen || undefined">
      <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <Transition name="mobile-search">
          <slot name="search" />
        </Transition>
        <div v-show="!searching" ref="mobileContent" class="contents">
          <header
            v-if="showDesktopHeader"
            class="flex h-12 flex-none items-center justify-between gap-2 border-b border-line bg-paper px-3 lg:px-5"
            :class="{ 'story-chrome-quiet': STUDIO_SHELL.headerQuiet && desktop }"
            aria-label="工作台顶栏"
          >
            <div class="flex min-w-32 flex-1 items-center gap-2 lg:min-w-52">
              <Button
                v-if="sidebarCollapsed && hasProjectContext"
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
              <div class="flex min-w-0 flex-1 items-center gap-2 text-ui">
                <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="hidden w-5 rounded-xs lg:block" />
                <span class="hidden min-w-0 truncate font-semibold text-ink md:inline md:max-w-60">{{ activeProject?.title ?? '当前作品' }}</span>
                <span class="hidden text-ink-3 md:inline" aria-hidden="true">/</span>
                <span class="hidden shrink-0 text-ink-2 md:inline lg:hidden">{{ currentSection?.short ?? '作品' }}</span>
                <span class="hidden shrink-0 text-ink-2 lg:inline">{{ currentSection?.label ?? '作品' }}</span>
              </div>
            </div>

            <div class="flex min-w-0 shrink-0 items-center gap-1.5">
              <div id="studio-header-slot" :ref="setHeaderSlot" class="flex min-w-0 items-center gap-1.5" />
              <template v-if="activeProjectId">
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
            </div>
          </header>

          <header
            v-if="showShellMobileHeader"
            class="mobile-header"
            :class="isStandaloneMobileRoute && 'border-b border-line/70 bg-grouped-bg'"
            data-mobile-toolbar
            aria-label="工作台顶栏"
          >
            <MobileBackButton :fallback="mobileParent" :kind="mobileBackKind" :label="mobileBackLabel" :bare="isStandaloneMobileRoute" />
            <DropdownMenu v-if="activeProjectId" :modal="false">
              <DropdownMenuTrigger as-child>
                <button type="button" class="mobile-project-trigger" aria-label="切换作品模块">
                  <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="mobile-project-cover" />
                  <span class="mobile-project-name">{{ activeProject?.title ?? '当前作品' }}</span>
                  <span class="mobile-project-step">{{ currentSection?.short ?? '作品' }}</span>
                  <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" class="max-h-[70dvh] w-64 overflow-y-auto rounded-2xl bg-paper p-1.5" data-mobile-project-steps>
                <DropdownMenuItem
                  v-for="section in projectSections"
                  :key="section.id"
                  class="min-h-11 gap-3 rounded-xl px-3 text-row"
                  :class="section.id === normalizedStep && 'bg-chip'"
                  @select="activeProjectId && navigate(workbenchHref(activeProjectId, section.id), { transition: 'lateral', replace: true })"
                >
                  <component :is="section.icon" class="size-4" aria-hidden="true" />
                  {{ section.label }}
                  <span v-if="section.id === 'canon' && decisionCount" class="text-accent-brand">{{ decisionCount > 99 ? '99+' : decisionCount }}</span>
                  <Check v-if="normalizedStep === section.id" class="ml-auto size-4" aria-hidden="true" />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem class="min-h-11 gap-3 rounded-xl px-3 text-row" @select="coverOpen = true">
                  <ImageIcon class="size-4 text-ink-3" aria-hidden="true" />
                  更换封面
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="originSwitch"
                  class="min-h-11 gap-3 rounded-xl px-3 text-row"
                  data-origin-switch-mobile
                  :data-origin-target="originSwitchUrl"
                  @select="handleOriginSwitch"
                >
                  <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4 text-ink-3" aria-hidden="true" />
                  {{ originSwitch.label }}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <h1 v-else class="mobile-title">{{ pageHeading }}</h1>
            <div class="flex shrink-0 items-center gap-1">
              <ActivityDialog v-if="activeProjectId" :project-id="activeProjectId" />
              <div v-if="!activeProjectId" class="mobile-pill">
                <Button
                  v-if="originSwitch"
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-origin-switch-mobile
                  :data-origin-target="originSwitchUrl"
                  :aria-label="originSwitchTitle"
                  :title="originSwitchTitle"
                  @click="handleOriginSwitch"
                >
                  <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </header>

          <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden" :class="isStandaloneMobileRoute ? 'bg-grouped-bg' : 'bg-paper'">
            <slot />
          </div>
        </div>

      </div>

      <MobileTabBar v-if="showMobileTabBar" :active="activeMobileTab" @select="onMobileTab" />
      </div>

      <div
        v-if="!desktop"
        ref="drawerScrimRef"
        aria-hidden="true"
        class="mobile-drawer-scrim"
        @click="closeDrawer"
      />
      <div v-if="!desktop" ref="drawerPaneRef" class="mobile-drawer-pane">
        <MobileHistory
          :active="navigationOpen"
          @close="closeDrawer"
          @search="openSearch"
          @go="path => go(path, 'push')"
        />
      </div>
    </div>

    <Dialog v-model:open="coverOpen">
      <AtelierSheet class="md:max-w-lg" @close="coverOpen = false">
        <template #header>
          <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">作品封面</DialogTitle>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭作品封面" @click="coverOpen = false">
              <X class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </template>
        <div class="scroll-sth min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4">
          <DialogDescription class="px-1 text-meta text-ink-3">封面选择同步保存在当前工作区。上传的图片进入共享素材库，作品画风保持不变。</DialogDescription>
          <AssetPickerUpload kind="image" mode="picker" label="选择封面图片" @select="applyCover($event.assetId)" />
          <Button variant="outline" class="h-11 w-full rounded-full" @click="applyCover('')">恢复默认封面</Button>
        </div>
      </AtelierSheet>
    </Dialog>

    <AiConnectDialog v-model:open="aiOpen" :active-project-title="activeProject?.title" @status-change="statusChange" />
  </div>
</template>


<style scoped>
.mobile-project-trigger {
  display: flex;
  flex: 1;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--ink);
}
.mobile-project-trigger:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.mobile-project-cover {
  width: 24px;
  border-radius: 4px;
}
.mobile-project-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-head);
  font-weight: 600;
  color: var(--ink);
}
.mobile-project-step {
  flex-shrink: 0;
  font-size: var(--text-meta);
  color: var(--ink-3);
}
</style>
