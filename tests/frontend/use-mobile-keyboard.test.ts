import { defineComponent, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isEditableElement, useMobileKeyboard } from '../../frontend/layouts/use-mobile-keyboard'

function createMockViewport(height = 844) {
  const target = new EventTarget() as EventTarget & {
    height: number
    offsetTop: number
    scale: number
  }
  target.height = height
  target.offsetTop = 0
  target.scale = 1
  return target
}

describe('isEditableElement', () => {
  it('distinguishes editable inputs from buttons, readonly, and disabled fields', () => {
    const textInput = document.createElement('input')
    textInput.type = 'text'
    expect(isEditableElement(textInput)).toBe(true)

    const readonlyInput = document.createElement('input')
    readonlyInput.readOnly = true
    expect(isEditableElement(readonlyInput)).toBe(false)

    const disabledTextarea = document.createElement('textarea')
    disabledTextarea.disabled = true
    expect(isEditableElement(disabledTextarea)).toBe(false)

    const range = document.createElement('input')
    range.type = 'range'
    expect(isEditableElement(range)).toBe(false)

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    expect(isEditableElement(editable)).toBe(true)
  })
})

describe('useMobileKeyboard', () => {
  const originalInnerHeight = window.innerHeight
  const originalInnerWidth = window.innerWidth
  const originalVisualViewport = window.visualViewport
  const originalUserAgent = navigator.userAgent

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    document.documentElement.style.removeProperty('--keyboard-bottom')
    document.documentElement.style.removeProperty('--visible-height')
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: originalVisualViewport })
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUserAgent })
    vi.restoreAllMocks()
  })

  it('tracks viewport shrink synchronously in CSS vars and clears on desktop switch or unmount', async () => {
    const viewport = createMockViewport(844)
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
    const desktop = ref(false)
    let state!: ReturnType<typeof useMobileKeyboard>

    const wrapper = mount(defineComponent({
      setup() {
        state = useMobileKeyboard(desktop)
        return () => null
      },
    }))

    expect(state.mobileKeyboardOpen.value).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('')

    viewport.height = 410
    viewport.dispatchEvent(new Event('resize'))

    expect(state.mobileKeyboardOpen.value).toBe(true)
    expect(state.keyboardBounds.value).toEqual({ height: '410px', top: '0px' })
    expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('434px')
    expect(document.documentElement.style.getPropertyValue('--visible-height')).toBe('410px')

    desktop.value = true
    await wrapper.vm.$nextTick()
    expect(state.mobileKeyboardOpen.value).toBe(false)
    expect(state.keyboardBounds.value).toBeUndefined()
    expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('')

    desktop.value = false
    await wrapper.vm.$nextTick()
    viewport.height = 420
    viewport.dispatchEvent(new Event('resize'))
    expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('424px')

    wrapper.unmount()
    expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--visible-height')).toBe('')
  })

  it('clamps portrait iOS keyboard height when visualViewport omits floating accessory bars without double-subtracting', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 852 })
    const viewport = createMockViewport(852)
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
    const desktop = ref(false)
    let state!: ReturnType<typeof useMobileKeyboard>

    const wrapper = mount(defineComponent({
      setup() {
        state = useMobileKeyboard(desktop)
        return () => null
      },
    }))
    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    try {
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      viewport.height = 570
      viewport.dispatchEvent(new Event('resize'))

      // expectedMinDrop = min(395, round(852 * 0.46)) = 392 -> maxVisible = 460
      expect(state.mobileKeyboardOpen.value).toBe(true)
      expect(state.keyboardBounds.value).toEqual({ height: '460px', top: '0px' })
      expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('392px')
      expect(document.documentElement.style.getPropertyValue('--visible-height')).toBe('460px')

      // Already accurate viewport height (< 460) must NOT be double-subtracted.
      viewport.height = 410
      viewport.dispatchEvent(new Event('resize'))
      expect(state.keyboardBounds.value).toEqual({ height: '410px', top: '0px' })
      expect(document.documentElement.style.getPropertyValue('--keyboard-bottom')).toBe('442px')
    } finally {
      textarea.remove()
      wrapper.unmount()
    }
  })

  it('does not clamp non-iOS browsers or iOS hardware keyboard focus with no viewport shrink', () => {
    const viewport = createMockViewport(844)
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
    const desktop = ref(false)
    let nonIosState!: ReturnType<typeof useMobileKeyboard>
    const nonIosWrapper = mount(defineComponent({
      setup() {
        nonIosState = useMobileKeyboard(desktop)
        return () => null
      },
    }))
    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    try {
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      viewport.height = 570
      viewport.dispatchEvent(new Event('resize'))
      expect(nonIosState.keyboardBounds.value).toEqual({ height: '570px', top: '0px' })
    } finally {
      nonIosWrapper.unmount()
    }

    // iOS with hardware/Bluetooth keyboard: focusin without viewport shrink
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    })
    viewport.height = 844
    let iosState!: ReturnType<typeof useMobileKeyboard>
    const iosWrapper = mount(defineComponent({
      setup() {
        iosState = useMobileKeyboard(desktop)
        return () => null
      },
    }))
    try {
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      expect(iosState.mobileKeyboardOpen.value).toBe(true)
      expect(iosState.keyboardBounds.value).toBeUndefined()
    } finally {
      textarea.remove()
      iosWrapper.unmount()
    }
  })
})
