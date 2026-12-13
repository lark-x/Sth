import { afterEach, describe, expect, it, vi } from 'vitest'
import { _resetLeaveGuardsForTest, allDirtyGuards, registerLeaveGuard } from '../../frontend/navigation/guards'
import {
  ORIGINS,
  buildSwitchUrl,
  hydrateOrigins,
  resetOrigins,
  resolveSwitchTarget,
  setPreferredOrigin,
  switchToOrigin,
} from '../../frontend/settings/origins'

describe('origin switcher store and URL validation', () => {
  afterEach(() => {
    resetOrigins()
    _resetLeaveGuardsForTest()
    delete window.SthFiles
    history.replaceState(null, '', '/')
  })

  it('builds safe target URLs preserving pathname, search, and hash while rejecting unsafe inputs', () => {
    expect(buildSwitchUrl('http://192.168.1.11:9321', {
      pathname: '/projects/p1',
      search: '?step=story',
      hash: '#scene-2',
    })).toBe('http://192.168.1.11:9321/projects/p1?step=story#scene-2')

    expect(buildSwitchUrl('https://sth.0000114.xyz', {
      pathname: '//evil.test/steal',
      search: '?q=1',
      hash: '',
    })).toBe('https://sth.0000114.xyz/?q=1')

    expect(buildSwitchUrl('', { pathname: '/settings', search: '', hash: '' })).toBe('')
    expect(buildSwitchUrl('javascript:alert(1)', { pathname: '/', search: '', hash: '' })).toBe('')
    expect(buildSwitchUrl('https://user:pass@sth.0000114.xyz', { pathname: '/', search: '', hash: '' })).toBe('')
    expect(buildSwitchUrl('https://sth.0000114.xyz/', { pathname: '/', search: '', hash: '' })).toBe('')
  })

  it('resolves switch targets across current origins, defaults, single-origin fallback, and Android host', () => {
    const dual = {
      preferred: 'lan' as const,
      lanOrigin: 'http://192.168.1.11:9321',
      publicOrigin: 'https://sth.0000114.xyz',
    }

    expect(resolveSwitchTarget({ ...dual, current: 'public' }, false)).toEqual({
      kind: 'lan',
      origin: 'http://192.168.1.11:9321',
      label: '切到局域网',
      isDefault: true,
    })

    expect(resolveSwitchTarget({ ...dual, current: 'lan' }, false)).toEqual({
      kind: 'public',
      origin: 'https://sth.0000114.xyz',
      label: '切到公网',
      isDefault: false,
    })

    expect(resolveSwitchTarget({ ...dual, current: 'local' }, false)).toEqual({
      kind: 'lan',
      origin: 'http://192.168.1.11:9321',
      label: '切到局域网',
      isDefault: true,
    })

    expect(resolveSwitchTarget({ ...dual, preferred: 'public', current: 'local' }, false)).toEqual({
      kind: 'public',
      origin: 'https://sth.0000114.xyz',
      label: '切到公网',
      isDefault: true,
    })

    expect(resolveSwitchTarget({
      current: 'local',
      preferred: 'lan',
      lanOrigin: '',
      publicOrigin: 'https://sth.0000114.xyz',
    }, false)).toEqual({
      kind: 'public',
      origin: 'https://sth.0000114.xyz',
      label: '切到公网',
      isDefault: false,
    })

    expect(resolveSwitchTarget({ current: 'local', preferred: 'lan', lanOrigin: '', publicOrigin: '' }, false)).toBeNull()
    expect(resolveSwitchTarget({ ...dual, current: 'public' }, true)).toBeNull()
  })

  it('hydrates origins, updates preferred origin with rollback on error, and honors external leave guards', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        current: 'public',
        preferred: 'lan',
        lanOrigin: 'http://192.168.1.11:9321',
        publicOrigin: 'https://sth.0000114.xyz',
      }),
    })
    await hydrateOrigins()
    expect(ORIGINS.loaded).toBe(true)
    expect(ORIGINS.current).toBe('public')
    expect(ORIGINS.preferred).toBe('lan')

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        current: 'public',
        preferred: 'public',
        lanOrigin: 'http://192.168.1.11:9321',
        publicOrigin: 'https://sth.0000114.xyz',
      }),
    })
    expect(await setPreferredOrigin('public')).toBe(true)
    expect(ORIGINS.preferred).toBe('public')
    expect(ORIGINS.error).toBe('')

    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: '保存失败' }),
    })
    expect(await setPreferredOrigin('lan')).toBe(false)
    expect(ORIGINS.preferred).toBe('public')
    expect(ORIGINS.error).toBe('保存失败')

    registerLeaveGuard({
      id: 'project-profile',
      isDirty: () => true,
      discard: vi.fn(),
      allowTransition: () => true,
    })
    expect(allDirtyGuards().map(g => g.id)).toEqual(['project-profile'])

    history.replaceState(null, '', '/diaries/n1?revision=2')
    const assign = vi.fn()
    let pendingProceed: (() => void) | undefined
    expect(switchToOrigin('lan', proceed => { pendingProceed = proceed }, assign)).toBe(true)
    expect(assign).not.toHaveBeenCalled()
    pendingProceed?.()
    expect(assign).toHaveBeenCalledWith('http://192.168.1.11:9321/diaries/n1?revision=2')
  })
})
