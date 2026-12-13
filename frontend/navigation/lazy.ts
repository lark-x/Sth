// 统一的路由级异步组件包装器：带延迟加载占位与超时/网络失败兜底。
import { defineAsyncComponent, type AsyncComponentLoader, type Component } from 'vue'
import RouteLoading from '../components/RouteLoading.vue'
import RouteLoadError from '../components/RouteLoadError.vue'

export function lazyView<T extends Component>(loader: AsyncComponentLoader<T>) {
  return defineAsyncComponent({
    loader,
    loadingComponent: RouteLoading,
    errorComponent: RouteLoadError,
    delay: 150,
    timeout: 20_000,
  })
}
