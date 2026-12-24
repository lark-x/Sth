import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { routeDepthOf, type MatchedRoute } from '../router'
import {
  createTrackBinding,
  hasTouchMovedHorizontally,
  instantScrollLeft,
  prefersReducedMotion,
  scheduleSmoothScrollGuard,
} from './scroll-snap-track'

export interface DrawerScrollOptions {
  desktop: Ref<boolean>
  immersive: () => boolean
  searching: () => boolean
  mobileKeyboardOpen: Ref<boolean>
  route: () => MatchedRoute
  routePath: Ref<string>
  navigationOpen: Ref<boolean>
  trackRef: Ref<HTMLElement | undefined>
  paneRef: Ref<HTMLElement | undefined>
  scrimRef: Ref<HTMLElement | undefined>
  mobileContent: Ref<HTMLElement | undefined>
}

export function useDrawerScroll(options: DrawerScrollOptions) {
  const {
    desktop,
    immersive,
    searching,
    mobileKeyboardOpen,
    route,
    routePath,
    navigationOpen,
    trackRef,
    paneRef,
    scrimRef,
    mobileContent,
  } = options

  const drawerReady = ref(false)
  const drawerLocked = computed(() =>
    desktop.value
    || immersive()
    || searching()
    || mobileKeyboardOpen.value
    || (!navigationOpen.value && routeDepthOf(route()) > 0),
  )

  let touching = false
  let touchMoved = false
  let gestureActive = false
  let touchStartScrollLeft = 0
  let touchStartX = 0
  let touchStartTime = 0
  let programmaticTarget: number | null = null
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let snapRaf: number | undefined

  function drawerWidth(): number {
    const track = trackRef.value
    const maxScroll = track ? track.scrollWidth - track.clientWidth : 0
    if (maxScroll > 0) return maxScroll
    return paneRef.value?.offsetWidth || Math.min(Math.max(1, window.innerWidth) * 0.8, 320)
  }

  function setPaneVisible(visible: boolean) {
    const pane = paneRef.value
    if (!pane) return
    pane.style.visibility = visible ? 'visible' : 'hidden'
    pane.style.pointerEvents = visible ? 'auto' : 'none'
  }

  function updateScrim(scrollLeft: number, width: number) {
    const scrim = scrimRef.value
    if (!scrim) return
    const progress = Math.max(0, Math.min(1, 1 - scrollLeft / Math.max(1, width)))
    scrim.style.opacity = String(progress * 0.42)
    scrim.style.pointerEvents = progress > 0.5 ? 'auto' : 'none'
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

  function snapTo(open: boolean, instant = false) {
    const track = trackRef.value
    if (!track || desktop.value) return
    const width = drawerWidth()
    const target = open ? 0 : width
    clearSettleTimer()
    setPaneVisible(open || track.scrollLeft < width - 1)
    if (instant || prefersReducedMotion() || typeof track.scrollTo !== 'function') {
      programmaticTarget = null
      gestureActive = false
      instantScrollLeft(track, target)
      updateScrim(target, width)
      setPaneVisible(open)
      return
    }
    programmaticTarget = target
    track.scrollTo({ left: target, behavior: 'smooth' })
    scheduleSettle(260)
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
    if (!track || desktop.value || !drawerReady.value || touching) return
    const width = drawerWidth()
    const target = programmaticTarget
    const open = target !== null ? target < width * 0.5 : track.scrollLeft < width * 0.5
    if (target !== null && Math.abs(track.scrollLeft - target) > 2) {
      instantScrollLeft(track, target)
    }
    programmaticTarget = null
    gestureActive = false
    updateScrim(open ? 0 : width, width)
    setPaneVisible(open)
    if (navigationOpen.value !== open) {
      navigationOpen.value = open
    }
  }

  function scheduleSettle(delayMs = 140) {
    clearSettleTimer()
    if (touching) return
    settleTimer = setTimeout(settleFromScroll, delayMs)
  }

  function onDrawerScroll() {
    const track = trackRef.value
    if (!track || desktop.value || !drawerReady.value) return
    const width = drawerWidth()
    const sl = track.scrollLeft
    const suddenClosedTeleport = !navigationOpen.value
      && !gestureActive
      && programmaticTarget === null
      && touchStartScrollLeft >= width - 4
      && sl <= 2
    if (touching && touchMoved && !drawerLocked.value && !suddenClosedTeleport && Math.abs(sl - touchStartScrollLeft) > 2) {
      gestureActive = true
    }
    const allowMotion = gestureActive || programmaticTarget !== null || navigationOpen.value
    if ((!allowMotion && sl < width - 1) || suddenClosedTeleport) {
      // Reject accidental browser/focus/scrollIntoView shifts when the drawer is closed.
      track.scrollLeft = width
      updateScrim(width, width)
      setPaneVisible(false)
      return
    }
    setPaneVisible(sl < width - 1 || navigationOpen.value)
    updateScrim(sl, width)
    scheduleSettle(programmaticTarget !== null ? 260 : 140)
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
    touchStartScrollLeft = track?.scrollLeft ?? drawerWidth()
    touchStartX = e.touches?.[0]?.clientX ?? 0
    touchStartTime = performance.now()
    clearSettleTimer()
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
    if (!track || desktop.value || !drawerReady.value) {
      gestureActive = false
      clearSettleTimer()
      return
    }
    if (Math.abs(track.scrollLeft - touchStartScrollLeft) <= 2) {
      gestureActive = false
      clearSettleTimer()
      return
    }
    const width = drawerWidth()
    const sl = track.scrollLeft
    const dt = Math.max(1, performance.now() - touchStartTime)
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX
    const dx = endX - touchStartX
    const wasOpen = touchStartScrollLeft <= 4
    const wasClosed = touchStartScrollLeft >= width - 4
    if (wasOpen && sl > 2 && sl < width * 0.5) {
      if (sl > width * 0.22 || (sl > 16 && sl / dt > 0.35) || (-dx > 36 && -dx / dt > 0.35)) {
        snapTo(false)
        return
      }
    } else if (wasClosed && sl < width - 2 && sl > width * 0.5) {
      const opened = width - sl
      if (opened > width * 0.30 || (opened > 24 && opened / dt > 0.45) || (dx > 36 && dx / dt > 0.45)) {
        snapTo(true)
        return
      }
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
      clearSettleTimer()
      return
    }
    scheduleSettle(140)
  }

  const onScrollEnd = () => {
    settleFromScroll()
  }

  function syncTrackPosition() {
    const track = trackRef.value
    if (!track || desktop.value) return
    const width = drawerWidth()
    const open = navigationOpen.value
    const target = open ? 0 : width
    programmaticTarget = null
    gestureActive = false
    track.scrollLeft = target
    updateScrim(target, width)
    setPaneVisible(open)
    drawerReady.value = true
  }

  const trackBinding = createTrackBinding({
    onScrollEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onResize: track => {
      if (desktop.value || navigationOpen.value || !drawerReady.value || touching || gestureActive) return
      const width = drawerWidth()
      if (Math.abs(track.scrollLeft - width) > 1) {
        track.scrollLeft = width
        updateScrim(width, width)
        setPaneVisible(false)
      }
    },
  })

  function attachTrackListeners() {
    trackBinding.attach(trackRef.value)
  }

  function detachTrackListeners() {
    trackBinding.detach()
  }

  watch([navigationOpen, routePath], ([open, nextPath], [prevOpen, prevPath]) => {
    if (desktop.value) return
    const routeChanged = nextPath !== prevPath
    if (routeChanged) {
      touching = false
      gestureActive = false
      clearSettleTimer()
    }
    const track = trackRef.value
    if (track && drawerReady.value) {
      const width = drawerWidth()
      const target = open ? 0 : width
      if (routeChanged) {
        snapTo(open, true)
      } else if (Math.abs(track.scrollLeft - target) > 2) {
        snapTo(open, false)
      } else {
        snapTo(open, true)
      }
    }
    if (prevOpen && !open && !routeChanged) {
      void nextTick(() => {
        mobileContent.value?.querySelector<HTMLElement>('[aria-label="打开导航"]:not([inert] *)')?.focus({ preventScroll: true })
      })
    }
  })

  watch(desktop, isDesktop => {
    if (isDesktop) {
      drawerReady.value = false
      clearSettleTimer()
      touching = false
      gestureActive = false
      programmaticTarget = null
      return
    }
    void nextTick(() => {
      attachTrackListeners()
      syncTrackPosition()
    })
  })

  onMounted(() => {
    attachTrackListeners()
    syncTrackPosition()
  })

  onBeforeUnmount(() => {
    clearSettleTimer()
    detachTrackListeners()
  })

  return {
    drawerReady,
    drawerLocked,
    openDrawer: () => {
      navigationOpen.value = true
    },
    closeDrawer: () => {
      navigationOpen.value = false
    },
    onDrawerScroll,
  }
}
