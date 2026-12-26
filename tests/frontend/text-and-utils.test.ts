import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { countOf, escapeHtml, excerptOf, fromDom, lines, paragraphs, toHtml } from '../../frontend/writing/text'
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from '../../frontend/lib/local-draft'
import { formatPackDiagnostic, generateSlug } from '../../frontend/lib/humanize'
import { chooseCover, coverFor, reader, rememberScene, resumeHref } from '../../frontend/workbench/reading'

describe('writing text helpers', () => {
  it('splits lines, filters empty paragraphs, and formats HTML safely', () => {
    expect(lines('第一段\r\n\r\n<script>')).toEqual(['第一段', '', '<script>'])
    expect(paragraphs('第一段\n\n  \n第二段')).toEqual(['第一段', '第二段'])
    expect(escapeHtml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;')
    expect(toHtml('第一行\n\n第二行')).toBe('<p>第一行</p><p><br></p><p>第二行</p>')
  })

  it('round-trips DOM paragraphs back to plain text preserving line endings', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p><br></p>'
    expect(fromDom(root)).toBe('')

    root.innerHTML = '<p>甲</p><p><br></p><p>乙<br>丙<br></p>'
    expect(fromDom(root, '甲\n乙')).toBe('甲\n\n乙\n丙')
    expect(fromDom(root, '甲\r\n乙')).toBe('甲\r\n\r\n乙\r\n丙')
  })

  it('counts non-punctuation characters and extracts bounded excerpts', () => {
    expect(countOf('你好，世界！ a b — 12')).toBe(8)
    expect(excerptOf('  \n第一句。\n\n第二句。', 5)).toBe('第一句。 ')
  })
})

describe('local draft storage', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => sessionStorage.clear())

  it('writes, reads for matching revision, rejects stale revision, and clears', () => {
    writeLocalDraft('source', 'src-1', 4, { title: '草稿标题', body: '内容' })
    expect(readLocalDraft<{ title: string, body: string }>('source', 'src-1', 4)).toEqual({
      title: '草稿标题',
      body: '内容',
    })
    expect(readLocalDraft('source', 'src-1', 5)).toBeNull()
    expect(readLocalDraft('character', 'src-1', 4)).toBeNull()

    sessionStorage.setItem('sth:local-draft:source:corrupt', '{bad-json')
    expect(readLocalDraft('source', 'corrupt', 1)).toBeNull()

    clearLocalDraft('source', 'src-1')
    expect(readLocalDraft('source', 'src-1', 4)).toBeNull()
  })
})

describe('humanize helpers', () => {
  it('generates deterministic slugs across ASCII, numeric, and Chinese input', () => {
    expect(generateSlug('Hello, Café 2026!')).toBe('hello-cafe-2026')
    expect(generateSlug('42-street', 'scene')).toBe('scene-42-street')
    const zh1 = generateSlug('杉渡镇', 'world')
    const zh2 = generateSlug('杉渡镇', 'world')
    expect(zh1).toBe(zh2)
    expect(zh1).toMatch(/^world-[0-9a-z]{6}$/)
  })

  it('formats export pack diagnostics into localized action links', () => {
    const names = { 'character:c-1': '林舟', 'scene:s-2': '夜渡' }

    expect(formatPackDiagnostic({ code: 'missing_style_bible', message: '' }, { projectId: 'p1', names })).toMatchObject({
      title: '还没有视觉规范',
      href: '/projects/p1?step=world',
    })
    expect(formatPackDiagnostic({ code: 'scene_missing_adopted_draft', message: '', resourceKind: 'scene', resourceId: 's-2' }, { projectId: 'p1', names })).toMatchObject({
      title: '场景还没有采用稿',
      href: '/projects/p1?step=story&focusKind=scene&focusId=s-2',
    })
    expect(formatPackDiagnostic({ code: 'character_missing_visual_ref', message: '', resourceKind: 'character', resourceId: 'c-1' }, { projectId: 'p1', names })).toMatchObject({
      title: '角色缺少视觉母图',
      detail: expect.stringContaining('「林舟」'),
      href: '/projects/p1?step=cast&focusKind=character&focusId=c-1',
    })
    expect(formatPackDiagnostic({ code: 'unresolved_open_questions', message: '3 open' }, { projectId: 'p1' })).toMatchObject({
      title: '还有待定问题',
      detail: expect.stringContaining('3 个'),
      href: '/projects/p1?step=canon',
    })
  })
})

describe('reading preferences and resume state', () => {
  afterEach(() => {
    localStorage.clear()
    reader.theme = 'day'
    reader.density = 'compact'
    reader.size = 'normal'
    reader.measure = 'normal'
    reader.spacing = 'normal'
  })

  it('syncs reader preferences to document dataset and localStorage, and persists cover/scene', async () => {
    reader.theme = 'night'
    reader.density = 'comfortable'
    reader.size = 'large'
    await nextTick()

    expect(document.documentElement.dataset.theme).toBe('night')
    expect(document.documentElement.dataset.density).toBe('comfortable')
    expect(document.documentElement.dataset.size).toBe('large')
    expect(JSON.parse(localStorage.getItem('sth.reader.v1') ?? '{}')).toMatchObject({
      theme: 'night',
      density: 'comfortable',
      size: 'large',
    })

    chooseCover('proj-9', 'asset-77')
    expect(coverFor('proj-9')).toBe('asset-77')

    rememberScene('proj-9', 'scene-3')
    expect(resumeHref('proj-9')).toBe('/projects/proj-9?step=story&focusKind=scene&focusId=scene-3')
  })
})
