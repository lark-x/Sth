import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { routeDepthOf, type MatchedRoute } from '../router'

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
  onBack: (fallback: string) => void
}

type MobileGesture = {
  kind: 'sidebar' | 'back' | 'close'
  startX: number
  startY: number
  lastX: number
  lastTime: number
  velocityX: number
  active: boolean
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
  } = options

  const drawerRendered = ref(false)
  const drawerOpenVisual = ref(false)
  const drawerDragging = ref(false)
  const backRendered = ref(false)
  let drawerCloseTimer: ReturnType<typeof setTimeout> | undefined
  let dragRaf: number | undefined
  let liveOffset = 0
  let mobileGesture: MobileGesture | undefined

  function drawerExtent() {
    return Math.min(window.innerWidth * 0.8, 320)
  }

  function applyDragFrame() {
    dragRaf = undefined
    if (!drawerDragging.value) return
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.style.transform = `translate3d(${liveOffset}px, 0, 0)`
    }
    if (backRendered.value) {
      if (backScrimRef.value) {
        backScrimRef.value.style.opacity = String(Math.max(0, 0.18 * (1 - liveOffset / Math.max(1, window.innerWidth))))
      }
    } else {
      mobileHistoryRef.value?.setDragOffset(liveOffset, drawerExtent())
    }
  }

  function scheduleDragFrame() {
    if (dragRaf !== undefined) return
    dragRaf = requestAnimationFrame(applyDragFrame)
  }

  function clearDragDom() {
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    if (workspaceSheetRef.value) {
      workspaceSheetRef.value.style.transform = ''
    }
    if (backScrimRef.value) {
      backScrimRef.value.style.opacity = ''
    }
    mobileHistoryRef.value?.clearDragStyle()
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

  function endBackGesture(cancelled: boolean) {
    if (!backRendered.value) return
    backRendered.value = false
    if (cancelled) {
      void nextTick(clearDragDom)
      return
    }
    clearDragDom()
    onBack(mobileParent())
  }

  function startMobileGesture(event: TouchEvent) {
    if (event.touches.length !== 1) return endMobileGesture(true)
    if (desktop.value || immersive() || searching()) return
    const target = event.target
    if (!(target instanceof Element) || target.closest('input, textarea, [contenteditable], [role="slider"], [role="menu"], [data-no-edge-gesture], [role="dialog"]:not(.mobile-library)')) return
    const { clientX: x, clientY: y } = event.touches[0]!
    let kind: MobileGesture['kind']
    if (navigationOpen.value || drawerRendered.value) {
      if (target.closest('[role="dialog"]') && !target.closest('.mobile-library')) return
      kind = 'close'
    } else {
      if (x > 32 || !mobileContent.value?.contains(target)) return
      if (routeDepthOf(route()) === 0) kind = 'sidebar'
      else if (history.state?.sthFrom) kind = 'back'
      else return
    }
    mobileGesture = { kind, startX: x, startY: y, lastX: x, lastTime: event.timeStamp, velocityX: 0, active: false }
  }

  function moveMobileGesture(event: TouchEvent) {
    const gesture = mobileGesture
    if (!gesture) return
    if (event.touches.length !== 1) return endMobileGesture(true)
    const { clientX: x, clientY: y } = event.touches[0]!
    const direction = gesture.kind === 'close' ? -1 : 1
    const distance = (x - gesture.startX) * direction
    const vertical = Math.abs(y - gesture.startY)
    if (!gesture.active) {
      if (distance < 8 && vertical < 10) return
      if (distance < vertical || distance <= 0) {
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
        backRendered.value = true
        liveOffset = 0
      } else {
        liveOffset = extent
      }
      drawerDragging.value = true
    }
    if (event.cancelable) event.preventDefault()
    gesture.velocityX = direction * (x - gesture.lastX) / Math.max(1, event.timeStamp - gesture.lastTime)
    gesture.lastX = x
    gesture.lastTime = event.timeStamp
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
    if (gesture.kind === 'back') {
      drawerDragging.value = false
      const shouldGoBack = !cancelled && gesture.active && (liveOffset > drawerExtent() * 0.3 || gesture.velocityX > 0.45)
      endBackGesture(!shouldGoBack)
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
      ? (liveOffset > extent * 0.3 || gesture.velocityX > 0.45)
      : !(liveOffset < extent * 0.78 || gesture.velocityX > 0.45)
    drawerDragging.value = false
    if (shouldOpen) {
      openDrawer(true)
      void nextTick(clearDragDom)
    } else {
      closeDrawer()
      void nextTick(clearDragDom)
    }
  }

  watch([routePath, desktop, searching], () => {
    endMobileGesture(true)
    if (drawerRendered.value && !navigationOpen.value) finishDrawerClose()
  })

  onBeforeUnmount(() => {
    clearTimeout(drawerCloseTimer)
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
