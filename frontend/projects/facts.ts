import { reactive } from 'vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { CharacterSummary } from '../characters/types'
import type { Entity } from '../entities/types'
import { all } from '../writing/docs'
import type { SetFactInput, StoryFact } from '../../src/story/fact-contracts.ts'

// Type-only imports keep the exact backend contract without bundling server code.
export type { FactBasis, ListFactsInput, SetFactInput, StoryFact } from '../../src/story/fact-contracts.ts'
export type SaveFactInput = Omit<SetFactInput, 'expectedRevision'> & { expectedRevision?: number }
export type FactScope = StoryFact['scope']
export type FactValueType = StoryFact['valueType']
export const FACT_SCOPE_LABEL: Record<FactScope, string> = { world: '世界全局', character: '角色状态', entity: '设定实体', branch: '分支状态' }
export const FACT_TYPE_LABEL: Record<FactValueType, string> = { boolean: '是 / 否（开关）', integer: '数字', string: '文字' }

export interface FactDraft {
  original?: StoryFact
  expectedRevision: number
  key: string
  manualKey: boolean
  note: string
  scope: FactScope
  characterId: string
  entityId: string
  valueType: FactValueType
  booleanValue: boolean
  textValue: string
  numberValue: string | number
}
export interface ProjectFacts {
  items: StoryFact[]
  state: 'idle' | 'loading' | 'ready' | 'error'
  error: string
  busy: boolean
  uncertain: boolean
  message: string
  notice: string
  draft?: FactDraft
  conflict?: StoryFact
  conflictPending: boolean
  conflictLoading: boolean
  deleting?: StoryFact
  characters: CharacterSummary[]
  entities: Entity[]
  targetsLoading: boolean
  targetsError: string
}
export const FACTS = reactive<Record<string, ProjectFacts>>({})
const loads = new Map<string, number>()
const targetLoads = new Map<string, number>()
const logKey = (projectId: string) => `project-facts:${projectId}`
export function factsFor(projectId: string): ProjectFacts {
  FACTS[projectId] ??= {
    items: [], state: 'idle', error: '', busy: false, uncertain: !!loggedPending(logKey(projectId)),
    message: '', notice: '', conflictPending: false, conflictLoading: false, characters: [], entities: [], targetsLoading: false, targetsError: '',
  }
  return FACTS[projectId]!
}

/** All reads use invoke's default transient:true and a fresh stepId on every page. */
export async function loadFacts(projectId: string): Promise<StoryFact[]> {
  const state = factsFor(projectId)
  const ticket = (loads.get(projectId) ?? 0) + 1
  loads.set(projectId, ticket)
  state.state = 'loading'
  state.error = ''
  try {
    const items = await all<StoryFact>('story.fact.list', { projectId })
    if (loads.get(projectId) === ticket) { state.items = items; state.state = 'ready' }
    return items
  } catch (error) {
    if (loads.get(projectId) === ticket) { state.state = 'error'; state.error = describe(error) }
    throw error
  }
}

/** Personal entries and this project's entries are both valid targets. */
export async function loadFactTargets(projectId: string) {
  const state = factsFor(projectId)
  const ticket = (targetLoads.get(projectId) ?? 0) + 1
  targetLoads.set(projectId, ticket)
  state.targetsLoading = true
  state.targetsError = ''
  try {
    const [characters, entities] = await Promise.all([
      all<CharacterSummary>('character.list', {}), all<Entity>('entity.list', {}),
    ])
    if (targetLoads.get(projectId) !== ticket) return
    const belongs = (entry: { projectId?: string }) => !entry.projectId || entry.projectId === projectId
    state.characters = characters.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    state.entities = entities.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  } catch (error) {
    if (targetLoads.get(projectId) === ticket) state.targetsError = describe(error)
  } finally {
    if (targetLoads.get(projectId) === ticket) state.targetsLoading = false
  }
}

export function formatFactValue(fact: Pick<StoryFact, 'value'>): string {
  return typeof fact.value === 'boolean' ? (fact.value ? '是' : '否') : String(fact.value)
}

/** Chinese labels get a stable short identifier; authors never need to transliterate. */
export function suggestFactKey(label: string): string {
  const normalized = label.normalize('NFKC').trim().toLowerCase()
  if (/^[a-z][a-z0-9_.-]{0,63}$/.test(normalized)) return normalized
  let hash = 2166136261
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  const suffix = (hash >>> 0).toString(36)
  let stem = normalized.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_.-]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '')
  if (!stem) stem = 'fact'
  if (!/^[a-z]/.test(stem)) stem = `fact_${stem}`
  return `${stem.slice(0, 63 - suffix.length)}_${suffix}`
}

export function generateDraftKey(projectId: string) {
  const state = factsFor(projectId), draft = state.draft
  if (!draft || draft.original) return
  const base = suggestFactKey(draft.note)
  const used = new Set(state.items.map(f => f.key))
  let key = base, n = 2
  while (used.has(key)) { const suffix = `_${n++}`; key = base.slice(0, 64 - suffix.length) + suffix }
  draft.key = key
  draft.manualKey = false
}

export function editFact(projectId: string, fact?: StoryFact) {
  const state = factsFor(projectId)
  if (state.busy || state.uncertain || state.draft) return
  state.message = ''; state.notice = ''; state.conflict = undefined; state.conflictPending = false; state.deleting = undefined
  state.draft = {
    original: fact ? JSON.parse(JSON.stringify(fact)) as StoryFact : undefined,
    expectedRevision: fact?.revision ?? 0, key: fact?.key ?? '', manualKey: !!fact,
    note: fact?.note ?? '', scope: fact?.scope ?? 'world', characterId: fact?.characterId ?? '', entityId: fact?.entityId ?? '',
    valueType: fact?.valueType ?? 'boolean', booleanValue: typeof fact?.value === 'boolean' ? fact.value : false,
    numberValue: typeof fact?.value === 'number' ? fact.value : '', textValue: typeof fact?.value === 'string' ? fact.value : '',
  }
}
export function cancelFactEdit(projectId: string) {
  const state = factsFor(projectId)
  if (state.busy || state.uncertain) return
  state.draft = undefined; state.message = ''; state.conflict = undefined; state.conflictPending = false
}

async function writeFact(projectId: string, operationId: string, input: object): Promise<StoryFact> {
  const state = factsFor(projectId)
  if (state.busy) throw new Error('A fact write is already in progress')
  const pending = loggedPending(logKey(projectId))
  // Never replace an unresolved request with a different intent (including delete).
  if (pending && (pending.operationId !== operationId || JSON.stringify(pending.input) !== JSON.stringify(input))) {
    state.uncertain = true
    state.message = '上次操作的结果尚未确认，请先核对结果。你的输入仍保留。'
    throw new UncertainError(pending)
  }
  state.busy = true; state.message = ''; state.notice = ''
  try {
    const { result } = await onceLogged<StoryFact>(logKey(projectId), pending, operationId, input)
    state.uncertain = false
    // A failed refresh must not turn a committed write into a failed save.
    const rest = state.items.filter(f => f.factId !== result.factId)
    state.items = result.status === 'active' && result.branchId === null ? [...rest, result].sort((a, b) => a.key.localeCompare(b.key)) : rest
    await loadFacts(projectId).catch(() => {})
    return result
  } catch (error) {
    state.uncertain = error instanceof UncertainError
    state.message = state.uncertain ? '操作结果尚未确认。请核对结果后继续，输入仍保留。'
      : error instanceof ApiError && error.status === 409 ? '这条事实已在别处更新，或这个标识已被使用。你的输入仍保留，请先核对最新内容。' : describe(error)
    throw error
  } finally { state.busy = false }
}

/** Omitted expectedRevision means create (0). Edits pass the revision the author read. */
export function saveFact(input: SaveFactInput): Promise<StoryFact> {
  return writeFact(input.projectId, 'story.fact.set', { ...input, expectedRevision: input.expectedRevision ?? 0 })
}
export function deleteFact(projectId: string, factId: string, expectedRevision: number): Promise<StoryFact> {
  return writeFact(projectId, 'story.fact.delete', { factId, expectedRevision })
}

export async function readFactConflict(projectId: string) {
  const state = factsFor(projectId), draft = state.draft
  if (!draft || state.busy || state.conflictLoading) return
  state.conflictPending = true
  state.conflictLoading = true
  try {
    const latest = draft.original
      ? await invoke<StoryFact>('story.fact.read', { factId: draft.original.factId })
      : (await all<StoryFact>('story.fact.list', { projectId, keyPrefix: draft.key, includeDeleted: true })).find(f => f.key === draft.key)
    if (state.draft === draft) state.conflict = latest
  } catch (error) { if (state.draft === draft) state.message = `最新内容没有读出来：${describe(error)}。输入仍保留，可以重新读取。` }
  finally { state.conflictLoading = false }
}

export function keepFactChanges(projectId: string) {
  const state = factsFor(projectId)
  if (!state.draft || !state.conflict || state.busy) return
  state.draft.original = state.conflict
  state.draft.expectedRevision = state.conflict.revision
  state.conflict = undefined; state.conflictPending = false; state.message = ''
  state.notice = '已保留你的改动，请核对后保存。'
}

export async function submitFact(projectId: string): Promise<boolean> {
  const state = factsFor(projectId), draft = state.draft
  if (!draft || state.busy || state.uncertain || state.conflictPending) return false
  if (!draft.key) generateDraftKey(projectId)
  if (!/^[a-z][a-z0-9_.-]{0,63}$/.test(draft.key)) {
    state.message = '请点“自动生成标识”生成可用的标识。'; return false
  }
  if ((draft.scope === 'character' && !draft.characterId) || (draft.scope === 'entity' && !draft.entityId)) {
    state.message = draft.scope === 'character' ? '请选择这条事实所属的角色。' : '请选择这条事实所属的设定实体。'; return false
  }
  const value = draft.valueType === 'boolean' ? draft.booleanValue : draft.valueType === 'integer' ? Number(draft.numberValue) : draft.textValue
  if (draft.valueType === 'integer' && (String(draft.numberValue).trim() === '' || !Number.isSafeInteger(value))) {
    state.message = '请输入整数，范围在正负 9007199254740991 以内。'; return false
  }
  const original = draft.original
  try {
    await saveFact({
      projectId, key: draft.key, expectedRevision: draft.expectedRevision, scope: draft.scope,
      valueType: draft.valueType, value, note: draft.note,
      ...(original ? { branchId: original.branchId, basis: original.basis, scene: original.scene } : {}),
      ...(original?.scope === draft.scope ? { characterId: original.characterId, entityId: original.entityId } : {}),
      ...(draft.scope === 'character' ? { characterId: draft.characterId } : {}),
      ...(draft.scope === 'entity' ? { entityId: draft.entityId } : {}),
    })
    if (state.draft === draft) { state.draft = undefined; state.notice = '故事事实已保存。' }
    return true
  } catch (error) {
    if (error instanceof ApiError && error.code === 'story_fact_revision_conflict') await readFactConflict(projectId)
    return false
  }
}

export async function confirmFactDelete(projectId: string) {
  const state = factsFor(projectId), fact = state.deleting
  if (!fact || state.busy || state.uncertain) return
  try {
    await deleteFact(projectId, fact.factId, fact.revision)
    state.deleting = undefined; state.notice = '故事事实已删除。'
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      state.deleting = undefined
      await loadFacts(projectId).catch(() => {})
      state.message = '删除未完成：事实已在别处更新。请核对列表后重新选择删除。'
    }
  }
}

export async function retryFactWrite(projectId: string) {
  const state = factsFor(projectId), pending = loggedPending(logKey(projectId))
  if (!pending || state.busy) return
  try {
    const result = await writeFact(projectId, pending.operationId, pending.input)
    // Keep a newer local form intact; explicit Save will use this confirmed revision.
    if (state.draft?.key === result.key) {
      state.draft.original = result; state.draft.expectedRevision = result.revision
    }
    state.deleting = undefined
    state.notice = '上次操作已确认。若还有改动，请核对后保存。'
  } catch (error) {
    if (error instanceof ApiError && error.code === 'story_fact_revision_conflict') {
      if (state.draft) await readFactConflict(projectId)
      else { state.deleting = undefined; await loadFacts(projectId).catch(() => {}) }
    }
  }
}
