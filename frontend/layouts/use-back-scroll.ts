// 原生 CSS scroll-snap 驱动的移动端页面返回栈状态机（复用 iOS UIScrollView 120Hz 合成层滑动，零 JS touchmove）。
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type InjectionKey, type Ref } from 'vue'
import type { BackOptions } from '../navigation/context'
import { hasHorizontalScrollAncestor } from './edge-gesture-helpers'
import {
  createTrackBinding,
  hasTouchMovedHorizontally,
  instantScrollLeft,
  prefersReducedMotion,
  scheduleSmoothScrollGuard,
} from './scroll-snap-track'
import { STUDIO_SHELL } from './studio-state'

export interface MobileStackParent {
  registerChildOpen: (id: symbol, open: boolean) => void
}

export const MOBILE_STACK_KEY: InjectionKey<MobileStackParent> = Symbol('sth-mobile-stack')
export const CROSS_ROUTE_STACK_KEY: InjectionKey<Ref<boolean>> = Symbol('sth-cross-route-stack')

const EDITABLE_TARGETS = 'input, textarea, [contenteditable="true"], [contenteditable=""]'

export interface BackScrollOptions {
  open: Ref<boolean>
  locked: () => boolean
  skipNextTransition: Readonly<Ref<boolean>>
  trackRef: Ref<HTMLElement | undefined>
  underlayRef: Ref<HTMLElement | undefined>
  scrimRef: Ref<HTMLElement | undefined>
  topRef: Ref<HTMLElement | undefined>
  hasBlockingLeave?: () => boolean
  instantClose?: () => boolean
  onBack: (options: BackOptions) => void
  onAfterLeave?: () => void
  onAfterEnter?: () => void
}

export function useBackScroll(options: BackScrollOptions) {
  const {
    open,
    locked,
    skipNextTransition,
    trackRef,
    underlayRef,
    scrimRef,
    topRef,
    hasBlockingLeave,
    instantClose,
    onBack,
    onAfterLeave,
    onAfterEnter,
  } = options

  const mountedTop = ref(open.value)
  const openChildren = ref(0)
  const childSet = new Set<symbol>()
  const editableFocused = ref(false)
  const stackId = Symbol('mobile-stack-instance')
  const parent = inject(MOBILE_STACK_KEY, null)

  function registerChildOpen(id: symbol, childOpen: boolean) {
    if (childOpen) childSet.add(id)
    else childSet.delete(id)
    openChildren.value = childSet.size
  }

  watch(mountedTop, isMounted => {
    parent?.registerChildOpen(stackId, isMounted)
  }, { immediate: true })

  const effectiveLocked = computed(() =>
    locked()
    || openChildren.value > 0
    || STUDIO_SHELL.mobileKeyboard
    || editableFocused.value
    || !mountedTop.value,
  )

  let touching = false
  let touchMoved = false
  let gestureActive = false
  let entering = false
  let pendingBlockedBack = false
  let touchStartScrollLeft = 0
  let touchStartX = 0
  let touchStartTime = 0
  let programmaticTarget: number | null = null
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let snapRaf: number | undefined
  let boundTop: HTMLElement | undefined

  function width(): number {
    return trackRef.value?.clientWidth || Math.max(1, window.innerWidth)
  }

  function clearSettleTimer() {
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer)
      settleTimer = undefined
    }
    if (snapRaf !== undefined) {
      cancelAnimationFrame(snapRaf)
      snapRaf = undefined
    }
  }

  function setUnderlayVisual(scrollLeft: number, w: number) {
    const underlay = underlayRef.value
    const scrim = scrimRef.value
    const progress = Math.max(0, Math.min(1, scrollLeft / Math.max(1, w)))
    if (underlay) {
      underlay.style.visibility = progress < 0.995 ? 'visible' : 'hidden'
      underlay.style.transform = progress < 0.995 && progress > 0.005
        ? `translate3d(${(-14 * progress).toFixed(2)}%, 0, 0)`
        : ''
    }
    if (scrim) {
      scrim.style.opacity = progress < 0.995 && progress > 0.005
        ? (0.14 * progress).toFixed(3)
        : '0'
    }
  }

  function clearDragVisual() {
    topRef.value?.classList.remove('mobile-stack-detail--dragging')
    const underlay = underlayRef.value
    if (underlay) {
      underlay.style.transform = ''
    }
    const scrim = scrimRef.value
    if (scrim) {
      scrim.style.opacity = '0'
    }
  }

  function finishClosed() {
    programmaticTarget = null
    gestureActive = false
    entering = false
    pendingBlockedBack = false
    clearSettleTimer()
    clearDragVisual()
    if (underlayRef.value) underlayRef.value.style.visibility = 'visible'
    if (mountedTop.value) {
      mountedTop.value = false
      onAfterLeave?.()
    }
  }

  function snapTo(targetOpen: boolean, instant = false) {
    const track = trackRef.value
    if (!track) return
    const w = width()
    const target = targetOpen ? w : 0
    clearSettleTimer()
    if (underlayRef.value) {
      underlayRef.value.style.visibility = !targetOpen || track.scrollLeft < w - 1 ? 'visible' : 'hidden'
    }
    if (instant || prefersReducedMotion() || typeof track.scrollTo !== 'function') {
      programmaticTarget = null
      gestureActive = false
      topRef.value?.classList.remove('mobile-stack-detail--dragging')
      instantScrollLeft(track, target)
      setUnderlayVisual(target, w)
      return
    }
    programmaticTarget = target
    track.scrollTo({ left: target, behavior: 'smooth' })
    scheduleSettle(280)
    snapRaf = scheduleSmoothScrollGuard(
      trackRef,
      target,
      () => !touching && programmaticTarget === target,
      () => { snapRaf = undefined },
    )
  }

  function settleFromScroll() {
    clearSettleTimer()
    const track = trackRef.value
    if (!track || !mountedTop.value || touching) return
    if (entering && programmaticTarget === null) return
    const w = width()
    const target = programmaticTarget
    const settledOpen = target !== null ? target >= w * 0.5 : track.scrollLeft >= w * 0.5
    if (target !== null && Math.abs(track.scrollLeft - target) > 2) {
      instantScrollLeft(track, target)
    }
    programmaticTarget = null
    gestureActive = false
    topRef.value?.classList.remove('mobile-stack-detail--dragging')
    clearDragVisual()
    if (!settledOpen) {
      if (underlayRef.value) underlayRef.value.style.visibility = 'visible'
      if (open.value) {
        onBack({ instant: true })
      } else {
        mountedTop.value = false
        onAfterLeave?.()
      }
      return
    }
    if (underlayRef.value) underlayRef.value.style.visibility = 'hidden'
    if (pendingBlockedBack) {
      pendingBlockedBack = false
      onBack({ instant: false })
    } else if (entering) {
      entering = false
      onAfterEnter?.()
    }
  }

  function scheduleSettle(delayMs = 140) {
    clearSettleTimer()
    if (touching) return
    settleTimer = setTimeout(settleFromScroll, delayMs)
  }

  function onScroll() {
    const track = trackRef.value
    if (!track || !mountedTop.value) return
    const w = width()
    const sl = track.scrollLeft
    const suddenOpenTeleport = open.value
      && !gestureActive
      && programmaticTarget === null
      && touchStartScrollLeft >= w - 4
      && sl <= 2
    if (touching && touchMoved && !effectiveLocked.value && !suddenOpenTeleport && Math.abs(sl - touchStartScrollLeft) > 2) {
      gestureActive = true
      topRef.value?.classList.add('mobile-stack-detail--dragging')
    }
    const allowMotion = gestureActive || programmaticTarget !== null || !open.value
    if (open.value && ((!allowMotion && sl < w - 1) || suddenOpenTeleport)) {
      track.scrollLeft = w
      topRef.value?.classList.remove('mobile-stack-detail--dragging')
      if (underlayRef.value) {
        underlayRef.value.style.visibility = 'hidden'
        underlayRef.value.style.transform = ''
      }
      if (scrimRef.value) scrimRef.value.style.opacity = '0'
      return
    }
    setUnderlayVisual(sl, w)
    scheduleSettle(programmaticTarget !== null ? 280 : 140)
  }

  const onTouchStart = (e: TouchEvent) => {
    const track = trackRef.value
    if (programmaticTarget !== null && track) {
      track.scrollLeft = track.scrollLeft
    }
    touching = true
    touchMoved = !(e.touches?.length)
    gestureActive = false
    programmaticTarget = null
    touchStartScrollLeft = track?.scrollLeft ?? (open.value ? width() : 0)
    touchStartX = e.touches?.[0]?.clientX ?? 0
    touchStartTime = performance.now()
    clearSettleTimer()
    if (!effectiveLocked.value && open.value && mountedTop.value) {
      const target = e.target instanceof Element ? e.target : null
      if (touchStartX > 40 && target && hasHorizontalScrollAncestor(target, track)) {
        touching = false
        touchMoved = false
        return
      }
      if (underlayRef.value) {
        underlayRef.value.style.visibility = 'visible'
        underlayRef.value.style.transform = 'translate3d(-14%, 0, 0)'
      }
      if (scrimRef.value) scrimRef.value.style.opacity = '0.14'
    }
  }

  const onTouchMove = (e: TouchEvent) => {
    if (!touching || touchMoved) return
    if (hasTouchMovedHorizontally(e, touchStartX)) {
      touchMoved = true
    }
  }

  const onTouchEnd = (e: TouchEvent) => {
    if (!touching) return
    touching = false
    touchMoved = false
    const track = trackRef.value
    if (!track || !mountedTop.value) {
      gestureActive = false
      clearDragVisual()
      clearSettleTimer()
      return
    }
    const w = width()
    const sl = track.scrollLeft
    if (Math.abs(sl - touchStartScrollLeft) <= 2) {
      gestureActive = false
      topRef.value?.classList.remove('mobile-stack-detail--dragging')
      clearDragVisual()
      if (underlayRef.value) underlayRef.value.style.visibility = open.value ? 'hidden' : 'visible'
      clearSettleTimer()
      return
    }
    if (open.value && sl < w - 2) {
      const dragged = w - sl
      const dt = Math.max(1, performance.now() - touchStartTime)
      const endX = e.changedTouches?.[0]?.clientX ?? touchStartX
      const dx = endX - touchStartX
      const shouldGoBack = dragged > w * 0.25
        || (dragged > 20 && dragged / dt > 0.40)
        || (dx > 36 && dx / dt > 0.40)
      if (shouldGoBack && hasBlockingLeave?.()) {
        pendingBlockedBack = true
        snapTo(true, false)
        return
      }
      if (shouldGoBack) {
        if (sl > 2) snapTo(false, false)
        else settleFromScroll()
        return
      }
      if (sl < w - 2) snapTo(true, false)
      else scheduleSettle(140)
      return
    }
    scheduleSettle(140)
  }

  const onTouchCancel = () => {
    if (!touching) return
    touching = false
    touchMoved = false
    const track = trackRef.value
    if (!track || Math.abs(track.scrollLeft - touchStartScrollLeft) <= 2) {
      gestureActive = false
      topRef.value?.classList.remove('mobile-stack-detail--dragging')
      clearDragVisual()
      if (underlayRef.value) underlayRef.value.style.visibility = open.value ? 'hidden' : 'visible'
      clearSettleTimer()
      return
    }
    scheduleSettle(140)
  }

  const onScrollEnd = () => {
    settleFromScroll()
  }

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target
    if (target instanceof Element && target.matches(EDITABLE_TARGETS)) {
      editableFocused.value = true
    }
  }

  const onFocusOut = () => {
    const active = document.activeElement
    const top = topRef.value
    editableFocused.value = Boolean(
      active instanceof Element && top?.contains(active) && active.matches(EDITABLE_TARGETS),
    )
  }

  function detachTopListeners() {
    if (!boundTop) return
    boundTop.removeEventListener('focusin', onFocusIn)
    boundTop.removeEventListener('focusout', onFocusOut)
    boundTop = undefined
  }

  function attachTopListeners() {
    const top = topRef.value
    if (boundTop === top) return
    detachTopListeners()
    if (!top) return
    boundTop = top
    top.addEventListener('focusin', onFocusIn, { passive: true })
    top.addEventListener('focusout', onFocusOut, { passive: true })
  }

  const trackBinding = createTrackBinding({
    onScrollEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onResize: track => {
      if (!open.value || !mountedTop.value || touching || gestureActive || programmaticTarget !== null) return
      const w = width()
      if (Math.abs(track.scrollLeft - w) > 1) {
        track.scrollLeft = w
        setUnderlayVisual(w, w)
      }
    },
  })

  function attachTrackListeners() {
    trackBinding.attach(trackRef.value)
  }

  function detachTrackListeners() {
    trackBinding.detach()
  }

  watch(topRef, () => {
    attachTopListeners()
  })

  watch(open, (isOpen, wasOpen) => {
    if (isOpen && !wasOpen) {
      clearSettleTimer()
      programmaticTarget = null
      touching = false
      gestureActive = false
      pendingBlockedBack = false
      entering = true
      mountedTop.value = true
      void nextTick(() => {
        const track = trackRef.value
        if (!track || !open.value) return
        attachTrackListeners()
        attachTopListeners()
        if (skipNextTransition.value || prefersReducedMotion()) {
          snapTo(true, true)
          entering = false
          onAfterEnter?.()
          return
        }
        track.scrollLeft = 0
        if (underlayRef.value) underlayRef.value.style.visibility = 'visible'
        snapRaf = requestAnimationFrame(() => {
          snapRaf = undefined
          if (open.value && mountedTop.value) snapTo(true, false)
        })
      })
      return
    }
    if (!isOpen && wasOpen) {
      clearSettleTimer()
      programmaticTarget = null
      entering = false
      pendingBlockedBack = false
      touching = false
      const track = trackRef.value
      if (!track || track.scrollLeft <= 2 || skipNextTransition.value || instantClose?.() || prefersReducedMotion()) {
        if (track) snapTo(false, true)
        finishClosed()
        return
      }
      mountedTop.value = true
      if (underlayRef.value) underlayRef.value.style.visibility = 'visible'
      snapTo(false, false)
    }
  })

  onMounted(() => {
    attachTrackListeners()
    attachTopListeners()
    if (open.value) {
      mountedTop.value = true
      void nextTick(() => {
        if (!open.value) return
        attachTopListeners()
        snapTo(true, true)
      })
    } else if (underlayRef.value) {
      underlayRef.value.style.visibility = 'visible'
    }
  })

  onBeforeUnmount(() => {
    clearSettleTimer()
    detachTrackListeners()
    detachTopListeners()
    parent?.registerChildOpen(stackId, false)
  })

  return {
    mountedTop,
    effectiveLocked,
    registerChildOpen,
    onScroll,
  }
}
