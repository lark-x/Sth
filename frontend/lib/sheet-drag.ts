import { getCurrentInstance, onBeforeUnmount, toValue, type MaybeRefOrGetter } from 'vue'

export interface SheetDragOptions {
  onClose: () => void
  disabled?: MaybeRefOrGetter<boolean>
}

const INTERACTIVE_NON_HANDLE_SELECTOR = 'input, textarea, select, [role="slider"], [contenteditable]'

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return !window.matchMedia('(min-width: 64rem)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function findScrollableAncestor(target: Element | null, boundary: HTMLElement): HTMLElement | null {
  let node: Element | null = target
  while (node && node !== boundary) {
    if (node instanceof HTMLElement) {
      const style = window.getComputedStyle(node)
      const overflowY = style.overflowY
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
        return node
      }
    }
    node = node.parentElement
  }
  return null
}

// Mobile bottom-sheet pull-down-to-dismiss driven by rAF CSSOM transforms to avoid per-frame Vue updates.
export function useSheetDrag(options: SheetDragOptions) {
  let activeEl: HTMLElement | null = null
  let scrollEl: HTMLElement | null = null
  let fromHandle = false
  let locked = false
  let startX = 0
  let startY = 0
  let lastY = 0
  let lastTime = 0
  let velocityY = 0
  let offset = 0
  let dragRaf: number | undefined
  let settleTimer: ReturnType<typeof setTimeout> | undefined

  function cancelTimers() {
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer)
      settleTimer = undefined
    }
  }

  function clearDom(el: HTMLElement | null) {
    if (!el) return
    el.classList.remove('mobile-sheet--dragging', 'mobile-sheet--settling')
    el.style.transform = ''
  }

  function resetGesture() {
    activeEl = null
    scrollEl = null
    fromHandle = false
    locked = false
    velocityY = 0
    offset = 0
  }

  function applyOffset() {
    dragRaf = undefined
    if (!activeEl || !locked) return
    activeEl.style.transform = `translate3d(0, ${offset}px, 0)`
  }

  function onTouchStart(event: TouchEvent) {
    if (settleTimer !== undefined) return
    if (!isMobileViewport() || toValue(options.disabled) || event.touches.length !== 1) return
    const el = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    if (!el) return
    const target = event.target instanceof Element ? event.target : null
    const startedInHandle = Boolean(target?.closest('[data-sheet-handle]'))
    if (!startedInHandle) {
      if (target?.closest(INTERACTIVE_NON_HANDLE_SELECTOR)) return
      const scroller = findScrollableAncestor(target, el)
      if (scroller && scroller.scrollTop > 0) return
      scrollEl = scroller
    } else {
      scrollEl = null
    }
    const touch = event.touches[0]!
    activeEl = el
    fromHandle = startedInHandle
    locked = false
    startX = touch.clientX
    startY = touch.clientY
    lastY = touch.clientY
    lastTime = event.timeStamp
    velocityY = 0
    offset = 0
  }

  function onTouchMove(event: TouchEvent) {
    if (!activeEl || event.touches.length !== 1) {
      if (locked) onTouchEnd(event, true)
      else resetGesture()
      return
    }
    const touch = event.touches[0]!
    const dy = touch.clientY - startY
    const dx = Math.abs(touch.clientX - startX)
    if (!locked) {
      if (Math.abs(dy) < 8 && dx < 8) return
      if (dy <= 0 || dx * 1.25 > dy || (!fromHandle && scrollEl && scrollEl.scrollTop > 0)) {
        resetGesture()
        return
      }
      locked = true
      activeEl.classList.add('mobile-sheet--dragging')
    }
    if (event.cancelable) event.preventDefault()
    const dt = Math.max(1, event.timeStamp - lastTime)
    velocityY = (touch.clientY - lastY) / dt
    lastY = touch.clientY
    lastTime = event.timeStamp
    offset = dy >= 0 ? dy : Math.max(-16, dy * 0.15)
    if (dragRaf === undefined) {
      dragRaf = requestAnimationFrame(applyOffset)
    }
  }

  function finish(cancelled: boolean) {
    const el = activeEl
    const wasLocked = locked
    const finalOffset = offset
    const finalVelocity = velocityY
    if (dragRaf !== undefined) {
      cancelAnimationFrame(dragRaf)
      dragRaf = undefined
    }
    resetGesture()
    if (!el || !wasLocked) {
      clearDom(el)
      return
    }
    el.classList.remove('mobile-sheet--dragging')
    const sheetHeight = el.offsetHeight || 400
    const threshold = Math.min(sheetHeight * 0.28, 130)
    const shouldClose = !cancelled && !toValue(options.disabled) && (finalOffset > threshold || (finalVelocity > 0.45 && finalOffset > 24))
    if (prefersReducedMotion()) {
      clearDom(el)
      if (shouldClose) options.onClose()
      return
    }
    if (shouldClose) {
      el.classList.add('mobile-sheet--settling')
      el.style.transform = `translate3d(0, ${Math.max(sheetHeight, 240)}px, 0)`
      settleTimer = setTimeout(() => {
        settleTimer = undefined
        clearDom(el)
        options.onClose()
      }, 190)
      return
    }
    el.classList.add('mobile-sheet--settling')
    el.style.transform = 'translate3d(0, 0, 0)'
    settleTimer = setTimeout(() => {
      settleTimer = undefined
      clearDom(el)
    }, 250)
  }

  function onTouchEnd(event?: TouchEvent, cancelled = false) {
    void event
    finish(cancelled)
  }

  function onTouchCancel() {
    finish(true)
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      cancelTimers()
      clearDom(activeEl)
      resetGesture()
    })
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  }
}
