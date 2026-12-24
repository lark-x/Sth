// 强类型路由上下文：替代字符串 inject('navigate' | 'routePath' | ...)，在孤立测试挂载时提供安全的浏览器历史回退。
import { computed, inject, provide, reactive, ref, type ComputedRef, type InjectionKey, type Ref, type WritableComputedRef } from 'vue'
import { matchRoute, type MatchedRoute, type PrimaryTab } from '../router'

export type NavDirection = 'lateral' | 'push' | 'pop'

export interface NavigateOptions {
  transition?: NavDirection
  replace?: boolean
  popTo?: boolean
}

export interface BackOptions {
  instant?: boolean
}

export type MobilePanel = 'search' | 'history' | 'reading' | 'record' | 'recent' | 'versions' | 'models' | 'art-settings' | 'scene-settings' | 'quick-note'

export interface RouterContext {
  mobilePanel?: WritableComputedRef<MobilePanel | undefined>
  routePath: Readonly<Ref<string>>
  route: ComputedRef<MatchedRoute>
  navDirection: Readonly<Ref<NavDirection>>
  skipNextTransition: Readonly<Ref<boolean>>
  tabMemory: Readonly<Record<PrimaryTab, string>>
  navigate: (path: string, options?: NavigateOptions) => void
  back: (fallback: string, options?: BackOptions) => void
  replace: (path: string) => void
  openSearch: () => void
  requestExternalLeave?: (proceed: () => void) => void
}

export const ROUTER_KEY: InjectionKey<RouterContext> = Symbol('sth-router')

export type ProvideRouterInput = Omit<RouterContext, 'navDirection' | 'skipNextTransition' | 'tabMemory' | 'back'> &
  Partial<Pick<RouterContext, 'navDirection' | 'skipNextTransition' | 'tabMemory' | 'back'>>

export function provideRouter(ctx: ProvideRouterInput): void {
  provide(ROUTER_KEY, {
    navDirection: ref<NavDirection>('lateral'),
    skipNextTransition: ref(false),
    tabMemory: reactive<Record<PrimaryTab, string>>({
      today: '/',
      records: '/diaries',
      projects: '',
      gallery: '/gallery',
      more: '/jobs',
    }),
    back: ctx.replace,
    ...ctx,
  })
}

export function createFallbackRouter(): RouterContext {
  const readCurrent = () => `${location.pathname}${location.search}`
  const routePath = ref(readCurrent())
  const route = computed(() => matchRoute(routePath.value))
  const navDirection = ref<NavDirection>('lateral')
  const skipNextTransition = ref(false)
  const tabMemory = reactive<Record<PrimaryTab, string>>({
    today: '/',
    records: '/diaries',
    projects: '',
    gallery: '/gallery',
    more: '/jobs',
  })
  function replace(path: string) {
    history.replaceState(history.state, '', path)
    routePath.value = readCurrent()
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
  return {
    routePath,
    route,
    navDirection,
    skipNextTransition,
    tabMemory,
    navigate(path: string, options?: NavigateOptions) {
      navDirection.value = options?.transition ?? 'lateral'
      history.pushState(null, '', path)
      routePath.value = readCurrent()
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    replace,
    back: replace,
    openSearch() {},
    requestExternalLeave(proceed: () => void) {
      proceed()
    },
  }
}

export function useMobilePanel(name: MobilePanel) {
  const { mobilePanel } = useRouter()
  if (!mobilePanel) return ref(false)
  return computed({
    get: () => mobilePanel.value === name,
    set(open: boolean) {
      if (open) mobilePanel.value = name
      else if (mobilePanel.value === name) mobilePanel.value = undefined
    },
  })
}

export function useRouter(): RouterContext {
  return inject(ROUTER_KEY, null) ?? createFallbackRouter()
}
