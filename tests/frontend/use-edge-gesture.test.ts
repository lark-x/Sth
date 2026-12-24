import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEdgeGesture } from '../../frontend/layouts/use-edge-gesture'
import type { MatchedRoute } from '../../frontend/router'

function touchEvent(type: string, x: number, y: number, target: Element, timeStamp = 0): TouchEvent {
  const touch = { clientX: x, clientY: y }
  const event = new Event(type, { cancelable: true }) as TouchEvent
  Object.defineProperty(event, 'target', { value: target })
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [touch] })
  Object.defineProperty(event, 'changedTouches', { value: [touch] })
  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  return event
}

function setupGesture(route: MatchedRoute) {
  const content = document.createElement('div')
  const child = document.createElement('div')
  content.appendChild(child)
  document.body.appendChild(content)

  const workspaceSheet = document.createElement('div')
  const backScrim = document.createElement('div')
  const setDragOffset = vi.fn()
  const clearDragStyle = vi.fn()
  const onBack = vi.fn()

  const desktop = ref(false)
  const navigationOpen = ref(false)
  const routeRef = ref<MatchedRoute>(route)
  const routePath = ref(route.path)

  const gesture = useEdgeGesture({
    desktop,
    immersive: () => false,
    searching: () => false,
    route: () => routeRef.value,
    routePath,
    navigationOpen,
    mobileParent: () => '/diaries',
    workspaceSheetRef: ref(workspaceSheet),
    backScrimRef: ref(backScrim),
    mobileHistoryRef: ref({ setDragOffset, clearDragStyle }),
    mobileContent: ref(content),
    onBack,
  })

  return {
    content,
    child,
    workspaceSheet,
    backScrim,
    setDragOffset,
    clearDragStyle,
    onBack,
    navigationOpen,
    routeRef,
    routePath,
    gesture,
    cleanup: () => content.remove(),
  }
}

describe('useEdgeGesture', () => {
  const originalRaf = globalThis.requestAnimationFrame
  const originalCancelRaf = globalThis.cancelAnimationFrame
  const originalInnerWidth = window.innerWidth

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    history.replaceState({}, '', '/')
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    globalThis.requestAnimationFrame = originalRaf
    globalThis.cancelAnimationFrame = originalCancelRaf
    vi.restoreAllMocks()
  })

  it('ignores edge swipes starting past 32px or vertical scrolls', () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 50, 200, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 190, 200, ctx.child, 100))
      ctx.gesture.endMobileGesture()
      expect(ctx.navigationOpen.value).toBe(false)
      expect(ctx.gesture.drawerDragging.value).toBe(false)

      ctx.gesture.startMobileGesture(touchEvent('touchstart', 10, 200, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 14, 240, ctx.child, 40))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 180, 240, ctx.child, 120))
      ctx.gesture.endMobileGesture()
      expect(ctx.navigationOpen.value).toBe(false)
    } finally {
      ctx.cleanup()
    }
  })

  it('opens the sidebar when root edge swipe exceeds threshold and updates transform via rAF', async () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 8, 220, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 140, 222, ctx.child, 200))
      await nextTick()
      expect(ctx.gesture.drawerDragging.value).toBe(true)
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(132px, 0, 0)')
      expect(ctx.setDragOffset).toHaveBeenCalledWith(132, 312)

      ctx.gesture.endMobileGesture()
      await nextTick()
      expect(ctx.navigationOpen.value).toBe(true)
      expect(ctx.workspaceSheet.style.transform).toBe('')
    } finally {
      ctx.cleanup()
    }
  })

  it('settles back navigation smoothly on depth > 0 route with sthFrom before calling instant onBack', async () => {
    history.replaceState({ sthFrom: '/diaries' }, '', '/diaries/n1')
    const ctx = setupGesture({ name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 6, 300, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 160, 302, ctx.child, 400))
      expect(ctx.gesture.backRendered.value).toBe(true)
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(154px, 0, 0)')
      expect(Number(ctx.backScrim.style.opacity)).toBeGreaterThan(0)

      ctx.gesture.endMobileGesture()
      expect(ctx.onBack).not.toHaveBeenCalled()
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(100%, 0, 0)')
      const endEvent = new Event('transitionend') as TransitionEvent
      Object.defineProperty(endEvent, 'propertyName', { value: 'transform' })
      ctx.workspaceSheet.dispatchEvent(endEvent)
      expect(ctx.onBack).toHaveBeenCalledWith('/diaries', { instant: true })
      await nextTick()
      expect(ctx.gesture.backRendered.value).toBe(false)
      expect(ctx.workspaceSheet.style.transform).toBe('')
    } finally {
      ctx.cleanup()
    }
  })

  it('drives local dual-layer mobile stack parallax on full-screen right-swipe and springs back on cancel', async () => {
    history.replaceState({ sthFrom: '/diaries' }, '', '/diaries/n1')
    const ctx = setupGesture({ name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1' })
    const host = document.createElement('div')
    host.className = 'mobile-stack-host'
    const list = document.createElement('div')
    list.className = 'mobile-stack-list'
    list.dataset.stackInactive = 'true'
    const detail = document.createElement('div')
    detail.className = 'mobile-stack-detail'
    const body = document.createElement('p')
    detail.appendChild(body)
    host.append(list, detail)
    ctx.content.appendChild(host)
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 120, 300, body, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 170, 302, body, 160))
      expect(ctx.gesture.backRendered.value).toBe(false)
      expect(detail.classList.contains('mobile-stack-detail--dragging')).toBe(true)
      expect(list.style.visibility).toBe('visible')
      expect(detail.style.transform).toBe('translate3d(50px, 0, 0)')

      ctx.gesture.endMobileGesture()
      expect(ctx.onBack).not.toHaveBeenCalled()
      expect(detail.style.transform).toBe('translate3d(0, 0, 0)')
      const endEvent = new Event('transitionend') as TransitionEvent
      Object.defineProperty(endEvent, 'propertyName', { value: 'transform' })
      detail.dispatchEvent(endEvent)
      await nextTick()
      expect(detail.style.transform).toBe('')
      expect(list.style.visibility).toBe('')
    } finally {
      ctx.cleanup()
    }
  })
})
