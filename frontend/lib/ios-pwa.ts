// Guard mobile/iOS PWA viewports against pinch-to-zoom without blocking single-finger scroll, selection, or system edge gestures.
export function installMobileViewportGuards(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}

  const isMobileViewport = () =>
    window.matchMedia('(pointer: coarse), (max-width: 63.999rem)').matches

  const allowsPinchZoom = (target: EventTarget | null) =>
    target instanceof Element && Boolean(target.closest('[data-pinch-zoom]'))

  const onGesture = (event: Event) => {
    if (!isMobileViewport() || allowsPinchZoom(event.target)) return
    if (event.cancelable) event.preventDefault()
  }

  const onTouchStart = (event: TouchEvent) => {
    if (!isMobileViewport() || allowsPinchZoom(event.target)) return
    if (event.touches.length > 1 && event.cancelable) {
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
