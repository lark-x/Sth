import type { CharacterBlock, CharacterEntry } from '../characters/types'

export type EntityKind = 'world' | 'location' | 'item' | 'faction' | 'concept' | 'creature'
export type EntityBlock = Omit<CharacterBlock, 'kind'> & { kind?: CharacterBlock['kind'] | 'entity' }
export type EntityEntry = Omit<CharacterEntry, 'blocks'> & { blocks: EntityBlock[] }
export type AttributeValue = string | number | boolean | string[]
export interface Entity {
  entityId: string
  revision: number
  href: string
  projectId?: string
  name: string
  kind: EntityKind
  slug?: string
  parentEntityId?: string
  summary: string
  attributes?: Record<string, AttributeValue>
  entries: EntityEntry[]
}
export interface EntityDraft {
  name: string
  kind: EntityKind
  projectId: string
  slug: string
  parentEntityId: string
  summary: string
  attributes: { key: string, type: 'string' | 'number' | 'boolean' | 'array', value: string }[]
  entries: EntityEntry[]
}
export type RelationKind = 'located_in' | 'adjacent_to' | 'belongs_to' | 'uses' | 'produces' | 'opposes' | 'related_to'
export interface Relation {
  relationId: string
  fromEntityId: string
  toEntityId: string
  relation: RelationKind
  note?: string
  createdAt: string
}
export const KIND_LABEL: Record<EntityKind, string> = { world: '世界', location: '地点', item: '物品', faction: '势力', concept: '概念', creature: '生灵' }
export const RELATION_LABEL: Record<RelationKind, string> = { located_in: '位于', adjacent_to: '毗邻', belongs_to: '属于', uses: '使用', produces: '产出', opposes: '对立', related_to: '相关' }
export function entityHref(id?: string, filters: { projectId?: string, kind?: EntityKind, q?: string } = {}) {
  const params = new URLSearchParams()
  for (const key of ['projectId', 'kind', 'q'] as const) if (filters[key]) params.set(key, filters[key])
  return `/entities${id ? `/${encodeURIComponent(id)}` : ''}${params.size ? `?${params}` : ''}`
}
