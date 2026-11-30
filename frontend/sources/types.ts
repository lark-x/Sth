// 资料页用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准，这里只写前端读取的部分。

export type SourceKind = 'setting' | 'inspiration' | 'excerpt'

export interface SourceSummary {
  sourceId: string
  revision: number
  kind: SourceKind
  title: string
  href: string
  projectIds: string[]
  origin?: string
}

export interface Source extends SourceSummary {
  body: string
  context?: {
    range: { start: number, end: number }
    bodyRange: { start: number, end: number }
  }
}

export interface SourceHistoryItem extends SourceSummary {}

export interface SourceBacklink {
  owner: {
    kind: 'diary' | 'scene' | 'draft' | 'judgment'
    id: string
    revision: number
    title: string
    href: string
    projectId?: string
  }
  pin: {
    sourceId: string
    revision: number
    excerpt: string
    range?: { start: number, end: number }
    href: string
  }
  stance?: 'support' | 'counter'
}

export interface SourceImpact {
  sourceRevision: number
  kind: 'judgment' | 'event' | 'narrative' | 'scene' | 'draft' | 'character' | 'diary' | 'generation'
  id: string
  revision?: number
  title: string
  href: string
  state: 'current' | 'historical' | 'snapshot'
  via: { kind: string, id: string, revision: number }[]
}

export interface SourceSearchItem extends SourceSummary {
  matches?: { start: number, end: number }[]
}

export interface List<T> { items: T[] }
export interface ImpactList<T> { items: T[], nextOffset?: number }
