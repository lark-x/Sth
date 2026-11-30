// 角色页用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准，这里只写前端读取的部分。

export interface CharacterRef {
  type: 'reference'
  kind: 'source' | 'scene' | 'draft' | 'diary' | 'character' | 'judgment'
  id: string
  revision: number
  excerpt?: string
  range?: { start: number, end: number }
}

export interface CharacterBlock {
  type: 'text' | 'image' | 'audio' | 'reference'
  text?: string
  assetId?: string
  kind?: CharacterRef['kind']
  id?: string
  revision?: number
  excerpt?: string
  range?: { start: number, end: number }
}

export interface CharacterEntry {
  entryId?: string
  label: string
  blocks: CharacterBlock[]
}

export interface Character {
  characterId: string
  name: string
  revision: number
  href: string
  projectId?: string
  authorName?: string
  description?: string
  persona?: string
  entries: CharacterEntry[]
}

export interface CharacterSummary extends Character {}

export interface List<T> { items: T[] }
