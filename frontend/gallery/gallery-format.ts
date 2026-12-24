import type { GalleryItem, GalleryScope } from './gallery-api'

export const methodLabels: Record<string, string> = {
  edit: '原图修改',
  generate: '直接生成',
  redraw: '按词重画',
  import: '导入图片',
}

const dayFormatter = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
const fullFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})

export function imageTitle(item: GalleryItem): string {
  return item.origin === 'generated' ? item.prompt?.slice(0, 40) || '生成图片' : item.name || '导入图片'
}

export function dateValue(item: GalleryItem): number {
  const value = item.createdAt ? Date.parse(item.createdAt) : Number.NaN
  return Number.isFinite(value) ? value : 0
}

export function dayKey(value: number): string {
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function sameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

export function dayLabel(value: number, now = new Date()): string {
  if (!value) return '较早导入'
  const date = new Date(value)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, now)) return '今天'
  if (sameDay(date, yesterday)) return '昨天'
  return dayFormatter.format(date)
}

export function clockText(item: GalleryItem, group?: readonly GalleryItem[]): string {
  const value = dateValue(item)
  if (!value) return '已导入'
  const date = new Date(value)
  const base = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (!group) return base
  const sameMinute = group.filter(other => {
    const time = dateValue(other)
    if (!time) return false
    const otherDate = new Date(time)
    return `${String(otherDate.getHours()).padStart(2, '0')}:${String(otherDate.getMinutes()).padStart(2, '0')}` === base
  }).length > 1
  return sameMinute ? `${base}:${String(date.getSeconds()).padStart(2, '0')}` : base
}

export function fullTime(item: GalleryItem): string {
  const value = dateValue(item)
  return value ? fullFormatter.format(new Date(value)) : '时间未知'
}

export function aspectNumber(item: GalleryItem, ratios: Readonly<Record<string, number>>): number {
  if (item.width && item.height) return item.width / item.height
  const ratio = ratios[item.key]
  return ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : 0.8
}

export function distributeMasonryColumns(
  groupItems: readonly GalleryItem[],
  columnCount: number,
  ratios: Readonly<Record<string, number>>,
): Array<{ items: GalleryItem[]; height: number }> {
  const columns = Array.from({ length: columnCount }, () => ({ items: [] as GalleryItem[], height: 0 }))
  for (const item of groupItems) {
    let target = 0
    for (let index = 1; index < columns.length; index += 1) {
      if (columns[index].height < columns[target].height - 0.0001) target = index
    }
    columns[target].items.push(item)
    columns[target].height += 1 / aspectNumber(item, ratios) + 0.14
  }
  return columns
}

export function groupGalleryItemsByDay(
  items: readonly GalleryItem[],
  columnCount: number,
  ratios: Readonly<Record<string, number>>,
) {
  const map = new Map<string, { key: string; label: string; items: GalleryItem[] }>()
  for (const item of items) {
    const value = dateValue(item)
    const key = value ? dayKey(value) : 'unknown'
    const existing = map.get(key)
    if (existing) existing.items.push(item)
    else map.set(key, { key, label: dayLabel(value), items: [item] })
  }
  return [...map.values()].map(group => ({
    ...group,
    columns: distributeMasonryColumns(group.items, columnCount, ratios),
  }))
}

export function galleryEmptyCopy(scope: GalleryScope, query: string): { title: string; text: string } {
  if (query.trim()) {
    return {
      title: '没有找到匹配的图片',
      text: '换一个关键词，或清除筛选后再看看。',
    }
  }
  if (scope === 'trash') {
    return {
      title: '回收站是空的',
      text: '移入回收站的图片会保留在这里，可随时恢复。',
    }
  }
  if (scope === 'favorites') {
    return {
      title: '还没有收藏图片',
      text: '在图片详情里点爱心，就能把想留下的画面收在这里。',
    }
  }
  if (scope === 'album') {
    return {
      title: '这个相册还没有图片',
      text: '从图片详情或批量管理把图片加入这个相册。',
    }
  }
  return {
    title: '图库还是空的',
    text: '导入一张图片，或从一个想法开始生成新的画面。',
  }
}
