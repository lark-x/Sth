<script lang="ts">
import { reactive } from 'vue'
import type { CardMediaModel } from '../projects/card-mapper'
import type { ProjectProfile } from '../settings/project-types'
import type { Character } from '../characters/types'
import type { Entity } from '../entities/types'
import type { StoryFact } from '../projects/facts'
import type { Draft } from '../api/types'
import type { PendingOp } from '../api/invoke'
import type { VaultScene } from './types'

type Section = 'world' | 'cast' | 'story' | 'canon' | 'assets' | 'provenance'
interface InspectorSession {
  editing: boolean
  busy: boolean
  uploading: boolean
  error: string
  notice: string
  discussOpen: boolean
  discussNote: string
  selectedDraft: string
  name: string
  summary: string
  persona: string
  body: string
  factNote: string
  factValue: string
  factBoolean: boolean
  model: CardMediaModel
  styleValues: Record<string, string>
  masterAssetIds: string[]
  base?: { profile?: ProjectProfile; character?: Character; entity?: Entity; scene?: VaultScene; draft?: Draft; fact?: StoryFact }
  pending?: PendingOp & { section: Section; editing: boolean }
  reviewRetry?: { status: 'reviewed' | 'discuss'; note?: string }
  restoredDraft?: boolean
}
// Keep each item's local work when the drawer closes or switches to another item.
const inspectorSessions = reactive(new Map<string, InspectorSession>())
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowLeft, Check, Copy, MessageCircle, X } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip'
import { ApiError, UncertainError, describe, invoke, newStep, receipt } from '../api/invoke'
import { ASSET_ACCEPT, assetContentHref, uploadAssetFile } from '../api/assets'
import { KIND_LABEL, RELATION_LABEL } from '../entities/types'
import { addSimpleNote, cardModelToEntries, entriesToCardModel } from '../projects/card-mapper'
import { BIBLE_FIELDS, type StyleBible } from '../settings/project-types'
import { VAULT, buildGalleryItems, buildHarnessPrompt, closeInspector, formatRelativeTime, getProvenance, openInspector, refreshVaultSection, setReviewStatus } from './store'
import { loadInventory, loadInspectorContent } from './store'
import type { ResourceKind, VaultInspectorTarget } from './types'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from '../lib/local-draft'

type InspectorDraftData = {
  name: string; summary: string; persona: string; body: string
  factNote: string; factValue: string; factBoolean: boolean
  model: CardMediaModel; styleValues: Record<string, string>; masterAssetIds: string[]
}
const draftScope = 'vault-inspector'
function draftIdentity(target: VaultInspectorTarget | null, projectId: string, draft?: Draft | null) {
  if (!target) return ''
  const candidate = target.kind === 'scene' ? `:${draft?.draftId ?? 'first-draft'}` : ''
  return `${projectId}:${target.kind}:${target.id}${candidate}`
}
function baseRevisionOf(target: VaultInspectorTarget | null): number {
  if (!target) return 0
  const snapshot = VAULT.snapshot
  switch (target.kind) {
    case 'project': return snapshot.profile?.revision ?? 0
    case 'character': return snapshot.characters.find(item => item.characterId === target.id)?.revision ?? 0
    case 'entity': return snapshot.entities.find(item => item.entityId === target.id)?.revision ?? 0
    case 'scene': return snapshot.scenes.find(item => item.sceneId === target.id)?.revision ?? 0
    case 'fact': return snapshot.facts.find(item => item.factId === target.id)?.revision ?? 0
    default: return 0
  }
}

const uid = useId()
const panel = ref<HTMLElement>()
const fileInput = ref<HTMLInputElement>()
const copied = ref(false)
const copyFallback = ref('')
let copyTimer: ReturnType<typeof setTimeout> | undefined
let returnFocus: HTMLElement | null = null
let unmounted = false
const mobile = ref(false)
let media: MediaQueryList | undefined
const inertElements = new Set<HTMLElement>()
const target = computed(() => VAULT.inspectorTarget)
const targetKey = computed(() => target.value ? `${VAULT.activeProjectId}:${target.value.kind}:${target.value.id}` : '')
const session = computed(() => {
  const key = targetKey.value
  if (!inspectorSessions.has(key)) inspectorSessions.set(key, {
    editing: false, busy: false, uploading: false, error: '', notice: '', discussOpen: false, discussNote: '',
    selectedDraft: '', name: '', summary: '', persona: '', body: '', factNote: '', factValue: '', factBoolean: true,
    model: entriesToCardModel([]), styleValues: {}, masterAssetIds: [],
  })
  return inspectorSessions.get(key)!
})
// reactive：模板经 editingSession 依赖 sceneSession；普通 Map 的新键插入不会触发重渲染。
const sceneSessions = reactive(new Map<string, InspectorSession>())
const profile = computed(() => VAULT.snapshot.profile)
const character = computed(() => target.value?.kind === 'character' ? VAULT.snapshot.characters.find(item => item.characterId === target.value!.id) : undefined)
const entity = computed(() => target.value?.kind === 'entity' ? VAULT.snapshot.entities.find(item => item.entityId === target.value!.id) : undefined)
const scene = computed(() => target.value?.kind === 'scene' ? VAULT.snapshot.scenes.find(item => item.sceneId === target.value!.id) : undefined)
const fact = computed(() => target.value?.kind === 'fact' ? VAULT.snapshot.facts.find(item => item.factId === target.value!.id) : undefined)
const decision = computed(() => target.value?.kind === 'decision' ? [...VAULT.snapshot.pendingDecisions, ...VAULT.snapshot.confirmedDecisions].find(item => item.decisionId === target.value!.id) : undefined)
const question = computed(() => target.value?.kind === 'question' ? [...VAULT.snapshot.openQuestions, ...VAULT.snapshot.resolvedQuestions].find(item => item.questionId === target.value!.id) : undefined)
const asset = computed(() => target.value?.kind === 'asset' ? buildGalleryItems().find(item => item.assetId === target.value!.id) : undefined)
const assetMetadata = computed(() => VAULT.snapshot.assets.find(item => item.assetId === asset.value?.assetId))
const currentProvenance = computed(() => target.value ? getProvenance(target.value.kind, target.value.id) : null)
const readModel = computed(() => entriesToCardModel(character.value?.entries ?? entity.value?.entries ?? []))
const shownModel = computed(() => editingSession.value.editing ? editingSession.value.model : readModel.value)
const bible = computed(() => profile.value?.resolvedStyleBible ?? profile.value?.styleBible ?? {})
const bibleFields = BIBLE_FIELDS.map(field => ({ ...field, label: field.key === 'framingRules' ? '镜头与构图' : field.key === 'notes' ? '比例与补充约束' : field.label }))
const masterIds = computed(() => editingSession.value.editing ? editingSession.value.masterAssetIds : bible.value.masterAssetIds ?? [])
const chapter = computed(() => VAULT.snapshot.chapters.find(item => item.scenes.some(value => value.sceneId === scene.value?.sceneId)))
const draftKey = (draft: Draft) => `${draft.draftId}:${draft.revision}`
const versions = computed(() => {
  const item = scene.value
  if (!item) return []
  const drafts = [...item.drafts]
  if (item.adopted && !drafts.some(draft => draftKey(draft) === draftKey(item.adopted!))) drafts.unshift(item.adopted)
  return drafts
})
const activeDraft = computed(() => versions.value.find(item => draftKey(item) === session.value.selectedDraft) ?? scene.value?.adopted ?? scene.value?.latestDraft)
const isAdopted = computed(() => !!activeDraft.value && !!scene.value?.adopted && draftKey(activeDraft.value) === draftKey(scene.value.adopted))
const sceneSessionKey = computed(() => {
  if (target.value?.kind !== 'scene' || !scene.value) return ''
  const selected = versions.value.find(item => draftKey(item) === session.value.selectedDraft)?.draftId
  return `${targetKey.value}:${selected ?? scene.value.adopted?.draftId ?? scene.value.latestDraft?.draftId ?? 'first-draft'}`
})
const sceneSession = computed(() => {
  const key = sceneSessionKey.value
  if (key && !sceneSessions.has(key)) sceneSessions.set(key, {
    editing: false, busy: false, uploading: false, error: '', notice: '', discussOpen: false, discussNote: '',
    selectedDraft: '', name: '', summary: '', persona: '', body: '', factNote: '', factValue: '', factBoolean: true,
    model: entriesToCardModel([]), styleValues: {}, masterAssetIds: [],
  })
  return key ? sceneSessions.get(key)! : undefined
})
const editingSession = computed(() => sceneSession.value ?? session.value)
const relations = computed(() => entity.value ? VAULT.snapshot.relations.filter(item => item.fromEntityId === entity.value!.entityId || item.toEntityId === entity.value!.entityId) : [])
const kindLabels: Record<ResourceKind, string> = { project: '世界设定', character: '角色', entity: '设定实体', scene: '场景正文', asset: '视觉素材', decision: '拍板决定', question: '待决问题', fact: '世界事实', chapter: '章节', draft: '稿件', source: '资料', diary: '日记' }
const fallback = computed(() => VAULT.searchResults.find(item => item.resourceKind === target.value?.kind && item.resourceId === target.value?.id))
const title = computed(() => character.value?.name ?? entity.value?.name ?? scene.value?.title ?? decision.value?.title ?? question.value?.title ?? fact.value?.key ?? asset.value?.name ?? (target.value?.kind === 'project' ? profile.value?.title : undefined) ?? currentProvenance.value?.title ?? fallback.value?.title ?? '资产详情')
const editable = computed(() => !!(character.value || entity.value || scene.value || fact.value || (target.value?.kind === 'project' && profile.value?.projectId === target.value.id)))
const locked = computed(() => editingSession.value.busy || editingSession.value.uploading || !!editingSession.value.pending || !!editingSession.value.reviewRetry)
const events = computed(() => [...VAULT.inspectorEvents].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.eventId.localeCompare(b.eventId)))
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const textValue = (value: unknown) => Array.isArray(value) ? value.join('\n') : typeof value === 'string' ? value : ''
const assetName = (id: string) => VAULT.snapshot.assets.find(item => item.assetId === id)?.name || '参考素材'
const entityName = (id: string) => VAULT.snapshot.entities.find(item => item.entityId === id)?.name || '未载入的实体'
const sectionFor = (kind: ResourceKind): Section => kind === 'project' ? 'world' : kind === 'character' || kind === 'entity' ? 'cast' : kind === 'scene' || kind === 'draft' || kind === 'chapter' ? 'story' : kind === 'asset' ? 'assets' : 'canon'
const sameTarget = (owner: VaultInspectorTarget, projectId: string) => VAULT.activeProjectId === projectId && target.value?.kind === owner.kind && target.value.id === owner.id

function beginEditing() {
  const state = editingSession.value
  if (locked.value) return
  if (state.editing) { state.editing = false; state.notice = '本地输入已保留，再次编辑可继续。'; return }
  state.restoredDraft = false
  // Resume the retained form; only an explicit reset adopts the latest server version.
  if (!state.base) {
    state.base = clone({ profile: profile.value ?? undefined, character: character.value, entity: entity.value, scene: scene.value, draft: activeDraft.value ?? undefined, fact: fact.value })
    const identity = draftIdentity(target.value, VAULT.activeProjectId, activeDraft.value)
    const baseRevision = target.value?.kind === 'scene' ? activeDraft.value?.revision ?? scene.value?.revision ?? 0 : baseRevisionOf(target.value)
    const restored = identity ? readLocalDraft<InspectorDraftData>(draftScope, identity, baseRevision) : null
    if (restored) {
      state.name = restored.name; state.summary = restored.summary; state.persona = restored.persona
      state.body = restored.body; state.factNote = restored.factNote; state.factValue = restored.factValue
      state.factBoolean = restored.factBoolean; state.model = restored.model
      state.styleValues = restored.styleValues; state.masterAssetIds = restored.masterAssetIds
      state.restoredDraft = true
      state.notice = '已恢复上次未保存的草稿。'
    } else {
      state.name = character.value?.name ?? entity.value?.name ?? ''
      state.persona = character.value?.persona ?? ''
      state.summary = entity.value?.summary ?? profile.value?.summary ?? ''
      state.model = entriesToCardModel(character.value?.entries ?? entity.value?.entries ?? [])
      state.body = activeDraft.value?.body ?? ''
      state.factNote = fact.value?.note ?? ''
      state.factValue = String(fact.value?.value ?? '')
      state.factBoolean = fact.value?.value === true
      state.styleValues = Object.fromEntries(bibleFields.map(field => [field.key, textValue(profile.value?.styleBible?.[field.key])]))
      state.masterAssetIds = [...(bible.value.masterAssetIds ?? [])]
    }
  }
  const baseDraft = state.base.draft as Draft | undefined
  if (target.value?.kind === 'scene' && activeDraft.value && baseDraft && activeDraft.value.revision !== baseDraft.revision) {
    state.error = `这份候选稿已在别处更新到修订 ${activeDraft.value.revision}。你的输入仍保留；请放弃本地修改后查看最新内容。`
  }
  state.editing = true; if (!state.error) state.notice = ''
  void nextTick(() => panel.value?.querySelector<HTMLElement>('[data-inspector-editor] input, [data-inspector-editor] textarea')?.focus())
}

function resetEditing() {
  if (locked.value) return
  editingSession.value.base = undefined; editingSession.value.editing = false
  editingSession.value.restoredDraft = false
  editingSession.value.error = ''; editingSession.value.notice = '已放弃本地修改，当前显示最新内容。'
  const identity = draftIdentity(target.value, VAULT.activeProjectId, activeDraft.value)
  if (identity) clearLocalDraft(draftScope, identity)
}

async function refresh(owner: VaultInspectorTarget, projectId: string, section: Section) {
  // The store refreshes provenance and the current timeline along with the domain.
  await refreshVaultSection(projectId, section)
  if (sameTarget(owner, projectId)) await openInspector(owner)
  if (VAULT.activeProjectId === projectId) await loadInventory(projectId)
}

function errorCopy(error: unknown) {
  if (error instanceof ApiError && error.kind === 'conflict') return '内容已在别处更新，你的输入仍保留。请查看最新内容并合并，或明确放弃本地修改后重新编辑。'
  if (error instanceof UncertainError || (error instanceof ApiError && error.kind === 'network')) return '保存结果尚未确认，你的输入仍保留。请点击“核对并重试”，确认前不会提交另一笔修改。'
  return `${error instanceof ApiError ? describe(error) : error instanceof Error ? error.message : describe(error)}。你的输入仍保留。`
}

async function commit(operationId: string, input: object, section: Section, editing = false) {
  const owner = target.value && { ...target.value }, projectId = VAULT.activeProjectId, state = editingSession.value
  if (!owner || state.busy || state.uploading || state.pending) return
  state.pending = { operationId, input: clone(input), stepId: newStep(), section, editing }
  await finishWrite(owner, projectId, state, false)
}

async function finishWrite(owner: VaultInspectorTarget, projectId: string, state: InspectorSession, retry: boolean) {
  const pending = state.pending
  if (!pending || state.busy) return
  state.busy = true; state.error = ''; state.notice = ''
  try {
    const landed = retry ? await receipt<Record<string, unknown>>(pending.operationId, pending.stepId) : null
    const result = landed ?? await invoke<Record<string, unknown>>(pending.operationId, pending.input, { write: true, stepId: pending.stepId })
    const baseDraft = state.base?.draft
    state.pending = undefined
    if (pending.editing) {
      state.editing = false; state.base = undefined
      state.restoredDraft = false
      const identity = draftIdentity(owner, projectId, baseDraft)
      if (identity) clearLocalDraft(draftScope, identity)
    }
    if (typeof result.draftId === 'string') state.selectedDraft = `${result.draftId}:${result.revision}`
    state.notice = pending.editing ? '修改已保存。' : '操作已完成。'
    await refresh(owner, projectId, pending.section)
    if (VAULT.activeProjectId === projectId && VAULT.error) state.notice += ' 列表刷新未完成，请稍后刷新；无需重复提交。'
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'network')) state.pending = undefined
    state.error = errorCopy(error)
    if (error instanceof ApiError && error.kind === 'conflict') await refresh(owner, projectId, pending.section)
  } finally { state.busy = false }
}

async function retryWrite() {
  if (editingSession.value.reviewRetry) await markReview(editingSession.value.reviewRetry.status, true)
  else if (target.value) await finishWrite({ ...target.value }, VAULT.activeProjectId, editingSession.value, true)
}

async function save() {
  const state = editingSession.value, base = state.base
  if (!base || locked.value) return
  state.error = ''
  if (target.value?.kind === 'project' && base.profile) {
    const original = base.profile, styleBible: StyleBible = { ...original.styleBible }
    for (const field of bibleFields) {
      const value = state.styleValues[field.key] ?? ''
      if (value === textValue(original.styleBible?.[field.key])) continue
      Object.assign(styleBible, { [field.key]: field.array ? value.split('\n').map(item => item.trim()).filter(Boolean) : value })
    }
    const originalIds = original.resolvedStyleBible?.masterAssetIds ?? original.styleBible?.masterAssetIds ?? []
    if (JSON.stringify(originalIds) !== JSON.stringify(state.masterAssetIds)) styleBible.masterAssetIds = [...state.masterAssetIds]
    await commit('project.profile.revise', { projectId: original.projectId, expectedRevision: original.revision, kind: original.kind, slug: original.slug, parentProjectId: original.parentProjectId, summary: state.summary, styleBible }, 'world', true)
  } else if (target.value?.kind === 'character' && base.character) {
    if (!state.name.trim()) { state.error = '请填写角色姓名，你的输入仍保留。'; return }
    await commit('character.revise', { characterId: base.character.characterId, expectedRevision: base.character.revision, name: state.name.trim(), persona: state.persona, entries: cardModelToEntries(state.model) }, 'cast', true)
  } else if (target.value?.kind === 'entity' && base.entity) {
    if (!state.name.trim()) { state.error = '请填写实体名称，你的输入仍保留。'; return }
    await commit('entity.revise', { entityId: base.entity.entityId, expectedRevision: base.entity.revision, name: state.name.trim(), kind: base.entity.kind, slug: base.entity.slug, summary: state.summary, entries: cardModelToEntries(state.model) }, 'cast', true)
  } else if (target.value?.kind === 'scene' && base.scene) {
    if (!state.body.trim()) { state.error = '正文不能为空，你的输入仍保留。'; return }
    await commit(base.draft ? 'draft.revise' : 'draft.create', base.draft
      ? { draftId: base.draft.draftId, expectedRevision: base.draft.revision, body: state.body }
      : { sceneId: base.scene.sceneId, sceneRevision: base.scene.revision, title: base.scene.title, body: state.body }, 'story', true)
  } else if (target.value?.kind === 'fact' && base.fact) {
    const original = base.fact
    const value = original.valueType === 'boolean' ? state.factBoolean : original.valueType === 'integer' ? Number(state.factValue) : state.factValue
    if (original.valueType === 'integer' && (!state.factValue.trim() || !Number.isSafeInteger(value))) { state.error = '请填写有效整数，你的输入仍保留。'; return }
    await commit('story.fact.set', { projectId: original.projectId, branchId: original.branchId, key: original.key, expectedRevision: original.revision, scope: original.scope, valueType: original.valueType, value, note: state.factNote, characterId: original.characterId, entityId: original.entityId, scene: original.scene, basis: original.basis }, 'canon', true)
  }
}

async function uploadReference(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  input.value = ''
  const owner = target.value && { ...target.value }, state = session.value, projectId = VAULT.activeProjectId
  if (!file || !owner || locked.value) return
  const master = owner.kind === 'project'
  if (master && state.masterAssetIds.length >= 16) { state.error = '主视觉母图最多 16 张。'; return }
  state.uploading = true; state.error = ''
  try {
    const result = await uploadAssetFile(file, 'image')
    const ids = master ? state.masterAssetIds : state.model.visualRefAssetIds
    if (!ids.includes(result.assetId)) ids.push(result.assetId)
    state.notice = '图片已上传，保存修改后会关联到这项内容。'
    await refresh(owner, projectId, 'assets')
  } catch (error) { state.error = errorCopy(error) }
  finally { state.uploading = false }
}

async function markReview(status: 'reviewed' | 'discuss', retry = false) {
  const owner = target.value && { ...target.value }, state = session.value, projectId = VAULT.activeProjectId
  if (!owner || state.busy || state.uploading || state.pending || (state.reviewRetry && !retry)) return
  if (status === 'discuss' && !state.discussNote.trim()) { state.error = '请先写下想与 Harness 讨论的内容。'; return }
  state.busy = true; state.error = ''
  const note = retry ? state.reviewRetry?.note : status === 'discuss' ? state.discussNote.trim() : undefined
  try {
    await setReviewStatus(owner.kind, owner.id, status, note)
    state.reviewRetry = undefined
    state.discussOpen = false; state.notice = status === 'reviewed' ? '已标记为已阅。' : '讨论备注已保存。'
    await refresh(owner, projectId, sectionFor(owner.kind))
  } catch (error) {
    state.reviewRetry = error instanceof UncertainError ? { status, note } : undefined
    state.error = errorCopy(error)
  }
  finally { state.busy = false }
}

function toggleDiscussion() {
  if (locked.value) return
  const state = session.value
  if (!state.discussOpen && !state.discussNote) state.discussNote = currentProvenance.value?.reviewNote ?? ''
  state.discussOpen = !state.discussOpen
  if (state.discussOpen) void nextTick(() => document.getElementById(`${uid}-discussion`)?.focus())
}

async function copyPrompt() {
  if (!target.value) return
  const key = targetKey.value, prompt = buildHarnessPrompt(target.value)
  try {
    await navigator.clipboard.writeText(prompt)
    if (unmounted || targetKey.value !== key) return
    copyFallback.value = ''; copied.value = true; clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copied.value = false }, 2200)
  } catch {
    if (unmounted || targetKey.value !== key) return
    copyFallback.value = prompt
    await nextTick()
    if (!unmounted && targetKey.value === key) {
      const field = document.getElementById(`${uid}-copy`) as HTMLTextAreaElement | null
      field?.focus(); field?.select()
    }
  }
}

async function adopt() {
  if (!scene.value || !activeDraft.value || session.value.editing || locked.value) return
  await commit('scene.adopt', { sceneId: scene.value.sceneId, expectedRevision: scene.value.revision, draftId: activeDraft.value.draftId, draftRevision: activeDraft.value.revision }, 'story')
}
function selectDraft(draft: Draft) {
  if (locked.value) return
  if (session.value.base) {
    session.value.error = '这幕还有保留的本地修改。请先继续编辑并保存，或放弃本地修改，再切换版本。'
    return
  }
  session.value.selectedDraft = draftKey(draft)
}
watch(() => [scene.value?.sceneId, scene.value?.revision, scene.value?.adopted?.draftId] as const, () => {
  if (scene.value && !session.value.selectedDraft) {
    const selected = scene.value.adopted ?? scene.value.latestDraft
    session.value.selectedDraft = selected ? draftKey(selected) : ''
  }
}, { immediate: true })
watch(sceneSessionKey, (key, previous) => {
  if (previous && sceneSessions.has(previous)) flushLocalDraft()
  if (key && sceneSessionKey.value !== previous) {
    const state = sceneSession.value
    if (state?.base?.draft && activeDraft.value && state.base.draft.revision !== activeDraft.value.revision) {
      state.error = `这份候选稿已在别处更新到修订 ${activeDraft.value.revision}。你的输入仍保留；请放弃本地修改后查看最新内容。`
    }
  }
})
async function confirmDecision() {
  if (!decision.value || decision.value.status !== 'proposed') return
  await commit('decision.confirm', { decisionId: decision.value.decisionId, expectedRevision: decision.value.revision, proposalRevision: decision.value.revision, authorConfirmed: true, confirmedBy: '我' }, 'canon')
}
async function makeMaster() {
  const original = profile.value, item = asset.value
  if (!original || !item || item.kind !== 'image') return
  const ids = [...new Set([...(bible.value.masterAssetIds ?? []), item.assetId])]
  if (ids.length > 16) { session.value.error = '主视觉母图最多 16 张，请先调整已有母图。'; return }
  await commit('project.profile.revise', { projectId: original.projectId, expectedRevision: original.revision, kind: original.kind, slug: original.slug, parentProjectId: original.parentProjectId, styleBible: { ...original.styleBible, masterAssetIds: ids } }, 'world')
}

function releaseInert() { for (const element of inertElements) element.inert = false; inertElements.clear() }
function updateInert() {
  releaseInert()
  if (!mobile.value || !target.value || !panel.value) return
  // Inert siblings on each ancestor, never the panel or portals added for dialogs.
  let node: HTMLElement | null = panel.value
  while (node?.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert && !['SCRIPT', 'STYLE'].includes(sibling.tagName)) {
        sibling.inert = true; inertElements.add(sibling)
      }
    }
    node = node.parentElement
    if (node === document.body) break
  }
}
function onViewportChange() { mobile.value = media?.matches ?? false; updateInert() }
function onKeydown(event: KeyboardEvent) {
  if (!target.value || event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"]')) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
  if (event.key !== 'Tab' || !mobile.value || !panel.value) return
  const controls = [...panel.value.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], audio[controls], [tabindex="0"]')].filter(item => item.getClientRects().length && !item.closest('[inert]'))
  const first = controls[0], last = controls.at(-1)
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
}
// 目标切换的 immediate watch 会同步调用 flushLocalDraft，后者访问 draftTimer：
// draftTimer 必须先于它声明，否则首次执行落在暂时性死区。
let draftTimer: ReturnType<typeof setTimeout> | undefined
watch(targetKey, async (key, previous) => {
  flushLocalDraft()
  if (key) void loadInspectorContent(target.value!, VAULT.activeProjectId)
  clearTimeout(copyTimer); copied.value = false; copyFallback.value = ''
  if (key && !previous) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  await nextTick()
  if (targetKey.value !== key || unmounted) return
  updateInert()
  if (key) panel.value?.focus({ preventScroll: true })
  else if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
}, { immediate: true })

// Persist the in-progress form so a killed mobile tab can restore it.
watch(() => {
  const state = editingSession.value
  if (!state.editing || !state.base) return ''
  return JSON.stringify([state.name, state.summary, state.persona, state.body, state.factNote, state.factValue, state.factBoolean, state.model, state.styleValues, state.masterAssetIds])
}, snapshot => {
  if (!snapshot) { clearTimeout(draftTimer); return }
  clearTimeout(draftTimer)
  flushLocalDraft()
})
function flushLocalDraft() {
  clearTimeout(draftTimer)
  const state = editingSession.value, owner = target.value
  if (!state.editing || !state.base || !owner) return
  const identity = draftIdentity(owner, VAULT.activeProjectId, state.base.draft)
  if (!identity) return
  const revision = owner.kind === 'scene' ? state.base.draft?.revision ?? state.base.scene?.revision ?? 0 : baseRevisionOf(owner)
  writeLocalDraft<InspectorDraftData>(draftScope, identity, revision, {
    name: state.name, summary: state.summary, persona: state.persona, body: state.body,
    factNote: state.factNote, factValue: state.factValue, factBoolean: state.factBoolean,
    model: state.model, styleValues: state.styleValues, masterAssetIds: state.masterAssetIds,
  })
}
function close() { flushLocalDraft(); closeInspector() }
onMounted(() => {
  media = window.matchMedia('(max-width: 63.999rem)'); onViewportChange()
  media.addEventListener('change', onViewportChange)
  document.addEventListener('keydown', onKeydown, true)
  window.addEventListener('beforeunload', flushLocalDraft)
  window.addEventListener('pagehide', flushLocalDraft)
})
onBeforeUnmount(() => {
  unmounted = true; clearTimeout(copyTimer); flushLocalDraft(); releaseInert()
  media?.removeEventListener('change', onViewportChange)
  document.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('beforeunload', flushLocalDraft)
  window.removeEventListener('pagehide', flushLocalDraft)
  if (returnFocus?.isConnected && panel.value?.contains(document.activeElement)) returnFocus.focus({ preventScroll: true })
})
</script>

<template>
  <aside v-if="target" ref="panel" role="complementary" aria-label="资产详情与协作" tabindex="-1" data-vault-inspector class="fixed inset-0 z-40 flex h-dvh min-h-0 w-full shrink-0 flex-col overflow-hidden border-l border-line bg-paper pb-safe text-ink outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:relative md:inset-auto md:z-auto md:h-full md:w-104 lg:w-120">
    <header class="shrink-0 space-y-3 border-b border-line px-5 py-4 pt-safe safe-top-base-4">
      <Button variant="ghost" size="sm" class="min-h-11 md:hidden" @click="close"><ArrowLeft aria-hidden="true" />返回列表</Button>
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 space-y-2">
          <h2 class="line-clamp-3 break-words text-head font-semibold text-ink" :title="title">{{ title }}</h2>
          <span class="text-meta text-ink-2">{{ target.kind === 'asset' && asset?.kind === 'audio' ? '声音素材' : kindLabels[target.kind] }}</span>
        </div>
        <TooltipProvider><Tooltip><TooltipTrigger as-child><Button variant="ghost" size="icon" class="hidden min-h-11 min-w-11 md:inline-flex" aria-label="关闭详情" @click="close"><X aria-hidden="true" /></Button></TooltipTrigger><TooltipContent>关闭详情</TooltipContent></Tooltip></TooltipProvider>
      </div>
      <ProvenanceBadge :state="currentProvenance" :compact="false" />
      <p v-if="currentProvenance" class="text-meta text-ink-2">{{ currentProvenance.createdByLabel }} 创建 · {{ currentProvenance.lastEditedByLabel }} 最近修改</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="editable" variant="outline" size="sm" class="min-h-11 md:min-h-9" :disabled="locked" :aria-pressed="editingSession.editing" @click="beginEditing">{{ editingSession.editing ? '取消编辑' : editingSession.base ? '继续编辑' : '编辑' }}</Button>
        <Button v-if="currentProvenance?.reviewStatus !== 'reviewed'" variant="outline" size="sm" class="min-h-11 md:min-h-9" :disabled="locked" @click="markReview('reviewed')"><Check aria-hidden="true" />标记已阅</Button>
        <Button :variant="session.discussOpen || currentProvenance?.reviewStatus === 'discuss' ? 'default' : 'outline'" size="sm" class="min-h-11 md:min-h-9" :disabled="locked" :aria-expanded="session.discussOpen" :aria-controls="`${uid}-discussion-form`" @click="toggleDiscussion"><MessageCircle aria-hidden="true" />待讨论</Button>
        <Button variant="ghost" size="sm" class="min-h-11 md:min-h-9" @click="copyPrompt"><Copy aria-hidden="true" />{{ copied ? '已复制' : '复制给 Harness' }}</Button>
      </div>
    </header>

    <div class="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
      <div v-if="copyFallback" class="space-y-2">
        <p role="status" class="text-ui text-ink-2">自动复制不可用，请复制下方已选中的内容。</p>
        <label :for="`${uid}-copy`" class="text-ui font-medium">给 Harness 的提示词</label>
        <Textarea :id="`${uid}-copy`" :model-value="copyFallback" readonly rows="5" @focus="($event.target as HTMLTextAreaElement).select()" />
      </div>
      <p v-if="editingSession.error" role="alert" class="break-words text-ui text-brand">{{ editingSession.error }}</p>
      <p v-if="editingSession.notice" role="status" class="text-ui text-ink-2">{{ editingSession.notice }}</p>
      <div v-if="editingSession.editing && editingSession.restoredDraft" role="status" class="flex flex-wrap items-center gap-2 rounded-lg bg-side px-3 py-2">
        <span class="text-ui text-ink-2">已恢复上次未保存的草稿</span>
        <Button variant="ghost" size="sm" class="min-h-11 text-ui md:min-h-8" @click="resetEditing">丢弃本地草稿</Button>
      </div>
      <Button v-if="editingSession.pending || editingSession.reviewRetry" variant="outline" :disabled="editingSession.busy" @click="retryWrite">{{ editingSession.busy ? '正在核对…' : '核对并重试' }}</Button>
      <form v-if="session.discussOpen" :id="`${uid}-discussion-form`" class="space-y-3 rounded-lg bg-side p-4" @submit.prevent="markReview('discuss')">
        <label :for="`${uid}-discussion`" class="text-ui font-medium">想与 Harness 讨论什么？</label>
        <Textarea :id="`${uid}-discussion`" v-model="session.discussNote" :disabled="locked" :maxlength="4000" rows="3" placeholder="例如：外观太现代了，想改成粗麻布。" />
        <Button type="submit" size="sm" :disabled="locked || !session.discussNote.trim()">{{ session.busy ? '正在保存…' : '保存讨论标记' }}</Button>
      </form>
      <div v-if="currentProvenance?.reviewStatus === 'discuss' && currentProvenance.reviewNote" class="space-y-1 rounded-lg bg-prov-discuss-soft px-4 py-3 text-prov-discuss">
        <p class="text-meta font-semibold">待与 Harness 讨论的批注：</p>
        <p class="whitespace-pre-wrap break-words text-ui">{{ currentProvenance.reviewNote }}</p>
      </div>

      <form v-if="editingSession.editing" data-inspector-editor class="space-y-5" @submit.prevent="save">
        <fieldset :disabled="locked" class="min-w-0 space-y-5">
          <template v-if="target.kind === 'project'">
            <div class="space-y-2"><label :for="`${uid}-summary`" class="text-ui font-medium">世界概要</label><Textarea :id="`${uid}-summary`" v-model="session.summary" :maxlength="100000" rows="5" /></div>
            <div v-for="field in bibleFields" :key="field.key" class="space-y-2">
              <label :for="`${uid}-${field.key}`" class="text-ui font-medium">{{ field.label }}<span v-if="field.array" class="font-normal text-ink-2"> · 每行一项</span></label>
              <Textarea :id="`${uid}-${field.key}`" v-model="session.styleValues[field.key]" :maxlength="field.array ? 16016 : 100000" rows="3" :placeholder="profile?.styleBibleSources?.[field.key] ? `继承：${textValue(bible[field.key])}` : undefined" />
            </div>
            <div class="space-y-2"><label :for="`${uid}-reference`" class="block text-ui font-medium">追加主视觉母图</label><input :id="`${uid}-reference`" ref="fileInput" type="file" :accept="ASSET_ACCEPT.image" class="hidden" @change="uploadReference" /><Button type="button" variant="outline" @click="fileInput?.click()">选择并上传母图</Button><p class="text-meta text-ink-2">PNG、JPEG、GIF、WebP，单张不超过 8 MiB，最多 16 张。</p></div>
            <div v-if="masterIds.length" class="grid grid-cols-2 gap-3"><img v-for="id in masterIds" :key="id" :src="assetContentHref(id)" :alt="assetName(id)" class="aspect-square w-full rounded-lg bg-side object-contain" loading="lazy" /></div>
          </template>
          <template v-else-if="target.kind === 'character' || target.kind === 'entity'">
            <div class="space-y-2"><label :for="`${uid}-name`" class="text-ui font-medium">{{ target.kind === 'character' ? '姓名' : '名称' }}（必填）</label><Input :id="`${uid}-name`" v-model="session.name" required :maxlength="300" /></div>
            <div v-if="target.kind === 'character'" class="space-y-2"><label :for="`${uid}-persona`" class="text-ui font-medium">人物设定</label><Textarea :id="`${uid}-persona`" v-model="session.persona" rows="5" :maxlength="100000" /></div>
            <div v-else class="space-y-2"><label :for="`${uid}-summary`" class="text-ui font-medium">概要</label><Textarea :id="`${uid}-summary`" v-model="session.summary" rows="5" :maxlength="100000" /></div>
            <div class="space-y-2"><label :for="`${uid}-appearance`" class="text-ui font-medium">外貌与材质约束</label><Textarea :id="`${uid}-appearance`" v-model="session.model.appearanceSpec" rows="4" :maxlength="100000" /></div>
            <div class="space-y-2"><label :for="`${uid}-reference`" class="block text-ui font-medium">追加视觉参考图</label><input :id="`${uid}-reference`" ref="fileInput" type="file" :accept="ASSET_ACCEPT.image" class="hidden" @change="uploadReference" /><Button type="button" variant="outline" @click="fileInput?.click()">选择并上传参考图</Button><p class="text-meta text-ink-2">PNG、JPEG、GIF、WebP，单张不超过 8 MiB。</p></div>
            <div v-if="session.model.visualRefAssetIds.length" class="grid grid-cols-2 gap-3"><img v-for="id in session.model.visualRefAssetIds" :key="id" :src="assetContentHref(id)" :alt="assetName(id)" class="aspect-square w-full rounded-lg bg-side object-contain" loading="lazy" /></div>
            <div v-for="(note, index) in session.model.notes" :key="note.key" class="space-y-2 border-t border-line pt-4">
              <label :for="`${uid}-note-title-${index}`" class="text-ui font-medium">笔记 {{ index + 1 }} · 标题</label><Input :id="`${uid}-note-title-${index}`" v-model="note.label" :maxlength="300" />
              <label :for="`${uid}-note-${index}`" class="block text-meta text-ink-2">笔记内容</label><Textarea :id="`${uid}-note-${index}`" v-model="note.text" rows="3" :maxlength="100000" />
              <p v-if="note.extraBlocks.length" class="text-meta text-ink-2">已有引用和媒体会随笔记一同保留。</p>
            </div>
            <Button type="button" variant="outline" size="sm" @click="session.model.notes.push(addSimpleNote(session.model))">添加笔记</Button>
          </template>
            <div v-else-if="target.kind === 'scene'" class="space-y-2"><label :for="`${uid}-body`" class="text-ui font-medium">场景正文</label><Textarea :id="`${uid}-body`" v-model="editingSession.body" required :maxlength="100000" rows="18" class="min-h-80 text-body" /><p class="text-meta text-ink-2">保存产生新修订；定稿采用始终指向你确认的具体版本。</p></div>
          <template v-else-if="target.kind === 'fact' && session.base?.fact">
            <p class="break-words text-meta text-ink-2">{{ session.base.fact.key }}</p>
            <div class="space-y-2"><label :for="`${uid}-fact-note`" class="text-ui font-medium">事实描述</label><Textarea :id="`${uid}-fact-note`" v-model="session.factNote" :maxlength="4000" rows="4" /></div>
            <fieldset v-if="session.base.fact.valueType === 'boolean'" class="space-y-2"><legend class="text-ui font-medium">事实值</legend><div class="flex gap-2"><Button type="button" :variant="session.factBoolean ? 'default' : 'outline'" :aria-pressed="session.factBoolean" @click="session.factBoolean = true">是</Button><Button type="button" :variant="!session.factBoolean ? 'default' : 'outline'" :aria-pressed="!session.factBoolean" @click="session.factBoolean = false">否</Button></div></fieldset>
            <div v-else class="space-y-2"><label :for="`${uid}-fact-value`" class="text-ui font-medium">事实值</label><Input :id="`${uid}-fact-value`" v-model="session.factValue" :inputmode="session.base.fact.valueType === 'integer' ? 'numeric' : 'text'" :maxlength="4000" /></div>
          </template>
        </fieldset>
        <p v-if="editingSession.uploading" role="status" class="text-meta text-ink-2">正在上传图片…</p>
        <div class="flex flex-wrap items-center gap-2"><Button type="submit" :disabled="locked">{{ editingSession.busy ? '正在保存…' : '保存修改' }}</Button><Button type="button" variant="ghost" :disabled="locked" @click="resetEditing">放弃本地修改，使用最新内容</Button></div>
      </form>

      <template v-else-if="target.kind === 'project' && profile?.projectId === target.id">
        <section class="space-y-3"><h3 class="text-ui font-semibold">世界概要</h3><p class="whitespace-pre-wrap break-words text-body">{{ profile.summary || '尚未填写世界概要。' }}</p></section>
        <dl class="divide-y divide-line"><div v-for="field in bibleFields" :key="field.key" class="space-y-1 py-3 first:pt-0"><dt class="text-meta text-ink-2">{{ field.label }}</dt><dd class="whitespace-pre-wrap break-words text-ui">{{ textValue(bible[field.key]) || '尚未设定' }}</dd></div></dl>
        <section v-if="masterIds.length" class="space-y-3"><h3 class="text-ui font-semibold">主视觉母图</h3><div class="grid grid-cols-2 gap-3"><a v-for="id in masterIds" :key="id" :href="assetContentHref(id)" target="_blank" rel="noopener noreferrer" class="rounded-lg focus-visible:outline-2 focus-visible:outline-ring"><img :src="assetContentHref(id)" :alt="assetName(id)" class="aspect-square w-full rounded-lg bg-side object-contain" loading="lazy" /></a></div></section>
      </template>

      <template v-else-if="character || entity">
        <span v-if="entity" class="inline-flex rounded-md bg-side px-2 py-1 text-meta text-ink-2">{{ KIND_LABEL[entity.kind] }}</span>
        <div v-if="shownModel.visualRefAssetIds.length" class="space-y-3"><a v-for="id in shownModel.visualRefAssetIds" :key="id" :href="assetContentHref(id)" target="_blank" rel="noopener noreferrer" class="block rounded-lg focus-visible:outline-2 focus-visible:outline-ring"><img :src="assetContentHref(id)" :alt="`${title} · ${assetName(id)}`" class="max-h-120 w-full rounded-lg bg-side object-contain" loading="lazy" /></a></div>
        <section class="space-y-3"><h3 class="text-ui font-semibold">{{ character ? '人物设定' : '概要' }}</h3><p class="whitespace-pre-wrap break-words text-body">{{ character?.persona || entity?.summary || '尚未填写。' }}</p><p v-if="character?.description && character.description !== character.persona" class="whitespace-pre-wrap break-words text-ui text-ink-2">{{ character.description }}</p></section>
        <section v-if="shownModel.appearanceSpec" class="space-y-3"><h3 class="text-ui font-semibold">外貌与材质约束</h3><p class="whitespace-pre-wrap break-words text-ui">{{ shownModel.appearanceSpec }}</p></section>
        <section v-for="note in shownModel.notes" :key="note.key" class="space-y-3"><h3 class="text-ui font-semibold">{{ note.label || '笔记' }}<span v-if="note.isWip" class="ml-2 text-meta font-normal text-ink-2">待完善</span></h3><p v-if="note.text" class="whitespace-pre-wrap break-words text-ui">{{ note.text }}</p><template v-for="(block, index) in note.extraBlocks" :key="index"><p v-if="block.type === 'text'" class="whitespace-pre-wrap break-words text-ui">{{ block.text }}</p><img v-else-if="block.type === 'image' && block.assetId" :src="assetContentHref(block.assetId)" :alt="note.label || '笔记参考图'" class="max-h-96 w-full rounded-lg bg-side object-contain" loading="lazy" /><audio v-else-if="block.type === 'audio' && block.assetId" controls preload="none" :src="assetContentHref(block.assetId)" :aria-label="note.label || '笔记音频'" class="w-full min-w-0" /></template></section>
        <section v-if="shownModel.voiceRefAssetIds.length" class="space-y-3"><h3 class="text-ui font-semibold">声音参考</h3><figure v-for="id in shownModel.voiceRefAssetIds" :key="id" class="space-y-2"><figcaption class="text-meta text-ink-2">{{ assetName(id) }}</figcaption><audio controls preload="none" :src="assetContentHref(id)" :aria-label="`${title}的声音参考`" class="w-full min-w-0" /></figure></section>
        <section v-if="shownModel.references.length" class="space-y-3"><h3 class="text-ui font-semibold">关联引用</h3><blockquote v-for="(reference, index) in shownModel.references" :key="index" class="space-y-1 border-l border-line pl-3"><p class="text-meta text-ink-2">{{ reference.entryLabel }} · 第 {{ reference.block.revision }} 版</p><p class="whitespace-pre-wrap break-words text-ui">{{ reference.block.excerpt || '已关联原始资料。' }}</p></blockquote></section>
        <section v-if="relations.length" class="space-y-3"><h3 class="text-ui font-semibold">关联关系</h3><ul class="space-y-3"><li v-for="relation in relations" :key="relation.relationId" class="space-y-1"><p class="break-words text-ui">{{ entityName(relation.fromEntityId) }} · {{ RELATION_LABEL[relation.relation] }} · {{ entityName(relation.toEntityId) }}</p><p v-if="relation.note" class="whitespace-pre-wrap break-words text-meta text-ink-2">{{ relation.note }}</p></li></ul></section>
      </template>

      <template v-else-if="scene">
        <div class="space-y-3"><p class="text-meta text-ink-2">{{ chapter?.title || '未编入章节' }}</p><div class="flex flex-wrap items-center gap-2"><span class="rounded-md bg-side px-2 py-1 text-meta text-ink-2">{{ isAdopted ? '已定稿' : '草稿中' }}</span><span v-if="scene.time || scene.place" class="text-ui text-ink-2">{{ [scene.time, scene.place].filter(Boolean).join(' · ') }}</span></div></div>
        <div v-if="versions.length >= 2" role="group" aria-label="场景版本" class="flex flex-wrap gap-2"><Button v-for="(draft, index) in versions" :key="draftKey(draft)" variant="outline" size="sm" class="h-auto min-h-11 max-w-full whitespace-normal text-left" :class="activeDraft && draftKey(activeDraft) === draftKey(draft) ? 'bg-sel-paper-strong border-ink/25 font-medium text-ink' : ''" :disabled="locked" :aria-pressed="!!activeDraft && draftKey(activeDraft) === draftKey(draft)" @click="selectDraft(draft)">{{ draft.title || `候选 ${index + 1}` }} · 第 {{ draft.revision }} 版</Button></div>
        <Button v-if="activeDraft && !isAdopted" :disabled="locked" @click="adopt">{{ editingSession.busy ? '正在采用…' : '定稿采用' }}</Button>
        <p class="whitespace-pre-wrap break-words text-body">{{ activeDraft?.body || '还没有正文，点击编辑开始写第一稿。' }}</p>
      </template>

      <template v-else-if="asset">
        <a v-if="asset.kind === 'image'" :href="assetContentHref(asset.assetId)" target="_blank" rel="noopener noreferrer" class="block rounded-lg focus-visible:outline-2 focus-visible:outline-ring"><img :src="assetContentHref(asset.assetId)" :alt="asset.name" class="max-h-160 w-full rounded-lg bg-side object-contain" /></a>
        <audio v-else controls preload="none" :src="assetContentHref(asset.assetId)" :aria-label="asset.name" class="w-full min-w-0" />
        <dl class="space-y-3 text-ui"><div class="space-y-1"><dt class="text-meta text-ink-2">文件名</dt><dd class="break-words">{{ asset.name }}</dd></div><div class="space-y-1"><dt class="text-meta text-ink-2">格式与大小</dt><dd>{{ asset.contentType || '格式未载入' }}<template v-if="assetMetadata"> · {{ (assetMetadata.byteLength / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) }} KiB</template></dd></div><div class="space-y-1"><dt class="text-meta text-ink-2">归属</dt><dd>{{ asset.ownerKind === 'character' ? '角色 · ' : asset.ownerKind === 'entity' ? '实体 · ' : '' }}{{ asset.ownerLabel }}</dd></div></dl>
        <Button v-if="asset.kind === 'image' && !asset.isMaster && profile" :disabled="locked" @click="makeMaster">{{ editingSession.busy ? '正在设置…' : '设为主视觉母图' }}</Button>
      </template>

      <template v-else-if="decision || question"><p class="text-meta text-ink-2">{{ decision ? decision.status === 'confirmed' ? '已确认生效' : '等待作者拍板' : question?.status === 'resolved' ? '已解决' : '待讨论' }}</p><p class="whitespace-pre-wrap break-words text-body">{{ decision?.body ?? question?.body }}</p><Button v-if="decision?.status === 'proposed'" :disabled="locked" @click="confirmDecision">{{ editingSession.busy ? '正在确认…' : '确认生效' }}</Button></template>
      <template v-else-if="fact"><p class="break-words text-meta text-ink-2">{{ fact.key }}</p><p v-if="fact.note" class="whitespace-pre-wrap break-words text-body">{{ fact.note }}</p><dl class="space-y-1"><dt class="text-meta text-ink-2">事实值</dt><dd class="whitespace-pre-wrap break-words text-ui">{{ typeof fact.value === 'boolean' ? fact.value ? '是' : '否' : fact.value }}</dd></dl></template>
      <p v-else class="whitespace-pre-wrap break-words text-ui text-ink-2">{{ fallback?.excerpt || (VAULT.loading ? '正在载入内容…' : '当前内容尚未载入，请刷新后重试。') }}</p>

      <section class="space-y-3 border-t border-line pt-5">
        <h3 class="text-meta font-semibold text-ink-2">修改足迹</h3>
        <p v-if="VAULT.inspectorError" role="alert" class="text-ui text-brand">{{ VAULT.inspectorError }}</p>
        <Button v-if="VAULT.inspectorError" variant="ghost" size="sm" @click="openInspector(target)">重读修改足迹</Button>
        <p v-if="VAULT.inspectorLoading" class="text-meta text-ink-2">正在读取修改足迹…</p>
        <ol v-if="events.length" class="space-y-4"><li v-for="event in events" :key="event.eventId" class="flex gap-3"><span aria-hidden="true" class="mt-2 size-1.5 shrink-0 rounded-full" :class="event.actorKind === 'harness' ? 'bg-prov-ai' : 'bg-prov-human'" /><div class="min-w-0 space-y-1"><p class="break-words text-ui"><span class="font-medium">{{ event.actorLabel }}</span> · {{ event.summary }}</p><p class="flex flex-wrap gap-x-2 text-meta text-ink-2"><span v-if="event.revision !== undefined">第 {{ event.revision }} 版</span><time :datetime="event.createdAt">{{ formatRelativeTime(event.createdAt) }}</time></p></div></li></ol>
        <p v-else-if="!VAULT.inspectorLoading && !VAULT.inspectorError" class="text-ui text-ink-2">历史留存资产，后续修改会自动记录足迹。</p>
      </section>
    </div>
  </aside>
</template>
