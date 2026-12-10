import { reactive, watch } from 'vue'
import { assetContentHref, listAssets } from '../api/assets'
import { describe, invoke, loggedPending, onceLogged, UncertainError } from '../api/invoke'
import type { ChapterSummary, Draft, DraftSummary, Scene } from '../api/types'
import type { Character } from '../characters/types'
import type { Entity, Relation } from '../entities/types'
import { projectTitle } from '../library/library'
import { entriesToCardModel } from '../projects/card-mapper'
import type { ConfirmedDecision, OpenQuestion, ProposedDecision, ResolvedQuestion, StoryContext } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile } from '../settings/project-types'
import { listConnections } from '../settings/rest'
import type { Connection } from '../settings/rest'
import { all, readChapterAll } from '../writing/docs'
import type {
  ProvenanceActivityResult, ProvenanceCounts, ProvenanceEvent, ProvenanceState, ResourceKind, ReviewStatus,
  VaultFilterSource, VaultGalleryItem, VaultInspectorTarget, VaultScene, VaultSearchInput, VaultSearchItem,
  VaultSearchResult, VaultSection, VaultSnapshot,
  ProjectInventory,
} from './types'

type RefreshSection = 'world' | 'cast' | 'story' | 'canon' | 'assets' | 'provenance'
const sections: RefreshSection[] = ['world', 'cast', 'story', 'canon', 'assets', 'provenance']
const sectionLabels: Record<RefreshSection, string> = { world: '世界设定', cast: '角色与实体', story: '章节与故事', canon: '拍板与事实', assets: '素材库', provenance: '来源记录' }
const emptyCounts = (): ProvenanceCounts => ({ unseenAi: 0, discuss: 0, humanDraft: 0, reviewed: 0, coAuthored: 0 })
function emptySnapshot(projectId: string): VaultSnapshot {
  return { projectId, profile: null, characters: [], entities: [], relations: [], chapters: [], scenes: [], pendingDecisions: [], confirmedDecisions: [], openQuestions: [], resolvedQuestions: [], facts: [], assets: [] }
}

export const VAULT = reactive({
  activeProjectId: '', activeSection: 'overview' as VaultSection, sourceFilter: 'all' as VaultFilterSource,
  searchQuery: '', searchResults: [] as VaultSearchItem[], searchTotal: 0, searching: false, searchError: '',
  snapshot: emptySnapshot(''), loading: false, error: '',
  provenanceByKey: Object.create(null) as Record<string, ProvenanceState>,
  recentStates: [] as ProvenanceState[], recentEvents: [] as ProvenanceEvent[], counts: emptyCounts(),
  inspectorTarget: null as VaultInspectorTarget | null, inspectorEvents: [] as ProvenanceEvent[], inspectorLoading: false, inspectorError: '',
  connectionsCount: 0, connections: [] as Connection[], connectionsLoading: false, connectionsError: '',
  inventory: null as ProjectInventory | null, inventoryLoading: false, inventoryError: '',
})

export function provenanceKey(kind: ResourceKind, id: string): string { return `${kind}:${id}` }
export function getProvenance(kind: ResourceKind, id: string): ProvenanceState | null { return VAULT.provenanceByKey[provenanceKey(kind, id)] ?? null }
export function matchesSourceFilter(state: ProvenanceState | null, filter: VaultFilterSource): boolean {
  if (filter === 'all') return true
  if (!state) return false
  return filter === 'co_authored' ? state.coAuthored : state.reviewStatus === filter
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso), time = date.getTime()
  if (!Number.isFinite(time)) return ''
  const now = new Date(), elapsed = Math.max(0, now.getTime() - time)
  if (elapsed < 60_000) return '刚刚'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())
  const days = Math.round((day(now) - day(date)) / 86_400_000)
  if (days === 0) return `${Math.floor(elapsed / 3_600_000)} 小时前`
  if (days === 1) return '昨天'
  if (days > 1 && days < 7) return `${days} 天前`
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
}

export function buildGalleryItems(): VaultGalleryItem[] {
  const snapshot = VAULT.snapshot, assets = new Map(snapshot.assets.map(asset => [asset.assetId, asset]))
  const items = new Map<string, VaultGalleryItem>()
  const add = (assetId: string, kind: 'image' | 'audio', ownerKind: VaultGalleryItem['ownerKind'], ownerLabel: string, ownerId?: string, isMaster = false) => {
    if (!assetId || items.has(assetId)) return
    const asset = assets.get(assetId)
    items.set(assetId, {
      assetId, kind: asset?.kind ?? kind, name: asset?.name || (kind === 'image' ? '参考图' : '声音参考'),
      contentType: asset?.contentType ?? '', href: asset?.href || assetContentHref(assetId),
      ownerKind, ownerLabel, ownerId, isMaster, provenance: getProvenance('asset', assetId),
    })
  }
  const profile = snapshot.profile
  for (const id of profile?.resolvedStyleBible?.masterAssetIds ?? profile?.styleBible?.masterAssetIds ?? []) {
    add(id, 'image', 'world', '主视觉母图', profile?.projectId, true)
  }
  for (const owner of [...snapshot.characters, ...snapshot.entities]) {
    const kind = 'characterId' in owner ? 'character' : 'entity'
    const id = 'characterId' in owner ? owner.characterId : owner.entityId
    for (const entry of owner.entries) {
      for (const block of entry.blocks) {
        if (block.assetId && entry.role === 'visual_ref' && block.type === 'image') add(block.assetId, 'image', kind, owner.name, id)
        if (block.assetId && entry.role === 'voice_ref' && block.type === 'audio') add(block.assetId, 'audio', kind, owner.name, id)
      }
    }
  }
  for (const asset of snapshot.assets) add(asset.assetId, asset.kind, 'library', '素材库')
  const projectIds = buildProjectAssetIds()
  return [...items.values()].filter(item => projectIds.has(item.assetId) || item.ownerKind !== 'library')
}

/** Assets actually referenced by this project: master images + character/entity visual/audio refs. */
export function buildProjectAssetIds(): Set<string> {
  const snapshot = VAULT.snapshot
  const ids = new Set<string>()
  for (const id of snapshot.profile?.resolvedStyleBible?.masterAssetIds ?? snapshot.profile?.styleBible?.masterAssetIds ?? []) ids.add(id)
  for (const owner of [...snapshot.characters, ...snapshot.entities]) {
    for (const entry of owner.entries) {
      for (const block of entry.blocks) {
        if (block.assetId && (entry.role === 'visual_ref' || entry.role === 'voice_ref')) ids.add(block.assetId)
      }
    }
  }
  return ids
}

let inspectorContentTicket = 0
export async function loadInspectorContent(target: VaultInspectorTarget, projectId: string): Promise<void> {
  const ticket = ++inspectorContentTicket
  if (!['character', 'entity'].includes(target.kind)) return
  if (target.kind === 'character' ? VAULT.snapshot.characters.some(item => item.characterId === target.id)
    : VAULT.snapshot.entities.some(item => item.entityId === target.id)) return
  const result = await invoke<Character | Entity>(`${target.kind}.read`, { [`${target.kind}Id`]: target.id })
  if (ticket !== inspectorContentTicket || VAULT.activeProjectId !== projectId) return
  if (target.kind === 'character') VAULT.snapshot.characters.push(result as Character)
  else VAULT.snapshot.entities.push(result as Entity)
  VAULT.inventory = VAULT.inventory
}

let projectEpoch = 0, inspectorTicket = 0, searchTicket = 0, connectionTicket = 0
const sectionTickets = new Map<RefreshSection, number>()
const sectionLoading = new Set<RefreshSection>()
const sectionErrors = new Map<RefreshSection, string>()
const ownsProject = (projectId: string, epoch: number) => VAULT.activeProjectId === projectId && projectEpoch === epoch

// One shared queue bounds nested chapters, drafts, pagination and simultaneous refreshes.
let readers = 0
const readQueue: Array<() => void> = []
async function limited<T>(read: () => Promise<T>, current: () => boolean): Promise<T> {
  await new Promise<void>(resolve => {
    const start = () => { readers++; resolve() }
    if (readers < 4) start()
    else readQueue.push(start)
  })
  try {
    if (!current()) throw new Error('Vault request superseded')
    return await read()
  } finally { readers--; readQueue.shift()?.() }
}

function mergeStates(states: ProvenanceState[]) {
  for (const state of states) {
    const key = provenanceKey(state.resourceKind, state.resourceId), previous = VAULT.provenanceByKey[key]
    // Inspector/search reads can overlap review writes or a newer full refresh.
    if (previous && ((previous.lastRevision ?? 0) > (state.lastRevision ?? 0)
      || previous.lastEditedAt > state.lastEditedAt
      || (previous.reviewUpdatedAt ?? '') > (state.reviewUpdatedAt ?? ''))) continue
    VAULT.provenanceByKey[key] = state
  }
}
function orderedStates(states: ProvenanceState[]): ProvenanceState[] {
  return [...new Map(states.map(state => [provenanceKey(state.resourceKind, state.resourceId), state])).values()]
    .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt) || provenanceKey(a.resourceKind, a.resourceId).localeCompare(provenanceKey(b.resourceKind, b.resourceId)))
    .slice(0, 100)
}
function orderedEvents(events: ProvenanceEvent[]): ProvenanceEvent[] {
  return [...new Map(events.map(event => [event.eventId, event])).values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.eventId.localeCompare(a.eventId))
}
function updateLoadState() {
  VAULT.loading = sectionLoading.size > 0
  VAULT.error = [...sectionErrors.values()].join('；')
}

async function readSection(projectId: string, section: Exclude<RefreshSection, 'provenance'>, current: () => boolean): Promise<Partial<VaultSnapshot>> {
  const read = <T>(operationId: string, input: object) => limited(() => invoke<T>(operationId, input), current)
  const list = <T>(operationId: string, input: object) => limited(() => all<T>(operationId, input), current)
  switch (section) {
    case 'world': return { profile: await read<ProjectProfile>('project.profile.read', { projectId, resolveInheritance: true }) }
    case 'cast': {
      const [characters, entities] = await Promise.all([list<Character>('character.list', { projectId }), list<Entity>('entity.list', { projectId })])
      const edges = await Promise.all(entities.map(entity => list<Relation>('entity.relation.list', { entityId: entity.entityId, direction: 'both' })))
      return { characters, entities, relations: [...new Map(edges.flat().map(edge => [edge.relationId, edge])).values()] }
    }
    case 'story': {
      const summaries = await list<ChapterSummary>('chapter.list', { projectId })
      const chapters = await Promise.all(summaries.map(chapter => limited(() => readChapterAll(chapter.chapterId), current)))
      const ids = [...new Set(chapters.flatMap(chapter => chapter.scenes.map(scene => scene.sceneId)))]
      const scenes = await Promise.all(ids.map(async sceneId => {
        const [scene, candidates] = await Promise.all([
          read<Scene & { time?: string; place?: string; adopted?: Draft }>('scene.read', { sceneId }),
          list<DraftSummary>('draft.list', { sceneId }),
        ])
        const drafts = await Promise.all(candidates.map(draft => scene.adopted?.draftId === draft.draftId && scene.adopted.revision === draft.revision
          ? Promise.resolve(scene.adopted) : read<Draft>('draft.read', { draftId: draft.draftId, revision: draft.revision })))
        // draft.list is in creation order; revisions across different drafts are not comparable.
        return { ...scene, drafts, latestDraft: drafts.at(-1) ?? null } satisfies VaultScene
      }))
      const byId = new Map(scenes.map(scene => [scene.sceneId, scene]))
      return { chapters: chapters.map(chapter => ({ ...chapter, scenes: chapter.scenes.map(scene => byId.get(scene.sceneId)!) })), scenes }
    }
    case 'canon': {
      // Pin all decision/question pages to the same context, as the existing canon view does.
      const context = await read<StoryContext>('story.context', { projectId, limit: 50, offset: 0 })
      const scope = { projectId, contextRevision: context.revision }
      const [pendingDecisions, confirmedDecisions, openQuestions, resolvedQuestions, facts] = await Promise.all([
        list<ProposedDecision>('decision.list', { ...scope, status: 'proposed' }),
        list<ConfirmedDecision>('decision.list', { ...scope, status: 'confirmed' }),
        list<OpenQuestion>('question.list', { ...scope, status: 'open' }),
        list<ResolvedQuestion>('question.list', { ...scope, status: 'resolved' }),
        list<StoryFact>('story.fact.list', { projectId }),
      ])
      return { pendingDecisions, confirmedDecisions, openQuestions, resolvedQuestions, facts }
    }
    case 'assets': return { assets: await limited(() => listAssets(), current) }
  }
}

async function loadSection(projectId: string, section: RefreshSection): Promise<void> {
  const epoch = projectEpoch, ticket = (sectionTickets.get(section) ?? 0) + 1
  sectionTickets.set(section, ticket)
  const current = () => ownsProject(projectId, epoch) && sectionTickets.get(section) === ticket
  sectionLoading.add(section); sectionErrors.delete(section); updateLoadState()
  try {
    if (section === 'provenance') {
      const result = await limited(() => invoke<ProvenanceActivityResult>('provenance.activity.list', { projectId, limit: 100 }), current)
      // Keep cards beyond the recent feed attributable too; only the feed is capped.
      const states = [...result.states]
      for (let offset = 100, size = result.states.length; size === 100; offset += 100) {
        const page = await limited(() => invoke<ProvenanceActivityResult>('provenance.activity.list', { projectId, limit: 100, offset }), current)
        states.push(...page.states); size = page.states.length
      }
      if (!current()) return
      mergeStates(states)
      VAULT.recentStates = orderedStates(result.states.map(state => getProvenance(state.resourceKind, state.resourceId)!))
      VAULT.recentEvents = orderedEvents(result.events)
      VAULT.counts = result.counts
    } else {
      const patch = await readSection(projectId, section, current)
      if (current()) Object.assign(VAULT.snapshot, patch)
    }
  } catch (error) {
    if (current()) sectionErrors.set(section, `${sectionLabels[section]}：${describe(error)}`)
  } finally {
    if (current()) { sectionLoading.delete(section); updateLoadState() }
  }
}

export async function loadVaultConnections(): Promise<void> {
  const ticket = ++connectionTicket
  VAULT.connectionsLoading = true; VAULT.connectionsError = ''
  try {
    const { items } = await limited(listConnections, () => ticket === connectionTicket)
    if (ticket !== connectionTicket) return
    VAULT.connections = items.filter(item => !item.revokedAt).map(item => ({ ...item, clientName: item.clientName.trim().replace(/\s+/g, ' ') || 'AI 助手' }))
    VAULT.connectionsCount = VAULT.connections.length
  } catch (error) {
    if (ticket === connectionTicket) {
      VAULT.connections = []; VAULT.connectionsCount = 0; VAULT.connectionsError = describe(error)
    }
  } finally { if (ticket === connectionTicket) VAULT.connectionsLoading = false }
}

export async function loadVault(projectId: string): Promise<void> {
  if (VAULT.activeProjectId !== projectId || VAULT.snapshot.projectId !== projectId) {
    projectEpoch++
    cancelSearch(); closeInspector()
    sectionTickets.clear(); sectionLoading.clear(); sectionErrors.clear()
    VAULT.activeProjectId = projectId; VAULT.snapshot = emptySnapshot(projectId)
    VAULT.searchQuery = ''; VAULT.searchResults = []; VAULT.searchTotal = 0; VAULT.searchError = ''
    VAULT.provenanceByKey = Object.create(null); VAULT.recentStates = []; VAULT.recentEvents = []; VAULT.counts = emptyCounts()
    VAULT.inventory = null; VAULT.inventoryError = ''
    updateLoadState()
  }
  if (!projectId) return
  await Promise.all([...sections.map(section => loadSection(projectId, section)), loadVaultConnections()])
}

let inventoryTicket = 0
export async function loadInventory(projectId: string): Promise<void> {
  const ticket = ++inventoryTicket
  if (!projectId) { VAULT.inventory = null; VAULT.inventoryError = ''; return }
  VAULT.inventoryLoading = true; VAULT.inventoryError = ''
  try {
    const result = await invoke<ProjectInventory>('project.inventory', { projectId })
    if (ticket !== inventoryTicket || VAULT.activeProjectId !== projectId) return
    VAULT.inventory = result
  } catch (error) {
    if (ticket === inventoryTicket) { VAULT.inventory = null; VAULT.inventoryError = describe(error) }
  } finally {
    if (ticket === inventoryTicket) VAULT.inventoryLoading = false
  }
}

export async function refreshVaultSection(projectId: string, section: RefreshSection): Promise<void> {
  if (!projectId || VAULT.activeProjectId !== projectId || VAULT.snapshot.projectId !== projectId) return
  const tasks = [loadSection(projectId, section)]
  if (section !== 'provenance') tasks.push(loadSection(projectId, 'provenance'))
  if (VAULT.inspectorTarget) tasks.push(openInspector(VAULT.inspectorTarget))
  if (VAULT.searchQuery.trim() || VAULT.sourceFilter !== 'all') tasks.push(runVaultSearch(VAULT.searchQuery))
  await Promise.all(tasks)
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
let settleSearch: (() => void) | undefined
function cancelSearch() {
  searchTicket++; clearTimeout(searchTimer); searchTimer = undefined
  settleSearch?.(); settleSearch = undefined; VAULT.searching = false
}
function filterInput(filter: VaultFilterSource): Pick<VaultSearchInput, 'actorKind' | 'reviewStatus'> {
  return filter === 'co_authored' ? { actorKind: 'co_authored' } : filter === 'all' ? {} : { reviewStatus: filter }
}
export function runVaultSearch(query: string): Promise<void> {
  cancelSearch()
  VAULT.searchQuery = query; VAULT.searchResults = []; VAULT.searchTotal = 0; VAULT.searchError = ''
  const projectId = VAULT.activeProjectId, epoch = projectEpoch, ticket = searchTicket, filter = VAULT.sourceFilter
  const text = query.trim()
  if (!projectId || (!text && filter === 'all')) return Promise.resolve()
  const current = () => ownsProject(projectId, epoch) && searchTicket === ticket && VAULT.sourceFilter === filter
  VAULT.searching = true
  return new Promise<void>(resolve => {
    settleSearch = resolve
    searchTimer = setTimeout(async () => {
      searchTimer = undefined
      try {
        const input: VaultSearchInput = { projectId, ...(text ? { query: text } : {}), ...filterInput(filter), limit: 100 }
        const result = await limited(() => invoke<VaultSearchResult>('workspace.search', input), current)
        if (!current()) return
        mergeStates(result.items.flatMap(item => item.provenance ? [item.provenance] : []))
        VAULT.searchResults = result.items.map(item => ({ ...item, provenance: getProvenance(item.resourceKind, item.resourceId) }))
        VAULT.searchTotal = result.total
      } catch (error) {
        if (current()) VAULT.searchError = describe(error)
      } finally {
        if (current()) { VAULT.searching = false; settleSearch = undefined }
        resolve()
      }
    }, 250)
  })
}
watch(() => VAULT.sourceFilter, () => { void runVaultSearch(VAULT.searchQuery) }, { flush: 'sync' })

export async function openInspector(target: VaultInspectorTarget): Promise<void> {
  const projectId = VAULT.activeProjectId, epoch = projectEpoch, ticket = ++inspectorTicket
  const same = VAULT.inspectorTarget?.kind === target.kind && VAULT.inspectorTarget.id === target.id
  VAULT.inspectorTarget = { ...target }; VAULT.inspectorLoading = true; VAULT.inspectorError = ''
  if (!same) VAULT.inspectorEvents = []
  const current = () => ownsProject(projectId, epoch) && inspectorTicket === ticket
  try {
    const result = await limited(() => invoke<ProvenanceActivityResult>('provenance.activity.list', { resourceKind: target.kind, resourceId: target.id, limit: 50 }), current)
    const events = [...result.events]
    for (let offset = 50, size = result.events.length; size === 50; offset += 50) {
      const page = await limited(() => invoke<ProvenanceActivityResult>('provenance.activity.list', { resourceKind: target.kind, resourceId: target.id, limit: 50, offset }), current)
      events.push(...page.events); size = page.events.length
    }
    if (!current()) return
    mergeStates(result.states)
    VAULT.inspectorEvents = orderedEvents(events)
  } catch (error) {
    if (current()) VAULT.inspectorError = describe(error)
  } finally { if (current()) VAULT.inspectorLoading = false }
}
export function closeInspector() {
  inspectorTicket++
  inspectorContentTicket++
  VAULT.inspectorTarget = null; VAULT.inspectorEvents = []; VAULT.inspectorLoading = false; VAULT.inspectorError = ''
}

const reviewWrites = new Map<string, Promise<ProvenanceState>>()
const countKey: Record<ReviewStatus, keyof ProvenanceCounts> = { unseen_ai: 'unseenAi', human_draft: 'humanDraft', discuss: 'discuss', reviewed: 'reviewed' }
export function setReviewStatus(kind: ResourceKind, id: string, status: ReviewStatus, note?: string): Promise<ProvenanceState> {
  const projectId = VAULT.activeProjectId, epoch = projectEpoch, key = provenanceKey(kind, id)
  const writeKey = `${projectId}:${key}`, previousWrite = reviewWrites.get(writeKey)
  // Serialize edits to one item while allowing unrelated review actions to proceed.
  const task = (async () => {
    await previousWrite?.catch(() => {})
    const logKey = `vault-review:${writeKey}`, pending = loggedPending(logKey)
    const input = { resourceKind: kind, resourceId: id, ...(projectId ? { projectId } : {}), status, ...(note === undefined ? {} : { note }) }
    if (pending && JSON.stringify(pending.input) !== JSON.stringify(input)) throw new UncertainError(pending)
    // onceLogged delegates to invoke({ write: true }); uncertain retries retain the original stepId and note.
    const { result } = await onceLogged<ProvenanceState>(logKey, pending, 'provenance.review.set', input)
    if (!ownsProject(projectId, epoch)) return result
    const previous = getProvenance(kind, id)
    mergeStates([result])
    // A recovered receipt may predate a newer edit already visible in the cache.
    const visible = getProvenance(kind, id)!
    VAULT.recentStates = orderedStates([visible, ...VAULT.recentStates.filter(state => provenanceKey(state.resourceKind, state.resourceId) !== key)])
    if (previous) {
      VAULT.counts[countKey[previous.reviewStatus]] = Math.max(0, VAULT.counts[countKey[previous.reviewStatus]] - 1)
      VAULT.counts[countKey[visible.reviewStatus]]++
      VAULT.counts.coAuthored = Math.max(0, VAULT.counts.coAuthored + Number(visible.coAuthored) - Number(previous.coAuthored))
    }
    VAULT.searchResults = VAULT.searchResults.map(item => provenanceKey(item.resourceKind, item.resourceId) === key ? { ...item, provenance: visible } : item)
    // Server counts include records outside the 100 recent states. Refresh failures remain
    // separate and cannot turn an acknowledged write into a failed save.
    await refreshVaultSection(projectId, 'provenance')
    return result
  })()
  reviewWrites.set(writeKey, task)
  void task.finally(() => { if (reviewWrites.get(writeKey) === task) reviewWrites.delete(writeKey) }).catch(() => {})
  return task
}

export const kindLabel: Record<ResourceKind, string> = { project: '作品', character: '角色', entity: '设定实体', chapter: '章节', scene: '场景', draft: '稿件', decision: '决定', question: '待决问题', fact: '事实', asset: '素材', source: '资料', diary: '日记' }
const reviewLabel: Record<ReviewStatus, string> = { unseen_ai: 'AI 更新待阅', human_draft: '作者草稿', discuss: '待讨论', reviewed: '已阅' }
function targetContent(target: VaultInspectorTarget): { title?: string; revision?: number; excerpt?: string } {
  const snapshot = VAULT.snapshot, id = target.id
  switch (target.kind) {
    case 'project': {
      const item = snapshot.profile
      if (item?.projectId === id) return { title: item.title, revision: item.revision, excerpt: item.summary }
      break
    }
    case 'character': {
      const item = snapshot.characters.find(value => value.characterId === id)
      if (item) return { title: item.name, revision: item.revision, excerpt: [item.description, item.persona, entriesToCardModel(item.entries).appearanceSpec].filter(Boolean).join('\n') }
      break
    }
    case 'entity': {
      const item = snapshot.entities.find(value => value.entityId === id)
      if (item) return { title: item.name, revision: item.revision, excerpt: [item.summary, entriesToCardModel(item.entries).appearanceSpec].filter(Boolean).join('\n') }
      break
    }
    case 'chapter': {
      const item = snapshot.chapters.find(value => value.chapterId === id)
      if (item) return { title: item.title, revision: item.revision, excerpt: item.scenes.map(scene => scene.title).join('、') }
      break
    }
    case 'scene': {
      const item = snapshot.scenes.find(value => value.sceneId === id)
      if (item) return { title: item.title, revision: item.revision, excerpt: [item.time, item.place, item.adopted?.body ?? item.latestDraft?.body].filter(Boolean).join('\n') }
      break
    }
    case 'draft': {
      const item = snapshot.scenes.flatMap(scene => scene.drafts).find(value => value.draftId === id)
      if (item) return { title: item.title, revision: item.revision, excerpt: item.body }
      break
    }
    case 'decision': {
      const item = [...snapshot.pendingDecisions, ...snapshot.confirmedDecisions].find(value => value.decisionId === id)
      if (item) return { title: item.title, revision: item.revision, excerpt: item.body }
      break
    }
    case 'question': {
      const item = [...snapshot.openQuestions, ...snapshot.resolvedQuestions].find(value => value.questionId === id)
      if (item) return { title: item.title, revision: item.revision, excerpt: item.body }
      break
    }
    case 'fact': {
      const item = snapshot.facts.find(value => value.factId === id)
      if (item) return { title: item.key, revision: item.revision, excerpt: `${item.key}：${typeof item.value === 'boolean' ? (item.value ? '是' : '否') : item.value}${item.note ? `\n${item.note}` : ''}` }
      break
    }
    case 'asset': {
      const item = buildGalleryItems().find(value => value.assetId === id)
      if (item) return { title: item.name, excerpt: `${item.kind === 'image' ? '图片' : '音频'} · ${item.ownerLabel}` }
      break
    }
  }
  return {}
}

export function buildHarnessPrompt(target: VaultInspectorTarget): string {
  const state = getProvenance(target.kind, target.id), content = targetContent(target)
  const search = VAULT.searchResults.find(item => item.resourceKind === target.kind && item.resourceId === target.id)
  const projectId = state?.projectId ?? search?.projectId ?? VAULT.activeProjectId
  const title = (VAULT.snapshot.profile?.projectId === projectId ? VAULT.snapshot.profile.title : projectTitle(projectId)) || '未命名作品'
  const revision = state?.lastRevision ?? content.revision ?? (typeof search?.meta?.revision === 'number' ? search.meta.revision : undefined)
  const summary = content.excerpt || search?.excerpt || VAULT.recentEvents.find(event => event.resourceKind === target.kind && event.resourceId === target.id)?.summary
  const excerpt = summary ? Array.from(summary.trim()).slice(0, 1200).join('') + (Array.from(summary.trim()).length > 1200 ? '…' : '') : '请读取 Sth 中的最新内容。'
  return [
    `请一起讨论 Sth 中的这项内容。`, '',
    `作品：${title}`, `projectId：${projectId || '未关联作品'}`,
    `内容：${kindLabel[target.kind]} · ${state?.title || content.title || search?.title || target.id}`,
    `resourceId：${target.id}`, `${target.kind}Id：${target.id}`, ...(revision === undefined ? [] : [`当前修订：第 ${revision} 版`]), '',
    `由谁创建：${state?.createdByLabel || '历史留存（未记录）'}`,
    `最近谁改过：${state?.lastEditedByLabel || '历史留存（未记录）'}`,
    `是否共同修订：${state ? (state.coAuthored ? '是' : '否') : '未记录'}`,
    `审阅状态：${state ? reviewLabel[state.reviewStatus] : '未记录'}`,
    ...(state?.reviewStatus === 'discuss' && state.reviewNote ? ['', '作者的讨论备注：', state.reviewNote] : []),
    '', '内容摘录（以 Sth 最新版本为准）：', excerpt, '',
    '请结合 Sth 里的最新设定（可直接用 sth_personal_invoke 读取或更新）和我一起讨论并修改这一项。',
  ].join('\n')
}
