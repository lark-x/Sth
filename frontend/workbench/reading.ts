import { reactive, watch } from 'vue'
import { workbenchHref } from '../router'
import { PROJECTS } from '../settings/projects'

const key = 'sth.reader.v1'
function read(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Session-only in restricted browsers. */ }
}
export const themes = { day: '浅色', night: '深色', book: '阅读' }
export const sizes = { small: '小', normal: '标准', large: '大', xl: '特大' }
export const measures = { short: '窄', normal: '标准', wide: '宽' }
export const spacing = { compact: '紧凑', normal: '标准', relaxed: '舒展' }
const options = { theme: themes, size: sizes, measure: measures, spacing }
export const reader = reactive({ theme: 'day', size: 'normal', measure: 'normal', spacing: 'normal' })
try {
  const saved = JSON.parse(read(key))
  for (const k of Object.keys(options) as (keyof typeof options)[]) {
    if (typeof saved[k] === 'string' && Object.hasOwn(options[k], saved[k])) reader[k] = saved[k]
  }
} catch { /* Invalid preferences use the defaults. */ }
watch(reader, () => {
  Object.assign(document.documentElement.dataset, reader)
  store(key, JSON.stringify(reader))
}, { immediate: true })
const local = reactive(new Map<string, string>())
function value(k: string) { return local.get(k) ?? read(k) }
function remember(k: string, v: string) { local.set(k, v); store(k, v) }
const coverKey = (id: string) => 'sth.cover.v1.' + id
export const chooseCover = (id: string, assetId: string) => remember(coverKey(id), assetId)
export function coverFor(id: string) {
  const profile = PROJECTS.profiles[id]
  return value(coverKey(id)) || (profile?.resolvedStyleBible ?? profile?.styleBible)?.masterAssetIds?.[0]
}
const placeKey = (id: string) => 'sth.scene.v1.' + id
export function rememberScene(id: string, sceneId: string) { remember(placeKey(id), sceneId) }
export function resumeHref(id: string) {
  const scene = value(placeKey(id))
  return scene ? workbenchHref(id, 'story', { resourceKind: 'scene', resourceId: scene }) : ''
}
