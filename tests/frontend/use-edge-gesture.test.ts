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
  document.body.appendChild(backScrim)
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
    mobileContent: ref(content),
    onBack,
  })

  return {
    content,
    child,
    workspaceSheet,
    backScrim,
    onBack,
    navigationOpen,
    routeRef,
    routePath,
    gesture,
    cleanup: () => {
      content.remove()
      workspaceSheet.remove()
      backScrim.remove()
    },
  }
}

describe('useEdgeGesture', () => {
  const originalRaf = globalThis.requestAnimationFrame
  const originalCancelRaf = globalThis.cancelAnimationFrame
  const originalInnerWidth = window.innerWidth
  const originalAnimate = HTMLElement.prototype.animate
  let rafQueue: FrameRequestCallback[] = []
  let animCalls: Array<{
    el: HTMLElement
    keyframes: Keyframe[]
    options?: KeyframeAnimationOptions
    finish: () => void
    cancel: ReturnType<typeof vi.fn>
  }> = []

  function flushRaf() {
    const callbacks = rafQueue
    rafQueue = []
    for (const cb of callbacks) cb(0)
  }

  async function flushAnimations() {
    for (const entry of animCalls) entry.finish()
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
    await nextTick()
    flushRaf()
    await nextTick()
  }

  beforeEach(() => {
    rafQueue = []
    animCalls = []
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    history.replaceState({}, '', '/')
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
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
    vi.restoreAllMocks()
  })

  it('ignores depth-0 root swipes because sidebar is driven by native scroll-snap', () => {
    const ctx = setupGesture({ name: 'today', layout: 'page', path: '/' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 8, 220, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 160, 220, ctx.child, 100))
      ctx.gesture.endMobileGesture()
      expect(ctx.gesture.drawerDragging.value).toBe(false)
      expect(ctx.workspaceSheet.style.transform).toBe('')
      expect(ctx.onBack).not.toHaveBeenCalled()
    } finally {
      ctx.cleanup()
    }
  })

  it('writes frame 1 immediately, coalesces same-frame moves via rAF, and settles back cleanly', async () => {
    history.replaceState({ sthFrom: '/diaries' }, '', '/diaries/n1')
    const ctx = setupGesture({ name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1' })
    try {
      ctx.gesture.startMobileGesture(touchEvent('touchstart', 6, 300, ctx.child, 0))
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 100, 302, ctx.child, 100))
      expect(ctx.workspaceSheet.classList.contains('workspace-sheet--dragging')).toBe(true)
      expect(ctx.workspaceSheet.classList.contains('workspace-sheet--back-dragging')).toBe(true)
      expect(ctx.backScrim.style.visibility).toBe('visible')
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(94px, 0, 0)')

      // Second move in the same frame coalesces until rAF flushes.
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 160, 302, ctx.child, 110))
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(94px, 0, 0)')
      flushRaf()
      expect(ctx.workspaceSheet.style.transform).toBe('translate3d(154px, 0, 0)')
      expect(document.documentElement.dataset.swipeActive).toBeUndefined()

      ctx.gesture.endMobileGesture()
      expect(ctx.onBack).not.toHaveBeenCalled()
      expect(ctx.workspaceSheet.classList.contains('workspace-sheet--dragging')).toBe(false)
      const sheetAnim = animCalls.find(call => call.el === ctx.workspaceSheet)
      expect(sheetAnim?.keyframes).toEqual([
        { transform: 'translate3d(154px, 0, 0)' },
        { transform: 'translate3d(100%, 0, 0)' },
      ])
      expect(sheetAnim?.options?.fill).toBe('forwards')

      await flushAnimations()
      expect(ctx.onBack).toHaveBeenCalledWith('/diaries', { instant: true })
      expect(sheetAnim?.cancel).toHaveBeenCalledTimes(1)
      expect(ctx.workspaceSheet.style.transform).toBe('')
      expect(ctx.backScrim.style.visibility).toBe('')
    } finally {
      ctx.cleanup()
    }
  })

  it('pre-warms local dual-layer stack list on touchstart and clears visibility on vertical abort', () => {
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
      expect(list.style.visibility).toBe('visible')
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 122, 340, body, 40))
      expect(list.style.visibility).toBe('')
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
      expect(list.style.visibility).toBe('visible')
      ctx.gesture.moveMobileGesture(touchEvent('touchmove', 170, 302, body, 160))
      expect(detail.classList.contains('mobile-stack-detail--dragging')).toBe(true)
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
    } finally {
      ctx.cleanup()
    }
  })
})
