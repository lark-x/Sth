// 路由离开守卫注册表：各写入 store 就地注册脏状态检测与丢弃逻辑，避免根壳反向耦合业务模块。
import type { MatchedRoute } from '../router'

export interface LeaveGuard {
  id: string
  isDirty: () => boolean
  discard: () => void
  allowTransition?: (from: MatchedRoute, toPath: string) => boolean
}

const guards = new Map<string, LeaveGuard>()

/** 注册离开守卫；按 id 幂等覆盖，返回注销函数。 */
export function registerLeaveGuard(guard: LeaveGuard): () => void {
  guards.set(guard.id, guard)
  return () => {
    if (guards.get(guard.id) === guard) guards.delete(guard.id)
  }
}

/** 是否有任一守卫存在未保存改动（用于 beforeunload）。 */
export function hasAnyUnsaved(): boolean {
  for (const guard of guards.values()) {
    if (guard.isDirty()) return true
  }
  return false
}

/** 返回所有存在未保存改动的守卫（用于外部跳转等会销毁当前应用的导航）。 */
export function allDirtyGuards(): LeaveGuard[] {
  const dirty: LeaveGuard[] = []
  for (const guard of guards.values()) {
    if (guard.isDirty()) dirty.push(guard)
  }
  return dirty
}

/** 返回在当前路由切出时应当拦截的守卫列表。 */
export function blockingGuards(from: MatchedRoute, toPath: string): LeaveGuard[] {
  const blocked: LeaveGuard[] = []
  for (const guard of guards.values()) {
    if (guard.isDirty() && !guard.allowTransition?.(from, toPath)) blocked.push(guard)
  }
  return blocked
}

/** 丢弃所有阻塞导航的草稿状态。 */
export function discardBlockingGuards(blocked: LeaveGuard[]): void {
  for (const guard of blocked) guard.discard()
}

/** 仅供单元测试重置全局守卫状态。 */
export function _resetLeaveGuardsForTest(): void {
  guards.clear()
}
