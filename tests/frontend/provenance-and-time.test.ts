import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { formatRelativeTime } from '../../frontend/lib/time'
import ProvenanceBadge from '../../frontend/components/ProvenanceBadge.vue'
import type { ProvenanceState } from '../../frontend/api/provenance-types'

function sampleState(overrides: Partial<ProvenanceState> = {}): ProvenanceState {
  return {
    resourceKind: 'draft',
    resourceId: 'd-1',
    projectId: 'p-1',
    title: '第一幕初稿',
    createdByKind: 'harness',
    createdByLabel: 'Hermes',
    createdAt: '2026-12-12T00:00:00.000Z',
    lastEditedByKind: 'harness',
    lastEditedByLabel: 'Hermes',
    lastEditedAt: '2026-12-12T00:10:00.000Z',
    lastRevision: 2,
    coAuthored: false,
    reviewStatus: 'unseen_ai',
    ...overrides,
  }
}

describe('formatRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-12T08:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats elapsed times across seconds, minutes, hours, days, and dates', () => {
    expect(formatRelativeTime(undefined)).toBe('')
    expect(formatRelativeTime('not-a-date')).toBe('')
    expect(formatRelativeTime('2026-12-12T07:59:30.000Z')).toBe('刚刚')
    expect(formatRelativeTime('2026-12-12T07:45:00.000Z')).toBe('15 分钟前')
    expect(formatRelativeTime('2026-12-12T05:00:00.000Z')).toBe('3 小时前')
    expect(formatRelativeTime('2026-12-11T10:00:00.000Z')).toBe('昨天')
    expect(formatRelativeTime('2026-12-09T08:00:00.000Z')).toBe('3 天前')
    expect(formatRelativeTime('2026-12-01T08:00:00.000Z')).toBe('12/01')
  })
})

describe('ProvenanceBadge', () => {
  it('renders status labels for AI, discuss, co-authored, human, and legacy states', () => {
    expect(mount(ProvenanceBadge, { props: { state: sampleState() } }).text()).toContain('Hermes 修改')
    expect(
      mount(ProvenanceBadge, {
        props: { state: sampleState({ lastEditedAt: '2026-12-12T00:00:00.000Z', lastRevision: 1 }) },
      }).text(),
    ).toContain('Hermes 新增')
    expect(mount(ProvenanceBadge, { props: { state: sampleState({ reviewStatus: 'discuss' }) } }).text()).toContain('待讨论')
    expect(
      mount(ProvenanceBadge, { props: { state: sampleState({ reviewStatus: 'reviewed', coAuthored: true }) } }).text(),
    ).toContain('共同修订')
    expect(
      mount(ProvenanceBadge, {
        props: { state: sampleState({ reviewStatus: 'human_draft', lastEditedByKind: 'human', lastRevision: 3 }) },
      }).text(),
    ).toContain('我改过')

    const hiddenLegacy = mount(ProvenanceBadge, { props: { state: null, hideLegacy: true } })
    expect(hiddenLegacy.text()).toBe('')

    const full = mount(ProvenanceBadge, { props: { state: sampleState(), compact: false } })
    expect(full.text()).toContain('第 2 版')
  })
})
