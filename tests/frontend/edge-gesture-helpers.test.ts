import { describe, expect, it } from 'vitest'
import { matchRoute } from '../../frontend/router'
import {
  animateComposite,
  canRevealLocalStack,
  checkHorizontalLock,
  computeSwipeVelocity,
  pushTouchSample,
  settleDurationMs,
  type TouchSample,
} from '../../frontend/layouts/edge-gesture-helpers'

describe('edge-gesture-helpers', () => {
  it('trims touch samples to the recent time window while keeping at least two points', () => {
    const samples: TouchSample[] = []
    pushTouchSample(samples, 10, 0, 80)
    pushTouchSample(samples, 30, 50, 80)
    pushTouchSample(samples, 80, 100, 80)
    expect(samples).toEqual([
      { x: 30, t: 50 },
      { x: 80, t: 100 },
    ])

    pushTouchSample(samples, 120, 300, 80)
    expect(samples).toEqual([
      { x: 80, t: 100 },
      { x: 120, t: 300 },
    ])
  })

  it('computes directional swipe velocity and guards against zero delta time', () => {
    expect(computeSwipeVelocity([{ x: 10, t: 0 }], 1)).toBe(0)
    expect(computeSwipeVelocity([{ x: 10, t: 100 }, { x: 110, t: 200 }], 1)).toBeCloseTo(1)
    expect(computeSwipeVelocity([{ x: 200, t: 100 }, { x: 100, t: 200 }], -1)).toBeCloseTo(1)
    expect(computeSwipeVelocity([{ x: 10, t: 100 }, { x: 60, t: 100 }], 1)).toBe(50)
  })

  it('locks horizontal swipes early and aborts vertical/reverse drags', () => {
    expect(checkHorizontalLock(3, 5)).toBe('wait')
    expect(checkHorizontalLock(-12, 2)).toBe('abort')
    expect(checkHorizontalLock(12, 12)).toBe('abort')
    expect(checkHorizontalLock(4, 2)).toBe('lock')
    expect(checkHorizontalLock(20, 10)).toBe('lock')
  })

  it('clamps settle durations for finish and cancel animations', () => {
    expect(settleDurationMs(500, 0.2, false)).toBe(220)
    expect(settleDurationMs(20, 3, false)).toBe(110)
    expect(settleDurationMs(180, 1.5, false)).toBe(120)
    expect(settleDurationMs(20, 0, true)).toBe(140)
    expect(settleDurationMs(400, 0, true)).toBe(220)
  })

  it('checks whether a local dual-layer stack matches history.state.sthFrom', () => {
    expect(canRevealLocalStack(matchRoute('/diaries/n1'), '/diaries')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/diaries/n1'), '/')).toBe(false)
    expect(canRevealLocalStack(matchRoute('/diaries/n1'), undefined)).toBe(true)

    expect(canRevealLocalStack(matchRoute('/settings/models'), '/settings')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/settings/models'), '/')).toBe(false)

    expect(canRevealLocalStack(matchRoute('/gallery?image=asset%3A1'), '/gallery')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/gallery?album=a1&image=asset%3A1'), '/gallery?album=a1')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/gallery?image=asset%3A1'), '/gallery?compose=')).toBe(false)
    expect(canRevealLocalStack(matchRoute('/gallery?compose='), '/gallery')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/gallery?album=a1'), '/gallery')).toBe(false)

    expect(canRevealLocalStack(matchRoute('/projects/p1?step=story&focusId=s1'), '/projects/p1?step=story')).toBe(true)
    expect(canRevealLocalStack(matchRoute('/projects/p1?step=story&focusId=s1'), '/books')).toBe(false)
  })

  it('falls back to transitionend when element.animate is unavailable', async () => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'animate', { value: undefined, configurable: true })
    const handle = animateComposite(
      el,
      [{ transform: 'translate3d(10px, 0, 0)' }, { transform: 'translate3d(0, 0, 0)', opacity: 1 }],
      150,
    )
    expect(el.style.transform).toBe('translate3d(0, 0, 0)')
    expect(el.style.opacity).toBe('1')
    const endEvent = new Event('transitionend') as TransitionEvent
    Object.defineProperty(endEvent, 'propertyName', { value: 'transform' })
    el.dispatchEvent(endEvent)
    await handle.finished
  })
})
