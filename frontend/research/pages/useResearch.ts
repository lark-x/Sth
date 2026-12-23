import { ApiError, describe } from '@/api/invoke'
import type { Source, SourceDraft, SourceInput } from './types'

export const PAGE_SIZE = 20

export function errorText(cause: unknown, fallback = '操作没有完成，请稍后再试。'): string {
  if (cause instanceof ApiError) return describe(cause)
  if (cause instanceof Error && cause.message.trim()) return cause.message
  return fallback
}

export function isMissingError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.kind === 'missing'
}

export function isImeComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}

export function preventImeSubmit(event: KeyboardEvent): void {
  if (isImeComposing(event)) event.preventDefault()
}

export function safeHttpHref(href?: string): string {
  if (!href) return ''
  const trimmed = href.trim()
  if (!/^https?:\/\//i.test(trimmed)) return ''
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

export function splitAliases(value: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of value.split(/[、,，\n;；]/)) {
    const alias = part.trim()
    if (!alias || seen.has(alias)) continue
    seen.add(alias)
    result.push(alias)
  }
  return result
}

export function emptySourceDraft(): SourceDraft {
  return { title: '', pending: false, provider: '', location: '', href: '', version: '', readAt: '', excerpt: '' }
}

export function buildSourceInputs(draft: SourceDraft): SourceInput[] {
  if (!Object.values(draft).some(value => typeof value === 'string' && value.trim())) return []
  const input: SourceInput = { title: draft.title.trim() || '来源待补' }
  if (draft.pending || !draft.title.trim()) input.pending = true
  const optional = ['provider', 'location', 'href', 'version', 'readAt', 'excerpt'] as const
  for (const key of optional) {
    const value = draft[key]?.trim()
    if (value) input[key] = key === 'excerpt' ? draft[key] : value
  }
  return [input]
}

export function sourceStatusLabel(source: Pick<Source, 'status'>): string {
  return source.status === 'checked' ? '可核对' : '待查'
}

