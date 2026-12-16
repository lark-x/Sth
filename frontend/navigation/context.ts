// 强类型路由上下文：替代字符串 inject('navigate' | 'routePath' | ...)，在孤立测试挂载时提供安全的浏览器历史回退。
import { computed, inject, provide, reactive, ref, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import { matchRoute, type MatchedRoute, type PrimaryTab } from '../router'

export type NavDirection = 'lateral' | 'push' | 'pop'

export interface NavigateOptions {
  transition?: NavDirection
}

export interface RouterContext {
  routePath: Readonly<Ref<string>>
  route: ComputedRef<MatchedRoute>
  navDirection: Readonly<Ref<NavDirection>>
  tabMemory: Readonly<Record<PrimaryTab, string>>
  navigate: (path: string, options?: NavigateOptions) => void
  replace: (path: string) => void
  openSearch: () => void
  requestExternalLeave?: (proceed: () => void) => void
}

export const ROUTER_KEY: InjectionKey<RouterContext> = Symbol('sth-router')

export type ProvideRouterInput = Omit<RouterContext, 'navDirection' | 'tabMemory'> &
  Partial<Pick<RouterContext, 'navDirection' | 'tabMemory'>>

export function provideRouter(ctx: ProvideRouterInput): void {
  provide(ROUTER_KEY, {
    navDirection: ref<NavDirection>('lateral'),
    tabMemory: reactive<Record<PrimaryTab, string>>({
      today: '/',
      records: '/diaries',
      projects: '',
      more: '/jobs',
    }),
    ...ctx,
  })
}

export function createFallbackRouter(): RouterContext {
  const readCurrent = () => `${location.pathname}${location.search}`
  const routePath = ref(readCurrent())
  const route = computed(() => matchRoute(routePath.value))
  const navDirection = ref<NavDirection>('lateral')
  const tabMemory = reactive<Record<PrimaryTab, string>>({
    today: '/',
    records: '/diaries',
    projects: '',
    more: '/jobs',
  })
  return {
    routePath,
    route,
    navDirection,
    tabMemory,
    navigate(path: string, options?: NavigateOptions) {
      navDirection.value = options?.transition ?? 'lateral'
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
