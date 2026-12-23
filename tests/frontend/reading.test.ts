import { beforeEach, describe, expect, it } from 'vitest'

describe('reading theme meta synchronization', () => {
  beforeEach(() => {
    document.head.innerHTML = `
      <meta name="theme-color" content="#ffffff">
      <meta name="apple-mobile-web-app-status-bar-style" content="default">
    `
    delete document.documentElement.dataset.theme
    delete document.documentElement.dataset.mobileSurface
  })

  it('syncs theme-color and apple status bar style when switching themes', async () => {
    const { THEME_META_COLORS, reader } = await import('../../frontend/workbench/reading')
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!
    const statusBar = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]')!

    reader.theme = 'day'
    expect(document.documentElement.dataset.theme).toBe('day')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.day)
    expect(statusBar.getAttribute('content')).toBe('default')

    reader.theme = 'night'
    expect(document.documentElement.dataset.theme).toBe('night')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.night)
    expect(statusBar.getAttribute('content')).toBe('black')

    // Legacy "book" theme coerces smoothly to "day".
    reader.theme = 'book'
    expect(reader.theme).toBe('day')
    expect(document.documentElement.dataset.theme).toBe('day')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.day)
  })

  it('normalizes legacy book theme values from storage and server preferences', async () => {
    const { normalizeReaderValue } = await import('../../frontend/workbench/reading')
    expect(normalizeReaderValue('theme', 'book')).toBe('day')
    expect(normalizeReaderValue('theme', 'night')).toBe('night')
    expect(normalizeReaderValue('theme', 'day')).toBe('day')
    expect(normalizeReaderValue('theme', 'unknown')).toBeUndefined()
  })

  it('switches theme-color between paper and grouped mobile surfaces', async () => {
    const { THEME_GROUPED_META_COLORS, THEME_META_COLORS, syncThemeMeta } = await import('../../frontend/workbench/reading')
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!

    document.documentElement.dataset.mobileSurface = 'grouped'
    syncThemeMeta('day')
    expect(themeColor.getAttribute('content')).toBe(THEME_GROUPED_META_COLORS.day)
    syncThemeMeta('night')
    expect(themeColor.getAttribute('content')).toBe(THEME_GROUPED_META_COLORS.night)

    delete document.documentElement.dataset.mobileSurface
    syncThemeMeta('night')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.night)
    syncThemeMeta('day')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.day)
  })
})
