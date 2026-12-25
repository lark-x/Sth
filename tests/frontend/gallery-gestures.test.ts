import { describe, expect, it } from 'vitest'
import {
  clampPan,
  clampScale,
  GALLERY_DOUBLE_TAP_SCALE,
  GALLERY_MAX_SCALE,
  GALLERY_MIN_SCALE,
  resolveDismissPull,
  resolveHorizontalSwipe,
  toggleDoubleTapZoom,
} from '../../frontend/gallery/use-gallery-gestures'

describe('gallery gesture helpers', () => {
  it('clamps scale with and without rubber band', () => {
    expect(clampScale(0.2)).toBe(GALLERY_MIN_SCALE)
    expect(clampScale(9)).toBe(GALLERY_MAX_SCALE)
    expect(clampScale(0.95, true)).toBe(0.95)
    expect(clampScale(4.4, true)).toBe(4.4)
    expect(clampScale(6, true)).toBe(4.5)
  })

  it('clamps pan bounds proportionally to stage size and zoom scale', () => {
    expect(clampPan(50, 400, 1)).toBe(0)
    expect(clampPan(300, 400, 2)).toBe(200)
    expect(clampPan(-300, 400, 2)).toBe(-200)
    expect(clampPan(80, 400, 2)).toBe(80)
  })

  it('resolves horizontal swipe prev/next only when neighbor exists', () => {
    expect(resolveHorizontalSwipe(70, 0.1, true, true)).toBe('prev')
    expect(resolveHorizontalSwipe(70, 0.1, false, true)).toBeNull()
    expect(resolveHorizontalSwipe(-70, -0.1, true, true)).toBe('next')
    expect(resolveHorizontalSwipe(-70, -0.1, true, false)).toBeNull()
    expect(resolveHorizontalSwipe(20, 0.6, true, false)).toBe('prev')
    expect(resolveHorizontalSwipe(-20, -0.6, false, true)).toBe('next')
    expect(resolveHorizontalSwipe(20, 0.1, true, true)).toBeNull()
  })

  it('resolves pull-down dismiss threshold and velocity', () => {
    expect(resolveDismissPull(40, 0.1)).toBe(false)
    expect(resolveDismissPull(110, 0.1)).toBe(true)
    expect(resolveDismissPull(30, 0.7)).toBe(true)
  })

  it('toggles double-tap zoom around tap point and resets to 1x', () => {
    const rect = { left: 0, top: 0, width: 300, height: 400 }
    const zoomed = toggleDoubleTapZoom(1, 250, 200, rect)
    expect(zoomed.scale).toBe(GALLERY_DOUBLE_TAP_SCALE)
    expect(zoomed.tx).toBeLessThan(0)
    expect(zoomed.ty).toBeCloseTo(0)

    const reset = toggleDoubleTapZoom(zoomed.scale, 150, 200, rect)
    expect(reset).toEqual({ scale: 1, tx: 0, ty: 0 })
  })
})
