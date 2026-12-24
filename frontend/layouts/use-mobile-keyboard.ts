import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'

const NON_TEXT_INPUT_TYPES = new Set([
  'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
])

export function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled
  if (el instanceof HTMLInputElement) {
    return !el.readOnly && !el.disabled && !NON_TEXT_INPUT_TYPES.has(el.type.toLowerCase())
  }
  return false
}

export function useMobileKeyboard(desktop: Ref<boolean>) {
  const isIOS = typeof navigator !== 'undefined'
    && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const viewport = typeof window !== 'undefined' ? window.visualViewport : null
  const editableFocused = ref(false)
  const mobileKeyboardOpen = ref(false)
  const keyboardBounds = ref<{ height: string; top: string }>()
  let baselineHeight = typeof window !== 'undefined' ? Math.max(window.innerHeight, viewport?.height ?? 0) : 0
  let baselineWidth = typeof window !== 'undefined' ? window.innerWidth : 0
  let blurTimer: ReturnType<typeof setTimeout> | undefined
  let settleRaf: number | undefined
  let settleTimers: ReturnType<typeof setTimeout>[] = []

  function clearSettleTimers() {
    if (settleRaf !== undefined) {
      cancelAnimationFrame(settleRaf)
      settleRaf = undefined
    }
    for (const timer of settleTimers) clearTimeout(timer)
    settleTimers = []
  }

  function fitKeyboard() {
    if (desktop.value) {
      keyboardBounds.value = undefined
      mobileKeyboardOpen.value = false
      return
    }
    if (Math.abs(window.innerWidth - baselineWidth) >= 2) {
      baselineWidth = window.innerWidth
      baselineHeight = Math.max(window.innerHeight, viewport?.height ?? 0)
    } else if (!editableFocused.value) {
      baselineHeight = Math.max(baselineHeight, window.innerHeight, viewport?.height ?? 0)
    }
    const scaleOk = viewport ? Math.abs(viewport.scale - 1) < 0.02 : true
    const innerDrop = viewport ? window.innerHeight - viewport.height : 0
    const baselineDrop = viewport && editableFocused.value ? baselineHeight - viewport.height : 0
    const viewportShrunk = Boolean(viewport && scaleOk && (innerDrop >= 100 || baselineDrop >= 100))
    mobileKeyboardOpen.value = viewportShrunk || (isIOS && editableFocused.value)
    // iOS can pan the visible viewport instead of resizing the layout viewport.
    if (viewport && viewportShrunk) {
      if (window.scrollY !== 0) window.scrollTo(0, 0)
      let effectiveHeight = viewport.height
      // iOS 26 Liquid Glass floating accessory bar (^ v ✓) and CJK candidate strip (~100pt)
      // are not subtracted from visualViewport.height in standalone PWA mode. Ensure portrait
      // iOS reserves enough visible bottom clearance when the reported shrink is too small,
      // without double-subtracting when visualViewport.height is already accurate.
      const isPortrait = baselineHeight >= 640 && baselineHeight > window.innerWidth
      if (isIOS && editableFocused.value && isPortrait) {
        const expectedMinDrop = Math.min(395, Math.round(baselineHeight * 0.46))
        const maxVisible = Math.max(220, baselineHeight - expectedMinDrop)
        if (effectiveHeight > maxVisible) effectiveHeight = maxVisible
      }
      const top = Math.max(0, viewport.offsetTop)
      keyboardBounds.value = { height: effectiveHeight + 'px', top: top + 'px' }
    } else {
      keyboardBounds.value = undefined
    }
  }

  function scheduleFitKeyboard() {
    clearSettleTimers()
    fitKeyboard()
    settleRaf = requestAnimationFrame(() => {
      settleRaf = undefined
      fitKeyboard()
    })
    settleTimers = [
      setTimeout(fitKeyboard, 120),
      setTimeout(fitKeyboard, 320),
      setTimeout(fitKeyboard, 450),
    ]
  }

  if (viewport) {
    useEventListener(viewport, ['resize', 'scroll'], fitKeyboard)
    onMounted(fitKeyboard)
  }
  useEventListener(document, 'focusin', event => {
    if (desktop.value || !isEditableElement(event.target)) return
    clearTimeout(blurTimer)
    blurTimer = undefined
    editableFocused.value = true
    scheduleFitKeyboard()
  })
  useEventListener(document, 'focusout', () => {
    if (desktop.value) return
    clearTimeout(blurTimer)
    blurTimer = setTimeout(() => {
      blurTimer = undefined
      if (isEditableElement(document.activeElement)) return
      editableFocused.value = false
      if (window.scrollY !== 0) window.scrollTo(0, 0)
      scheduleFitKeyboard()
    }, 120)
  })
  watch(desktop, () => {
    clearTimeout(blurTimer)
    blurTimer = undefined
    clearSettleTimers()
    if (desktop.value) editableFocused.value = false
    fitKeyboard()
  })
  // DialogPortal mounts sheets outside the workspace, so both need the same visible bounds.
  watch([desktop, keyboardBounds], ([isDesktop, bounds], _, onCleanup) => {
    if (isDesktop || !bounds || !viewport) return
    const root = document.documentElement.style
    const effectiveHeight = Number.parseFloat(bounds.height) || viewport.height
    const top = Number.parseFloat(bounds.top) || 0
    const bottom = Math.max(0, Math.max(window.innerHeight, baselineHeight) - top - effectiveHeight)
    root.setProperty('--keyboard-bottom', bottom + 'px')
    root.setProperty('--visible-height', bounds.height)
    onCleanup(() => {
      root.removeProperty('--keyboard-bottom')
      root.removeProperty('--visible-height')
    })
  }, { immediate: true, flush: 'sync' })

  onBeforeUnmount(() => {
    clearTimeout(blurTimer)
    clearSettleTimers()
  })

  return { mobileKeyboardOpen, keyboardBounds }
}
