import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STUDIO_SHELL } from '../../frontend/layouts/studio-state'
import { MOBILE_STACK_KEY, useBackScroll } from '../../frontend/layouts/use-back-scroll'
import type { BackOptions } from '../../frontend/navigation/context'

function mountBackStack(options?: {
  initialOpen?: boolean
  hasBlockingLeave?: () => boolean
  instantClose?: () => boolean
  registerParent?: (id: symbol, open: boolean) => void
}) {
  const open = ref(Boolean(options?.initialOpen))
  const locked = ref(false)
  const skipNextTransition = ref(false)
  const trackRef = ref<HTMLElement>()
  const underlayRef = ref<HTMLElement>()
  const scrimRef = ref<HTMLElement>()
  const topRef = ref<HTMLElement>()
  const scrollToSpy = vi.fn()
  const onBack = vi.fn<(opts: BackOptions) => void>()
  const onAfterLeave = vi.fn()
  const onAfterEnter = vi.fn()

  let api!: ReturnType<typeof useBackScroll>
  const wrapper = mount(defineComponent({
    setup() {
      if (options?.registerParent) {
        provide(MOBILE_STACK_KEY, { registerChildOpen: options.registerParent })
      }
      api = useBackScroll({
        open,
        locked: () => locked.value,
        skipNextTransition,
        trackRef,
        underlayRef,
        scrimRef,
        topRef,
        hasBlockingLeave: options?.hasBlockingLeave,
        instantClose: options?.instantClose,
        onBack,
        onAfterLeave,
        onAfterEnter,
      })
      return () => h('div', { ref: trackRef, onScroll: api.onScroll }, [
        h('div', { ref: underlayRef }),
        h('div', { ref: scrimRef }),
        api.mountedTop.value
          ? h('div', { ref: topRef }, [h('textarea', { 'aria-label': '正文' })])
          : null,
      ])
    },
  }))

  Object.defineProperty(trackRef.value!, 'clientWidth', { configurable: true, value: 390 })
  Object.defineProperty(trackRef.value!, 'scrollTo', { configurable: true, value: scrollToSpy })
  return {
    wrapper,
    api,
    open,
    locked,
    skipNextTransition,
    track: trackRef.value!,
    underlay: underlayRef.value!,
    scrim: scrimRef.value!,
    topRef,
    scrollToSpy,
    onBack,
    onAfterLeave,
    onAfterEnter,
  }
}

describe('useBackScroll', () => {
  const originalInnerWidth = window.innerWidth

  beforeEach(() => {
    vi.useFakeTimers()
    STUDIO_SHELL.mobileKeyboard = false
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  })

  afterEach(() => {
    vi.useRealTimers()
    STUDIO_SHELL.mobileKeyboard = false
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    vi.restoreAllMocks()
  })

  it('mounts closed with underlay visible, animates push smoothly, and retains top during pop exit until scrollend', async () => {
    const ctx = mountBackStack({ initialOpen: false })
    try {
      expect(ctx.api.mountedTop.value).toBe(false)
      expect(ctx.underlay.style.visibility).toBe('visible')

      ctx.open.value = true
      await nextTick()
      await nextTick()
      expect(ctx.api.mountedTop.value).toBe(true)
      vi.advanceTimersByTime(50)
      await nextTick()
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 390, behavior: 'smooth' })

      ctx.track.scrollLeft = 390
      ctx.track.dispatchEvent(new Event('scrollend'))
      expect(ctx.onAfterEnter).toHaveBeenCalledTimes(1)
      expect(ctx.underlay.style.visibility).toBe('hidden')

      // Pop keeps top mounted until scrollend settles at 0
      ctx.scrollToSpy.mockClear()
      ctx.open.value = false
      await nextTick()
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
      expect(ctx.api.mountedTop.value).toBe(true)
      expect(ctx.underlay.style.visibility).toBe('visible')

      ctx.track.scrollLeft = 0
      ctx.track.dispatchEvent(new Event('scrollend'))
      expect(ctx.api.mountedTop.value).toBe(false)
      expect(ctx.onAfterLeave).toHaveBeenCalledTimes(1)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('supports swipe-back over 25% and keeps open on a slow short drag', async () => {
    const ctx = mountBackStack({ initialOpen: true })
    try {
      await nextTick()
      expect(ctx.track.scrollLeft).toBe(390)

      // Slow short drag (40px < 25%)
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 350
      ctx.api.onScroll()
      vi.advanceTimersByTime(300)
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.onBack).not.toHaveBeenCalled()
      vi.advanceTimersByTime(140)
      expect(ctx.onBack).not.toHaveBeenCalled()

      // Assist-band drag (130px = 33%, still > 50% scrollLeft)
      ctx.scrollToSpy.mockClear()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 260
      ctx.api.onScroll()
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })

      vi.advanceTimersByTime(280)
      expect(ctx.onBack).toHaveBeenCalledWith({ instant: true })
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('clears gestureActive on a plain tap and rejects accidental scrollIntoView shifts', async () => {
    const ctx = mountBackStack({ initialOpen: true })
    try {
      await nextTick()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.dispatchEvent(new Event('touchend'))

      ctx.track.scrollLeft = 0
      ctx.api.onScroll()
      expect(ctx.track.scrollLeft).toBe(390)
      expect(ctx.underlay.style.visibility).toBe('hidden')
      expect(ctx.onBack).not.toHaveBeenCalled()
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('snaps back open and triggers deferred onBack when leave is blocked', async () => {
    const ctx = mountBackStack({ initialOpen: true, hasBlockingLeave: () => true })
    try {
      await nextTick()
      ctx.scrollToSpy.mockClear()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 220
      ctx.api.onScroll()
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 390, behavior: 'smooth' })
      expect(ctx.onBack).not.toHaveBeenCalled()

      vi.advanceTimersByTime(280)
      expect(ctx.onBack).toHaveBeenCalledWith({ instant: false })
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('auto-locks when a nested child stack is open or a textarea inside top is focused', async () => {
    const ctx = mountBackStack({ initialOpen: true })
    try {
      await nextTick()
      expect(ctx.api.effectiveLocked.value).toBe(false)

      const childId = Symbol('child')
      ctx.api.registerChildOpen(childId, true)
      await nextTick()
      expect(ctx.api.effectiveLocked.value).toBe(true)

      ctx.api.registerChildOpen(childId, false)
      await nextTick()
      expect(ctx.api.effectiveLocked.value).toBe(false)

      const textarea = ctx.wrapper.find('textarea').element as HTMLTextAreaElement
      textarea.focus()
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      await nextTick()
      expect(ctx.api.effectiveLocked.value).toBe(true)

      textarea.blur()
      textarea.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      await nextTick()
      expect(ctx.api.effectiveLocked.value).toBe(false)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('commits back from the exact midpoint and cancels stale exit settle timers on re-entry', async () => {
    const ctx = mountBackStack({ initialOpen: true })
    try {
      await nextTick()
      ctx.scrollToSpy.mockClear()

      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 195
      ctx.api.onScroll()
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })

      vi.advanceTimersByTime(280)
      expect(ctx.onBack).toHaveBeenCalledWith({ instant: true })

      // Interrupt exit with immediate re-entry
      ctx.track.scrollLeft = 390
      ctx.scrollToSpy.mockClear()
      ctx.open.value = false
      await nextTick()
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })

      ctx.open.value = true
      await nextTick()
      await nextTick()
      vi.advanceTimersByTime(300)
      expect(ctx.onAfterLeave).not.toHaveBeenCalled()
      expect(ctx.api.mountedTop.value).toBe(true)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('closes immediately when instantClose is true and cancels queued enter rAF on rapid open→close', async () => {
    const instant = ref(true)
    const ctx = mountBackStack({ initialOpen: true, instantClose: () => instant.value })
    try {
      await nextTick()
      ctx.scrollToSpy.mockClear()

      ctx.open.value = false
      await nextTick()
      expect(ctx.scrollToSpy).not.toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'instant' })
      expect(ctx.api.mountedTop.value).toBe(false)
      expect(ctx.onAfterLeave).toHaveBeenCalledTimes(1)

      // Rapid open -> close before enter rAF fires
      instant.value = false
      ctx.scrollToSpy.mockClear()
      ctx.open.value = true
      await nextTick()
      ctx.open.value = false
      await nextTick()
      vi.advanceTimersByTime(100)
      expect(ctx.scrollToSpy).not.toHaveBeenCalledWith({ left: 390, behavior: 'smooth' })
      expect(ctx.api.mountedTop.value).toBe(false)
    } finally {
      ctx.wrapper.unmount()
    }
  })
})
