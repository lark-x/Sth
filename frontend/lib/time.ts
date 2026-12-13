/** 相对时间格式化（用于动态、来源徽标、编辑归属） */
export function formatRelativeTime(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  const time = date.getTime()
  if (!Number.isFinite(time)) return ''
  const now = new Date()
  const elapsed = Math.max(0, now.getTime() - time)
  if (elapsed < 60_000) return '刚刚'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())
  const days = Math.round((day(now) - day(date)) / 86_400_000)
  if (days === 0) return `${Math.floor(elapsed / 3_600_000)} 小时前`
  if (days === 1) return '昨天'
  if (days > 1 && days < 7) return `${days} 天前`
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
}
