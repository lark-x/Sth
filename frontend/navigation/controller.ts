// 应用级路由控制器：维护地址同步、方向感知、Tab 路由记忆、同步旧链接重定向与离开确认守卫。
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { matchRoute, resolveSyncRedirect, routeDepthOf, routeTabOf, type PrimaryTab } from '../router'
import { provideRouter, type NavDirection, type NavigateOptions } from './context'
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
  const tabMemory = reactive<Record<PrimaryTab, string>>({
    today: '/',
    records: '/diaries',
    projects: '',
    more: '/jobs',
  })
  const leaveGuard = ref<{ proceed: () => void; guards: LeaveGuard[] } | null>(null)
  let currentNavIndex = readHistoryNavIndex() ?? 0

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
    if (matched.name === 'legacy-resource' || matched.name === 'not-found') return
    const tab = routeTabOf(matched)
    if (tab === 'today') tabMemory.today = '/'
    else tabMemory[tab] = routePath.value
  }

  watch(
    () => routePath.value,
    () => { rememberCurrentRoute() },
    { immediate: true },
  )

  function syncRoute() {
    routePath.value = normalizedCurrentPath()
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
        history.pushState({ sthNavIndex: currentNavIndex }, '', routePath.value)
      }
    }, 0)
  }

  function navigate(path: string, navOptions?: NavigateOptions) {
    const hash = path.indexOf('#')
    const redirect = resolveSyncRedirect(hash < 0 ? path : path.slice(0, hash))
    const target = redirect ? redirect + (hash < 0 ? '' : path.slice(hash)) : path
    requestLeave(target, () => {
      navDirection.value = inferDirection(target, navOptions?.transition)
      currentNavIndex += 1
      history.pushState({ sthNavIndex: currentNavIndex }, '', target)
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
    window.removeEventListener('popstate', onPopState)
    window.removeEventListener('sth:navigate', onInternalNavigate)
    window.removeEventListener('beforeunload', onBeforeUnload)
  })

  provideRouter({
    routePath,
    route,
    navDirection,
    tabMemory,
    navigate,
    replace,
    openSearch: options.openSearch,
    requestExternalLeave,
  })

  return {
    routePath,
    route,
    navDirection,
    tabMemory,
    leaveGuard,
    navigate,
    replace,
    requestExternalLeave,
    confirmLeave,
    stayForEdit,
  }
}
