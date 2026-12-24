import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDrawerScroll } from '../../frontend/layouts/use-drawer-scroll'
import type { MatchedRoute } from '../../frontend/router'

function mountDrawer(initialRoute: MatchedRoute = { name: 'today', layout: 'page', path: '/' }) {
  const desktop = ref(false)
  const searching = ref(false)
  const mobileKeyboardOpen = ref(false)
  const routeRef = ref<MatchedRoute>(initialRoute)
  const routePath = ref(initialRoute.path)
  const navigationOpen = ref(false)
  const trackRef = ref<HTMLElement>()
  const paneRef = ref<HTMLElement>()
  const scrimRef = ref<HTMLElement>()
  const mobileContent = ref<HTMLElement>()
  const scrollToSpy = vi.fn()

  let api!: ReturnType<typeof useDrawerScroll>
  const wrapper = mount(defineComponent({
    setup() {
      api = useDrawerScroll({
        desktop,
        immersive: () => false,
        searching: () => searching.value,
        mobileKeyboardOpen,
        route: () => routeRef.value,
        routePath,
        navigationOpen,
        trackRef,
        paneRef,
        scrimRef,
        mobileContent,
      })
      return () => h('div', { ref: trackRef, onScroll: api.onDrawerScroll }, [
        h('div', { ref: mobileContent }, [
          h('button', { 'aria-label': '打开导航' }),
        ]),
        h('div', { ref: scrimRef }),
        h('div', { ref: paneRef }),
      ])
    },
  }))

  Object.defineProperty(paneRef.value!, 'offsetWidth', { configurable: true, value: 312 })
  Object.defineProperty(trackRef.value!, 'scrollTo', { configurable: true, value: scrollToSpy })
  return {
    wrapper,
    api,
    desktop,
    searching,
    mobileKeyboardOpen,
    routeRef,
    routePath,
    navigationOpen,
    track: trackRef.value!,
    pane: paneRef.value!,
    scrim: scrimRef.value!,
    scrollToSpy,
  }
}

describe('useDrawerScroll', () => {
  const originalInnerWidth = window.innerWidth

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth })
    vi.restoreAllMocks()
  })

  it('positions the drawer closed and hidden on mount without flashing', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      expect(ctx.api.drawerReady.value).toBe(true)
      expect(ctx.track.scrollLeft).toBe(312)
      expect(ctx.pane.style.visibility).toBe('hidden')
      expect(ctx.pane.style.pointerEvents).toBe('none')
      expect(ctx.scrim.style.opacity).toBe('0')
      expect(ctx.scrim.style.pointerEvents).toBe('none')
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('rejects accidental focus/scrollIntoView shifts when closed', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.track.scrollLeft = 0
      ctx.api.onDrawerScroll()
      expect(ctx.track.scrollLeft).toBe(312)
      expect(ctx.pane.style.visibility).toBe('hidden')
      expect(ctx.navigationOpen.value).toBe(false)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('locks scroll track on depth > 0 routes, searching, or open mobile keyboard', async () => {
    const ctx = mountDrawer()
    try {
      expect(ctx.api.drawerLocked.value).toBe(false)
      ctx.routeRef.value = { name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1' }
      await nextTick()
      expect(ctx.api.drawerLocked.value).toBe(true)

      ctx.navigationOpen.value = true
      await nextTick()
      expect(ctx.api.drawerLocked.value).toBe(false)

      ctx.navigationOpen.value = false
      ctx.routeRef.value = { name: 'today', layout: 'page', path: '/' }
      await nextTick()
      expect(ctx.api.drawerLocked.value).toBe(false)

      ctx.mobileKeyboardOpen.value = true
      await nextTick()
      expect(ctx.api.drawerLocked.value).toBe(true)

      ctx.mobileKeyboardOpen.value = false
      ctx.searching.value = true
      await nextTick()
      expect(ctx.api.drawerLocked.value).toBe(true)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('updates scrim and visibility during touch scroll and settles navigationOpen on scrollend', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 156
      ctx.api.onDrawerScroll()
      expect(ctx.pane.style.visibility).toBe('visible')
      expect(Number(ctx.scrim.style.opacity)).toBeCloseTo(0.21, 2)
      expect(ctx.navigationOpen.value).toBe(false)

      ctx.track.scrollLeft = 0
      ctx.track.dispatchEvent(new Event('touchend'))
      ctx.track.dispatchEvent(new Event('scrollend'))
      expect(ctx.navigationOpen.value).toBe(true)
      expect(Number(ctx.scrim.style.opacity)).toBeCloseTo(0.42, 2)
      expect(ctx.scrim.style.pointerEvents).toBe('auto')
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('scrolls smoothly on programmatic toggle and closes immediately on route change', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.api.openDrawer()
      await nextTick()
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
      ctx.scrollToSpy.mockClear()

      ctx.track.scrollLeft = 0
      ctx.navigationOpen.value = false
      ctx.routePath.value = '/diaries'
      await nextTick()
      expect(ctx.scrollToSpy).not.toHaveBeenCalledWith({ left: 312, behavior: 'smooth' })
      expect(ctx.navigationOpen.value).toBe(false)
      expect(ctx.track.scrollLeft).toBe(312)
      expect(ctx.pane.style.visibility).toBe('hidden')
      expect(ctx.scrim.style.opacity).toBe('0')
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('restores the drawer immediately when popstate reopens it across a route change', async () => {
    const ctx = mountDrawer({ name: 'settings', layout: 'page', path: '/settings' })
    try {
      await nextTick()
      ctx.scrollToSpy.mockClear()
      ctx.navigationOpen.value = true
      ctx.routePath.value = '/gallery'
      await nextTick()
      expect(ctx.scrollToSpy).not.toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
      expect(ctx.navigationOpen.value).toBe(true)
      expect(ctx.track.scrollLeft).toBe(0)
      expect(ctx.pane.style.visibility).toBe('visible')
      expect(Number(ctx.scrim.style.opacity)).toBeCloseTo(0.42, 2)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('clears gestureActive on a plain tap so an immediate scrollIntoView shift is rejected', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.dispatchEvent(new Event('touchend'))
      ctx.track.scrollLeft = 0
      ctx.api.onDrawerScroll()
      expect(ctx.track.scrollLeft).toBe(312)
      expect(ctx.pane.style.visibility).toBe('hidden')
      expect(ctx.navigationOpen.value).toBe(false)
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('assists closing when swiping left 35% from open state', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.navigationOpen.value = true
      ctx.track.scrollLeft = 0
      await nextTick()
      ctx.scrollToSpy.mockClear()

      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 110
      ctx.api.onDrawerScroll()
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.scrollToSpy).toHaveBeenCalledWith({ left: 312, behavior: 'smooth' })

      vi.advanceTimersByTime(260)
      expect(ctx.navigationOpen.value).toBe(false)
      expect(ctx.track.scrollLeft).toBe(312)
      expect(ctx.pane.style.visibility).toBe('hidden')
    } finally {
      ctx.wrapper.unmount()
    }
  })

  it('keeps the drawer closed on a slow short right swipe', async () => {
    const ctx = mountDrawer()
    try {
      await nextTick()
      ctx.track.dispatchEvent(new Event('touchstart'))
      ctx.track.scrollLeft = 262
      ctx.api.onDrawerScroll()
      vi.advanceTimersByTime(210)
      ctx.track.dispatchEvent(new Event('touchend'))
      expect(ctx.scrollToSpy).not.toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })

      vi.advanceTimersByTime(140)
      expect(ctx.navigationOpen.value).toBe(false)
    } finally {
      ctx.wrapper.unmount()
    }
  })
})
