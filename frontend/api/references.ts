import { ApiError, invoke } from './invoke'
import type { Diary, DraftSummary, JudgmentSummary, List, RecentItem, SceneSummary, SourceSummary } from './types'
import type { Character } from '../characters/types'
import { KIND_LABEL, type Entity } from '../entities/types'

export type ReferenceKind = 'source' | 'scene' | 'draft' | 'diary' | 'character' | 'judgment' | 'entity'
export interface ReferenceValue {
  type: 'reference'
  kind: ReferenceKind
  id: string
  revision: number
  excerpt?: string
  range?: { start: number, end: number }
}
export interface ReferenceCandidate {
  kind: ReferenceKind
  id: string
  revision: number
  title: string
  subtitle?: string
  href: string
}
export const REFERENCE_KIND_LABEL: Record<ReferenceKind, string> = {
  source: '资料', scene: '场景', draft: '稿件', diary: '日记', character: '角色', judgment: '判断', entity: '设定实体',
}
export const REFERENCE_KINDS: ReferenceKind[] = ['source', 'character', 'entity', 'diary', 'scene', 'draft', 'judgment']

type SourceItem = SourceSummary & { origin?: string }
type SceneItem = SceneSummary & { time?: string, place?: string }
const PAGE_SIZE = 50
const CACHE_LIMIT = 500
const labels = new Map<string, ReferenceCandidate>()
const pendingLabels = new Map<string, Promise<ReferenceCandidate>>()
const lists = new Map<ReferenceKind, { expires: number, items: ReferenceCandidate[] }>()
const pendingLists = new Map<ReferenceKind, Promise<ReferenceCandidate[]>>()
const keyOf = (kind: ReferenceKind, id: string, revision: number) => JSON.stringify([kind, id, revision])
const brief = (text?: string) => text?.replace(/\s+/g, ' ').trim().slice(0, 160) || undefined

function pinHref(href: string, revision: number): string {
  const [path, query = ''] = href.split('?')
  const params = new URLSearchParams(query)
  params.set('revision', String(revision))
  return `${path}?${params}`
}

function remember(item: ReferenceCandidate): ReferenceCandidate {
  const result = { ...item, href: pinHref(item.href, item.revision) }
  const key = keyOf(item.kind, item.id, item.revision)
  labels.delete(key)
  labels.set(key, result)
  if (labels.size > CACHE_LIMIT) labels.delete(labels.keys().next().value!)
  return result
}

async function allPages<T>(operationId: string, input: object = {}): Promise<T[]> {
  const items: T[] = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await invoke<List<T>>(operationId, { ...input, limit: PAGE_SIZE, offset })
    items.push(...page.items)
    if (page.items.length < PAGE_SIZE) return items
  }
}

const fromSource = (item: SourceItem): ReferenceCandidate => ({ kind: 'source', id: item.sourceId, revision: item.revision, title: item.title, subtitle: brief(item.origin), href: item.href })
const fromCharacter = (item: Character): ReferenceCandidate => ({ kind: 'character', id: item.characterId, revision: item.revision, title: item.name, subtitle: brief(item.description || item.persona), href: item.href })
const fromEntity = (item: Entity): ReferenceCandidate => ({ kind: 'entity', id: item.entityId, revision: item.revision, title: item.name, subtitle: brief([KIND_LABEL[item.kind], item.summary].filter(Boolean).join(' · ')), href: item.href })
const fromDiary = (item: Diary): ReferenceCandidate => ({ kind: 'diary', id: item.noteId, revision: item.revision, title: item.title, subtitle: item.diaryDate ?? '未标日期', href: item.href })
const fromScene = (item: SceneItem): ReferenceCandidate => ({ kind: 'scene', id: item.sceneId, revision: item.revision, title: item.title, subtitle: brief([item.time, item.place].filter(Boolean).join(' · ')), href: item.href })
const fromDraft = (item: DraftSummary): ReferenceCandidate => ({ kind: 'draft', id: item.draftId, revision: item.revision, title: item.title, href: item.href })
const fromJudgment = (item: JudgmentSummary): ReferenceCandidate => ({ kind: 'judgment', id: item.judgmentId, revision: item.revision, title: item.title, subtitle: brief(item.scope), href: item.href })

async function loadKind(kind: ReferenceKind): Promise<ReferenceCandidate[]> {
  switch (kind) {
    case 'source': return (await allPages<SourceItem>('source.list')).map(fromSource)
    case 'character': return (await allPages<Character>('character.list')).map(fromCharacter)
    case 'entity': return (await allPages<Entity>('entity.list')).map(fromEntity)
    case 'diary': return (await allPages<Diary>('diary.list')).map(fromDiary)
    case 'scene': return (await allPages<SceneItem>('scene.list')).map(fromScene)
    case 'judgment': return (await allPages<JudgmentSummary>('judgment.list')).map(fromJudgment)
    case 'draft': {
      // Includes old manuscripts too; paginate before filtering so diaries cannot hide later drafts.
      const recent = await allPages<RecentItem>('manuscript.recent')
      const scenes = new Map(recent.filter(item => item.kind === 'scene').map(item => [item.id, item.title]))
      return recent.filter(item => item.kind === 'draft').map(item => ({ kind, id: item.id, revision: item.revision,
        title: item.title, href: item.href, subtitle: item.sceneId ? scenes.get(item.sceneId) : undefined }))
    }
  }
}

async function candidates(kind: ReferenceKind): Promise<ReferenceCandidate[]> {
  const cached = lists.get(kind)
  if (cached && cached.expires > Date.now()) return cached.items
  const pending = pendingLists.get(kind)
  if (pending) return pending
  const request = loadKind(kind).then(items => {
    const result = items.map(remember)
    lists.set(kind, { expires: Date.now() + 30_000, items: result })
    return result
  }).finally(() => pendingLists.delete(kind))
  pendingLists.set(kind, request)
  return request
}

export async function searchReferenceCandidates(kind: ReferenceKind, query: string): Promise<ReferenceCandidate[]> {
  const needle = query.trim()
  if (needle.length > 500) throw new Error('搜索词最多 500 个字符，请缩短后再试。')
  if (kind === 'source' && needle) {
    return (await allPages<SourceItem>('source.search', { query: needle })).map(item => remember(fromSource(item)))
  }
  const items = await candidates(kind)
  const normalized = needle.toLocaleLowerCase()
  return items.filter(item => !normalized || `${item.title}\n${item.subtitle ?? ''}`.toLocaleLowerCase().includes(normalized))
}

/** Resolve the exact pinned version, never substitute today's title for a historical one. */
export async function resolveReferenceCandidate(kind: ReferenceKind, id: string, revision: number): Promise<ReferenceCandidate> {
  if (!id.trim() || id.length > 128 || !Number.isSafeInteger(revision) || revision < 1) throw new Error('请填写有效的内容 ID 和修订号。')
  const key = keyOf(kind, id, revision)
  const cached = labels.get(key)
  if (cached) return cached
  const pending = pendingLabels.get(key)
  if (pending) return pending
  const read = async (): Promise<ReferenceCandidate> => {
    switch (kind) {
      case 'source': return fromSource(await invoke<SourceItem>('source.read', { sourceId: id, revision }))
      case 'character': return fromCharacter(await invoke<Character>('character.read', { characterId: id, revision }))
      case 'entity': return fromEntity(await invoke<Entity>('entity.read', { entityId: id, revision }))
      case 'diary': return fromDiary(await invoke<Diary>('diary.read', { noteId: id, revision }))
      case 'scene': return fromScene(await invoke<SceneItem>('scene.read', { sceneId: id, revision }))
      case 'draft': return fromDraft(await invoke<DraftSummary>('draft.read', { draftId: id, revision }))
      case 'judgment': return fromJudgment(await invoke<JudgmentSummary>('judgment.read', { judgmentId: id, revision }))
    }
  }
  const request = read().then(remember).finally(() => pendingLabels.delete(key))
  pendingLabels.set(key, request)
  return request
}

/** Read-only views get a readable fallback; failures are not cached and can be retried. */
export async function resolveReferenceLabel(kind: ReferenceKind, id: string, revision: number): Promise<string> {
  if (!id) return `未选择${REFERENCE_KIND_LABEL[kind]}`
  try { return (await resolveReferenceCandidate(kind, id, revision)).title }
  catch (error) {
    return error instanceof ApiError && error.kind === 'missing'
      ? `${REFERENCE_KIND_LABEL[kind]}或修订已不可用` : `暂时无法读取${REFERENCE_KIND_LABEL[kind]}名称`
  }
}
