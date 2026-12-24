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
  document.body.appendChild(workspaceSheet)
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
    cleanup: () => {
      content.remove()
      workspaceSheet.remove()
    },
  }
}

describe('useEdgeGesture', () => {
  const originalRaf = globalThis.requestAnimationFrame
  const originalCancelRaf = globalThis.cancelAnimationFrame
  const originalInnerWidth = window.innerWidth
  const originalAnimate = HTMLElement.prototype.animate
  let animCalls: Array<{
    el: HTMLElement
    keyframes: Keyframe[]
    options?: KeyframeAnimationOptions
    finish: () => void
    cancel: ReturnType<typeof vi.fn>
  }> = []

  async function flushAnimations() {
    for (const entry of animCalls) entry.finish()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    await nextTick()
  }

  beforeEach(() => {
    animCalls = []
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    history.replaceState({}, '', '/')
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    HTMLElement.prototype.animate = function mockAnimate(
      this: HTMLElement,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      let resolveFinished!: () => void
      const finished = new Promise<Animation>(resolve => {
        resolveFinished = () => resolve({} as Animation)
      })
      const cancel = vi.fn(() => resolveFinished())
      animCalls.push({
        el: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === 'object' ? options : undefined,
        finish: resolveFinished,
        cancel,
      })
      return { finished, cancel } as unknown as Animation
    }
  })

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    globalThis.requestAnimationFrame = originalRaf
    globalThis.cancelAnimationFrame = originalCancelRaf
    HTMLElement.prototype.animate = originalAnimate
    delete document.documentElement.dataset.swipeActive
    delete document.documentElement.dataset.navInstant
    vi.restoreAllMocks()
  })

  it('ignores edge swipes starting past 40px or vertical scrolls and unmounts pre-mounted sidebar', () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 50, 200, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 190, 200, ctx.child, 100))
      ctx.gesture.endMobileGesture()
      expect(ctx.navigationOpen.value).toBe(false)
      expect(ctx.gesture.drawerDragging.value).toBe(false)
      expect(ctx.gesture.drawerRendered.value).toBe(false)

      ctx.gesture.startMobileGesture(touchEvent('touchstart', 10, 200, ctx.child, 0))
      expect(ctx.gesture.drawerRendered.value).toBe(true)
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 14, 240, ctx.child, 40))
      expect(ctx.gesture.drawerRendered.value).toBe(false)
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 180, 240, ctx.child, 120))
      ctx.gesture.endMobileGesture()
      expect(ctx.navigationOpen.value).toBe(false)
    } finally {
      ctx.cleanup()
    }
  })

  it('pre-mounts sidebar on touchstart, tracks synchronously, and settles open cleanly via WAAPI', async () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 8, 220, ctx.child, 0))
      expect(ctx.gesture.drawerRendered.value).toBe(true)

      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 140, 222, ctx.child, 200))
      expect(ctx.gesture.drawerDragging.value).toBe(true)
      expect(document.documentElement.dataset.swipeActive).toBe('true')
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(132px, 0, 0)')
      expect(ctx.setDragOffset).toHaveBeenCalledWith(132, 312)

      ctx.gesture.endMobileGesture()
      const sheetAnim = animCalls.find(call => call.el === ctx.workspaceSheet)
      expect(sheetAnim?.keyframes).toEqual([
        { transform: 'translate3d(132px, 0, 0)' },
        { transform: 'translate3d(312px, 0, 0)' },
      ])
      expect(sheetAnim?.options?.fill).toBe('forwards')

      await flushAnimations()
      expect(ctx.navigationOpen.value).toBe(true)
      expect(sheetAnim?.cancel).toHaveBeenCalledTimes(1)
      expect(ctx.workspaceSheet.style.transform).toBe('')
      expect(document.documentElement.dataset.swipeActive).toBeUndefined()
      expect(document.documentElement.dataset.navInstant).toBeUndefined()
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
      expect(document.documentElement.dataset.swipeActive).toBe('true')
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(154px, 0, 0)')
      expect(Number(ctx.backScrim.style.opacity)).toBeGreaterThan(0)

      ctx.gesture.endMobileGesture()
      expect(ctx.onBack).not.toHaveBeenCalled()
      const sheetAnim = animCalls.find(call => call.el === ctx.workspaceSheet)
      expect(sheetAnim?.keyframes).toEqual([
        { transform: 'translate3d(154px, 0, 0)' },
        { transform: 'translate3d(100%, 0, 0)' },
      ])
      expect(sheetAnim?.options?.fill).toBe('forwards')

      await flushAnimations()
      expect(ctx.onBack).toHaveBeenCalledWith('/diaries', { instant: true })
      expect(sheetAnim?.cancel).toHaveBeenCalledTimes(1)
      expect(ctx.gesture.backRendered.value).toBe(false)
      expect(ctx.workspaceSheet.style.transform).toBe('')
      expect(document.documentElement.dataset.swipeActive).toBeUndefined()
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
      expect(document.documentElement.dataset.swipeActive).toBe('true')
      expect(detail.classList.contains('mobile-stack-detail--dragging')).toBe(true)
      expect(list.style.visibility).toBe('visible')
      expect(detail.style.transform).toBe('translate3d(50px, 0, 0)')

      ctx.gesture.endMobileGesture()
      expect(ctx.onBack).not.toHaveBeenCalled()
      const detailAnim = animCalls.find(call => call.el === detail)
      const listAnim = animCalls.find(call => call.el === list)
      expect(detailAnim?.keyframes).toEqual([
        { transform: 'translate3d(50px, 0, 0)' },
        { transform: 'translate3d(0, 0, 0)' },
      ])
      expect(listAnim?.keyframes[1]).toEqual({ transform: 'translate3d(-22%, 0, 0)', opacity: 0.72 })

      await flushAnimations()
      expect(detailAnim?.cancel).toHaveBeenCalledTimes(1)
      expect(listAnim?.cancel).toHaveBeenCalledTimes(1)
      expect(detail.style.transform).toBe('')
      expect(list.style.visibility).toBe('')
      expect(document.documentElement.dataset.swipeActive).toBeUndefined()
    } finally {
      ctx.cleanup()
    }
  })

  it('allows immediate close swipe to interrupt a settling sidebar open animation', async () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 8, 220, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 260, 222, ctx.child, 100))
      ctx.gesture.endMobileGesture()
      const openAnim = animCalls.find(call => call.el === ctx.workspaceSheet)
      expect(openAnim).toBeTruthy()

      ctx.workspaceSheet.style.transform = 'translate3d(290px, 0, 0)'
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 240, 330, ctx.child, 120))
      expect(openAnim?.cancel).toHaveBeenCalledTimes(1)

      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 110, 334, ctx.child, 220))
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(160px, 0, 0)')
      ctx.gesture.endMobileGesture()
      const closeAnim = animCalls[animCalls.length - 1]
      expect(closeAnim?.keyframes).toEqual([
        { transform: 'translate3d(160px, 0, 0)' },
        { transform: 'translate3d(0px, 0, 0)' },
      ])
      await flushAnimations()
      expect(ctx.navigationOpen.value).toBe(false)
      expect(ctx.gesture.drawerRendered.value).toBe(false)
      expect(document.documentElement.dataset.swipeActive).toBeUndefined()
    } finally {
      ctx.cleanup()
    }
  })
})
