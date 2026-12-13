import { reactive } from 'vue'
import { subscribeLiveEvents } from '../api/live-events'

export type OriginKind = 'lan' | 'public' | 'local'
export type PreferredOrigin = 'lan' | 'public'

export interface OriginSwitchTarget {
  kind: PreferredOrigin
  origin: string
  label: string
  isDefault: boolean
}

interface OriginsPayload {
  current?: OriginKind
  preferred?: PreferredOrigin
  lanOrigin?: string
  publicOrigin?: string
}

export const ORIGINS = reactive({
  loaded: false,
  current: 'local' as OriginKind,
  preferred: 'lan' as PreferredOrigin,
  lanOrigin: '',
  publicOrigin: '',
  saving: false,
  error: '',
})

let hydrateSeq = 0

export function isAndroidHost(): boolean {
  return typeof window !== 'undefined' && Boolean(window.SthFiles)
}

/** Build a safe same-path URL on the target origin, rejecting credentialed or protocol-relative inputs. */
export function buildSwitchUrl(
  targetOrigin: string,
  loc: Pick<Location, 'pathname' | 'search' | 'hash'>,
): string {
  if (!targetOrigin) return ''
  let parsed: URL
  try {
    parsed = new URL(targetOrigin)
  } catch {
    return ''
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password || parsed.origin !== targetOrigin) {
    return ''
  }
  const rawPath = typeof loc.pathname === 'string' ? loc.pathname : '/'
  const pathname = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath : '/'
  try {
    const next = new URL(`${pathname}${loc.search ?? ''}${loc.hash ?? ''}`, targetOrigin)
    return next.origin === targetOrigin ? next.href : ''
  } catch {
    return ''
  }
}

export function resolveSwitchTarget(
  state: { current: OriginKind; preferred: PreferredOrigin; lanOrigin: string; publicOrigin: string },
  android = isAndroidHost(),
): OriginSwitchTarget | null {
  if (android) return null
  const asTarget = (kind: PreferredOrigin, origin: string): OriginSwitchTarget => ({
    kind,
    origin,
    label: kind === 'lan' ? '切到局域网' : '切到公网',
    isDefault: state.preferred === kind,
  })
  if (state.current === 'public') return state.lanOrigin ? asTarget('lan', state.lanOrigin) : null
  if (state.current === 'lan') return state.publicOrigin ? asTarget('public', state.publicOrigin) : null
  if (state.preferred === 'lan' && state.lanOrigin) return asTarget('lan', state.lanOrigin)
  if (state.preferred === 'public' && state.publicOrigin) return asTarget('public', state.publicOrigin)
  if (state.lanOrigin) return asTarget('lan', state.lanOrigin)
  if (state.publicOrigin) return asTarget('public', state.publicOrigin)
  return null
}

function applyOrigins(payload: OriginsPayload) {
  ORIGINS.current = payload.current === 'lan' || payload.current === 'public' ? payload.current : 'local'
  ORIGINS.preferred = payload.preferred === 'public' ? 'public' : 'lan'
  ORIGINS.lanOrigin = typeof payload.lanOrigin === 'string' ? payload.lanOrigin : ''
  ORIGINS.publicOrigin = typeof payload.publicOrigin === 'string' ? payload.publicOrigin : ''
  ORIGINS.loaded = true
}

export function resetOrigins() {
  hydrateSeq++
  ORIGINS.loaded = false
  ORIGINS.current = 'local'
  ORIGINS.preferred = 'lan'
  ORIGINS.lanOrigin = ''
  ORIGINS.publicOrigin = ''
  ORIGINS.saving = false
  ORIGINS.error = ''
}

export async function hydrateOrigins(): Promise<void> {
  if (typeof fetch !== 'function') return
  const mine = ++hydrateSeq
  try {
    const res = await fetch('/api/web/origins', {
      headers: { 'x-sth-web-client': 'browser' },
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!res.ok || mine !== hydrateSeq) return
    const payload = (await res.json()) as OriginsPayload
    if (mine !== hydrateSeq) return
    applyOrigins(payload)
  } catch {
    /* Ignore offline or unauthenticated probe failures. */
  }
}

export async function setPreferredOrigin(preferred: PreferredOrigin): Promise<boolean> {
  if (ORIGINS.saving || ORIGINS.preferred === preferred) return ORIGINS.preferred === preferred
  if (typeof fetch !== 'function') return false
  const previous = ORIGINS.preferred
  const baselineSeq = ++hydrateSeq
  ORIGINS.saving = true
  ORIGINS.error = ''
  ORIGINS.preferred = preferred
  try {
    const res = await fetch('/api/web/origins', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-sth-web-client': 'browser' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ preferred }),
    })
    const body = (await res.json().catch(() => undefined)) as (OriginsPayload & { message?: string }) | undefined
    if (!res.ok || !body) {
      if (baselineSeq === hydrateSeq) ORIGINS.preferred = previous
      ORIGINS.error = body?.message ?? '保存默认入口失败，请稍后重试。'
      return false
    }
    if (baselineSeq === hydrateSeq) applyOrigins(body)
    return true
  } catch {
    if (baselineSeq === hydrateSeq) ORIGINS.preferred = previous
    ORIGINS.error = '网络没有响应，默认入口未保存。'
    return false
  } finally {
    ORIGINS.saving = false
  }
}

export function switchToOrigin(
  kind: PreferredOrigin,
  requestLeave?: (proceed: () => void) => void,
  assign: (url: string) => void = url => window.location.assign(url),
): boolean {
  const targetOrigin = kind === 'lan' ? ORIGINS.lanOrigin : ORIGINS.publicOrigin
  const url = buildSwitchUrl(targetOrigin, window.location)
  if (!url) return false
  const go = () => assign(url)
  if (requestLeave) requestLeave(go)
  else go()
  return true
}

subscribeLiveEvents(event => {
  if (event.type === 'preferences' && ORIGINS.loaded) {
    void hydrateOrigins()
  }
})
