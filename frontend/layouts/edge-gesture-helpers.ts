import { matchRoute, routeDepthOf, type MatchedRoute } from '../router'

export interface TouchSample {
  x: number
  t: number
}

export interface MobileStackElements {
  host: HTMLElement
  detail: HTMLElement
  list: HTMLElement
}

export function pushTouchSample(samples: TouchSample[], x: number, t: number, windowMs = 80): void {
  samples.push({ x, t })
  const cutoff = t - windowMs
  while (samples.length > 2 && samples[0]!.t < cutoff) {
    samples.shift()
  }
}

export function computeSwipeVelocity(samples: readonly TouchSample[], direction: 1 | -1): number {
  if (samples.length < 2) return 0
  const first = samples[0]!
  const last = samples[samples.length - 1]!
  return (direction * (last.x - first.x)) / Math.max(1, last.t - first.t)
}

export function checkHorizontalLock(dx: number, dy: number): 'lock' | 'abort' | 'wait' {
  if (Math.abs(dx) < 4 && dy < 8) return 'wait'
  if (dx <= 0 || dx < dy * 1.25) return 'abort'
  return 'lock'
}

export interface CompositeAnimHandle {
  finished: Promise<void>
  cancel: () => void
}

export function animateComposite(
  el: HTMLElement,
  keyframes: Keyframe[],
  duration: number,
  easing = 'cubic-bezier(0.22, 1, 0.36, 1)',
): CompositeAnimHandle {
  let done = false
  if (typeof el.animate === 'function') {
    const anim = el.animate(keyframes, { duration, easing, fill: 'forwards' })
    const finished = new Promise<void>(resolve => {
      const finish = () => {
        if (done) return
        done = true
        resolve()
      }
      anim.finished.then(finish, finish)
    })
    return {
      finished,
      cancel: () => {
        done = true
        anim.cancel()
      },
    }
  }
  const last = keyframes[keyframes.length - 1] ?? {}
  const props: string[] = []
  if (typeof last.transform === 'string') props.push(`transform ${duration}ms ${easing}`)
  if (typeof last.opacity === 'string' || typeof last.opacity === 'number') props.push(`opacity ${duration}ms ease`)
  el.style.transition = props.join(', ')
  if (typeof last.transform === 'string') el.style.transform = last.transform
  if (typeof last.opacity === 'string' || typeof last.opacity === 'number') el.style.opacity = String(last.opacity)
  let timer: ReturnType<typeof setTimeout> | undefined
  let onEnd: ((event: TransitionEvent) => void) | undefined
  const cleanup = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (onEnd) {
      el.removeEventListener('transitionend', onEnd)
      onEnd = undefined
    }
  }
  const finished = new Promise<void>(resolve => {
    const finish = () => {
      if (done) return
      done = true
      cleanup()
      resolve()
    }
    onEnd = (event: TransitionEvent) => {
      if (event.target === el && (event.propertyName === 'transform' || event.propertyName === 'opacity')) finish()
    }
    el.addEventListener('transitionend', onEnd)
    timer = setTimeout(finish, duration + 40)
  })
  return {
    finished,
    cancel: () => {
      done = true
      cleanup()
    },
  }
}

export function settleDurationMs(distancePx: number, velocityPxMs: number, cancelling: boolean): number {
  if (cancelling) {
    return Math.round(Math.min(220, Math.max(140, distancePx / 1.1)))
  }
  return Math.round(Math.min(220, Math.max(110, distancePx / Math.max(velocityPxMs, 0.85))))
}

export function hasHorizontalScrollAncestor(target: Element, stopAt: HTMLElement | undefined): boolean {
  let node: Element | null = target
  while (node && node !== stopAt && node !== document.body) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 2) {
      const overflowX = getComputedStyle(node).overflowX
      if (overflowX === 'auto' || overflowX === 'scroll') return true
    }
    node = node.parentElement
  }
  return false
}

export function canRevealLocalStack(current: MatchedRoute, sthFrom: string | undefined): boolean {
  if (!sthFrom) return true
  const prev = matchRoute(sthFrom)
  switch (current.name) {
    case 'records':
      return prev.name === 'records' && !prev.id
    case 'projects':
      return prev.name === 'projects'
        && prev.id === current.id
        && prev.step === current.step
        && routeDepthOf(prev) < routeDepthOf(current)
    case 'settings':
      return prev.name === 'settings' && prev.path === '/settings'
    case 'gallery': {
      const currentParams = new URLSearchParams(current.search ?? '')
      if (prev.name !== 'gallery') return false
      const prevParams = new URL(sthFrom, 'http://x').searchParams
      if (currentParams.has('compose')) return !prevParams.has('compose')
      if (currentParams.has('image') && !currentParams.has('compare')) {
        return !prevParams.has('image') && !prevParams.has('compose')
      }
      return false
    }
    default:
      return false
  }
}

export function findActiveMobileStack(root: HTMLElement | undefined): MobileStackElements | null {
  if (!root) return null
  const hosts = Array.from(root.querySelectorAll<HTMLElement>('.mobile-stack-host')).reverse()
  for (const host of hosts) {
    if (host.closest('[inert], [data-stack-inactive="true"]')) continue
    let detail: HTMLElement | undefined
    let list: HTMLElement | undefined
    for (const child of Array.from(host.children)) {
      if (!(child instanceof HTMLElement)) continue
      if (child.classList.contains('mobile-stack-detail') && child.dataset.stackInactive !== 'true') {
        detail = child
      } else if (child.classList.contains('mobile-stack-list') && child.dataset.stackInactive === 'true') {
        list = child
      }
    }
    if (detail && list) return { host, detail, list }
  }
  return null
}
