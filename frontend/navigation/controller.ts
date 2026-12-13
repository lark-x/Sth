// 应用级路由控制器：维护地址同步、同步旧链接重定向、PopState/SthNavigate/BeforeUnload 与离开确认守卫。
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { matchRoute, resolveSyncRedirect } from '../router'
import { provideRouter } from './context'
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

export function useAppRouter(options: { openSearch: () => void }) {
  const routePath = ref(normalizedCurrentPath())
  const route = computed(() => matchRoute(routePath.value))
  const leaveGuard = ref<{ proceed: () => void; guards: LeaveGuard[] } | null>(null)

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
        history.pushState(null, '', routePath.value)
      }
    }, 0)
  }

  function navigate(path: string) {
    const hash = path.indexOf('#')
    const redirect = resolveSyncRedirect(hash < 0 ? path : path.slice(0, hash))
    const target = redirect ? redirect + (hash < 0 ? '' : path.slice(hash)) : path
    requestLeave(target, () => {
      history.pushState(null, '', target)
      syncRoute()
    })
  }

  function replace(path: string) {
    const hash = path.indexOf('#')
    const redirect = resolveSyncRedirect(hash < 0 ? path : path.slice(0, hash))
    const target = redirect ? redirect + (hash < 0 ? '' : path.slice(hash)) : path
    history.replaceState(history.state, '', target)
    syncRoute()
  }

  function onPopState() {
    requestLeave(location.pathname + location.search, () => {
      syncRoute()
    })
  }

  function onInternalNavigate(event: Event) {
    const detail = (event as CustomEvent<{ identified?: boolean }>).detail
    if (detail?.identified) syncRoute()
    else requestLeave(location.pathname + location.search, syncRoute)
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (hasAnyUnsaved()) event.preventDefault()
  }

  onMounted(() => {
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
    navigate,
    replace,
    openSearch: options.openSearch,
    requestExternalLeave,
  })

  return {
    routePath,
    route,
    leaveGuard,
    navigate,
    replace,
    requestExternalLeave,
    confirmLeave,
    stayForEdit,
  }
}
