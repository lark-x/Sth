import { describe, expect, it } from 'vitest'
import {
  clockText,
  dayLabel,
  distributeMasonryColumns,
  galleryEmptyCopy,
  imageTitle,
} from '../../frontend/gallery/gallery-format'
import type { GalleryItem } from '../../frontend/gallery/gallery-api'

function makeItem(overrides: Partial<GalleryItem> & { key: string }): GalleryItem {
  return {
    kind: 'asset',
    origin: 'imported',
    contentType: 'image/png',
    byteLength: 100,
    sha256: 'abc',
    contentHref: '/api/web/assets/1/content',
    href: '/gallery?image=' + overrides.key,
    createdAt: '2026-12-24T08:15:20.000Z',
    favorite: false,
    deletedAt: null,
    revision: 0,
    albumIds: [],
    usages: [],
    ...overrides,
  }
}

describe('gallery-format helpers', () => {
  it('picks generated prompt prefix or imported name for titles', () => {
    expect(imageTitle(makeItem({ key: 'asset:1', name: '码头.png' }))).toBe('码头.png')
    expect(imageTitle(makeItem({ key: 'asset:2' }))).toBe('导入图片')
    expect(imageTitle(makeItem({ key: 'media:1', origin: 'generated', prompt: 'a'.repeat(50) }))).toBe('a'.repeat(40))
    expect(imageTitle(makeItem({ key: 'media:2', origin: 'generated' }))).toBe('生成图片')
  })

  it('formats day labels and disambiguates duplicate minutes with seconds', () => {
    const now = new Date(2026, 11, 24, 12, 0, 0)
    expect(dayLabel(0, now)).toBe('较早导入')
    expect(dayLabel(new Date(2026, 11, 24, 9, 0, 0).getTime(), now)).toBe('今天')
    expect(dayLabel(new Date(2026, 11, 23, 9, 0, 0).getTime(), now)).toBe('昨天')

    const a = makeItem({ key: 'asset:a', createdAt: new Date(2026, 11, 24, 9, 5, 12).toISOString() })
    const b = makeItem({ key: 'asset:b', createdAt: new Date(2026, 11, 24, 9, 5, 45).toISOString() })
    const c = makeItem({ key: 'asset:c', createdAt: new Date(2026, 11, 24, 9, 6, 30).toISOString() })
    expect(clockText(a, [a, c])).toBe('09:05')
    expect(clockText(a, [a, b])).toBe('09:05:12')
    expect(clockText(b, [a, b])).toBe('09:05:45')
    expect(clockText(makeItem({ key: 'asset:d', createdAt: null }))).toBe('已导入')
  })

  it('distributes masonry items into the shortest column and returns empty copy per scope', () => {
    const items = [
      makeItem({ key: 'asset:1', width: 100, height: 200 }),
      makeItem({ key: 'asset:2', width: 100, height: 100 }),
      makeItem({ key: 'asset:3', width: 100, height: 100 }),
    ]
    const cols = distributeMasonryColumns(items, 2, {})
    expect(cols[0].items.map(i => i.key)).toEqual(['asset:1'])
    expect(cols[1].items.map(i => i.key)).toEqual(['asset:2', 'asset:3'])

    expect(galleryEmptyCopy('all', '灯塔').title).toBe('没有找到匹配的图片')
    expect(galleryEmptyCopy('trash', '').title).toBe('回收站是空的')
    expect(galleryEmptyCopy('favorites', '').title).toBe('还没有收藏图片')
    expect(galleryEmptyCopy('album', '').title).toBe('这个相册还没有图片')
    expect(galleryEmptyCopy('all', '').title).toBe('图库还是空的')
  })
})
