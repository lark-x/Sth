import { reactive } from 'vue'
import { invalidateQueryCache } from '../api/query-cache'
import { clearAllOfflineNotes, clearAllSnapshots } from '../lib/local-cache'
import { resetOfflineNotesState } from '../lib/offline-notes'

export type WebAuthMode = 'local' | 'session' | 'basic' | 'none'
type SessionStatus = { authRequired: boolean; authenticated: boolean; mode: WebAuthMode }

export const AUTH = reactive({
  ready: false,
  authRequired: false,
  authenticated: false,
  mode: 'none' as WebAuthMode,
  expired: false,
  busy: false,
  error: '',
})

let initialization: Promise<void> | undefined

export function initializeAuth(): Promise<void> {
  initialization ??= fetch('/api/web/session', { credentials: 'same-origin', cache: 'no-store' })
    .then(async response => {
      if (!response.ok) throw new Error('Session status unavailable')
      applyStatus(await response.json() as SessionStatus)
    })
    .catch(() => {
      AUTH.authRequired = true
      AUTH.authenticated = false
      AUTH.mode = 'none'
    })
    .finally(() => { AUTH.ready = true })
  return initialization
}

function applyStatus(status: SessionStatus) {
  AUTH.authRequired = status.authRequired
  AUTH.authenticated = status.authenticated
  AUTH.mode = status.mode
  if (status.authenticated) {
    AUTH.expired = false
    AUTH.error = ''
  }
}

export function expireAuth() {
  AUTH.authenticated = false
  AUTH.mode = 'none'
  AUTH.expired = true
  AUTH.error = ''
  invalidateQueryCache()
  void clearAllSnapshots()
}

export async function login(password: string): Promise<boolean> {
  AUTH.busy = true
  AUTH.error = ''
  try {
    const response = await fetch('/api/web/session/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ password }),
    })
    const value = await response.json().catch(() => undefined) as { code?: string; message?: string; authenticated?: boolean; mode?: WebAuthMode } | undefined
    if (!response.ok || !value?.authenticated) {
      AUTH.error = value?.code === 'login_rate_limited' ? '尝试次数过多，请稍后再试。'
        : response.status === 401 ? '密码不正确，请重试。'
          : value?.message ?? '登录没有完成，请检查连接后重试。'
      return false
    }
    AUTH.authRequired = true
    AUTH.authenticated = true
    AUTH.mode = value.mode ?? 'session'
    AUTH.expired = false
    AUTH.error = ''
    return true
  } catch {
    AUTH.error = '工作区连接失败，请检查网络后重试。'
    return false
  } finally { AUTH.busy = false }
}

export async function logout() {
  AUTH.busy = true
  try {
    const response = await fetch('/api/web/session/logout', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
    })
    if (!response.ok) {
      AUTH.error = '退出请求未确认，请检查连接后重试。'
      return
    }
    resetOfflineNotesState()
    await Promise.all([clearAllSnapshots(), clearAllOfflineNotes()])
    expireAuth()
  } catch {
    AUTH.error = '退出请求未确认，请检查连接后重试。'
  } finally {
    AUTH.busy = false
  }
}
