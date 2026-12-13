import { beforeEach, describe, expect, it } from 'vitest'

describe('reading theme meta synchronization', () => {
  beforeEach(() => {
    document.head.innerHTML = `
      <meta name="theme-color" content="#f4f4f7">
      <meta name="apple-mobile-web-app-status-bar-style" content="default">
    `
    delete document.documentElement.dataset.theme
  })

  it('syncs theme-color and apple status bar style when switching themes', async () => {
    const { THEME_META_COLORS, reader } = await import('../../frontend/workbench/reading')
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!
    const statusBar = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]')!

    reader.theme = 'day'
    expect(document.documentElement.dataset.theme).toBe('day')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.day)
    expect(statusBar.getAttribute('content')).toBe('default')

    reader.theme = 'book'
    expect(document.documentElement.dataset.theme).toBe('book')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.book)
    expect(statusBar.getAttribute('content')).toBe('default')

    reader.theme = 'night'
    expect(document.documentElement.dataset.theme).toBe('night')
    expect(themeColor.getAttribute('content')).toBe(THEME_META_COLORS.night)
    expect(statusBar.getAttribute('content')).toBe('black')

    reader.theme = 'day'
  })
})
