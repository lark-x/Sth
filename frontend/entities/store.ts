// 与角色域相同的 editorWrites 回执协议；表单草稿连同原始修订留在当前标签页。
import { reactive } from 'vue'
import { ApiError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import { editorWrites } from '../api/editor-writes'
import { onEditableRoute, parsePath, replaceCreatedRoute } from '../router'
import type { AttributeValue, Entity, EntityDraft, EntityKind, Relation, RelationKind } from './types'

type DraftRecord = { value: EntityDraft, revision?: number }
const storageKey = 'sth.entityDrafts'
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
function stored(): Record<string, DraftRecord> {
  try { return JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') } catch { return {} }
}
export const ENTITIES = reactive({
  list: [] as Entity[], choices: [] as Entity[], selectedId: null as string | null,
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error', error: '', choicesError: '',
  current: null as Entity | null, detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error', detailError: '',
  editing: null as string | null, drafts: stored(),
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>,
  saveError: {} as Record<string, string>, conflict: {} as Record<string, Entity | undefined>,
  relations: {} as Record<string, Relation[]>, relationError: {} as Record<string, string>, relationBusy: {} as Record<string, boolean>,
})
const writes = editorWrites('entity')
let listSeq = 0, detailSeq = 0
function persist() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(ENTITIES.drafts)) } catch { /* beforeunload still protects memory */ }
}
export const hasUnsaved = () => Object.keys(ENTITIES.drafts).length > 0 || Object.values(ENTITIES.save).some(x => x === 'saving' || x === 'uncertain') || Object.values(ENTITIES.relationBusy).some(Boolean)
async function all<T>(op: string, input: object = {}): Promise<T[]> {
  const items: T[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<{ items: T[] }>(op, { ...input, limit: 50, offset })
    items.push(...page.items)
    if (page.items.length < 50) return items
  }
}
export async function loadEntities(filters: { projectId?: string, kind?: EntityKind, q?: string } = {}) {
  const mine = ++listSeq
  ENTITIES.state = 'loading'
  ENTITIES.error = ''
  try {
    const list = await all<Entity>('entity.list', { projectId: filters.projectId, kind: filters.kind, query: filters.q?.trim() || undefined })
    if (mine !== listSeq) return
    ENTITIES.list = list
    if (!list.some(x => x.entityId === ENTITIES.selectedId)) ENTITIES.selectedId = list[0]?.entityId ?? null
    ENTITIES.state = 'ready'
  } catch (error) { if (mine === listSeq) { ENTITIES.state = 'error'; ENTITIES.error = describe(error) } }
}
export async function loadChoices() {
  try { ENTITIES.choices = await all<Entity>('entity.list'); ENTITIES.choicesError = '' }
  catch (error) { ENTITIES.choicesError = describe(error) }
}
export async function loadEntity(entityId: string, revision?: number) {
  const mine = ++detailSeq
  const active = () => {
    const route = parsePath(location.pathname + location.search)
    return mine === detailSeq && !route.invalid && route.head === 'entities' && route.id === entityId && route.revision === revision
  }
  ENTITIES.detailState = 'loading'
  ENTITIES.detailError = ''
  ENTITIES.editing = revision === undefined && ENTITIES.drafts[entityId] ? entityId : null
  try {
    const entity = await invoke<Entity>('entity.read', { entityId, revision })
    if (!active()) return
    ENTITIES.current = entity
    ENTITIES.detailState = 'ready'
  } catch (error) { if (active()) { ENTITIES.detailState = 'error'; ENTITIES.detailError = describe(error) } }
}
export function emptyDraft(projectId = '', kind: EntityKind = 'location'): EntityDraft {
  return { name: '', kind, projectId, slug: '', parentEntityId: '', summary: '', attributes: [], entries: [] }
}
export function fromEntity(e: Entity): EntityDraft {
  return { name: e.name, kind: e.kind, projectId: e.projectId ?? '', slug: e.slug ?? '', parentEntityId: e.parentEntityId ?? '', summary: e.summary,
    attributes: Object.entries(e.attributes ?? {}).map(([key, value]) => ({ key, type: Array.isArray(value) ? 'array' : typeof value as 'string' | 'number' | 'boolean', value: Array.isArray(value) ? value.join('\n') : String(value) })), entries: clone(e.entries) }
}
export function saveDraft(key: string, value: EntityDraft, revision?: number) {
  ENTITIES.drafts[key] = { value: clone(value), revision: ENTITIES.drafts[key]?.revision ?? revision }
  writes.edit(key, value)
  persist()
}
export function discardDraft(key: string) { delete ENTITIES.drafts[key]; persist() }
export function beginEdit(key: string) { ENTITIES.editing = key }
export function cancelEdit(key: string) {
  writes.discardDraft(key); discardDraft(key)
  ENTITIES.save[key] = undefined; ENTITIES.saveError[key] = ''; ENTITIES.conflict[key] = undefined; ENTITIES.editing = null
}
export function discardAllDrafts() {
  writes.discardAllDrafts()
  for (const key of Object.keys(ENTITIES.drafts)) cancelEdit(key)
}
export function entityInput(draft: EntityDraft, creating: boolean) {
  const attributes: Record<string, AttributeValue> = Object.create(null)
  for (const row of draft.attributes) {
    if (!/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(row.key) || Object.hasOwn(attributes, row.key)) throw new ApiError('input', 400, 'attributes', '属性键应以英文字母开头且不能重复')
    if (row.type === 'number' && (!row.value.trim() || !Number.isFinite(Number(row.value)))) throw new ApiError('input', 400, 'attributes', '数字属性需要有效数值')
    attributes[row.key] = row.type === 'number' ? Number(row.value) : row.type === 'boolean' ? row.value === 'true' : row.type === 'array' ? row.value.split('\n').filter(Boolean) : row.value
  }
  return { name: draft.name, kind: draft.kind, summary: draft.summary, attributes, entries: clone(draft.entries),
    ...(creating ? { ...(draft.projectId ? { projectId: draft.projectId } : {}), ...(draft.slug ? { slug: draft.slug } : {}), ...(draft.parentEntityId ? { parentEntityId: draft.parentEntityId } : {}) }
      : { slug: draft.slug || null, parentEntityId: draft.parentEntityId || null }) }
}
function applySaved(e: Entity) {
  if (!e || typeof e.revision !== 'number') throw new ApiError('network', 0, 'truncated', '保存结果未确认')
  for (const list of [ENTITIES.list, ENTITIES.choices]) {
    const i = list.findIndex(x => x.entityId === e.entityId)
    if (i >= 0 && list[i]!.revision <= e.revision) list.splice(i, 1, e)
  }
}
let restoring: Promise<void> | undefined
export function restorePendingWrites() {
  return restoring ??= writes.restore((owner, entry, result) => {
    const input = JSON.parse(entry.input)
    const saved = result as Entity | undefined
    const id = saved?.entityId ?? input.entityId ?? owner.key
    if (saved) applySaved(saved)
    const kept = ENTITIES.drafts[owner.key]
    if (!saved || entry.edited) {
      const value = entry.payload ? JSON.parse(entry.payload) : kept?.value
      if (value) ENTITIES.drafts[id] = { value, revision: saved?.revision ?? entry.confirmedRevision ?? kept?.revision ?? input.expectedRevision }
    } else discardDraft(owner.key)
    if (id !== owner.key) { delete ENTITIES.drafts[owner.key]; replaceCreatedRoute('entities', id) }
    if (!saved && entry.confirmedRevision === undefined) ENTITIES.save[id] = 'uncertain'
    persist()
    return id
  })
}
export async function loadConflict(id: string) {
  const owner = writes.ownerOf(id)
  try {
    const latest = await invoke<Entity>('entity.read', { entityId: id })
    if (writes.owns(owner) && ENTITIES.save[id] === 'conflict') ENTITIES.conflict[id] = latest
  } catch (error) { if (writes.owns(owner)) ENTITIES.saveError[id] = describe(error) }
}
export function keepMine(id: string) {
  const latest = ENTITIES.conflict[id]
  if (!latest) return
  if (ENTITIES.drafts[id]) ENTITIES.drafts[id]!.revision = latest.revision
  ENTITIES.current = latest; ENTITIES.save[id] = undefined; ENTITIES.saveError[id] = ''; ENTITIES.conflict[id] = undefined; persist()
}
export function takeTheirs(id: string) {
  const latest = ENTITIES.conflict[id]
  if (!latest) return
  cancelEdit(id); ENTITIES.current = latest
}
export async function saveEntity(key: string, value: EntityDraft) {
  const onRoute = () => onEditableRoute('entities', key)
  if (!onRoute() || ENTITIES.save[key] === 'saving' || ENTITIES.save[key] === 'conflict') return
  const owner = writes.ownerOf(key)
  const sent = JSON.stringify(value)
  ENTITIES.save[key] = 'saving'; ENTITIES.saveError[key] = ''
  try {
    const result = await writes.save<Entity>(owner, key, 'entityId', 'entity.create', 'entity.revise', entityInput(value, true), entityInput(value, false),
      ENTITIES.drafts[key]?.revision ?? ENTITIES.current?.revision, () => ENTITIES.drafts[key]?.value, onRoute)
    if (!result || !writes.owns(owner)) return
    if (!onRoute()) { ENTITIES.save[key] = 'uncertain'; return }
    applySaved(result)
    const later = ENTITIES.drafts[key]?.value
    writes.clear(owner); discardDraft(key); ENTITIES.save[key] = undefined
    ENTITIES.current = result
    if (later && JSON.stringify(later) !== sent) { saveDraft(result.entityId, later, result.revision); ENTITIES.editing = result.entityId }
    else ENTITIES.editing = null
    if (key === 'new') replaceCreatedRoute('entities', result.entityId)
    return result
  } catch (error) {
    if (!writes.owns(owner)) return
    if (error instanceof ApiError && error.kind === 'network') { ENTITIES.save[key] = 'uncertain'; return }
    // 创建的回执已落地、后续修订冲突时，把草稿移到真实 ID 后再展示冲突。
    const recoveredId: string | undefined = key === 'new' && owner.entry ? JSON.parse(owner.entry.input).entityId : undefined
    writes.clear(owner)
    const target = recoveredId ?? key
    if (recoveredId) {
      if (ENTITIES.drafts[key]) ENTITIES.drafts[target] = ENTITIES.drafts[key]!
      discardDraft(key); ENTITIES.save[key] = undefined; ENTITIES.editing = target
      replaceCreatedRoute('entities', target)
    }
    ENTITIES.saveError[target] = describe(error)
    if (error instanceof ApiError && error.code === 'entity_revision_conflict') { ENTITIES.save[target] = 'conflict'; await loadConflict(target) }
    else ENTITIES.save[target] = 'error'
  }
}
export async function loadRelations(id: string) {
  try { ENTITIES.relations[id] = await all<Relation>('entity.relation.list', { entityId: id }); ENTITIES.relationError[id] = '' }
  catch (error) { ENTITIES.relationError[id] = describe(error) }
}
export async function changeRelation(id: string, action: 'add' | 'remove', toEntityId: string, relation: RelationKind, note = '') {
  if (!onEditableRoute('entities', id) || ENTITIES.drafts[id] || ENTITIES.relationBusy[id]) return false
  const current = ENTITIES.current
  if (current?.entityId !== id) return false
  ENTITIES.relationBusy[id] = true; ENTITIES.relationError[id] = ''
  try {
    const key = `entityRelation:${id}`
    const pending = loggedPending(key)
    const input = { fromEntityId: id, toEntityId, relation, expectedRevision: current.revision, ...(action === 'add' && note ? { note } : {}) }
    const previous = pending?.input as Record<string, unknown> | undefined
    const sameIntent = !pending || (pending.operationId === `entity.relation.${action}` && previous?.toEntityId === toEntityId
      && previous?.relation === relation && (action === 'remove' || (previous?.note ?? '') === note))
    const { result } = await onceLogged<{ entity: Entity }>(key, pending, pending?.operationId ?? `entity.relation.${action}`, pending?.input ?? input)
    applySaved(result.entity)
    if (onEditableRoute('entities', id) && !ENTITIES.drafts[id]) ENTITIES.current = result.entity
    await loadRelations(id)
    if (!sameIntent) {
      ENTITIES.relationError[id] = '上次关系操作已确认。本次选择还未提交，请核对后再次操作。'
      return false
    }
    return true
  } catch (error) {
    ENTITIES.relationError[id] = error instanceof ApiError ? describe(error) : '操作结果未确认，请重试以核对回执'
    if (error instanceof ApiError && error.code === 'entity_revision_conflict') {
      ENTITIES.relationError[id] = '实体在别处改过了，已重新读取。请核对后重试关系操作。'
      await loadEntity(id); await loadRelations(id)
    }
    return false
  } finally { ENTITIES.relationBusy[id] = false }
}
