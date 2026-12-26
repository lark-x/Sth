import { computed, nextTick, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { workbenchHref } from '../router'
import { STUDIO_SHELL } from './studio-state'

type Kind = 'project' | 'scene' | 'diary' | 'character' | 'entity' | 'story' | 'question' | 'art'
interface Content {
  kind: Kind
  id: string
  title: string
  projectId?: string
  draftId?: string
  branchId?: string
}
export interface Visit extends Content {
  time: number
  alias?: string
  pinned?: boolean
  scroll?: number
  paragraph?: { index: number; offset: number }
}

const history = useLocalStorage<Visit[]>('sth.visits.v1', [], { flush: 'sync' })
export const currentVisit = ref('')
export const visitKey = (item: Content) => item.kind + ':' + item.id
export const visits = computed(() => Array.isArray(history.value) ? history.value.filter(item =>
  item && typeof item.id === 'string' && item.id && typeof item.title === 'string' && Number.isFinite(item.time) && visitHref(item),
) : [])

export function visitHref(item: Content) {
  const id = encodeURIComponent(item.id)
  switch (item.kind) {
    case 'art': return '/gallery?compose=&branch=' + encodeURIComponent(item.branchId || item.id)
    case 'diary': return '/diaries/' + id
    case 'project': return workbenchHref(item.id, 'story')
    case 'story': return '/research/stories/' + id
    case 'question': return '/research/questions/' + id
    case 'scene': return item.projectId && workbenchHref(item.projectId, 'story', item.draftId
      ? { resourceKind: 'draft', resourceId: item.draftId, sceneId: item.id }
      : { resourceKind: 'scene', resourceId: item.id })
    case 'character':
    case 'entity': return item.projectId && workbenchHref(item.projectId, 'cast', { resourceKind: item.kind, resourceId: item.id })
    default: return ''
  }
}

export function forgetVisit(item: Visit) {
  history.value = visits.value.filter(row =>
    visitKey(row) !== visitKey(item) &&
    !(item.kind === 'art' && item.branchId && row.kind === 'art' && !row.branchId && row.id === item.branchId))
}

export function rememberVisit(item: Content) {
  const key = visitKey(item)
  const isLegacyArt = (row: Visit) =>
    item.kind === 'art' && row.kind === 'art' && !!item.branchId && !row.branchId && row.id === item.branchId
  const old = visits.value.find(row => visitKey(row) === key)
  const legacy = visits.value.find(isLegacyArt)
  const others = visits.value.filter(row => visitKey(row) !== key && !isLegacyArt(row))
  const latest = {
    ...item,
    alias: old?.alias ?? legacy?.alias,
    pinned: old?.pinned || legacy?.pinned,
    scroll: old?.draftId === item.draftId ? old?.scroll ?? legacy?.scroll : undefined,
    paragraph: old?.draftId === item.draftId ? old?.paragraph : undefined,
    time: Date.now(),
  }
  history.value = [latest, ...others.filter((row, i) => row.pinned || i < 99)]
}

// Register only loaded content. In-place saves update its label without reordering or restoring a removed row.
export function useVisit(content: MaybeRefOrGetter<Content | undefined>, paper?: Ref<HTMLElement | null | undefined>) {
  const active = computed(() => STUDIO_SHELL.desktop ? undefined : toValue(content))
  watch(() => active.value && visitKey(active.value), (key, _, onCleanup) => {
    if (!key || !active.value) return
    rememberVisit(active.value)
    currentVisit.value = key
    const entry = () => visits.value.find(row => visitKey(row) === key)
    let cancelled = false
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    let currentEl: HTMLElement | null | undefined
    const target = Math.max(0, entry()?.scroll ?? 0)
    const anchor = entry()?.paragraph
    const prose = () => currentEl?.querySelector('[data-story-prose-wrap] .prose-sth')
    let saveTimer: ReturnType<typeof setTimeout> | undefined
    function savePosition() {
      clearTimeout(saveTimer)
      const row = entry()
      if (!settled || !currentEl || !row || !currentEl.clientHeight) return
      const body = prose()
      if (row.kind === 'scene' && !body) return
      const scroll = currentEl.scrollTop
      const top = currentEl.getBoundingClientRect().top
      let paragraph: Visit['paragraph']
      if (body && scroll > 0) {
        // Keep a paragraph anchor across font-size and viewport changes.
        const children = body.children
        let low = 0, high = children.length
        while (low < high) {
          const mid = Math.floor((low + high) / 2)
          if (children[mid]!.getBoundingClientRect().bottom <= top) low = mid + 1
          else high = mid
        }
        const first = children[low]
        if (first) paragraph = { index: low, offset: first.getBoundingClientRect().top - top }
      }
      Object.assign(row, { scroll, paragraph })
    }
    function onScroll() {
      if (!settled) return
      clearTimeout(saveTimer)
      saveTimer = setTimeout(savePosition, 180)
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') savePosition()
    }
    function stopRestore() {
      settled = true
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      if (timer) clearTimeout(timer)
      timer = undefined
      currentEl?.removeEventListener('wheel', stopRestore)
      currentEl?.removeEventListener('touchstart', stopRestore)
      currentEl?.removeEventListener('keydown', stopRestore)
    }
    const tick = () => {
      frame = 0
      if (cancelled || settled) return
      const el = currentEl
      if (el) {
        const paragraph = anchor && prose()?.children[anchor.index]
        const position = paragraph && anchor
          ? el.scrollTop + paragraph.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset
          : target
        el.scrollTop = position
        if (Math.abs(el.scrollTop - position) <= 1 || paragraph) return stopRestore()
      }
      frame = requestAnimationFrame(tick)
    }
    if (paper) {
      void nextTick(() => {
        if (cancelled) return
        currentEl = paper.value
        if (!currentEl) return
        currentEl.addEventListener('scroll', onScroll, { passive: true })
        document.addEventListener('visibilitychange', onVisibility)
        window.addEventListener('pagehide', savePosition)
        if (!target) {
          currentEl.scrollTop = 0
          settled = true
          return
        }
        // Wait for the editor to lay out its text, but yield immediately to the reader.
        currentEl.addEventListener('wheel', stopRestore, { passive: true })
        currentEl.addEventListener('touchstart', stopRestore, { passive: true })
        currentEl.addEventListener('keydown', stopRestore)
        timer = setTimeout(stopRestore, 2000)
        frame = requestAnimationFrame(tick)
      })
    }
    onCleanup(() => {
      savePosition()
      currentEl?.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', savePosition)
      stopRestore()
      cancelled = true
      if (currentVisit.value === key) currentVisit.value = ''
    })
  }, { immediate: true, flush: 'post' })
  watch(active, value => {
    if (!value) return
    const row = visits.value.find(item => visitKey(item) === visitKey(value))
    if (row) Object.assign(row, value, { projectId: value.projectId, draftId: value.draftId, branchId: value.branchId })
  })
}
