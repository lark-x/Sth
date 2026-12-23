import type { Source, Telling } from '../pages/types'

export interface AnchorDraft {
  tellingId: string
  tellingRevision: number
  sourceId: string
}

export function emptyAnchor(): AnchorDraft {
  return { tellingId: '', tellingRevision: 0, sourceId: '' }
}

export function tellingKey(tellingId: string, revision: number): string {
  return `${tellingId}|${revision}`
}

export function parseTellingOption(value: string): { tellingId: string; tellingRevision: number } {
  const separator = value.lastIndexOf('|')
  if (separator <= 0) return { tellingId: '', tellingRevision: 0 }
  const tellingId = value.slice(0, separator)
  const revision = Number(value.slice(separator + 1))
  return tellingId && Number.isFinite(revision) && revision > 0
    ? { tellingId, tellingRevision: revision }
    : { tellingId: '', tellingRevision: 0 }
}

export function mergeTellings(primary: readonly Telling[], extra: readonly Telling[]): Telling[] {
  const seen = new Set<string>()
  const merged: Telling[] = []
  for (const telling of [...primary, ...extra]) {
    const key = tellingKey(telling.tellingId, telling.revision)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(telling)
  }
  return merged
}

export function findTelling(
  tellings: readonly Telling[],
  tellingId: string,
  revision: number,
): Telling | undefined {
  return tellings.find(telling => telling.tellingId === tellingId && telling.revision === revision)
}

export function findSource(telling: Telling | undefined, sourceId: string): Source | undefined {
  return sourceId ? telling?.sources.find(source => source.sourceId === sourceId) : undefined
}

export function selectableSources(telling: Telling | undefined): Source[] {
  return (telling?.sources ?? []).filter(source => Boolean(source.excerpt?.trim()))
}

export function anchorInput(anchor: AnchorDraft): { tellingId?: string; tellingRevision?: number; sourceId?: string } {
  if (!anchor.tellingId) return {}
  return {
    tellingId: anchor.tellingId,
    ...(anchor.tellingRevision > 0 ? { tellingRevision: anchor.tellingRevision } : {}),
    ...(anchor.sourceId ? { sourceId: anchor.sourceId } : {}),
  }
}

export function sourceMeta(source: Source): string {
  return [
    source.provider,
    source.location,
    source.readAt ? `读取 ${source.readAt}` : '',
    source.version ? `版本 ${source.version}` : '',
  ].filter(Boolean).join(' · ')
}

export async function loadAllTellingRevisions(
  tellings: readonly Telling[],
  read: (tellingId: string, revision: number) => Promise<Telling>,
): Promise<Telling[]> {
  const revisions: Telling[] = []
  for (const telling of tellings) {
    revisions.push(telling)
    for (let revision = telling.revision - 1; revision > 0; revision -= 3) {
      const batch = Array.from({ length: Math.min(3, revision) }, (_, index) => read(telling.tellingId, revision - index))
      revisions.push(...await Promise.all(batch))
    }
  }
  return revisions
}
