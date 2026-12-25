// 图库大图查看手势：双指缩放 (1x–4x)、缩放后拖拽平移、双击放大/还原、左右滑切换、顶部下拉返回。
import { computed, ref } from 'vue'

export const GALLERY_MIN_SCALE = 1
export const GALLERY_MAX_SCALE = 4
export const GALLERY_DOUBLE_TAP_SCALE = 2.2
export const GALLERY_SWIPE_THRESHOLD_PX = 56
export const GALLERY_SWIPE_VELOCITY = 0.45
export const GALLERY_DISMISS_THRESHOLD_PX = 96
export const GALLERY_DISMISS_VELOCITY = 0.55

export function clampScale(value: number, allowRubberBand = false): number {
  const min = allowRubberBand ? 0.92 : GALLERY_MIN_SCALE
  const max = allowRubberBand ? 4.5 : GALLERY_MAX_SCALE
  return Math.min(max, Math.max(min, value))
}

export function clampPan(offset: number, size: number, scale: number): number {
  if (scale <= 1 || size <= 0) return 0
  const maxOffset = ((scale - 1) * size) / 2
  return Math.min(maxOffset, Math.max(-maxOffset, offset))
}

export function resolveHorizontalSwipe(
  dx: number,
  velocityX: number,
  canPrev: boolean,
  canNext: boolean,
): 'prev' | 'next' | null {
  if ((dx > GALLERY_SWIPE_THRESHOLD_PX || velocityX > GALLERY_SWIPE_VELOCITY) && canPrev) return 'prev'
  if ((dx < -GALLERY_SWIPE_THRESHOLD_PX || velocityX < -GALLERY_SWIPE_VELOCITY) && canNext) return 'next'
  return null
}

export function resolveDismissPull(dy: number, velocityY: number): boolean {
  return dy > GALLERY_DISMISS_THRESHOLD_PX || velocityY > GALLERY_DISMISS_VELOCITY
}

export function toggleDoubleTapZoom(
  currentScale: number,
  tapX: number,
  tapY: number,
  rect: { left: number; top: number; width: number; height: number },
): { scale: number; tx: number; ty: number } {
  if (currentScale > 1.05) return { scale: 1, tx: 0, ty: 0 }
  const nextScale = GALLERY_DOUBLE_TAP_SCALE
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const rawTx = -(tapX - cx) * (nextScale - 1)
  const rawTy = -(tapY - cy) * (nextScale - 1)
  return {
    scale: nextScale,
    tx: clampPan(rawTx, rect.width, nextScale),
    ty: clampPan(rawTy, rect.height, nextScale),
  }
}

export interface GalleryGestureOptions {
  canPrev: () => boolean
  canNext: () => boolean
  isAtTop: () => boolean
  onPrev: () => void
  onNext: () => void
  onDismiss: () => void
}

function touchDistance(a: Touch, b: Touch): number {
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
}

export function useGalleryGestures(options: GalleryGestureOptions) {
  const scale = ref(1)
  const tx = ref(0)
  const ty = ref(0)
  const swipeOffsetX = ref(0)
  const dismissOffsetY = ref(0)
  const dragging = ref(false)

  let mode: 'idle' | 'pinch' | 'pan' | 'swipe' | 'dismiss' = 'idle'
  let startX = 0
  let startY = 0
  let startTime = 0
  let startTx = 0
  let startTy = 0
  let startScale = 1
  let startDistance = 1
  let lastTapTime = 0
  let lastTapX = 0
  let lastTapY = 0
  let stageWidth = 360
  let stageHeight = 360

  const isZoomed = computed(() => scale.value > 1.05)

  const imageStyle = computed(() => {
    const dismissScale = dismissOffsetY.value > 0
      ? Math.max(0.86, 1 - dismissOffsetY.value / 900)
      : 1
    const totalScale = scale.value * dismissScale
    const x = tx.value + swipeOffsetX.value
    const y = ty.value + dismissOffsetY.value
    return {
      transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${totalScale.toFixed(3)})`,
      transition: dragging.value ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
    }
  })

  const stageStyle = computed(() => ({
    touchAction: isZoomed.value || dragging.value ? 'none' : 'pan-y',
    opacity: dismissOffsetY.value > 0 ? String(Math.max(0.6, 1 - dismissOffsetY.value / 480)) : undefined,
  }))

  function reset() {
    mode = 'idle'
    dragging.value = false
    scale.value = 1
    tx.value = 0
    ty.value = 0
    swipeOffsetX.value = 0
    dismissOffsetY.value = 0
  }

  function updateStageSize(el: EventTarget | null) {
    if (el instanceof HTMLElement) {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0) stageWidth = rect.width
      if (rect.height > 0) stageHeight = rect.height
    }
  }

  function onTouchStart(event: TouchEvent) {
    updateStageSize(event.currentTarget)
    if (event.touches.length === 2) {
      mode = 'pinch'
      dragging.value = true
      swipeOffsetX.value = 0
      dismissOffsetY.value = 0
      startDistance = Math.max(1, touchDistance(event.touches[0]!, event.touches[1]!))
      startScale = scale.value
      startTx = tx.value
      startTy = ty.value
      return
    }
    if (event.touches.length !== 1) return
    const touch = event.touches[0]!
    startX = touch.clientX
    startY = touch.clientY
    startTime = Date.now()
    startTx = tx.value
    startTy = ty.value
    mode = scale.value > 1.05 ? 'pan' : 'idle'
    dragging.value = mode === 'pan'
  }

  function onTouchMove(event: TouchEvent) {
    if (mode === 'pinch' && event.touches.length === 2) {
      event.preventDefault()
      const dist = touchDistance(event.touches[0]!, event.touches[1]!)
      const nextScale = clampScale(startScale * (dist / startDistance), true)
      scale.value = nextScale
      tx.value = clampPan(startTx, stageWidth, nextScale)
      ty.value = clampPan(startTy, stageHeight, nextScale)
      return
    }
    if (event.touches.length !== 1) return
    const touch = event.touches[0]!
    const dx = touch.clientX - startX
    const dy = touch.clientY - startY

    if (mode === 'pan') {
      event.preventDefault()
      tx.value = clampPan(startTx + dx, stageWidth, scale.value)
      ty.value = clampPan(startTy + dy, stageHeight, scale.value)
      return
    }

    if (mode === 'idle') {
      if (Math.hypot(dx, dy) < 10) return
      if (Math.abs(dx) > Math.abs(dy) * 1.2 && (options.canPrev() || options.canNext())) {
        mode = 'swipe'
        dragging.value = true
      } else if (dy > 0 && dy > Math.abs(dx) * 1.2 && options.isAtTop()) {
        mode = 'dismiss'
        dragging.value = true
      } else {
        return
      }
    }

    if (mode === 'swipe') {
      event.preventDefault()
      const resisted = (dx > 0 && !options.canPrev()) || (dx < 0 && !options.canNext()) ? dx * 0.25 : dx
      swipeOffsetX.value = resisted
    } else if (mode === 'dismiss') {
      if (dy <= 0) {
        dismissOffsetY.value = 0
        return
      }
      event.preventDefault()
      dismissOffsetY.value = dy
    }
  }

  function onTouchEnd(event: TouchEvent) {
    const dt = Math.max(1, Date.now() - startTime)
    if (mode === 'pinch') {
      dragging.value = false
      if (scale.value < 1.05) {
        scale.value = 1
        tx.value = 0
        ty.value = 0
      } else {
        const clamped = clampScale(scale.value, false)
        scale.value = clamped
        tx.value = clampPan(tx.value, stageWidth, clamped)
        ty.value = clampPan(ty.value, stageHeight, clamped)
      }
      mode = 'idle'
      return
    }

    if (mode === 'swipe') {
      const dx = swipeOffsetX.value
      const vx = dx / dt
      const action = resolveHorizontalSwipe(dx, vx, options.canPrev(), options.canNext())
      dragging.value = false
      swipeOffsetX.value = 0
      mode = 'idle'
      if (action === 'prev') options.onPrev()
      else if (action === 'next') options.onNext()
      return
    }

    if (mode === 'dismiss') {
      const dy = dismissOffsetY.value
      const vy = dy / dt
      dragging.value = false
      mode = 'idle'
      if (resolveDismissPull(dy, vy)) {
        dismissOffsetY.value = 0
        options.onDismiss()
      } else {
        dismissOffsetY.value = 0
      }
      return
    }

    if (mode === 'pan') {
      dragging.value = false
      mode = 'idle'
    }

    // Detect clean double-tap to toggle zoom.
    if (event.changedTouches.length === 1 && event.touches.length === 0) {
      const touch = event.changedTouches[0]!
      const moved = Math.hypot(touch.clientX - startX, touch.clientY - startY)
      const now = Date.now()
      if (moved < 12) {
        if (now - lastTapTime < 280 && Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY) < 28) {
          lastTapTime = 0
          const el = event.currentTarget
          const rect = el instanceof HTMLElement
            ? el.getBoundingClientRect()
            : { left: 0, top: 0, width: stageWidth, height: stageHeight }
          const next = toggleDoubleTapZoom(scale.value, touch.clientX, touch.clientY, rect)
          scale.value = next.scale
          tx.value = next.tx
          ty.value = next.ty
        } else {
          lastTapTime = now
          lastTapX = touch.clientX
          lastTapY = touch.clientY
        }
      }
    }
  }

  function onTouchCancel() {
    dragging.value = false
    swipeOffsetX.value = 0
    dismissOffsetY.value = 0
    mode = 'idle'
  }

  return {
    scale,
    tx,
    ty,
    isZoomed,
    dragging,
    imageStyle,
    stageStyle,
    reset,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  }
}
