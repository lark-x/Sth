import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { BackOptions } from '../navigation/context'
import { routeDepthOf, type MatchedRoute } from '../router'
import {
  canRevealLocalStack,
  checkHorizontalLock,
  computeSwipeVelocity,
  findActiveMobileStack,
  hasHorizontalScrollAncestor,
  pushTouchSample,
  settleDurationMs,
  type MobileStackElements,
  type TouchSample,
} from './edge-gesture-helpers'

interface HistoryDragHandle {
  setDragOffset: (offset: number, extent: number) => void
  clearDragStyle: () => void
}

export interface EdgeGestureOptions {
  desktop: Ref<boolean>
  immersive: () => boolean
  searching: () => boolean
  route: () => MatchedRoute
  routePath: Ref<string>
  navigationOpen: Ref<boolean>
  mobileParent: () => string
  workspaceSheetRef: Ref<HTMLElement | undefined>
  backScrimRef: Ref<HTMLElement | undefined>
  mobileHistoryRef: Ref<HistoryDragHandle | undefined>
  mobileContent: Ref<HTMLElement | undefined>
  onBack: (fallback: string, options?: BackOptions) => void
  hasBlockingLeave?: (targetPath: string) => boolean
}

type MobileGesture = {
  kind: 'sidebar' | 'back' | 'close'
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
    workspaceSheetRef,
    backScrimRef,
    mobileHistoryRef,
    mobileContent,
    onBack,
    hasBlockingLeave,
  } = options

  const drawerRendered = ref(false)
  const drawerOpenVisual = ref(false)
  const drawerDragging = ref(false)
  const backRendered = ref(false)
  let drawerCloseTimer: ReturnType<typeof setTimeout> | undefined
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let dragRaf: number | undefined
  let liveOffset = 0
  let mobileGesture: MobileGesture | undefined
  let activeStack: MobileStackElements | null = null
  let settling = false
  let cleanupSettleListener: (() => void) | undefined

  function drawerExtent() {
    return Math.min(window.innerWidth * 0.8, 320)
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

  function clearDragDom() {
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer)
      settleTimer = undefined
    }
    cleanupSettleListener?.()
    cleanupSettleListener = undefined
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.style.transform = ''
      workspaceSheetRef.value.style.transition = ''
    }
    if (backScrimRef.value) {
      backScrimRef.value.style.opacity = ''
      backScrimRef.value.style.transition = ''
    }
    clearStackStyles(activeStack)
    activeStack = null
    mobileHistoryRef.value?.clearDragStyle()
  }

  function applyDragFrame() {
    dragRaf = undefined
    if (!drawerDragging.value) return
    if (activeStack) {
      const width = Math.max(1, window.innerWidth)
      const progress = Math.max(0, Math.min(1, liveOffset / width))
      activeStack.detail.style.transform = `translate3d(${liveOffset}px, 0, 0)`
      activeStack.list.style.visibility = 'visible'
      activeStack.list.style.pointerEvents = 'none'
      activeStack.list.style.opacity = String(0.76 + 0.24 * progress)
      activeStack.list.style.transform = `translate3d(${(-28 * (1 - progress)).toFixed(2)}%, 0, 0)`
      return
    }
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.style.transform = `translate3d(${liveOffset}px, 0, 0)`
    }
    if (backRendered.value) {
      if (backScrimRef.value) {
        backScrimRef.value.style.opacity = String(Math.max(0, 0.16 * (1 - liveOffset / Math.max(1, window.innerWidth))))
      }
    } else {
      mobileHistoryRef.value?.setDragOffset(liveOffset, drawerExtent())
    }
  }

  function scheduleDragFrame() {
    if (dragRaf !== undefined) return
    dragRaf = requestAnimationFrame(applyDragFrame)
  }

  function openDrawer(fromDrag = false) {
    clearTimeout(drawerCloseTimer)
    drawerCloseTimer = undefined
    if (!drawerRendered.value) {
      drawerRendered.value = true
      drawerOpenVisual.value = fromDrag
    }
    if (fromDrag) {
      drawerOpenVisual.value = true
    }
    navigationOpen.value = true
    if (!fromDrag && !drawerOpenVisual.value) {
      requestAnimationFrame(() => {
        if (navigationOpen.value) drawerOpenVisual.value = true
      })
    }
  }

  function closeDrawer() {
    drawerDragging.value = false
    drawerOpenVisual.value = false
    clearTimeout(drawerCloseTimer)
    drawerCloseTimer = setTimeout(finishDrawerClose, 260)
    if (navigationOpen.value) navigationOpen.value = false
  }

  function finishDrawerClose() {
    clearTimeout(drawerCloseTimer)
    drawerCloseTimer = undefined
    drawerDragging.value = false
    drawerOpenVisual.value = false
    clearDragDom()
    drawerRendered.value = false
  }

  watch(navigationOpen, open => {
    clearTimeout(drawerCloseTimer)
    drawerCloseTimer = undefined
    drawerDragging.value = false
    if (open) {
      if (!drawerRendered.value) {
        drawerRendered.value = true
        drawerOpenVisual.value = false
        requestAnimationFrame(() => {
          if (navigationOpen.value) drawerOpenVisual.value = true
        })
      } else if (!drawerOpenVisual.value) {
        requestAnimationFrame(() => {
          if (navigationOpen.value) drawerOpenVisual.value = true
        })
      }
    } else if (drawerRendered.value) {
      drawerOpenVisual.value = false
      drawerCloseTimer = setTimeout(finishDrawerClose, 260)
    }
    if (open) return
    void nextTick(() => {
      mobileContent.value?.querySelector<HTMLElement>('[aria-label="打开导航"]:not([inert] *)')?.focus({ preventScroll: true })
    })
  }, { flush: 'sync' })

  function settleBackGesture(options: {
    cancelling: boolean
    velocityX: number
    afterSettle?: () => void
  }) {
    const { cancelling, velocityX, afterSettle } = options
    const width = Math.max(1, window.innerWidth)
    const stack = activeStack
    const primaryEl = stack ? stack.detail : workspaceSheetRef.value
    if (!primaryEl) {
      clearDragDom()
      backRendered.value = false
      afterSettle?.()
      return
    }
    const distance = cancelling ? liveOffset : Math.max(0, width - liveOffset)
    const ms = settleDurationMs(distance, velocityX, cancelling)
    settling = true
    drawerDragging.value = false

    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)'
    if (stack) {
      stack.detail.classList.remove('mobile-stack-detail--dragging')
      stack.list.classList.remove('mobile-stack-list--dragging')
      stack.detail.style.transition = `transform ${ms}ms ${easing}`
      stack.list.style.transition = `transform ${ms}ms ${easing}, opacity ${ms}ms ease`
      if (cancelling) {
        stack.detail.style.transform = 'translate3d(0, 0, 0)'
        stack.list.style.transform = 'translate3d(-28%, 0, 0)'
        stack.list.style.opacity = '0.72'
      } else {
        stack.detail.style.transform = 'translate3d(100%, 0, 0)'
        stack.list.style.transform = 'translate3d(0, 0, 0)'
        stack.list.style.opacity = '1'
      }
    } else {
      primaryEl.style.transition = `transform ${ms}ms ${easing}`
      if (cancelling) {
        primaryEl.style.transform = 'translate3d(0, 0, 0)'
        if (backScrimRef.value) {
          backScrimRef.value.style.transition = `opacity ${ms}ms ease`
          backScrimRef.value.style.opacity = '0'
        }
      } else {
        primaryEl.style.transform = 'translate3d(100%, 0, 0)'
        if (backScrimRef.value) {
          backScrimRef.value.style.transition = `opacity ${ms}ms ease`
          backScrimRef.value.style.opacity = '0'
        }
      }
    }

    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer)
        settleTimer = undefined
      }
      cleanupSettleListener?.()
      cleanupSettleListener = undefined

      if (!cancelling) {
        afterSettle?.()
        void nextTick(() => {
          requestAnimationFrame(() => {
            clearDragDom()
            backRendered.value = false
            settling = false
          })
        })
      } else {
        clearDragDom()
        backRendered.value = false
        settling = false
        afterSettle?.()
      }
    }

    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === primaryEl && event.propertyName === 'transform') finish()
    }
    primaryEl.addEventListener('transitionend', onTransitionEnd)
    cleanupSettleListener = () => primaryEl.removeEventListener('transitionend', onTransitionEnd)
    settleTimer = setTimeout(finish, ms + 60)
  }

  function startMobileGesture(event: TouchEvent) {
    if (settling) return
    if (event.touches.length !== 1) return endMobileGesture(true)
    if (desktop.value || immersive() || searching()) return
    const target = event.target
    if (!(target instanceof Element) || target.closest(HARD_EXCLUDED_TARGETS)) return
    const { clientX: x, clientY: y } = event.touches[0]!
    let kind: MobileGesture['kind']
    if (navigationOpen.value || drawerRendered.value) {
      if (target.closest('[role="dialog"]') && !target.closest('.mobile-library')) return
      kind = 'close'
    } else {
      if (!mobileContent.value?.contains(target)) return
      if (routeDepthOf(route()) === 0) {
        if (x > 32) return
        kind = 'sidebar'
      } else if (history.state?.sthFrom) {
        if (isEditableFocused(target)) return
        if (x > 32) {
          if (hasHorizontalScrollAncestor(target, mobileContent.value)) return
          if (window.getSelection()?.toString()) return
        }
        kind = 'back'
      } else {
        return
      }
    }
    mobileGesture = {
      kind,
      startX: x,
      startY: y,
      samples: [{ x, t: event.timeStamp }],
      active: false,
    }
  }

  function moveMobileGesture(event: TouchEvent) {
    const gesture = mobileGesture
    if (!gesture) return
    if (event.touches.length !== 1) return endMobileGesture(true)
    const { clientX: x, clientY: y } = event.touches[0]!
    const direction = gesture.kind === 'close' ? -1 : 1
    const distance = (x - gesture.startX) * direction
    const vertical = Math.abs(y - gesture.startY)
    pushTouchSample(gesture.samples, x, event.timeStamp)

    if (!gesture.active) {
      const lock = checkHorizontalLock(distance, vertical)
      if (lock === 'wait') return
      if (lock === 'abort') {
        mobileGesture = undefined
        return
      }
      gesture.active = true
      const extent = drawerExtent()
      if (gesture.kind === 'sidebar') {
        drawerRendered.value = true
        drawerOpenVisual.value = false
        liveOffset = 0
        void nextTick(applyDragFrame)
      } else if (gesture.kind === 'back') {
        liveOffset = 0
        const canStack = canRevealLocalStack(route(), history.state?.sthFrom)
        const stack = canStack ? findActiveMobileStack(mobileContent.value) : null
        if (stack) {
          activeStack = stack
          stack.detail.classList.add('mobile-stack-detail--dragging')
          stack.list.classList.add('mobile-stack-list--dragging')
          stack.list.style.visibility = 'visible'
          stack.list.style.pointerEvents = 'none'
        } else {
          backRendered.value = true
        }
      } else {
        liveOffset = extent
      }
      drawerDragging.value = true
    }

    if (event.cancelable) event.preventDefault()
    const extent = drawerExtent()
    if (gesture.kind === 'back') {
      liveOffset = Math.max(0, Math.min(distance, window.innerWidth))
    } else {
      const raw = gesture.kind === 'close' ? extent - distance : distance
      liveOffset = Math.max(0, Math.min(raw, extent))
    }
    scheduleDragFrame()
  }

  function endMobileGesture(cancelled = false) {
    const gesture = mobileGesture
    mobileGesture = undefined
    if (!gesture) return
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    const direction = gesture.kind === 'close' ? -1 : 1
    const velocityX = computeSwipeVelocity(gesture.samples, direction)

    if (gesture.kind === 'back') {
      const width = Math.max(1, window.innerWidth)
      const shouldGoBack = !cancelled && gesture.active && (liveOffset > width * 0.3 || (velocityX > 0.45 && liveOffset > 20))
      const reduced = prefersReducedMotion()
      if (shouldGoBack) {
        const targetPath = typeof history.state?.sthFrom === 'string' ? history.state.sthFrom : mobileParent()
        if (hasBlockingLeave?.(targetPath)) {
          if (!gesture.active || liveOffset <= 1 || reduced) {
            drawerDragging.value = false
            clearDragDom()
            backRendered.value = false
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
        if (reduced || liveOffset >= width - 2) {
          drawerDragging.value = false
          clearDragDom()
          backRendered.value = false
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
      if (!gesture.active || liveOffset <= 1 || reduced) {
        drawerDragging.value = false
        clearDragDom()
        backRendered.value = false
        return
      }
      settleBackGesture({ cancelling: true, velocityX: 0 })
      return
    }

    if (cancelled || !gesture.active) {
      drawerDragging.value = false
      clearDragDom()
      if (navigationOpen.value) drawerOpenVisual.value = true
      else {
        drawerOpenVisual.value = false
        drawerCloseTimer = setTimeout(finishDrawerClose, 260)
      }
      return
    }
    const extent = drawerExtent()
    const shouldOpen = gesture.kind === 'sidebar'
      ? (liveOffset > extent * 0.3 || velocityX > 0.45)
      : !(liveOffset < extent * 0.78 || velocityX > 0.45)
    drawerDragging.value = false
    if (shouldOpen) {
      openDrawer(true)
      void nextTick(clearDragDom)
    } else {
      closeDrawer()
      void nextTick(clearDragDom)
    }
  }

  watch([routePath, desktop, searching], ([, isDesktop, isSearching]) => {
    if (!settling || isDesktop || isSearching) {
      endMobileGesture(true)
      if (settling && (isDesktop || isSearching)) {
        settling = false
        clearDragDom()
        backRendered.value = false
      }
    }
    if (drawerRendered.value && !navigationOpen.value) finishDrawerClose()
  })

  onBeforeUnmount(() => {
    clearTimeout(drawerCloseTimer)
    settling = false
    clearDragDom()
  })

  return {
    drawerRendered,
    drawerOpenVisual,
    drawerDragging,
    backRendered,
    openDrawer,
    closeDrawer,
    startMobileGesture,
    moveMobileGesture,
    endMobileGesture,
  }
}
