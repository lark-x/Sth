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

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    document.documentElement.style.removeProperty('--keyboard-bottom')
    document.documentElement.style.removeProperty('--visible-height')
  })

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: originalVisualViewport })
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
})
