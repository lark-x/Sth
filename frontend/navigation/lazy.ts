// 统一的路由级异步组件包装器：带延迟加载占位与超时/网络失败兜底，并提供可幂等的意图预取能力。
import { defineAsyncComponent, type AsyncComponentLoader, type Component } from 'vue'
import RouteLoading from '../components/RouteLoading.vue'
import RouteLoadError from '../components/RouteLoadError.vue'

const prefetchedLoaders = new WeakSet<() => Promise<unknown>>()

export function prefetchView(loader: () => Promise<unknown>): void {
  if (prefetchedLoaders.has(loader)) return
  prefetchedLoaders.add(loader)
  void Promise.resolve()
    .then(() => loader())
    .catch(() => {
      prefetchedLoaders.delete(loader)
    })
}

export function lazyView<T extends Component>(loader: AsyncComponentLoader<T>) {
  return defineAsyncComponent({
    loader,
    loadingComponent: RouteLoading,
    errorComponent: RouteLoadError,
    delay: 150,
    timeout: 20_000,
  })
}
