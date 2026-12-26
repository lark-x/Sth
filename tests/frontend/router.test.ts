import { afterEach, describe, expect, it } from 'vitest'
import {
  matchRoute,
  onEditableRoute,
  parsePath,
  projectTab,
  replaceCreatedRoute,
  resolveSyncRedirect,
  routeDepthOf,
  routeTabOf,
  safeDecode,
  safeParam,
  workbenchHref,
  workbenchStep,
} from '../../frontend/router'

describe('router helpers', () => {
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('decodes valid path segments and query params without throwing on malformed input', () => {
    expect(safeDecode('%E6%9D%89%E6%B8%A1')).toBe('杉渡')
    expect(safeDecode('%E0%A4%A')).toBeUndefined()

    const params = new URLSearchParams('q=%E4%B8%BB%E8%A7%92&bad=%E0%A4%A')
    expect(safeParam(params, 'q')).toBe('主角')
    expect(safeParam(params, 'missing')).toBeUndefined()
    // URLSearchParams replaces malformed sequences with U+FFFD or throws on manual decode; safeParam never throws.
    expect(() => safeParam(params, 'bad')).not.toThrow()
  })

  it('parses valid workspace, workbench, and writing routes', () => {
    expect(parsePath('/')).toEqual({
      pathname: '/',
      search: '',
      segments: [],
      head: '',
      id: undefined,
      revision: undefined,
      invalid: false,
    })

    expect(parsePath('/?projectId=proj-1')).toMatchObject({
      head: '',
      id: undefined,
      revision: undefined,
      invalid: false,
    })

    expect(parsePath('/projects/proj-1?step=story')).toMatchObject({
      head: 'projects',
      id: 'proj-1',
      revision: undefined,
      invalid: false,
    })

    expect(parsePath('/diaries/%E6%97%A5%E8%AE%B01?revision=3')).toMatchObject({
      head: 'diaries',
      id: '日记1',
      segments: ['diaries', '日记1'],
      revision: 3,
      invalid: false,
    })

    expect(parsePath('/entities/e-1?revision=2')).toMatchObject({
      head: 'entities',
      id: 'e-1',
      revision: 2,
      invalid: false,
    })

    expect(parsePath('/home')).toMatchObject({ head: 'home', invalid: false })
    expect(parsePath('/vault/p-1')).toMatchObject({ head: 'vault', id: 'p-1', invalid: false })
  })

  it('rejects invalid path shapes, encoding errors, and bad revisions', () => {
    expect(parsePath('/%E0%A4%A').invalid).toBe(true)
    expect(parsePath('/a/b/c/d').invalid).toBe(true)
    expect(parsePath('/diaries/d-1/extra').invalid).toBe(true)
    expect(parsePath('/recent/extra').invalid).toBe(true)
    expect(parsePath('/projects').invalid).toBe(true)
    expect(parsePath('/projects/p1/extra').invalid).toBe(true)
    expect(parsePath('/projects/p1?revision=1').invalid).toBe(true)
    expect(parsePath('/entities/new?revision=1').invalid).toBe(true)
    expect(parsePath('/?revision=1').invalid).toBe(true)
    expect(parsePath('/home?revision=1').invalid).toBe(true)
    expect(parsePath('/vault/p1?revision=1').invalid).toBe(true)

    for (const bad of ['0', '-2', 'abc', '1.5', '']) {
      const parsed = parsePath(`/diaries/d-1?revision=${bad}`)
      expect(parsed.invalid).toBe(true)
      expect(parsed.revision).toBe(-1)
    }
  })

  it('resolves workbench steps, hrefs, and legacy project tabs', () => {
    expect(workbenchStep('story')).toBe('story')
    expect(workbenchStep('gallery')).toBe('gallery')
    expect(workbenchStep(null, 'facts')).toBe('canon')
    expect(workbenchStep(undefined, 'export')).toBe('export')
    expect(workbenchStep('unknown')).toBe('world')

    expect(workbenchHref('p 1', 'cast', { resourceKind: 'character', resourceId: 'c-1' })).toBe(
      '/projects/p%201?step=cast&focusKind=character&focusId=c-1',
    )
    expect(workbenchHref('p1', 'story', { resourceKind: 'draft', resourceId: 'd-1', sceneId: 's-2' })).toBe(
      '/projects/p1?step=story&focusKind=draft&focusId=d-1&sceneId=s-2',
    )
    expect(routeTabOf(matchRoute('/'))).toBe('today')
    expect(routeTabOf(matchRoute('/diaries/d1'))).toBe('records')
    expect(routeTabOf(matchRoute('/projects/p1?step=story'))).toBe('projects')
    expect(routeTabOf(matchRoute('/gallery'))).toBe('gallery')
    expect(routeTabOf(matchRoute('/gallery?compose=asset%3Atest'))).toBe('gallery')
    expect(matchRoute('/settings/lab').name).toBe('settings')
    expect(routeDepthOf(matchRoute('/settings/lab'))).toBe(2)
    expect(routeTabOf(matchRoute('/jobs'))).toBe('more')
    expect(routeTabOf(matchRoute('/settings/connections'))).toBe('more')

    expect(routeDepthOf(matchRoute('/'))).toBe(0)
    expect(routeDepthOf(matchRoute('/diaries'))).toBe(0)
    expect(routeDepthOf(matchRoute('/diaries/n1'))).toBe(2)
    expect(routeDepthOf(matchRoute('/projects/p1?step=hub'))).toBe(1)
    expect(routeDepthOf(matchRoute('/projects/p1?step=story'))).toBe(2)
    expect(routeDepthOf(matchRoute('/projects/p1?step=story&sceneId=s1'))).toBe(3)
    expect(routeDepthOf(matchRoute('/gallery'))).toBe(0)
    expect(routeDepthOf(matchRoute('/gallery?image=i1'))).toBe(1)
    expect(routeDepthOf(matchRoute('/gallery?image=i1&compare=1'))).toBe(2)
    expect(routeDepthOf(matchRoute('/gallery?compose='))).toBe(1)
    expect(routeDepthOf(matchRoute('/jobs'))).toBe(1)
    expect(routeDepthOf(matchRoute('/jobs/j1'))).toBe(2)
    expect(routeDepthOf(matchRoute('/settings'))).toBe(1)
    expect(routeDepthOf(matchRoute('/settings/connections'))).toBe(2)

    expect(projectTab('bible')).toBe('bible')
    expect(projectTab('facts')).toBe('facts')
    expect(projectTab('export')).toBe('export')
    expect(projectTab('other')).toBe('overview')
  })

  it('checks editable routes and replaces newly created routes with sth:navigate', () => {
    history.replaceState(null, '', '/diaries/n-1')
    expect(onEditableRoute('diaries', 'n-1')).toBe(true)
    expect(onEditableRoute('diaries', 'n-2')).toBe(false)

    history.replaceState(null, '', '/diaries/n-1?revision=2')
    expect(onEditableRoute('diaries', 'n-1')).toBe(false)

    const events: Array<{ identified?: boolean }> = []
    const listener = (event: Event) => {
      events.push((event as CustomEvent<{ identified?: boolean }>).detail)
    }
    window.addEventListener('sth:navigate', listener)
    try {
      history.replaceState(null, '', '/diaries/new?projectId=p1#top')
      replaceCreatedRoute('diaries', 'n 42')
      expect(location.pathname).toBe('/diaries/n%2042')
      expect(location.search).toBe('?projectId=p1')
      expect(location.hash).toBe('#top')
      expect(events).toEqual([{ identified: true }])

      // Does nothing if route is no longer /new
      replaceCreatedRoute('diaries', 'n-99')
      expect(location.pathname).toBe('/diaries/n%2042')
      expect(events).toHaveLength(1)
    } finally {
      window.removeEventListener('sth:navigate', listener)
    }
  })

  it('resolves legacy entry and collection redirects synchronously', () => {
    expect(resolveSyncRedirect('/?projectId=proj-1')).toBe('/projects/proj-1?step=world')
    expect(resolveSyncRedirect('/vault/proj%202')).toBe('/projects/proj%202?step=world')
    expect(resolveSyncRedirect('/home')).toBe('/')
    expect(resolveSyncRedirect('/recent')).toBe('/')
    expect(resolveSyncRedirect('/settings/projects')).toBe('/')
    expect(resolveSyncRedirect('/settings/projects?projectId=p1')).toBe('/projects/p1?step=world')
    expect(resolveSyncRedirect('/generations')).toBe('/jobs')
    expect(resolveSyncRedirect('/generation-batches')).toBe('/jobs')
    expect(resolveSyncRedirect('/characters?projectId=p1')).toBe('/projects/p1?step=cast')
    expect(resolveSyncRedirect('/judgments?projectId=p1')).toBe('/projects/p1?step=canon')
    expect(resolveSyncRedirect('/media?projectId=p1')).toBe('/projects/p1?step=gallery')
    expect(resolveSyncRedirect('/characters')).toBe('/')
    expect(resolveSyncRedirect('/judgments')).toBe('/')

    // Active routes and invalid paths must NOT be redirected
    expect(resolveSyncRedirect('/')).toBeNull()
    expect(resolveSyncRedirect('/diaries')).toBeNull()
    expect(resolveSyncRedirect('/projects/p1?step=story')).toBeNull()
    expect(resolveSyncRedirect('/characters/c1')).toBeNull()
    expect(resolveSyncRedirect('/%E0%A4%A')).toBeNull()
    expect(resolveSyncRedirect('/?projectId=p1&revision=1')).toBeNull()
  })

  it('matches declarative routes and layouts cleanly', () => {
    expect(matchRoute('/')).toEqual({ name: 'today', layout: 'page', path: '/' })

    expect(matchRoute('/projects/p1')).toEqual({
      name: 'projects',
      layout: 'workbench',
      path: '/projects/p1',
      id: 'p1',
      step: 'world',
    })
    expect(matchRoute('/projects/p1?step=gallery')).toMatchObject({ name: 'projects', layout: 'workbench', step: 'gallery' })
    expect(matchRoute('/projects/p1?tab=facts')).toMatchObject({ name: 'projects', layout: 'workbench', step: 'canon' })
    expect(matchRoute('/projects/p1?tab=export')).toMatchObject({ name: 'projects', layout: 'workbench', step: 'export' })

    expect(matchRoute('/diaries')).toEqual({ name: 'records', layout: 'page', path: '/diaries', id: undefined, revision: undefined })
    expect(matchRoute('/diaries/new')).toEqual({ name: 'records', layout: 'page', path: '/diaries/new', id: 'new', revision: undefined })
    expect(matchRoute('/diaries/n1?revision=2')).toEqual({ name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1', revision: 2 })
    expect(matchRoute('/diaries/n1?revision=bad')).toEqual({ name: 'records', layout: 'page', path: '/diaries/n1', id: 'n1', revision: -1 })

    expect(matchRoute('/jobs')).toEqual({ name: 'tasks', layout: 'page', path: '/jobs', kind: undefined, href: undefined })
    expect(matchRoute('/jobs?kind=writing')).toEqual({ name: 'tasks', layout: 'page', path: '/jobs', kind: 'writing', href: undefined })
    expect(matchRoute('/jobs/j1')).toEqual({ name: 'tasks', layout: 'page', path: '/jobs/j1', kind: 'media', href: '/jobs/j1' })
    expect(matchRoute('/tasks')).toEqual({ name: 'tasks', layout: 'page', path: '/tasks', kind: undefined, href: undefined })
    expect(matchRoute('/tasks/t1')).toEqual({ name: 'tasks', layout: 'page', path: '/tasks/t1', kind: 'media', href: '/tasks/t1' })
    expect(matchRoute('/generation-batches/b1')).toEqual({
      name: 'tasks',
      layout: 'page',
      path: '/generation-batches/b1',
      kind: 'batch',
      href: '/generation-batches/b1',
    })
    expect(matchRoute('/generations/g1')).toEqual({ name: 'tasks', layout: 'page', path: '/generations/g1', kind: 'writing', href: '/generations/g1' })
    expect(matchRoute('/generations/g1/prompt')).toEqual({
      name: 'tasks',
      layout: 'page',
      path: '/generations/g1/prompt',
      kind: 'writing',
      href: '/generations/g1/prompt',
    })
    expect(matchRoute('/generations/g1/result')).toEqual({
      name: 'tasks',
      layout: 'page',
      path: '/generations/g1/result',
      kind: 'writing',
      href: '/generations/g1/result',
    })
    expect(matchRoute('/research')).toEqual({ name: 'tasks', layout: 'page', path: '/research', kind: 'research', href: undefined })
    expect(matchRoute('/research/r1')).toEqual({ name: 'tasks', layout: 'page', path: '/research/r1', kind: 'research', href: '/research/r1' })
    for (const view of ['stories', 'questions', 'find']) {
      const path = `/research/${view}`
      expect(matchRoute(path)).toEqual({ name: 'research', layout: 'page', path, view })
    }
    expect(matchRoute('/research/stories/s1')).toMatchObject({ name: 'research', view: 'story', id: 's1' })
    expect(matchRoute('/research/questions/q1')).toMatchObject({ name: 'research', view: 'question', id: 'q1' })
    for (const path of ['/research/find/not-a-job', '/research/stories/%2F', '/research/questions/a/b', '/research/stories?revision=3']) {
      expect(matchRoute(path).name).toBe('not-found')
    }

    expect(matchRoute('/settings')).toEqual({ name: 'settings', layout: 'page', path: '/settings', projectId: undefined })
    expect(matchRoute('/settings?projectId=p1')).toEqual({ name: 'settings', layout: 'page', path: '/settings', projectId: 'p1' })
    expect(matchRoute('/settings/connections')).toEqual({
      name: 'settings',
      layout: 'page',
      path: '/settings/connections',
      projectId: undefined,
    })

    expect(matchRoute('/characters/c1')).toEqual({
      name: 'legacy-resource',
      layout: 'page',
      path: '/characters/c1',
      kind: 'character',
      id: 'c1',
      revision: undefined,
    })
    expect(matchRoute('/drafts/d1?revision=2')).toEqual({
      name: 'legacy-resource',
      layout: 'page',
      path: '/drafts/d1',
      kind: 'draft',
      id: 'd1',
      revision: 2,
    })
    expect(matchRoute('/drafts/d1?revision=0')).toEqual({
      name: 'legacy-resource',
      layout: 'page',
      path: '/drafts/d1',
      kind: 'draft',
      id: 'd1',
      revision: -1,
    })

    expect(matchRoute('/unknown')).toEqual({ name: 'not-found', layout: 'page', path: '/unknown', displayPath: '/unknown' })
    expect(matchRoute('/%E0%A4%A')).toMatchObject({ name: 'not-found', layout: 'page' })
    expect(matchRoute('/projects')).toEqual({ name: 'not-found', layout: 'page', path: '/projects', displayPath: '/projects' })
    expect(matchRoute('/generations/g1/other')).toEqual({
      name: 'not-found',
      layout: 'page',
      path: '/generations/g1/other',
      displayPath: '/generations/g1/other',
    })
    expect(matchRoute('/?projectId=p1')).toEqual({ name: 'not-found', layout: 'page', path: '/', displayPath: '/' })
  })
})
