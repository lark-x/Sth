// 应用级路由控制器：维护地址同步、方向感知、Tab 路由记忆、同步旧链接重定向与离开确认守卫。
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { matchRoute, resolveSyncRedirect, routeDepthOf, routeTabOf, type PrimaryTab } from '../router'
import { provideRouter, type BackOptions, type MobilePanel, type NavDirection, type NavigateOptions } from './context'
import { allDirtyGuards, blockingGuards, discardBlockingGuards, hasAnyUnsaved, type LeaveGuard } from './guards'

function normalizedCurrentPath(): string {
  const raw = location.pathname + location.search
  const redirected = resolveSyncRedirect(raw)
  if (redirected && redirected !== raw) {
    history.replaceState(history.state, '', redirected + location.hash)
    return redirected
  }
  return raw
}

function readHistoryNavIndex(): number | undefined {
  const raw = (history.state as { sthNavIndex?: unknown } | null)?.sthNavIndex
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
}

export function useAppRouter(options: { openSearch: () => void }) {
  const routePath = ref(normalizedCurrentPath())
  const route = computed(() => matchRoute(routePath.value))
  const navDirection = ref<NavDirection>('lateral')
  const skipNextTransition = ref(false)
  let skipResetTimer: ReturnType<typeof setTimeout> | undefined
  const tabMemory = reactive<Record<PrimaryTab, string>>({
    today: '/',
    records: '/diaries',
    projects: '',
    gallery: '/gallery',
    more: '/jobs',
  })
  const leaveGuard = ref<{ proceed: () => void; guards: LeaveGuard[] } | null>(null)
  let currentNavIndex = readHistoryNavIndex() ?? 0

  // 手机面板占用同一地址上的一条历史，系统返回只收起面板。
  const panel = ref<MobilePanel | undefined>(history.state?.sthPanel)
  let panelPushed = false
  function closePanel() {
    if (panelPushed) {
      panelPushed = false
      history.back()
      return
    }
    history.replaceState({ ...(history.state ?? {}), sthPanel: undefined }, '', location.href)
    panel.value = undefined
  }
  function currentRoot() {
    if (!panel.value && routeDepthOf(route.value) === 0) {
      return { path: routePath.value, index: currentNavIndex }
    }
    return history.state?.sthRoot
  }

  const mobilePanel = computed({
    get: () => panel.value,
    set(next: MobilePanel | undefined) {
      if (next === panel.value) return
      if (!next) {
        closePanel()
        return
      }
      if (panel.value) {
        history.replaceState({ ...history.state, sthPanel: next }, '', location.href)
      } else {
        const sthRoot = currentRoot()
        currentNavIndex++
        history.pushState({ sthNavIndex: currentNavIndex, sthFrom: routePath.value, sthPanel: next, sthRoot }, '', location.href)
        panelPushed = true
      }
      panel.value = next
    },
  })

  function clearInstantTransition() {
    clearTimeout(skipResetTimer)
    skipResetTimer = undefined
    skipNextTransition.value = false
    delete document.documentElement.dataset.navInstant
  }

  function armInstantTransition() {
    clearTimeout(skipResetTimer)
    skipNextTransition.value = true
    document.documentElement.dataset.navInstant = 'true'
    skipResetTimer = setTimeout(clearInstantTransition, 180)
  }

  function scheduleClearInstantTransition() {
    if (!skipNextTransition.value) return
    clearTimeout(skipResetTimer)
    skipResetTimer = undefined
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        clearInstantTransition()
      })
    })
  }

  function back(fallback: string, backOptions?: BackOptions) {
    if (backOptions?.instant) armInstantTransition()
    if (history.state?.sthFrom) history.back()
    else navigate(fallback, { transition: 'pop', replace: true })
  }

  function inferDirection(toPath: string, explicit?: NavDirection): NavDirection {
    if (explicit) return explicit
    const nextRoute = matchRoute(toPath)
    const prevTab = routeTabOf(route.value)
    const nextTab = routeTabOf(nextRoute)
    if (nextTab === prevTab) {
      const prevDepth = routeDepthOf(route.value)
      const nextDepth = routeDepthOf(nextRoute)
      if (nextDepth > prevDepth) return 'push'
      if (nextDepth < prevDepth) return 'pop'
    }
    return 'lateral'
  }

  function rememberCurrentRoute() {
    const matched = route.value
    if (panel.value || history.state?.sthPanelVisit || matched.name === 'legacy-resource' || matched.name === 'not-found') return
    const tab = routeTabOf(matched)
    // Auxiliary pages keep the last primary workspace selected before entering them.
    // This gives the bottom bar one source of truth for both its highlight and its return target.
    if (matched.name === 'settings' || matched.name === 'tasks' || matched.name === 'more') return
    if (tab === 'today') tabMemory.today = routePath.value === '/' ? '/' : routePath.value
    else if (tab === 'gallery') {
      const url = new URL(routePath.value, 'http://local.invalid')
      for (const key of ['compose', 'image', 'compare', 'branch', 'source']) url.searchParams.delete(key)
      tabMemory.gallery = url.pathname + url.search
    } else if (tab === 'records' || tab === 'projects') tabMemory[tab] = routePath.value
  }

  watch(
    () => routePath.value,
    () => { rememberCurrentRoute() },
    { immediate: true },
  )

  function syncRoute() {
    routePath.value = normalizedCurrentPath()
    panel.value = history.state?.sthPanel
    if (!panel.value) panelPushed = false
    scheduleClearInstantTransition()
  }

  function requestLeave(toPath: string, proceed: () => void) {
    const blocking = blockingGuards(route.value, toPath)
    if (!blocking.length) {
      proceed()
      return
    }
    leaveGuard.value = { proceed, guards: blocking }
  }

  function requestExternalLeave(proceed: () => void) {
    const blocking = allDirtyGuards()
    if (!blocking.length) {
      proceed()
      return
    }
    leaveGuard.value = { proceed, guards: blocking }
  }

  function confirmLeave() {
    const current = leaveGuard.value
    leaveGuard.value = null
    if (!current) return
    discardBlockingGuards(current.guards)
    current.proceed()
  }

  function stayForEdit() {
    setTimeout(() => {
      if (!leaveGuard.value) return
      leaveGuard.value = null
      if (routePath.value !== location.pathname + location.search) {
        const index = readHistoryNavIndex()
        if (index !== undefined && index !== currentNavIndex) history.go(currentNavIndex - index)
        else history.replaceState({ sthNavIndex: currentNavIndex }, '', routePath.value)
      }
    }, 0)
  }

  function navigate(path: string, navOptions?: NavigateOptions) {
    const hash = path.indexOf('#')
    const redirect = resolveSyncRedirect(hash < 0 ? path : path.slice(0, hash))
    const target = redirect ? redirect + (hash < 0 ? '' : path.slice(hash)) : path
    if (target === routePath.value) {
      if (panel.value) closePanel()
      return
    }
    // A pop is a history operation. Never push a new entry while showing a pop animation.
    // Callers with no in-app predecessor use back(fallback), which replaces the direct URL.
    if (navOptions?.transition === 'pop' && !navOptions.replace && !navOptions.popTo) {
      if (history.state?.sthFrom) {
        requestLeave(target, () => {
          navDirection.value = 'pop'
          history.back()
        })
        return
      }
      navOptions = { ...navOptions, replace: true }
    }
    if (navOptions?.popTo) {
      const root = history.state?.sthRoot
      if (root?.path === target && root.index < currentNavIndex) {
        history.go(root.index - currentNavIndex)
        return
      }
      if (history.state?.sthFrom === target) {
        history.back()
        return
      }
    }
    requestLeave(target, () => {
      navDirection.value = inferDirection(target, navOptions?.transition)
      // 侧栏选中后直接进入内容，搜索结果则保留原面板以便继续查找。
      if (navOptions?.replace || navOptions?.popTo || (panel.value === 'history' && target !== '/settings')) {
        const targetRoute = matchRoute(target)
        if (routeDepthOf(targetRoute) === 0) {
          history.replaceState({
            sthNavIndex: currentNavIndex,
            sthRoot: { path: target, index: currentNavIndex },
            sthPanel: undefined,
            sthPanelVisit: panel.value === 'history',
          }, '', target)
        } else {
          history.replaceState({ ...history.state, sthPanel: undefined, sthPanelVisit: panel.value === 'history' }, '', target)
        }
      } else {
        const inheritedRoot = currentRoot()
        currentNavIndex++
        const targetRoute = matchRoute(target)
        const sthRoot = routeDepthOf(targetRoute) === 0
          ? { path: target, index: currentNavIndex }
          : inheritedRoot
        history.pushState({
          sthNavIndex: currentNavIndex, sthFrom: routePath.value, sthRoot, sthPanelVisit: panel.value === 'search',
        }, '', target)
      }
      syncRoute()
    })
  }

  function replace(path: string) {
    const hash = path.indexOf('#')
    const redirect = resolveSyncRedirect(hash < 0 ? path : path.slice(0, hash))
    const target = redirect ? redirect + (hash < 0 ? '' : path.slice(hash)) : path
    navDirection.value = 'lateral'
    history.replaceState({ ...(history.state ?? {}), sthNavIndex: currentNavIndex }, '', target)
    syncRoute()
  }

  function onPopState(event: PopStateEvent) {
    const nextPath = location.pathname + location.search
    if (nextPath === routePath.value) {
      currentNavIndex = readHistoryNavIndex() ?? currentNavIndex
      panel.value = event.state?.sthPanel
      if (!panel.value) panelPushed = false
      scheduleClearInstantTransition()
      return
    }
    requestLeave(nextPath, () => {
      const incomingIndex = typeof (event.state as { sthNavIndex?: unknown } | null)?.sthNavIndex === 'number'
        ? (event.state as { sthNavIndex: number }).sthNavIndex
        : undefined
      if (incomingIndex !== undefined) {
        navDirection.value = incomingIndex < currentNavIndex ? 'pop' : incomingIndex > currentNavIndex ? 'push' : 'lateral'
        currentNavIndex = incomingIndex
      } else {
        navDirection.value = inferDirection(nextPath)
      }
      syncRoute()
    })
  }

  function onInternalNavigate(event: Event) {
    const detail = (event as CustomEvent<{ identified?: boolean }>).detail
    if (detail?.identified) syncRoute()
    else {
      const nextPath = location.pathname + location.search
      requestLeave(nextPath, () => {
        navDirection.value = inferDirection(nextPath)
        syncRoute()
      })
    }
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (hasAnyUnsaved()) event.preventDefault()
  }

  onMounted(() => {
    if (readHistoryNavIndex() === undefined) {
      history.replaceState({ ...(history.state ?? {}), sthNavIndex: currentNavIndex }, '', location.pathname + location.search + location.hash)
    }
    window.addEventListener('popstate', onPopState)
    window.addEventListener('sth:navigate', onInternalNavigate)
    window.addEventListener('beforeunload', onBeforeUnload)
  })

  onUnmounted(() => {
    clearInstantTransition()
    window.removeEventListener('popstate', onPopState)
    window.removeEventListener('sth:navigate', onInternalNavigate)
    window.removeEventListener('beforeunload', onBeforeUnload)
  })

  provideRouter({
    mobilePanel,
    routePath,
    route,
    navDirection,
    skipNextTransition,
    tabMemory,
    navigate,
    replace,
    back,
    openSearch: options.openSearch,
    requestExternalLeave,
  })

  return {
    routePath,
    route,
    navDirection,
    skipNextTransition,
    tabMemory,
    leaveGuard,
    mobilePanel,
    back,
    navigate,
    replace,
    requestExternalLeave,
    confirmLeave,
    stayForEdit,
  }
}
