import { reactive, watch } from 'vue'
import { subscribeLiveEvents } from '../api/live-events'
import { workbenchHref } from '../router'
import { PROJECTS } from '../settings/projects'

const key = 'sth.reader.v1'
function read(k: string) {
  try { return localStorage.getItem(k) ?? '' } catch { return '' }
}
function store(k: string, v: string) {
  try { localStorage.setItem(k, v) } catch { /* Session-only in restricted browsers. */ }
}
export const THEME_META_COLORS: Record<string, string> = {
  day: '#f5f4ee',
  night: '#1c1b18',
}

export const THEME_GROUPED_META_COLORS: Record<string, string> = {
  day: '#f5f4ee',
  night: '#1c1b18',
}

export function syncThemeMeta(theme: string, surface?: 'paper' | 'grouped') {
  if (typeof document === 'undefined') return
  const resolved = surface ?? (document.documentElement.dataset.mobileSurface === 'grouped' ? 'grouped' : 'paper')
  const palette = resolved === 'grouped' ? THEME_GROUPED_META_COLORS : THEME_META_COLORS
  const color = palette[theme] ?? palette.day
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color)
  document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', theme === 'night' ? 'black' : 'default')
  const native = (window as { SthNative?: { postMessage: (data: string) => void } }).SthNative
  if (native?.postMessage) {
    try {
      native.postMessage(JSON.stringify({ type: 'theme', theme, color }))
    } catch { /* Ignore native bridge errors */ }
  }
}

export const themes = { day: '浅色', night: '深色' }
export const densities = { compact: '紧凑', comfortable: '舒展' }
export const sizes = { small: '小', normal: '标准', large: '大', xl: '特大' }
export const measures = { short: '窄', normal: '标准', wide: '宽' }
export const spacing = { compact: '紧凑', normal: '标准', relaxed: '舒展' }
export const themeOptions = Object.entries(themes).map(([value, label]) => ({ value, label }))
export const densityOptions = Object.entries(densities).map(([value, label]) => ({ value, label }))
export const sizeOptions = Object.entries(sizes).map(([value, label]) => ({ value, label }))
export const spacingOptions = Object.entries(spacing).map(([value, label]) => ({ value, label }))
export const measureOptions = Object.entries(measures).map(([value, label]) => ({ value, label }))
const options = { theme: themes, density: densities, size: sizes, measure: measures, spacing }
type ReaderField = keyof typeof options
export function normalizeReaderValue(field: ReaderField, val: unknown): string | undefined {
  if (field === 'theme' && val === 'book') return 'day'
  if (typeof val === 'string' && Object.hasOwn(options[field], val)) return val
  return undefined
}
export const reader = reactive({ theme: 'day', density: 'compact', size: 'normal', measure: 'normal', spacing: 'normal' })
const syncedReader = { ...reader }

let syncEnabled = false
let hydrating = false
const localTouched = {
  reader: new Set<ReaderField>(),
  resumeScenes: new Set<string>(),
  covers: new Set<string>(),
}
const pendingPatch: {
  reader: Partial<Record<ReaderField, string>>
  resumeScenes: Record<string, string>
  covers: Record<string, string>
} = {
  reader: {},
  resumeScenes: {},
  covers: {},
}
let syncQueued = false

function flushSync() {
  syncQueued = false
  if (!syncEnabled) return
  const payload: Record<string, unknown> = {}
  if (Object.keys(pendingPatch.reader).length) payload.reader = { ...pendingPatch.reader }
  if (Object.keys(pendingPatch.resumeScenes).length) payload.resumeScenes = { ...pendingPatch.resumeScenes }
  if (Object.keys(pendingPatch.covers).length) payload.covers = { ...pendingPatch.covers }
  pendingPatch.reader = {}
  pendingPatch.resumeScenes = {}
  pendingPatch.covers = {}
  if (!Object.keys(payload).length || typeof fetch !== 'function') return
  void fetch('/api/web/preferences', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-sth-web-client': 'browser' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => { /* Keep localStorage state if server sync fails or session expired. */ })
}

function scheduleSync() {
  if (!syncEnabled || syncQueued) return
  syncQueued = true
  queueMicrotask(flushSync)
}

try {
  const saved = JSON.parse(read(key))
  for (const k of Object.keys(options) as ReaderField[]) {
    const normalized = normalizeReaderValue(k, saved[k])
    if (normalized) {
      reader[k] = normalized
      syncedReader[k] = normalized
    }
  }
} catch { /* Invalid preferences use the defaults. */ }

let themeTimer: ReturnType<typeof setTimeout> | undefined

watch(
  reader,
  (_next, prev) => {
    if (!Object.hasOwn(themes, reader.theme)) {
      reader.theme = 'day'
    }
    const prevTheme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : undefined
    if (prev && prevTheme && prevTheme !== reader.theme && typeof document !== 'undefined') {
      document.documentElement.classList.add('theme-transitioning')
      clearTimeout(themeTimer)
      themeTimer = setTimeout(() => {
        document.documentElement.classList.remove('theme-transitioning')
      }, 260)
    }
    Object.assign(document.documentElement.dataset, reader)
    document.documentElement.classList.toggle('dark', reader.theme === 'night')
    syncThemeMeta(reader.theme)
    store(key, JSON.stringify(reader))
    if (hydrating || !syncEnabled) return
    let changed = false
    for (const k of Object.keys(options) as ReaderField[]) {
      if (reader[k] !== syncedReader[k]) {
        syncedReader[k] = reader[k]
        localTouched.reader.add(k)
        pendingPatch.reader[k] = reader[k]
        changed = true
      }
    }
    if (changed) scheduleSync()
  },
  { immediate: true, flush: 'sync' },
)

const local = reactive(new Map<string, string>())
function value(k: string) { return local.get(k) ?? read(k) }
function remember(k: string, v: string) { local.set(k, v); store(k, v) }
const coverKey = (id: string) => 'sth.cover.v1.' + id
export const chooseCover = (id: string, assetId: string) => {
  remember(coverKey(id), assetId)
  if (!hydrating && syncEnabled && id) {
    localTouched.covers.add(id)
    pendingPatch.covers[id] = assetId
    scheduleSync()
  }
}
export function coverFor(id: string) {
  const profile = PROJECTS.profiles[id]
  return value(coverKey(id)) || (profile?.resolvedStyleBible ?? profile?.styleBible)?.masterAssetIds?.[0]
}
const placeKey = (id: string) => 'sth.scene.v1.' + id
export function rememberScene(id: string, sceneId: string) {
  if (value(placeKey(id)) === sceneId && serverResumeIds.has(id) && !localTouched.resumeScenes.has(id)) {
    remember(placeKey(id), sceneId)
    return
  }
  remember(placeKey(id), sceneId)
  if (!hydrating && syncEnabled && id && sceneId) {
    serverResumeIds.add(id)
    localTouched.resumeScenes.add(id)
    pendingPatch.resumeScenes[id] = sceneId
    scheduleSync()
  }
}
export function resumeSceneId(id: string) {
  return value(placeKey(id))
}
export function resumeHref(id: string) {
  const scene = resumeSceneId(id)
  return scene ? workbenchHref(id, 'story', { resourceKind: 'scene', resourceId: scene }) : ''
}

interface ServerPreferences {
  reader?: Partial<Record<ReaderField, string>>
  resumeScenes?: Record<string, string>
  covers?: Record<string, string>
}

const serverCoverIds = new Set<string>()
const serverResumeIds = new Set<string>()

export async function hydratePreferences(forceFromServer = false): Promise<void> {
  syncEnabled = true
  if (typeof fetch !== 'function') return
  try {
    const res = await fetch('/api/web/preferences', {
      headers: { 'x-sth-web-client': 'browser' },
    })
    if (!res.ok) return
    const data = (await res.json()) as ServerPreferences
    hydrating = true
    try {
      if (data.reader) {
        for (const k of Object.keys(options) as ReaderField[]) {
          const val = normalizeReaderValue(k, data.reader[k])
          if (!val) continue
          if (!forceFromServer && localTouched.reader.has(k)) continue
          reader[k] = val
          syncedReader[k] = val
        }
      }
      if (data.resumeScenes) {
        for (const [id, sceneId] of Object.entries(data.resumeScenes)) {
          if (typeof sceneId !== 'string' || !sceneId) continue
          serverResumeIds.add(id)
          if (!forceFromServer && localTouched.resumeScenes.has(id)) continue
          if (value(placeKey(id)) !== sceneId) remember(placeKey(id), sceneId)
        }
        if (forceFromServer) {
          for (const id of [...serverResumeIds]) {
            if (!Object.hasOwn(data.resumeScenes, id)) {
              serverResumeIds.delete(id)
              remember(placeKey(id), '')
            }
          }
        }
      }
      if (data.covers) {
        for (const [id, assetId] of Object.entries(data.covers)) {
          if (typeof assetId !== 'string' || !assetId) continue
          serverCoverIds.add(id)
          if (!forceFromServer && localTouched.covers.has(id)) continue
          if (value(coverKey(id)) !== assetId) remember(coverKey(id), assetId)
        }
        if (forceFromServer) {
          for (const id of [...serverCoverIds]) {
            if (!Object.hasOwn(data.covers, id)) {
              serverCoverIds.delete(id)
              remember(coverKey(id), '')
            }
          }
        }
      }
    } finally {
      hydrating = false
    }
  } catch {
    /* Offline or unauthenticated startup retains localStorage values. */
  }
}

subscribeLiveEvents(event => {
  if (event.type === 'preferences' && syncEnabled) {
    void hydratePreferences(true)
  }
})
