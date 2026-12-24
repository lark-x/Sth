import type { Ref } from 'vue'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function instantScrollLeft(track: HTMLElement, target: number): void {
  if (typeof track.scrollTo === 'function') {
    track.scrollTo({ left: target, behavior: 'instant' as ScrollBehavior })
  }
  track.scrollLeft = target
}

export function scheduleSmoothScrollGuard(
  trackRef: Ref<HTMLElement | undefined>,
  target: number,
  shouldReassert: () => boolean,
  onClear: () => void,
): number {
  return requestAnimationFrame(() => {
    onClear()
    const el = trackRef.value
    if (!el || !shouldReassert()) return
    if (Math.abs(el.scrollLeft - target) > 2) {
      el.scrollTo({ left: target, behavior: 'smooth' })
    }
  })
}

export function hasTouchMovedHorizontally(e: TouchEvent, startX: number, threshold = 4): boolean {
  const x = e.touches?.[0]?.clientX
  return x !== undefined && Math.abs(x - startX) >= threshold
}

export interface TrackBindingHandlers {
  onScrollEnd: () => void
  onTouchStart: (e: TouchEvent) => void
  onTouchMove: (e: TouchEvent) => void
  onTouchEnd: (e: TouchEvent) => void
  onTouchCancel: () => void
  onResize: (track: HTMLElement) => void
}

export function createTrackBinding(handlers: TrackBindingHandlers) {
  let boundTrack: HTMLElement | undefined
  let resizeObserver: ResizeObserver | undefined

  function detach() {
    if (!boundTrack) return
    boundTrack.removeEventListener('scrollend', handlers.onScrollEnd)
    boundTrack.removeEventListener('touchstart', handlers.onTouchStart)
    boundTrack.removeEventListener('touchmove', handlers.onTouchMove)
    boundTrack.removeEventListener('touchend', handlers.onTouchEnd)
    boundTrack.removeEventListener('touchcancel', handlers.onTouchCancel)
    boundTrack = undefined
    resizeObserver?.disconnect()
    resizeObserver = undefined
  }

  function attach(track: HTMLElement | undefined) {
    if (!track || boundTrack === track) return
    detach()
    boundTrack = track
    track.addEventListener('scrollend', handlers.onScrollEnd, { passive: true })
    track.addEventListener('touchstart', handlers.onTouchStart, { passive: true })
    track.addEventListener('touchmove', handlers.onTouchMove, { passive: true })
    track.addEventListener('touchend', handlers.onTouchEnd, { passive: true })
    track.addEventListener('touchcancel', handlers.onTouchCancel, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => handlers.onResize(track))
      resizeObserver.observe(track)
    }
  }

  return { attach, detach }
}
