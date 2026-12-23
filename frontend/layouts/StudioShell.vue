<script setup lang="ts">
// 桌面分栏；手机常驻四等分底栏，四个首页自绘顶栏，其余页面由壳层提供顶栏与最近访问抽屉。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEventListener, useMediaQuery } from '@vueuse/core'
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
  Bars3BottomLeftIcon as PanelLeftClose,
  Bars3BottomLeftIcon as PanelLeftOpen,
  PlusIcon as Plus,
  ScaleIcon as Scale,
  UsersIcon as Users,
  WifiIcon as Wifi,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import {
  BookOpenIcon as IconBooks,
  ClipboardDocumentCheckIcon as IconTasks,
  Cog6ToothIcon as IconSettings,
  DocumentTextIcon as IconRecords,
  HomeIcon as IconToday,
  MagnifyingGlassIcon as IconSearch,
  PhotoIcon as IconGallery,
} from '@heroicons/vue/24/outline'
import {
  BookOpenIcon as IconBooksSolid,
  ClipboardDocumentCheckIcon as IconTasksSolid,
  Cog6ToothIcon as IconSettingsSolid,
  DocumentTextIcon as IconRecordsSolid,
  HomeIcon as IconTodaySolid,
  PhotoIcon as IconGallerySolid,
} from '@heroicons/vue/24/solid'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { openCreation } from '../library/creation'
import { useMobilePanel, useRouter, type NavDirection } from '../navigation/context'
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
import { useSheetDrag } from '../lib/sheet-drag'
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
const coverSheetDrag = useSheetDrag({ onClose: () => { coverOpen.value = false } })
const isIOS = typeof navigator !== 'undefined'
  && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
const NON_TEXT_INPUT_TYPES = new Set([
  'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
])
function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled
  if (el instanceof HTMLInputElement) {
    return !el.readOnly && !el.disabled && !NON_TEXT_INPUT_TYPES.has(el.type.toLowerCase())
  }
  return false
}
const viewport = window.visualViewport
const editableFocused = ref(false)
const mobileKeyboardOpen = ref(false)
const keyboardBounds = ref<{ height: string; top: string }>()
let baselineHeight = Math.max(window.innerHeight, viewport?.height ?? 0)
let baselineWidth = window.innerWidth
let blurTimer: ReturnType<typeof setTimeout> | undefined
let settleRaf: number | undefined
let settleTimers: ReturnType<typeof setTimeout>[] = []

function clearSettleTimers() {
  if (settleRaf !== undefined) {
    cancelAnimationFrame(settleRaf)
    settleRaf = undefined
  }
  for (const timer of settleTimers) clearTimeout(timer)
  settleTimers = []
}

function fitKeyboard() {
  if (desktop.value) {
    keyboardBounds.value = undefined
    mobileKeyboardOpen.value = false
    return
  }
  if (Math.abs(window.innerWidth - baselineWidth) >= 2) {
    baselineWidth = window.innerWidth
    baselineHeight = Math.max(window.innerHeight, viewport?.height ?? 0)
  } else if (!editableFocused.value) {
    baselineHeight = Math.max(baselineHeight, window.innerHeight, viewport?.height ?? 0)
  }
  const scaleOk = viewport ? Math.abs(viewport.scale - 1) < 0.02 : true
  const innerDrop = viewport ? window.innerHeight - viewport.height : 0
  const baselineDrop = viewport && editableFocused.value ? baselineHeight - viewport.height : 0
  const viewportShrunk = Boolean(viewport && scaleOk && (innerDrop >= 100 || baselineDrop >= 100))
  mobileKeyboardOpen.value = viewportShrunk || (isIOS && editableFocused.value)
  // iOS can pan the visible viewport instead of resizing the layout viewport.
  if (viewport && viewportShrunk) {
    if (window.scrollY !== 0) window.scrollTo(0, 0)
    keyboardBounds.value = { height: viewport.height + 'px', top: viewport.offsetTop + 'px' }
  } else {
    keyboardBounds.value = undefined
  }
}

function scheduleFitKeyboard() {
  clearSettleTimers()
  fitKeyboard()
  settleRaf = requestAnimationFrame(() => {
    settleRaf = undefined
    fitKeyboard()
  })
  settleTimers = [
    setTimeout(fitKeyboard, 120),
    setTimeout(fitKeyboard, 320),
  ]
}

if (viewport) {
  useEventListener(viewport, ['resize', 'scroll'], fitKeyboard)
  onMounted(fitKeyboard)
}
useEventListener(document, 'focusin', event => {
  if (desktop.value || !isEditableElement(event.target)) return
  clearTimeout(blurTimer)
  blurTimer = undefined
  editableFocused.value = true
  scheduleFitKeyboard()
})
useEventListener(document, 'focusout', () => {
  if (desktop.value) return
  clearTimeout(blurTimer)
  blurTimer = setTimeout(() => {
    blurTimer = undefined
    if (isEditableElement(document.activeElement)) return
    editableFocused.value = false
    if (window.scrollY !== 0) window.scrollTo(0, 0)
    scheduleFitKeyboard()
  }, 120)
})
watch(desktop, () => {
  clearTimeout(blurTimer)
  blurTimer = undefined
  clearSettleTimers()
  if (desktop.value) editableFocused.value = false
  fitKeyboard()
})
// DialogPortal mounts sheets outside the workspace, so both need the same visible bounds.
watch([desktop, keyboardBounds], ([isDesktop, bounds], _, onCleanup) => {
  if (isDesktop || !bounds || !viewport) return
  const root = document.documentElement.style
  const bottom = Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)
  root.setProperty('--keyboard-bottom', bottom + 'px')
  root.setProperty('--visible-height', bounds.height)
  onCleanup(() => {
    root.removeProperty('--keyboard-bottom')
    root.removeProperty('--visible-height')
  })
}, { immediate: true, flush: 'sync' })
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
const isGalleryComposeRoute = computed(() =>
  !desktop.value
  && props.route.name === 'gallery'
  && new URLSearchParams(props.route.search ?? '').has('compose'),
)
const showMobileTabBar = computed(() =>
  !desktop.value && !isStandaloneMobileRoute.value && !isGalleryComposeRoute.value && !mobileKeyboardOpen.value,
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
const workspaceSheetRef = ref<HTMLElement>()
const backScrimRef = ref<HTMLElement>()
const mobileHistoryRef = ref<{ setDragOffset: (offset: number, extent: number) => void; clearDragStyle: () => void }>()
const mobileContent = ref<HTMLElement>()
const navigationOpen = useMobilePanel('history')
const drawerRendered = ref(false)
const drawerOpenVisual = ref(false)
const drawerDragging = ref(false)
const backRendered = ref(false)
let drawerCloseTimer: ReturnType<typeof setTimeout> | undefined
let dragRaf: number | undefined
let liveOffset = 0

function drawerExtent() {
  return Math.min(window.innerWidth * 0.8, 320)
}

function applyDragFrame() {
  dragRaf = undefined
  if (!drawerDragging.value) return
  if (workspaceSheetRef.value) {
    workspaceSheetRef.value.style.transform = `translate3d(${liveOffset}px, 0, 0)`
  }
  if (backRendered.value) {
    if (backScrimRef.value) {
      backScrimRef.value.style.opacity = String(Math.max(0, 0.18 * (1 - liveOffset / Math.max(1, window.innerWidth))))
    }
  } else {
    mobileHistoryRef.value?.setDragOffset(liveOffset, drawerExtent())
  }
}

function scheduleDragFrame() {
  if (dragRaf !== undefined) return
  dragRaf = requestAnimationFrame(applyDragFrame)
}

function clearDragDom() {
  if (dragRaf !== undefined) {
    cancelAnimationFrame(dragRaf)
    dragRaf = undefined
  }
  if (workspaceSheetRef.value) {
    workspaceSheetRef.value.style.transform = ''
  }
  if (backScrimRef.value) {
    backScrimRef.value.style.opacity = ''
  }
  mobileHistoryRef.value?.clearDragStyle()
}

function openDrawer(fromDrag = false) {
  clearTimeout(drawerCloseTimer)
  drawerCloseTimer = undefined
  if (!drawerRendered.value) {
    drawerRendered.value = true
    drawerOpenVisual.value = fromDrag
  }
  if (fromDrag) {
    drawerOpenVisual.value = true
  }
  navigationOpen.value = true
  if (!fromDrag && !drawerOpenVisual.value) {
    requestAnimationFrame(() => {
      if (navigationOpen.value) drawerOpenVisual.value = true
    })
  }
}

function closeDrawer() {
  drawerDragging.value = false
  drawerOpenVisual.value = false
  clearTimeout(drawerCloseTimer)
  drawerCloseTimer = setTimeout(finishDrawerClose, 260)
  if (navigationOpen.value) navigationOpen.value = false
}

function finishDrawerClose() {
  clearTimeout(drawerCloseTimer)
  drawerCloseTimer = undefined
  drawerDragging.value = false
  drawerOpenVisual.value = false
  clearDragDom()
  drawerRendered.value = false
}

watch(navigationOpen, open => {
  clearTimeout(drawerCloseTimer)
  drawerCloseTimer = undefined
  drawerDragging.value = false
  if (open) {
    if (!drawerRendered.value) {
      drawerRendered.value = true
      drawerOpenVisual.value = false
      requestAnimationFrame(() => {
        if (navigationOpen.value) drawerOpenVisual.value = true
      })
    } else if (!drawerOpenVisual.value) {
      requestAnimationFrame(() => {
        if (navigationOpen.value) drawerOpenVisual.value = true
      })
    }
  } else if (drawerRendered.value) {
    drawerOpenVisual.value = false
    drawerCloseTimer = setTimeout(finishDrawerClose, 260)
  }
  if (open) return
  void nextTick(() => {
    mobileContent.value?.querySelector<HTMLElement>('[aria-label="打开导航"]:not([inert] *)')?.focus({ preventScroll: true })
  })
}, { flush: 'sync' })

function endBackGesture(cancelled: boolean) {
  if (!backRendered.value) return
  backRendered.value = false
  if (cancelled) {
    void nextTick(clearDragDom)
    return
  }
  clearDragDom()
  back(mobileParent.value)
}

type MobileGesture = {
  kind: 'sidebar' | 'back' | 'close'
  startX: number
  startY: number
  lastX: number
  lastTime: number
  velocityX: number
  active: boolean
}
let mobileGesture: MobileGesture | undefined

function startMobileGesture(event: TouchEvent) {
  if (event.touches.length !== 1) return endMobileGesture(true)
  if (desktop.value || props.immersive || props.searching) return
  const target = event.target
  if (!(target instanceof Element) || target.closest('input, textarea, [contenteditable], [role="slider"], [role="menu"], [data-no-edge-gesture], [role="dialog"]:not(.mobile-library)')) return
  const { clientX: x, clientY: y } = event.touches[0]!
  let kind: MobileGesture['kind']
  if (navigationOpen.value || drawerRendered.value) {
    if (target.closest('[role="dialog"]') && !target.closest('.mobile-library')) return
    kind = 'close'
  } else {
    if (x > 32 || !mobileContent.value?.contains(target)) return
    if (routeDepthOf(props.route) === 0) kind = 'sidebar'
    else if (history.state?.sthFrom) kind = 'back'
    else return
  }
  mobileGesture = { kind, startX: x, startY: y, lastX: x, lastTime: event.timeStamp, velocityX: 0, active: false }
}

function moveMobileGesture(event: TouchEvent) {
  const gesture = mobileGesture
  if (!gesture) return
  if (event.touches.length !== 1) return endMobileGesture(true)
  const { clientX: x, clientY: y } = event.touches[0]!
  const direction = gesture.kind === 'close' ? -1 : 1
  const distance = (x - gesture.startX) * direction
  const vertical = Math.abs(y - gesture.startY)
  if (!gesture.active) {
    if (distance < 8 && vertical < 10) return
    if (distance < vertical || distance <= 0) {
      mobileGesture = undefined
      return
    }
    gesture.active = true
    const extent = drawerExtent()
    if (gesture.kind === 'sidebar') {
      drawerRendered.value = true
      drawerOpenVisual.value = false
      liveOffset = 0
      void nextTick(applyDragFrame)
    } else if (gesture.kind === 'back') {
      backRendered.value = true
      liveOffset = 0
    } else {
      liveOffset = extent
    }
    drawerDragging.value = true
  }
  if (event.cancelable) event.preventDefault()
  gesture.velocityX = direction * (x - gesture.lastX) / Math.max(1, event.timeStamp - gesture.lastTime)
  gesture.lastX = x
  gesture.lastTime = event.timeStamp
  const extent = drawerExtent()
  if (gesture.kind === 'back') {
    liveOffset = Math.max(0, Math.min(distance, window.innerWidth))
  } else {
    const raw = gesture.kind === 'close' ? extent - distance : distance
    liveOffset = Math.max(0, Math.min(raw, extent))
  }
  scheduleDragFrame()
}

function endMobileGesture(cancelled = false) {
  const gesture = mobileGesture
  mobileGesture = undefined
  if (!gesture) return
  if (dragRaf !== undefined) {
    cancelAnimationFrame(dragRaf)
    dragRaf = undefined
  }
  if (gesture.kind === 'back') {
    drawerDragging.value = false
    const shouldGoBack = !cancelled && gesture.active && (liveOffset > drawerExtent() * 0.3 || gesture.velocityX > 0.45)
    endBackGesture(!shouldGoBack)
    return
  }
  if (cancelled || !gesture.active) {
    drawerDragging.value = false
    clearDragDom()
    if (navigationOpen.value) drawerOpenVisual.value = true
    else {
      drawerOpenVisual.value = false
      drawerCloseTimer = setTimeout(finishDrawerClose, 260)
    }
    return
  }
  const extent = drawerExtent()
  const shouldOpen = gesture.kind === 'sidebar'
    ? (liveOffset > extent * 0.3 || gesture.velocityX > 0.45)
    : !(liveOffset < extent * 0.78 || gesture.velocityX > 0.45)
  drawerDragging.value = false
  if (shouldOpen) {
    openDrawer(true)
    void nextTick(clearDragDom)
  } else {
    closeDrawer()
    void nextTick(clearDragDom)
  }
}

watch([routePath, desktop, () => props.searching], () => {
  endMobileGesture(true)
  if (drawerRendered.value && !navigationOpen.value) finishDrawerClose()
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
  clearTimeout(blurTimer)
  clearTimeout(drawerCloseTimer)
  clearSettleTimers()
  clearDragDom()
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
  <div data-studio-shell class="relative flex h-dvh min-w-0 overflow-hidden bg-paper text-ink"
    :class="!desktop && keyboardBounds && 'fixed inset-x-0'"
    :style="!desktop ? keyboardBounds : undefined"
    @touchstart.passive="startMobileGesture" @touchmove="moveMobileGesture"
    @touchend="endMobileGesture()" @touchcancel="endMobileGesture(true)">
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
      v-if="!desktop && backRendered"
      ref="backScrimRef"
      aria-hidden="true"
      class="mobile-back-scrim absolute inset-0 z-0 bg-black"
    />

    <div ref="workspaceSheetRef" class="workspace-sheet flex min-w-0 flex-1 flex-col overflow-hidden bg-paper"
      :data-mobile-layer="!desktop ? (isStandaloneMobileRoute ? 'standalone' : 'tabs') : undefined"
      :class="{
        'relative z-10': !desktop && backRendered,
        'workspace-sheet--back-dragging': !desktop && backRendered && drawerDragging,
        'workspace-sheet--shifted': !desktop && drawerOpenVisual,
        'workspace-sheet--dragging': !desktop && drawerDragging,
      }"
      :inert="!desktop && (navigationOpen || drawerDragging) || undefined">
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
            :class="isStandaloneMobileRoute && 'border-b border-line/70 bg-grouped-bg/92 backdrop-blur-md'"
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

    <MobileHistory
      v-if="!desktop && drawerRendered"
      ref="mobileHistoryRef"
      :open="drawerOpenVisual"
      :dragging="drawerDragging"
      :active="navigationOpen"
      @close="closeDrawer"
      @search="openSearch"
      @go="path => go(path, 'push')"
    />

    <Dialog v-model:open="coverOpen">
      <DialogContent
        :show-close-button="false"
        class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-lg md:rounded-2xl md:border md:border-line"
        @touchstart.passive="coverSheetDrag.onTouchStart"
        @touchmove="coverSheetDrag.onTouchMove"
        @touchend="coverSheetDrag.onTouchEnd()"
        @touchcancel="coverSheetDrag.onTouchCancel"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">作品封面</DialogTitle>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭作品封面" @click="coverOpen = false">
              <X class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div class="scroll-sth min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4">
          <DialogDescription class="px-1 text-meta text-ink-3">封面选择同步保存在当前工作区。上传的图片进入共享素材库，作品画风保持不变。</DialogDescription>
          <AssetPickerUpload kind="image" mode="picker" label="选择封面图片" @select="applyCover($event.assetId)" />
          <Button variant="outline" class="h-11 w-full rounded-full" @click="applyCover('')">恢复默认封面</Button>
        </div>
      </DialogContent>
    </Dialog>

    <AiConnectDialog v-model:open="aiOpen" :active-project-title="activeProject?.title" @status-change="statusChange" />
  </div>
</template>


<style scoped>
.workspace-sheet--shifted {
  transform: translate3d(min(80%, 320px), 0, 0);
}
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
