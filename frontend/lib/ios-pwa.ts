// Guard mobile/iOS PWA viewports against pinch-to-zoom without blocking single-finger scroll, selection, or edge gestures.
export function installMobileViewportGuards(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}

  const isMobileViewport = () =>
    window.matchMedia('(pointer: coarse), (max-width: 63.999rem)').matches

  const onGesture = (event: Event) => {
    if (!isMobileViewport()) return
    if (event.cancelable) event.preventDefault()
  }

  const INTERACTIVE_EDGE_SELECTOR = 'button, a, input, textarea, select, label, [role="button"], [role="slider"], [contenteditable], [data-no-edge-gesture]'

  const onTouchStart = (event: TouchEvent) => {
    if (!isMobileViewport()) return
    if (event.touches.length > 1 && event.cancelable) {
      event.preventDefault()
      return
    }
    if (event.touches.length === 1 && event.cancelable) {
      const touch = event.touches[0]!
      const nearEdge = touch.clientX <= 20 || touch.clientX >= window.innerWidth - 20
      if (!nearEdge) return
      const target = event.target instanceof Element ? event.target : null
      if (touch.clientX <= 20 && target?.closest('[data-drawer-track]:not([data-drawer-locked="true"]), [data-back-track]:not([data-back-locked="true"])')) return
      if (target?.closest(INTERACTIVE_EDGE_SELECTOR)) return
      event.preventDefault()
    }
  }

  const options: AddEventListenerOptions = { passive: false }
  document.addEventListener('gesturestart', onGesture, options)
  document.addEventListener('gesturechange', onGesture, options)
  document.addEventListener('gestureend', onGesture, options)
  document.addEventListener('touchstart', onTouchStart, options)

  return () => {
    document.removeEventListener('gesturestart', onGesture)
    document.removeEventListener('gesturechange', onGesture)
    document.removeEventListener('gestureend', onGesture)
    document.removeEventListener('touchstart', onTouchStart)
  }
}
