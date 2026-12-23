import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSheetDrag } from '../../frontend/lib/sheet-drag'

function setViewport(mobile: boolean, reducedMotion = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : !mobile,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
}

function makeTouchEvent(type: string, target: EventTarget, currentTarget: EventTarget, x: number, y: number, timeStamp: number) {
  const touch = { identifier: 1, clientX: x, clientY: y, target } as Touch
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent
  Object.defineProperty(event, 'target', { value: target })
  Object.defineProperty(event, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : [touch] })
  Object.defineProperty(event, 'changedTouches', { value: [touch] })
  Object.defineProperty(event, 'currentTarget', { value: currentTarget })
  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  return event
}

function setupSheet() {
  const sheet = document.createElement('div')
  Object.defineProperty(sheet, 'offsetHeight', { value: 500, configurable: true })
  const handle = document.createElement('div')
  handle.setAttribute('data-sheet-handle', '')
  const scroller = document.createElement('div')
  scroller.style.overflowY = 'auto'
  Object.defineProperty(scroller, 'scrollHeight', { value: 600, configurable: true })
  Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true })
  Object.defineProperty(scroller, 'scrollTop', { value: 0, writable: true, configurable: true })
  const item = document.createElement('div')
  scroller.appendChild(item)
  sheet.appendChild(handle)
  sheet.appendChild(scroller)
  document.body.appendChild(sheet)
  return { sheet, handle, scroller, item }
}

describe('useSheetDrag', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id))
    setViewport(true, false)
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('closes when dragged downward past the threshold from the handle', () => {
    const onClose = vi.fn()
    const drag = useSheetDrag({ onClose })
    const { sheet, handle } = setupSheet()

    drag.onTouchStart(makeTouchEvent('touchstart', handle, sheet, 100, 200, 0))
    drag.onTouchMove(makeTouchEvent('touchmove', handle, sheet, 100, 380, 300))
    vi.advanceTimersByTime(20)
    drag.onTouchEnd()
    expect(sheet.classList.contains('mobile-sheet--settling')).toBe(true)
    vi.advanceTimersByTime(200)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(sheet.style.transform).toBe('')
  })

  it('snaps back without closing when dragged less than threshold slowly', () => {
    const onClose = vi.fn()
    const drag = useSheetDrag({ onClose })
    const { sheet, handle } = setupSheet()

    drag.onTouchStart(makeTouchEvent('touchstart', handle, sheet, 100, 200, 0))
    drag.onTouchMove(makeTouchEvent('touchmove', handle, sheet, 100, 240, 600))
    vi.advanceTimersByTime(20)
    drag.onTouchEnd()
    vi.advanceTimersByTime(300)
    expect(onClose).not.toHaveBeenCalled()
    expect(sheet.style.transform).toBe('')
  })

  it('ignores downward drag starting inside a scrolled inner list', () => {
    const onClose = vi.fn()
    const drag = useSheetDrag({ onClose })
    const { sheet, scroller, item } = setupSheet()
    scroller.scrollTop = 40

    drag.onTouchStart(makeTouchEvent('touchstart', item, sheet, 100, 200, 0))
    drag.onTouchMove(makeTouchEvent('touchmove', item, sheet, 100, 420, 200))
    vi.advanceTimersByTime(20)
    drag.onTouchEnd()
    vi.advanceTimersByTime(300)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('still closes from the handle even when an inner list is scrolled', () => {
    const onClose = vi.fn()
    const drag = useSheetDrag({ onClose })
    const { sheet, handle, scroller } = setupSheet()
    scroller.scrollTop = 120

    drag.onTouchStart(makeTouchEvent('touchstart', handle, sheet, 100, 200, 0))
    drag.onTouchMove(makeTouchEvent('touchmove', handle, sheet, 100, 390, 250))
    vi.advanceTimersByTime(20)
    drag.onTouchEnd()
    vi.advanceTimersByTime(250)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('blocks drag-to-close when disabled is true', () => {
    const onClose = vi.fn()
    const drag = useSheetDrag({ onClose, disabled: () => true })
    const { sheet, handle } = setupSheet()

    drag.onTouchStart(makeTouchEvent('touchstart', handle, sheet, 100, 200, 0))
    drag.onTouchMove(makeTouchEvent('touchmove', handle, sheet, 100, 420, 200))
    drag.onTouchEnd()
    vi.advanceTimersByTime(300)
    expect(onClose).not.toHaveBeenCalled()
  })
})
