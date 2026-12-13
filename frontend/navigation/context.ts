// 强类型路由上下文：替代字符串 inject('navigate' | 'routePath' | ...)，在孤立测试挂载时提供安全的浏览器历史回退。
import { computed, inject, provide, ref, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import { matchRoute, type MatchedRoute } from '../router'

export interface RouterContext {
  routePath: Readonly<Ref<string>>
  route: ComputedRef<MatchedRoute>
  navigate: (path: string) => void
  replace: (path: string) => void
  openSearch: () => void
  requestExternalLeave?: (proceed: () => void) => void
}

export const ROUTER_KEY: InjectionKey<RouterContext> = Symbol('sth-router')

export function provideRouter(ctx: RouterContext): void {
  provide(ROUTER_KEY, ctx)
}

export function createFallbackRouter(): RouterContext {
  const readCurrent = () => `${location.pathname}${location.search}`
  const routePath = ref(readCurrent())
  const route = computed(() => matchRoute(routePath.value))
  return {
    routePath,
    route,
    navigate(path: string) {
      history.pushState(null, '', path)
      routePath.value = readCurrent()
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    replace(path: string) {
      history.replaceState(history.state, '', path)
      routePath.value = readCurrent()
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    openSearch() {},
    requestExternalLeave(proceed: () => void) {
      proceed()
    },
  }
}

export function useRouter(): RouterContext {
  return inject(ROUTER_KEY, null) ?? createFallbackRouter()
}
