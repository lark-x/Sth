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

interface HistoryDragHandle {
  setDragOffset: (offset: number, extent: number) => void
  clearDragStyle: () => void
  getElements?: () => { panel?: HTMLElement; scrim?: HTMLElement }
}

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
  startOffset?: number
  interruptedTarget?: number
}

const HARD_EXCLUDED_TARGETS = '[role="slider"], [role="menu"], [data-no-edge-gesture], [role="dialog"]:not(.mobile-library)'
const EDITABLE_TARGETS = 'input, textarea, [contenteditable="true"], [contenteditable=""]'

function readTranslateX(el: HTMLElement | undefined, fallback: number): number {
  if (!el || typeof getComputedStyle !== 'function') return fallback
  const transform = getComputedStyle(el).transform
  if (!transform || transform === 'none') return 0
  if (transform.startsWith('matrix') && typeof DOMMatrixReadOnly !== 'undefined') {
    const x = new DOMMatrixReadOnly(transform).m41
    if (Number.isFinite(x)) return x
  }
  const translateMatch = transform.match(/translate(?:3d|X)?\(\s*([+-]?\d*\.?\d+)px/)
  if (translateMatch) {
    const x = Number.parseFloat(translateMatch[1]!)
    if (Number.isFinite(x)) return x
  }
  const match = transform.match(/matrix\(([^)]+)\)/)
  if (match) {
    const parts = match[1]!.split(',')
    const x = Number.parseFloat(parts[4] ?? '')
    if (Number.isFinite(x)) return x
  }
  return fallback
}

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
  let cachedWidth = 390
  let cachedExtent = 312
  let liveOffset = 0
  let mobileGesture: MobileGesture | undefined
  let activeStack: MobileStackElements | null = null
  let activeAnims: CompositeAnimHandle[] = []
  let settleSeq = 0
  let settling = false
  let settlingKind: 'sidebar' | 'back' | undefined
  let settlingTargetOffset = 0
  let ownedNavInstant = false
  let gestureListenersBound = false

  function setSwipeActive(active: boolean) {
    if (typeof document === 'undefined') return
    if (active) document.documentElement.dataset.swipeActive = 'true'
    else delete document.documentElement.dataset.swipeActive
  }

  function clearOwnedNavInstant() {
    if (!ownedNavInstant || typeof document === 'undefined') return
    ownedNavInstant = false
    delete document.documentElement.dataset.navInstant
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

  function cancelActiveAnims() {
    settleSeq += 1
    const anims = activeAnims
    activeAnims = []
    for (const anim of anims) anim.cancel()
    settling = false
    settlingKind = undefined
  }

  function clearDragDom() {
    cancelActiveAnims()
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
    if (!drawerDragging.value) return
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
    if (backRendered.value) {
      if (backScrimRef.value) {
        backScrimRef.value.style.opacity = String(Math.max(0, 0.16 * (1 - liveOffset / cachedWidth)))
      }
    } else {
      mobileHistoryRef.value?.setDragOffset(liveOffset, cachedExtent)
    }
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
    if (settling && settlingKind === 'sidebar') {
      clearDragDom()
      clearOwnedNavInstant()
      setSwipeActive(false)
    }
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
    clearOwnedNavInstant()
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
      backRendered.value = false
      setSwipeActive(false)
      afterSettle?.()
      return
    }
    const distance = cancelling ? liveOffset : Math.max(0, width - liveOffset)
    const ms = settleDurationMs(distance, velocityX, cancelling)
    settling = true
    settlingKind = 'back'
    setSwipeActive(true)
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
            backRendered.value = false
            setSwipeActive(false)
            settling = false
            settlingKind = undefined
          })
        })
      } else {
        clearDragDom()
        backRendered.value = false
        setSwipeActive(false)
        settling = false
        settlingKind = undefined
        afterSettle?.()
      }
    })
  }

  function settleSidebarGesture(shouldOpen: boolean, targetOffset: number, velocityX: number) {
    const extent = cachedExtent
    const ms = settleDurationMs(Math.abs(targetOffset - liveOffset), velocityX, !shouldOpen)
    settling = true
    settlingKind = 'sidebar'
    settlingTargetOffset = targetOffset
    setSwipeActive(true)
    const seq = ++settleSeq
    const anims: CompositeAnimHandle[] = []
    if (workspaceSheetRef.value) {
      anims.push(animateComposite(
        workspaceSheetRef.value,
        [
          { transform: `translate3d(${liveOffset}px, 0, 0)` },
          { transform: `translate3d(${targetOffset}px, 0, 0)` },
        ],
        ms,
      ))
    }
    const historyEls = mobileHistoryRef.value?.getElements?.()
    if (historyEls?.panel) {
      anims.push(animateComposite(
        historyEls.panel,
        [
          { transform: `translate3d(${liveOffset - extent}px, 0, 0)` },
          { transform: `translate3d(${targetOffset - extent}px, 0, 0)` },
        ],
        ms,
      ))
    }
    if (historyEls?.scrim) {
      anims.push(animateComposite(
        historyEls.scrim,
        [
          { opacity: (liveOffset / extent) * 0.42 },
          { opacity: (targetOffset / extent) * 0.42 },
        ],
        ms,
      ))
    }
    activeAnims = anims
    void Promise.all(anims.map(anim => anim.finished)).then(() => {
      if (seq !== settleSeq) return
      if (shouldOpen) {
        if (typeof document !== 'undefined') {
          document.documentElement.dataset.navInstant = 'true'
          ownedNavInstant = true
        }
        openDrawer(true)
        void nextTick(() => {
          requestAnimationFrame(() => {
            if (seq !== settleSeq) return
            clearDragDom()
            clearOwnedNavInstant()
            setSwipeActive(false)
            settling = false
            settlingKind = undefined
          })
        })
      } else {
        navigationOpen.value = false
        drawerOpenVisual.value = false
        finishDrawerClose()
        setSwipeActive(false)
        settling = false
        settlingKind = undefined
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
    if (settling && settlingKind !== 'sidebar') return
    if (event.touches.length !== 1) return endMobileGesture(true)
    if (desktop.value || immersive() || searching()) return
    const target = event.target
    if (!(target instanceof Element) || target.closest(HARD_EXCLUDED_TARGETS)) return
    const { clientX: x, clientY: y } = event.touches[0]!
    let kind: MobileGesture['kind']
    let startOffset: number | undefined
    let interruptedTarget: number | undefined
    if (settling && settlingKind === 'sidebar') {
      if (target.closest('[role="dialog"]') && !target.closest('.mobile-library')) return
      const liveX = Math.max(0, Math.min(cachedExtent, readTranslateX(workspaceSheetRef.value, settlingTargetOffset)))
      interruptedTarget = settlingTargetOffset
      startOffset = liveX
      kind = interruptedTarget > 0 ? 'close' : 'sidebar'
      const sheet = workspaceSheetRef.value
      if (sheet) {
        sheet.style.transition = 'none'
        sheet.style.transform = `translate3d(${liveX}px, 0, 0)`
      }
      const historyEls = mobileHistoryRef.value?.getElements?.()
      if (historyEls?.panel) {
        historyEls.panel.style.transition = 'none'
        historyEls.panel.style.transform = `translate3d(${liveX - cachedExtent}px, 0, 0)`
      }
      if (historyEls?.scrim) {
        historyEls.scrim.style.transition = 'none'
        historyEls.scrim.style.opacity = String((liveX / cachedExtent) * 0.42)
      }
      cancelActiveAnims()
      clearOwnedNavInstant()
      liveOffset = liveX
    } else if (navigationOpen.value || drawerRendered.value) {
      if (target.closest('[role="dialog"]') && !target.closest('.mobile-library')) return
      kind = 'close'
    } else {
      if (!mobileContent.value?.contains(target)) return
      if (routeDepthOf(route()) === 0) {
        if (x > 40) return
        kind = 'sidebar'
      } else if (history.state?.sthFrom) {
        if (isEditableFocused(target)) return
        if (x > 40) {
          if (hasHorizontalScrollAncestor(target, mobileContent.value)) return
          if (window.getSelection()?.toString()) return
        }
        kind = 'back'
      } else {
        return
      }
    }
    if (interruptedTarget === undefined) {
      cachedWidth = Math.max(1, window.innerWidth)
      cachedExtent = Math.min(cachedWidth * 0.8, 320)
    }
    if (kind === 'sidebar' && !drawerRendered.value) {
      drawerRendered.value = true
      drawerOpenVisual.value = false
    }
    mobileGesture = {
      kind,
      startX: x,
      startY: y,
      samples: [{ x, t: event.timeStamp }],
      active: false,
      startOffset,
      interruptedTarget,
    }
    bindGestureListeners()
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
        unbindGestureListeners()
        if (gesture.interruptedTarget !== undefined) {
          settleSidebarGesture(gesture.interruptedTarget > 0, gesture.interruptedTarget, 0)
        } else if (gesture.kind === 'sidebar' && !navigationOpen.value && drawerRendered.value) {
          finishDrawerClose()
        }
        return
      }
      gesture.active = true
      setSwipeActive(true)
      if (gesture.kind === 'sidebar') {
        drawerRendered.value = true
        drawerOpenVisual.value = false
        liveOffset = gesture.startOffset ?? 0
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
        liveOffset = gesture.startOffset ?? cachedExtent
      }
      drawerDragging.value = true
    }

    if (event.cancelable) event.preventDefault()
    if (gesture.kind === 'back') {
      liveOffset = Math.max(0, Math.min(distance, cachedWidth))
    } else {
      const raw = gesture.kind === 'close'
        ? (gesture.startOffset ?? cachedExtent) - distance
        : (gesture.startOffset ?? 0) + distance
      liveOffset = Math.max(0, Math.min(raw, cachedExtent))
    }
    applyDragFrame()
  }

  function endMobileGesture(cancelled = false) {
    unbindGestureListeners()
    const gesture = mobileGesture
    mobileGesture = undefined
    if (!gesture) return
    const direction = gesture.kind === 'close' ? -1 : 1
    const velocityX = computeSwipeVelocity(gesture.samples, direction)

    if (gesture.kind === 'back') {
      const shouldGoBack = !cancelled && gesture.active && (liveOffset > cachedWidth * 0.3 || (velocityX > 0.45 && liveOffset > 20))
      const reduced = prefersReducedMotion()
      if (shouldGoBack) {
        const targetPath = typeof history.state?.sthFrom === 'string' ? history.state.sthFrom : mobileParent()
        if (hasBlockingLeave?.(targetPath)) {
          if (!gesture.active || liveOffset <= 1 || reduced) {
            drawerDragging.value = false
            clearDragDom()
            backRendered.value = false
            setSwipeActive(false)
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
          backRendered.value = false
          setSwipeActive(false)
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
        setSwipeActive(false)
        return
      }
      settleBackGesture({ cancelling: true, velocityX: 0 })
      return
    }

    if (cancelled || !gesture.active) {
      drawerDragging.value = false
      if (gesture.interruptedTarget !== undefined) {
        settleSidebarGesture(gesture.interruptedTarget > 0, gesture.interruptedTarget, 0)
        return
      }
      clearDragDom()
      setSwipeActive(false)
      if (navigationOpen.value) drawerOpenVisual.value = true
      else finishDrawerClose()
      return
    }
    const shouldOpen = gesture.kind === 'sidebar'
      ? (liveOffset > cachedExtent * 0.3 || velocityX > 0.45)
      : !(liveOffset < cachedExtent * 0.78 || velocityX > 0.45)
    const targetOffset = shouldOpen ? cachedExtent : 0
    const distance = Math.abs(targetOffset - liveOffset)
    const reduced = prefersReducedMotion()
    drawerDragging.value = false
    if (reduced || distance <= 1 || !workspaceSheetRef.value) {
      if (shouldOpen) {
        openDrawer(true)
        void nextTick(() => {
          clearDragDom()
          setSwipeActive(false)
        })
      } else {
        closeDrawer()
        finishDrawerClose()
        setSwipeActive(false)
      }
      return
    }
    settleSidebarGesture(shouldOpen, targetOffset, velocityX)
  }

  watch([routePath, desktop, searching], ([, isDesktop, isSearching]) => {
    if (!settling || isDesktop || isSearching) {
      endMobileGesture(true)
      if (settling && (isDesktop || isSearching)) {
        settling = false
        clearDragDom()
        clearOwnedNavInstant()
        backRendered.value = false
        setSwipeActive(false)
      }
    }
    if (drawerRendered.value && !navigationOpen.value) finishDrawerClose()
  })

  onBeforeUnmount(() => {
    unbindGestureListeners()
    clearTimeout(drawerCloseTimer)
    settling = false
    clearDragDom()
    clearOwnedNavInstant()
    setSwipeActive(false)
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
