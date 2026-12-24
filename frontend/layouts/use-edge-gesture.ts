import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { BackOptions } from '../navigation/context'
import { routeDepthOf, type MatchedRoute } from '../router'
import {
  animateComposite,
  canRevealLocalStack,
  checkHorizontalLock,
  computeSwipeVelocity,
  findActiveMobileStack,
  hasHorizontalScrollAncestor,
  pushTouchSample,
  settleDurationMs,
  type CompositeAnimHandle,
  type MobileStackElements,
  type TouchSample,
} from './edge-gesture-helpers'

export interface EdgeGestureOptions {
  desktop: Ref<boolean>
  immersive: () => boolean
  searching: () => boolean
  route: () => MatchedRoute
  routePath: Ref<string>
  navigationOpen: Ref<boolean>
  mobileParent: () => string
  shellRef?: Ref<HTMLElement | undefined>
  workspaceSheetRef: Ref<HTMLElement | undefined>
  backScrimRef: Ref<HTMLElement | undefined>
  mobileContent: Ref<HTMLElement | undefined>
  onBack: (fallback: string, options?: BackOptions) => void
  hasBlockingLeave?: (targetPath: string) => boolean
}

type BackGesture = {
  startX: number
  startY: number
  samples: TouchSample[]
  active: boolean
}

const HARD_EXCLUDED_TARGETS = '[role="slider"], [role="menu"], [data-no-edge-gesture], [role="dialog"]:not(.mobile-library)'
const EDITABLE_TARGETS = 'input, textarea, [contenteditable="true"], [contenteditable=""]'

function isEditableFocused(target: Element): boolean {
  const editable = target.closest(EDITABLE_TARGETS)
  if (!editable) return false
  const active = document.activeElement
  return Boolean(active && (editable === active || editable.contains(active)))
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useEdgeGesture(options: EdgeGestureOptions) {
  const {
    desktop,
    immersive,
    searching,
    route,
    routePath,
    navigationOpen,
    mobileParent,
    shellRef,
    workspaceSheetRef,
    backScrimRef,
    mobileContent,
    onBack,
    hasBlockingLeave,
  } = options

  // Kept for unit tests; not bound inside StudioShell template so drag frames trigger zero Vue re-renders.
  const drawerDragging = ref(false)
  let cachedWidth = 390
  let liveOffset = 0
  let gesture: BackGesture | undefined
  let prewarmStack: MobileStackElements | null = null
  let activeStack: MobileStackElements | null = null
  let activeAnims: CompositeAnimHandle[] = []
  let settleSeq = 0
  let settling = false
  let dragRaf: number | undefined
  let framePending = false
  let frameDirty = false
  let gestureListenersBound = false

  function releasePrewarmStack() {
    if (!prewarmStack) return
    prewarmStack.list.style.visibility = ''
    prewarmStack = null
  }

  function clearStackStyles(stack: MobileStackElements | null) {
    if (!stack) return
    stack.detail.classList.remove('mobile-stack-detail--dragging')
    stack.list.classList.remove('mobile-stack-list--dragging')
    stack.detail.style.transform = ''
    stack.detail.style.transition = ''
    stack.list.style.transform = ''
    stack.list.style.transition = ''
    stack.list.style.opacity = ''
    stack.list.style.visibility = ''
    stack.list.style.pointerEvents = ''
  }

  function cancelDragRaf() {
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    framePending = false
    frameDirty = false
  }

  function cancelActiveAnims() {
    settleSeq += 1
    const anims = activeAnims
    activeAnims = []
    for (const anim of anims) anim.cancel()
    settling = false
  }

  function clearDragDom() {
    cancelDragRaf()
    cancelActiveAnims()
    releasePrewarmStack()
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.classList.remove('workspace-sheet--dragging', 'workspace-sheet--back-dragging')
      workspaceSheetRef.value.style.transform = ''
      workspaceSheetRef.value.style.transition = ''
    }
    if (backScrimRef.value) {
      backScrimRef.value.style.opacity = ''
      backScrimRef.value.style.visibility = ''
      backScrimRef.value.style.transition = ''
    }
    clearStackStyles(activeStack)
    activeStack = null
  }

  function applyDragFrame() {
    if (activeStack) {
      const progress = Math.max(0, Math.min(1, liveOffset / cachedWidth))
      activeStack.detail.style.transform = `translate3d(${liveOffset}px, 0, 0)`
      activeStack.list.style.opacity = String(0.72 + 0.28 * progress)
      activeStack.list.style.transform = `translate3d(${(-22 * (1 - progress)).toFixed(2)}%, 0, 0)`
      return
    }
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.style.transform = `translate3d(${liveOffset}px, 0, 0)`
    }
    if (backScrimRef.value) {
      backScrimRef.value.style.opacity = String(Math.max(0, 0.16 * (1 - liveOffset / cachedWidth)))
    }
  }

  function scheduleDragFrame() {
    if (!framePending) {
      applyDragFrame()
      framePending = true
      dragRaf = requestAnimationFrame(() => {
        dragRaf = undefined
        framePending = false
        if (frameDirty) {
          frameDirty = false
          applyDragFrame()
        }
      })
      return
    }
    frameDirty = true
  }

  function settleBackGesture(settleOptions: {
    cancelling: boolean
    velocityX: number
    afterSettle?: () => void
  }) {
    const { cancelling, velocityX, afterSettle } = settleOptions
    const width = cachedWidth
    const stack = activeStack
    const primaryEl = stack ? stack.detail : workspaceSheetRef.value
    if (!primaryEl) {
      clearDragDom()
      afterSettle?.()
      return
    }
    cancelDragRaf()
    const distance = cancelling ? liveOffset : Math.max(0, width - liveOffset)
    const ms = settleDurationMs(distance, velocityX, cancelling)
    settling = true
    drawerDragging.value = false
    const seq = ++settleSeq
    const anims: CompositeAnimHandle[] = []

    if (stack) {
      const progress = Math.max(0, Math.min(1, liveOffset / width))
      stack.detail.classList.remove('mobile-stack-detail--dragging')
      stack.list.classList.remove('mobile-stack-list--dragging')
      anims.push(animateComposite(
        stack.detail,
        [
          { transform: `translate3d(${liveOffset}px, 0, 0)` },
          { transform: cancelling ? 'translate3d(0, 0, 0)' : 'translate3d(100%, 0, 0)' },
        ],
        ms,
      ))
      anims.push(animateComposite(
        stack.list,
        [
          { transform: `translate3d(${(-22 * (1 - progress)).toFixed(2)}%, 0, 0)`, opacity: 0.72 + 0.28 * progress },
          cancelling
            ? { transform: 'translate3d(-22%, 0, 0)', opacity: 0.72 }
            : { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ],
        ms,
      ))
    } else {
      primaryEl.classList.remove('workspace-sheet--dragging', 'workspace-sheet--back-dragging')
      anims.push(animateComposite(
        primaryEl,
        [
          { transform: `translate3d(${liveOffset}px, 0, 0)` },
          { transform: cancelling ? 'translate3d(0, 0, 0)' : 'translate3d(100%, 0, 0)' },
        ],
        ms,
      ))
      if (backScrimRef.value) {
        const currentOpacity = Math.max(0, 0.16 * (1 - liveOffset / width))
        anims.push(animateComposite(
          backScrimRef.value,
          [
            { opacity: currentOpacity },
            { opacity: 0 },
          ],
          ms,
        ))
      }
    }

    activeAnims = anims
    void Promise.all(anims.map(anim => anim.finished)).then(() => {
      if (seq !== settleSeq) return
      if (!cancelling) {
        afterSettle?.()
        void nextTick(() => {
          requestAnimationFrame(() => {
            if (seq !== settleSeq) return
            clearDragDom()
            settling = false
          })
        })
      } else {
        clearDragDom()
        settling = false
        afterSettle?.()
      }
    })
  }

  const onWindowTouchMove = (event: TouchEvent) => moveMobileGesture(event)
  const onWindowTouchEnd = () => endMobileGesture(false)
  const onWindowTouchCancel = () => endMobileGesture(true)

  function bindGestureListeners() {
    if (gestureListenersBound || !shellRef?.value) return
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false })
    window.addEventListener('touchend', onWindowTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onWindowTouchCancel, { passive: true })
    gestureListenersBound = true
  }

  function unbindGestureListeners() {
    if (!gestureListenersBound) return
    window.removeEventListener('touchmove', onWindowTouchMove)
    window.removeEventListener('touchend', onWindowTouchEnd)
    window.removeEventListener('touchcancel', onWindowTouchCancel)
    gestureListenersBound = false
  }

  function startMobileGesture(event: TouchEvent) {
    if (settling) return
    if (event.touches.length !== 1) return endMobileGesture(true)
    if (desktop.value || immersive() || searching() || navigationOpen.value) return
    const target = event.target
    if (!(target instanceof Element) || target.closest(HARD_EXCLUDED_TARGETS)) return
    if (target.closest('[data-back-track][data-back-mounted="true"]')) return
    if (!mobileContent.value?.contains(target)) return
    const currentRoute = route()
    if (routeDepthOf(currentRoute) === 0) return
    if ((currentRoute.name === 'settings' && currentRoute.path === '/settings') || (currentRoute.name === 'tasks' && !currentRoute.href)) return
    if (!history.state?.sthFrom) return
    if (isEditableFocused(target)) return
    const { clientX: x, clientY: y } = event.touches[0]!
    if (x > 40) {
      if (hasHorizontalScrollAncestor(target, mobileContent.value)) return
      if (window.getSelection()?.toString()) return
    }
    cachedWidth = Math.max(1, window.innerWidth)
    releasePrewarmStack()
    const canStack = canRevealLocalStack(route(), history.state?.sthFrom)
    const stack = canStack ? findActiveMobileStack(mobileContent.value) : null
    if (stack) {
      // Pre-warm the underlying list layer behind the opaque detail pane before frame 1 moves.
      stack.list.style.visibility = 'visible'
      prewarmStack = stack
    }
    gesture = {
      startX: x,
      startY: y,
      samples: [{ x, t: event.timeStamp }],
      active: false,
    }
    bindGestureListeners()
  }

  function moveMobileGesture(event: TouchEvent) {
    const current = gesture
    if (!current) return
    if (event.touches.length !== 1) return endMobileGesture(true)
    const { clientX: x, clientY: y } = event.touches[0]!
    const distance = x - current.startX
    const vertical = Math.abs(y - current.startY)
    pushTouchSample(current.samples, x, event.timeStamp)

    if (!current.active) {
      const lock = checkHorizontalLock(distance, vertical)
      if (lock === 'wait') return
      if (lock === 'abort') {
        gesture = undefined
        unbindGestureListeners()
        releasePrewarmStack()
        return
      }
      current.active = true
      liveOffset = 0
      const stack = prewarmStack
      prewarmStack = null
      if (stack) {
        activeStack = stack
        stack.detail.classList.add('mobile-stack-detail--dragging')
        stack.list.classList.add('mobile-stack-list--dragging')
        stack.list.style.visibility = 'visible'
        stack.list.style.pointerEvents = 'none'
      } else {
        workspaceSheetRef.value?.classList.add('workspace-sheet--dragging', 'workspace-sheet--back-dragging')
        if (backScrimRef.value) {
          backScrimRef.value.style.visibility = 'visible'
          backScrimRef.value.style.opacity = '0.16'
        }
      }
      drawerDragging.value = true
    }

    if (event.cancelable) event.preventDefault()
    liveOffset = Math.max(0, Math.min(distance, cachedWidth))
    scheduleDragFrame()
  }

  function endMobileGesture(cancelled = false) {
    unbindGestureListeners()
    const current = gesture
    gesture = undefined
    if (!current) {
      releasePrewarmStack()
      return
    }
    cancelDragRaf()
    const velocityX = computeSwipeVelocity(current.samples, 1)
    const shouldGoBack = !cancelled && current.active && (liveOffset > cachedWidth * 0.3 || (velocityX > 0.45 && liveOffset > 20))
    const reduced = prefersReducedMotion()
    if (shouldGoBack) {
      const targetPath = typeof history.state?.sthFrom === 'string' ? history.state.sthFrom : mobileParent()
      if (hasBlockingLeave?.(targetPath)) {
        if (!current.active || liveOffset <= 1 || reduced) {
          drawerDragging.value = false
          clearDragDom()
          onBack(mobileParent())
        } else {
          settleBackGesture({
            cancelling: true,
            velocityX: 0,
            afterSettle: () => onBack(mobileParent()),
          })
        }
        return
      }
      if (reduced || liveOffset >= cachedWidth - 2) {
        drawerDragging.value = false
        clearDragDom()
        onBack(mobileParent(), { instant: true })
        return
      }
      settleBackGesture({
        cancelling: false,
        velocityX,
        afterSettle: () => onBack(mobileParent(), { instant: true }),
      })
      return
    }
    if (!current.active || liveOffset <= 1 || reduced) {
      drawerDragging.value = false
      clearDragDom()
      return
    }
    settleBackGesture({ cancelling: true, velocityX: 0 })
  }

  watch([routePath, desktop, searching], ([, isDesktop, isSearching]) => {
    if (!settling || isDesktop || isSearching) {
      endMobileGesture(true)
      if (settling && (isDesktop || isSearching)) {
        settling = false
        clearDragDom()
      }
    }
  })

  onBeforeUnmount(() => {
    unbindGestureListeners()
    settling = false
    clearDragDom()
  })

  return {
    drawerDragging,
    startMobileGesture,
    moveMobileGesture,
    endMobileGesture,
  }
}
