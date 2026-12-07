<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue'
import { BookOpen, Check, ChevronDown, ImagePlus, MessageCircle, Pencil, Plus, RefreshCw, Upload } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog'
import { assetContentHref, ASSET_ACCEPT, uploadAssetFile } from '../api/assets'
import { ApiError, describe, invoke, loggedPending, newStep, pendingWritesDelete, pendingWritesSet, receipt } from '../api/invoke'
import type { PendingOp } from '../api/invoke'
import type { Draft } from '../api/types'
import type { Character } from '../characters/types'
import type { Entity } from '../entities/types'
import { addSimpleNote, cardModelToEntries, entriesToCardModel } from '../projects/card-mapper'
import type { CardMediaModel, EntryBlock, GenericEntry } from '../projects/card-mapper'
import type { ProposedDecision } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile, StyleBible } from '../settings/project-types'
import { STUDIO, loadCanvas, setStudioFocus } from './store'
import type { StudioCanvasScene, StudioCanvasSection } from './types'

const props = defineProps<{
  projectTitle?: string
  scrollTarget?: { section: StudioCanvasSection; resourceId?: string; seq: number } | null
}>()
const emit = defineEmits<{ openExport: [] }>()
const uid = useId()
const root = ref<HTMLElement>()
const projectId = computed(() => STUDIO.activeProjectId)
const filter = ref<'all' | 'visual' | 'cast' | 'story'>('all')
const filters = [
  { key: 'all', label: '全部' }, { key: 'visual', label: '视觉画板' },
  { key: 'cast', label: '人物与地点' }, { key: 'story', label: '章节正文' },
] as const
const canonExpanded = ref(false)
const lightbox = ref<{ assetId: string; label: string } | null>(null)
const lightboxInvoker = ref<HTMLElement | null>(null)
const dragging = ref(false)
const brokenImages = reactive<Record<string, boolean>>(Object.create(null))
let alive = true
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const ownsProject = (id: string) => alive && projectId.value === id
const scopeKey = (id: string, key: string) => `${id}/${key}`
const errorCopy = (error: unknown) => error instanceof ApiError && error.kind === 'input'
  ? '内容不符合要求，请检查必填内容和文字长度。'
  : error instanceof ApiError && error.kind === 'network'
    ? '保存结果暂未确认。修改已保留，请再次点击保存以核对结果。'
    : error instanceof ApiError && error.kind === 'conflict'
      ? '内容已在别处更新，你的修改仍保留。请复制需要的内容，再取消编辑并重新打开核对。'
      : describe(error)

interface ActionState { busy: boolean; uncertain: boolean; error: string; message: string }
const actions = reactive<Record<string, ActionState>>({})
const pendingWrites = new Map<string, PendingOp>()
function action(key: string, id = projectId.value): ActionState {
  const scoped = scopeKey(id, key)
  return actions[scoped] ??= { busy: false, uncertain: !!loggedPending(`studio-canvas:${scoped}`), error: '', message: '' }
}
function locked(key: string, id = projectId.value) {
  const state = action(key, id)
  return state.busy || state.uncertain
}
async function refreshSections(id: string, sections: StudioCanvasSection[]) {
  // loadCanvas activates its argument: an old save must never switch the author back.
  if (ownsProject(id)) await loadCanvas(id, sections)
}
async function write<T>(key: string, id: string, sections: StudioCanvasSection[], operationId: string, input: object): Promise<T | undefined> {
  const state = action(key, id)
  if (state.busy || !id || !ownsProject(id)) return
  const logKey = `studio-canvas:${scopeKey(id, key)}`
  const previous = pendingWrites.get(logKey) ?? loggedPending(logKey)
  const pending = previous ?? { operationId, input: clone(input), stepId: newStep() }
  pendingWrites.set(logKey, pending)
  state.busy = true; state.error = ''; state.message = ''
  pendingWritesSet(logKey, { operationId: pending.operationId, stepId: pending.stepId, input: JSON.stringify(pending.input) })
  try {
    // A repeated click reconciles the original request before any new write.
    const landed = previous ? await receipt<T>(pending.operationId, pending.stepId) : null
    const result = landed ?? await invoke<T>(pending.operationId, pending.input, {
      write: true, stepId: pending.stepId, canReplay: () => ownsProject(id),
    })
    pendingWritesDelete(logKey, pending.stepId)
    pendingWrites.delete(logKey)
    state.uncertain = false; state.message = '已保存'
    await refreshSections(id, sections)
    if (ownsProject(id) && sections.some(section => STUDIO.canvasSectionErrors[section])) state.message = '已保存，画布尚未更新，请刷新画布。'
    return result
  } catch (error) {
    state.uncertain = error instanceof ApiError && error.kind === 'network'
    if (!state.uncertain) { pendingWritesDelete(logKey, pending.stepId); pendingWrites.delete(logKey) }
    state.error = errorCopy(error)
    await refreshSections(id, sections)
  } finally { state.busy = false }
}
function resetAction(key: string) {
  const state = action(key)
  if (!locked(key)) { state.error = ''; state.message = '' }
}
async function retryAction(key: string, sections: StudioCanvasSection[]) {
  const logKey = `studio-canvas:${scopeKey(projectId.value, key)}`
  const pending = pendingWrites.get(logKey) ?? loggedPending(logKey)
  if (pending) await write(key, projectId.value, sections, pending.operationId, pending.input)
}
function isHighlighted(section: StudioCanvasSection | 'character' | 'entity' | 'scene', resourceId?: string) {
  return !!STUDIO.recentHighlights[resourceId ? `${section}:${resourceId}` : section]
}
async function filterKeydown(event: KeyboardEvent) {
  if (event.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault(); event.stopPropagation()
  const index = filters.findIndex(item => item.key === filter.value)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? filters.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + filters.length) % filters.length
  filter.value = filters[next]!.key
  await nextTick()
  root.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
}

const effectiveBible = computed(() => STUDIO.canvas.profile?.resolvedStyleBible ?? STUDIO.canvas.profile?.styleBible ?? {})
const masterIds = computed(() => effectiveBible.value.masterAssetIds ?? [])
const bibleFields = [
  { key: 'aesthetic', label: '美术气质' }, { key: 'lightingMood', label: '光影氛围' },
  { key: 'paletteKeywords', label: '核心色板（逗号分隔）', array: true },
  { key: 'framingRules', label: '视角与构图' },
  { key: 'negativeConstraints', label: '禁用元素（逗号分隔）', array: true },
] as const
type BibleEditKey = typeof bibleFields[number]['key']
interface WorldEdit { profile: ProjectProfile; summary: string; fields: Record<BibleEditKey, string>; initial: Record<BibleEditKey, string> }
const worldEdits = reactive<Record<string, WorldEdit | undefined>>(Object.create(null))
const worldEdit = computed(() => worldEdits[projectId.value])
const bibleRows = computed(() => {
  const bible = effectiveBible.value
  return [
    ['美术气质', bible.aesthetic], ['光影氛围', bible.lightingMood], ['核心色板', bible.paletteKeywords?.join(' · ')],
    ['视角与构图', bible.framingRules], ['禁用元素', bible.negativeConstraints?.join(' · ')],
    ['时代与文化', bible.eraAndCulture], ['建筑与材质', bible.architectureMaterials?.join(' · ')], ['补充说明', bible.notes],
  ].filter((row): row is [string, string] => !!row[1])
})
function editWorld() {
  if (!STUDIO.canvas.profile || locked('world')) return
  const fields = Object.fromEntries(bibleFields.map(field => {
    const value = effectiveBible.value[field.key]
    return [field.key, Array.isArray(value) ? value.join('，') : value ?? '']
  })) as Record<BibleEditKey, string>
  worldEdits[projectId.value] = { profile: clone(STUDIO.canvas.profile), summary: STUDIO.canvas.profile.summary, fields, initial: { ...fields } }
  resetAction('world')
}
function profileInput(profile: ProjectProfile, styleBible: StyleBible) {
  return { projectId: profile.projectId, expectedRevision: profile.revision, kind: profile.kind,
    slug: profile.slug ?? null, parentProjectId: profile.parentProjectId ?? null, styleBible }
}
async function saveWorld() {
  const id = projectId.value, edit = worldEdits[id]
  if (!edit) return
  const bible: StyleBible = clone(edit.profile.styleBible ?? {})
  for (const field of bibleFields) {
    if (edit.fields[field.key] === edit.initial[field.key]) continue
    if (field.key === 'paletteKeywords' || field.key === 'negativeConstraints') bible[field.key] = edit.fields[field.key].split(/[,，\n]/).map(value => value.trim()).filter(Boolean)
    else bible[field.key] = edit.fields[field.key]
  }
  const saved = await write<ProjectProfile>('world', id, ['world'], 'project.profile.revise', { ...profileInput(edit.profile, bible), summary: edit.summary })
  if (saved && worldEdits[id] === edit) delete worldEdits[id]
}
async function setMaster(assetId: string, id = projectId.value) {
  const profile = STUDIO.canvas.profile
  if (!ownsProject(id) || !profile || profile.projectId !== id || worldEdits[id]) return
  const ids = [assetId, ...masterIds.value.filter(value => value !== assetId)].slice(0, 16)
  await write<ProjectProfile>('world', id, ['world', 'assets'], 'project.profile.revise', profileInput(profile, { ...clone(profile.styleBible ?? {}), masterAssetIds: ids }))
}

interface Card {
  id: string; key: string; kind: 'character' | 'entity'; name: string; revision: number
  model: CardMediaModel<EntryBlock>; source: Character | Entity; kindLabel: string
}
const entityLabels: Record<Entity['kind'], string> = { world: '世界', location: '地点', faction: '势力', item: '道具', concept: '规则', creature: '生灵' }
function makeCard(source: Character | Entity, kind: Card['kind']): Card {
  const id = 'characterId' in source ? source.characterId : source.entityId
  return { id, key: `${kind}:${id}`, kind, name: source.name, revision: source.revision, source,
    kindLabel: 'kind' in source ? entityLabels[source.kind] : '角色', model: entriesToCardModel<EntryBlock>(source.entries) }
}
const cardGroups = computed(() => [
  { key: 'characters', title: '角色', cards: STUDIO.canvas.characters.map(item => makeCard(item, 'character')) },
  { key: 'entities', title: '地点、势力与道具', cards: STUDIO.canvas.entities.map(item => makeCard(item, 'entity')) },
])
const allCards = computed(() => cardGroups.value.flatMap(group => group.cards))
interface CardEdit { name: string; model: CardMediaModel<EntryBlock>; source: Character | Entity; open: boolean }
const cardEdits = reactive<Record<string, CardEdit | undefined>>({})
const cardEdit = (card: Card) => cardEdits[scopeKey(projectId.value, card.key)]
function editCard(card: Card) {
  if (locked(card.key)) return
  const key = scopeKey(projectId.value, card.key), existing = cardEdits[key]
  if (existing) { existing.open = !existing.open; return }
  const model = entriesToCardModel<EntryBlock>(card.source.entries)
  if (!model.notes.length) model.notes.push(addSimpleNote(model))
  cardEdits[key] = { name: card.name, model, source: clone(card.source), open: true }
  resetAction(card.key)
}
function cancelCard(card: Card) { delete cardEdits[scopeKey(projectId.value, card.key)]; resetAction(card.key) }
function addNote(card: Card) {
  const edit = cardEdit(card)
  if (edit) edit.model.notes.push(addSimpleNote(edit.model, '补充说明'))
}
async function saveCard(card: Card) {
  const id = projectId.value, key = scopeKey(id, card.key), edit = cardEdits[key]
  if (!edit) return
  if (!edit.name.trim()) { action(card.key).error = '请填写名字。'; return }
  const entries = cardModelToEntries(edit.model)
  const source = edit.source
  const input = 'characterId' in source
    ? { characterId: source.characterId, expectedRevision: source.revision, name: edit.name, entries }
    : { entityId: source.entityId, expectedRevision: source.revision, name: edit.name, entries, kind: source.kind, slug: source.slug ?? null }
  const saved = await write<Character | Entity>(card.key, id, ['cast', 'assets'], card.kind === 'character' ? 'character.revise' : 'entity.revise', input)
  if (saved && cardEdits[key] === edit) delete cardEdits[key]
}
function imageRefs(entries: readonly GenericEntry<EntryBlock>[]) {
  return entries.filter(entry => entry.role === 'visual_ref').flatMap(entry => entry.blocks.filter(block => block.type === 'image' && block.assetId).map(block => block.assetId!))
}
const gallery = computed(() => {
  const images = new Map<string, { assetId: string; label: string; master: boolean }>()
  const add = (assetId: string, label: string, master = false) => { if (!images.has(assetId)) images.set(assetId, { assetId, label, master }) }
  for (const assetId of masterIds.value) add(assetId, '主视觉母图', true)
  for (const card of allCards.value) for (const assetId of imageRefs(card.source.entries)) add(assetId, card.name || card.kindLabel)
  for (const asset of STUDIO.canvas.assets) if (asset.kind === 'image') add(asset.assetId, asset.name || '参考图片')
  return [...images.values()]
})
function showImage(image: { assetId: string; label: string }, event: MouseEvent) {
  lightboxInvoker.value = event.currentTarget as HTMLElement
  lightbox.value = image
}
function restoreImageFocus(event: Event) {
  event.preventDefault()
  if (lightboxInvoker.value?.isConnected) lightboxInvoker.value.focus({ preventScroll: true })
}
async function upload(file: File | undefined, card?: Card) {
  if (!file || !projectId.value) return
  const id = projectId.value, key = card ? `upload:${card.key}` : 'upload', state = action(key, id)
  const edit = card ? cardEdit(card) : undefined
  if (state.busy || (card && (!edit || locked(card.key)))) return
  state.busy = true; state.error = ''; state.message = ''
  try {
    const asset = await uploadAssetFile(file, 'image')
    if (edit && !edit.model.visualRefAssetIds.includes(asset.assetId)) edit.model.visualRefAssetIds.push(asset.assetId)
    await refreshSections(id, ['assets', 'world'])
    if (!card && ownsProject(id) && !masterIds.value.length && !worldEdits[id] && !locked('world')) await setMaster(asset.assetId, id)
    state.message = card ? '参考图已添加，保存卡片后生效。' : '图片已上传，可点开图片设置主视觉母图。'
  } catch (error) {
    state.error = error instanceof Error ? error.message : '图片上传失败，请重试。'
    await refreshSections(id, ['assets', 'world'])
  } finally { state.busy = false }
}
function pickImage(event: Event, card?: Card) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  void upload(file, card)
}
function dropImage(event: DragEvent) { dragging.value = false; void upload(event.dataTransfer?.files[0]) }
function attachImage(card: Card, event: Event) {
  const select = event.target as HTMLSelectElement, edit = cardEdit(card)
  if (select.value && edit && !edit.model.visualRefAssetIds.includes(select.value)) edit.model.visualRefAssetIds.push(select.value)
  select.value = ''
}

async function confirmDecision(item: ProposedDecision) {
  await write(`decision:${item.decisionId}`, projectId.value, ['canon'], 'decision.confirm', {
    decisionId: item.decisionId, expectedRevision: item.revision, proposalRevision: item.revision, authorConfirmed: true, confirmedBy: 'author',
  })
}
function factLabel(fact: StoryFact) {
  const name = fact.characterId ? STUDIO.canvas.characters.find(item => item.characterId === fact.characterId)?.name
    : fact.entityId ? STUDIO.canvas.entities.find(item => item.entityId === fact.entityId)?.name : undefined
  return fact.note || (name ? `${name}的状态` : '世界记录')
}
function factValue(fact: StoryFact) { return typeof fact.value === 'boolean' ? fact.value ? '是' : '否' : String(fact.value) }

const chapters = computed(() => [...STUDIO.canvas.chapters].sort((a, b) => a.position - b.position))
const selections = reactive<Record<string, string>>({})
const draftKey = (draft: Draft) => `${draft.draftId}:${draft.revision}`
function sceneVersions(scene: StudioCanvasScene) {
  const versions = [...scene.drafts]
  if (scene.adopted && !versions.some(draft => draftKey(draft) === draftKey(scene.adopted!))) versions.unshift(scene.adopted)
  return versions
}
function activeDraft(scene: StudioCanvasScene): Draft | undefined {
  const selected = selections[scopeKey(projectId.value, scene.sceneId)]
  return sceneVersions(scene).find(draft => draftKey(draft) === selected) ?? scene.adopted ?? scene.latestDraft ?? scene.drafts.at(-1)
}
function adoptedDraft(scene: StudioCanvasScene) {
  const draft = activeDraft(scene)
  return !!draft && !!scene.adopted && draftKey(scene.adopted) === draftKey(draft)
}
function historicDraft(scene: StudioCanvasScene) {
  const draft = activeDraft(scene)
  return !!draft && scene.drafts.some(item => item.draftId === draft.draftId && item.revision > draft.revision)
}
interface StoryEdit { draft?: Draft; scene: StudioCanvasScene; body: string; open: boolean }
const storyEdits = reactive<Record<string, StoryEdit | undefined>>({})
const storyEdit = (scene: StudioCanvasScene) => storyEdits[scopeKey(projectId.value, scene.sceneId)]
function editStory(scene: StudioCanvasScene) {
  const key = scopeKey(projectId.value, scene.sceneId), edit = storyEdits[key]
  if (edit) { edit.open = !edit.open; return }
  storyEdits[key] = { draft: clone(activeDraft(scene) ?? null) ?? undefined, scene: clone(scene), body: activeDraft(scene)?.body ?? '', open: true }
  resetAction(`scene:${scene.sceneId}`)
}
async function saveStory(scene: StudioCanvasScene) {
  const id = projectId.value, key = scopeKey(id, scene.sceneId), edit = storyEdits[key]
  if (!edit) return
  if (!edit.body.trim()) { action(`scene:${scene.sceneId}`).error = '请先写下正文再保存。'; return }
  const input = edit.draft ? { draftId: edit.draft.draftId, expectedRevision: edit.draft.revision, title: edit.draft.title, body: edit.body }
    : { sceneId: scene.sceneId, sceneRevision: edit.scene.revision, title: scene.title, body: edit.body }
  const saved = await write<Draft>(`scene:${scene.sceneId}`, id, ['story'], edit.draft ? 'draft.revise' : 'draft.create', input)
  if (saved && storyEdits[key] === edit) { delete storyEdits[key]; selections[key] = draftKey(saved) }
}
async function adopt(scene: StudioCanvasScene) {
  const draft = activeDraft(scene)
  if (!draft || storyEdit(scene)) return
  await write(`scene:${scene.sceneId}`, projectId.value, ['story'], 'scene.adopt', {
    sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: draft.draftId, draftRevision: draft.revision,
  })
}
function chooseDraft(scene: StudioCanvasScene, event: Event) {
  selections[scopeKey(projectId.value, scene.sceneId)] = (event.target as HTMLSelectElement).value
}

let scrollSequence = 0
let appliedScrollSeq: number | undefined
async function scrollToTarget() {
  const target = props.scrollTarget, ticket = ++scrollSequence
  if (!target || target.seq === appliedScrollSeq) return
  filter.value = 'all'
  if (target.section === 'canon') canonExpanded.value = true
  await nextTick()
  if (!alive || ticket !== scrollSequence || !root.value) return
  let id = target.resourceId
  const draftScene = id ? STUDIO.canvas.scenes.find(scene => sceneVersions(scene).some(draft => draft.draftId === id)) : undefined
  if (draftScene) id = draftScene.sceneId
  const resource = id ? [...root.value.querySelectorAll<HTMLElement>('[data-resource-id]')].find(element => element.dataset.resourceId === id) : undefined
  const section = target.section === 'assets' ? 'world' : target.section
  const destination = resource ?? root.value.querySelector<HTMLElement>(`[data-canvas-section="${section}"]`)
  if (!destination) return
  // A section may already be rendered while its requested resource is still loading.
  if (id && !resource && STUDIO.canvasLoading) return
  for (let parent = destination.parentElement; parent && parent !== root.value; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true
  }
  destination.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  destination.focus({ preventScroll: true })
  appliedScrollSeq = target.seq
}
watch(() => props.scrollTarget?.seq, () => { void scrollToTarget() })
watch(() => STUDIO.canvasLoading, loading => { if (!loading && props.scrollTarget) void scrollToTarget() })
watch(projectId, () => { lightbox.value = null; canonExpanded.value = false; dragging.value = false })
function protectEdits(event: BeforeUnloadEvent) {
  if (Object.values(worldEdits).some(Boolean) || Object.values(cardEdits).some(Boolean) || Object.values(storyEdits).some(Boolean) || Object.values(actions).some(state => state.busy || state.uncertain)) {
    event.preventDefault(); event.returnValue = ''
  }
}
onMounted(() => { window.addEventListener('beforeunload', protectEdits); void scrollToTarget() })
onBeforeUnmount(() => { alive = false; scrollSequence++; window.removeEventListener('beforeunload', protectEdits) })
</script>

<template>
  <div ref="root" class="flex h-full min-h-0 flex-col bg-paper" data-studio-canvas-pane>
    <div class="shrink-0 border-b border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
      <div role="tablist" aria-label="画布视图筛选" class="flex flex-wrap gap-1" @keydown="filterKeydown">
        <Button v-for="item in filters" :id="`${uid}-tab-${item.key}`" :key="item.key" type="button" role="tab" :aria-selected="filter === item.key" :aria-controls="`${uid}-body`" :tabindex="filter === item.key ? 0 : -1" :variant="filter === item.key ? 'default' : 'ghost'" size="sm" class="text-ui" @click="filter = item.key">{{ item.label }}</Button>
      </div>
      <div class="flex items-center gap-1">
        <span v-if="STUDIO.canvasLoading" role="status" class="text-meta text-ink-2">更新中…</span>
        <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="!projectId || STUDIO.canvasLoading" @click="loadCanvas(projectId)"><RefreshCw class="size-4" :class="{ 'animate-spin motion-reduce:animate-none': STUDIO.canvasLoading }" aria-hidden="true" />刷新画布</Button>
        <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="!projectId" @click="emit('openExport')">检查与导出</Button>
      </div>
    </div>

    <div :id="`${uid}-body`" role="tabpanel" :aria-labelledby="`${uid}-tab-${filter}`" class="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-8" :aria-busy="STUDIO.canvasLoading">
      <section v-if="!projectId" class="mx-auto max-w-2xl space-y-6 rounded-lg border border-line bg-side p-6">
        <h2 class="text-head font-semibold text-ink">故事会在这里慢慢长出来</h2>
        <p class="text-ui leading-relaxed text-ink-2">在左侧直接发一句话，右侧画布就会自动生成第一份世界与角色卡片。</p>
        <ul role="list" class="divide-y divide-line">
          <li class="flex items-center gap-3 py-4 text-ui text-ink"><ImagePlus class="size-5 text-ink-2" aria-hidden="true" />世界与视觉画板</li>
          <li class="flex items-center gap-3 py-4 text-ui text-ink"><MessageCircle class="size-5 text-ink-2" aria-hidden="true" />人物与地点卡片</li>
          <li class="flex items-center gap-3 py-4 text-ui text-ink"><BookOpen class="size-5 text-ink-2" aria-hidden="true" />章节正文</li>
        </ul>
      </section>

      <template v-else>
        <p v-if="STUDIO.canvasError" role="alert" class="rounded-lg border border-line bg-side p-4 text-ui text-brand">部分画布内容暂时未能读取，已有内容仍保留。请点击「刷新画布」重试。</p>

        <section v-if="STUDIO.canvas.pendingDecisions.length || STUDIO.canvas.openQuestions.length || STUDIO.canvas.facts.length || scrollTarget?.section === 'canon'" data-canvas-section="canon" data-canvas-canon-banner tabindex="-1" class="rounded-lg border border-line bg-side p-4 space-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'border-brand': isHighlighted('canon') }">
          <h2>
            <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-between whitespace-normal px-0 text-left text-ui" :aria-expanded="canonExpanded" :aria-controls="`${uid}-canon`" @click="canonExpanded = !canonExpanded">
              <span>AI 整理了 {{ STUDIO.canvas.pendingDecisions.length }} 条待确认设定<span v-if="STUDIO.canvas.openQuestions.length"> · {{ STUDIO.canvas.openQuestions.length }} 个未决问题</span></span>
              <ChevronDown class="size-4 shrink-0" :class="{ 'rotate-180': canonExpanded }" aria-hidden="true" />
            </Button>
          </h2>
          <div v-if="canonExpanded" :id="`${uid}-canon`" class="space-y-4">
            <ul role="list" class="divide-y divide-line">
              <li v-for="item in STUDIO.canvas.pendingDecisions" :key="item.decisionId" :data-resource-id="item.decisionId" tabindex="-1" class="space-y-2 py-3">
                <h3 class="text-ui font-medium text-ink">{{ item.title }}</h3>
                <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ item.body }}</p>
                <Button type="button" size="sm" class="text-ui" :disabled="action(`decision:${item.decisionId}`).busy" @click="confirmDecision(item)"><Check class="size-4" aria-hidden="true" />{{ action(`decision:${item.decisionId}`).busy ? '正在确认…' : action(`decision:${item.decisionId}`).uncertain ? '核对确认结果' : '确认生效' }}</Button>
                <p v-if="action(`decision:${item.decisionId}`).error" role="alert" class="text-ui text-brand">{{ action(`decision:${item.decisionId}`).error }}</p>
              </li>
            </ul>
            <div v-if="STUDIO.canvas.openQuestions.length" class="space-y-3">
              <h3 class="text-ui font-medium text-ink">尚未决定的问题</h3>
              <article v-for="question in STUDIO.canvas.openQuestions" :key="question.questionId" :data-resource-id="question.questionId" tabindex="-1" class="space-y-1">
                <h4 class="text-ui text-ink">{{ question.title }}</h4>
                <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ question.body }}</p>
              </article>
            </div>
            <p v-if="!STUDIO.canvas.pendingDecisions.length && !STUDIO.canvas.openQuestions.length" class="text-ui text-ink-2">暂时没有待确认设定或未决问题。</p>
          </div>
          <details v-if="STUDIO.canvas.facts.length">
            <summary class="min-h-11 cursor-pointer rounded-sm py-3 text-ui text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45">已记录的世界事实（{{ STUDIO.canvas.facts.length }} 条）</summary>
            <dl class="space-y-3 pt-2">
              <div v-for="fact in STUDIO.canvas.facts" :key="fact.factId" :data-resource-id="fact.factId" tabindex="-1" class="space-y-1">
                <dt class="text-ui text-ink">{{ factLabel(fact) }}</dt>
                <dd class="whitespace-pre-wrap break-words text-ui text-ink-2">{{ factValue(fact) }}</dd>
              </div>
            </dl>
          </details>
        </section>

        <section v-if="filter === 'all' || filter === 'visual'" data-canvas-section="world" tabindex="-1" class="min-w-0 space-y-5 rounded-lg border border-line p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'ring-1 ring-brand/50 border-brand/60': isHighlighted('world') || isHighlighted('assets') }">
          <header class="flex flex-wrap items-start justify-between gap-3">
            <h2 class="text-head font-semibold text-ink">世界与视觉画板</h2>
            <div class="flex flex-wrap gap-1">
              <Button type="button" variant="outline" size="sm" class="text-ui" @click="setStudioFocus({ kind: 'world', id: projectId, label: projectTitle || '世界观与画风' })"><MessageCircle class="size-4" aria-hidden="true" />围绕世界聊</Button>
              <Button v-if="!worldEdit" type="button" variant="ghost" size="sm" class="text-ui" :disabled="!STUDIO.canvas.profile || locked('world')" @click="editWorld"><Pencil class="size-4" aria-hidden="true" />编辑世界设定</Button>
            </div>
          </header>
          <form v-if="worldEdit" class="space-y-4" @submit.prevent="saveWorld">
            <fieldset :disabled="locked('world')" class="min-w-0 space-y-4">
              <div class="space-y-2">
                <label :for="`${uid}-summary`" class="text-ui font-medium text-ink">世界简介</label>
                <Textarea :id="`${uid}-summary`" v-model="worldEdit.summary" :maxlength="100000" rows="4" class="text-body sm:text-ui" />
              </div>
              <div class="grid gap-4 sm:grid-cols-2">
                <div v-for="field in bibleFields" :key="field.key" class="min-w-0 space-y-2">
                  <label :for="`${uid}-${field.key}`" class="text-ui font-medium text-ink">{{ field.label }}</label>
                  <Textarea :id="`${uid}-${field.key}`" v-model="worldEdit.fields[field.key]" :maxlength="100000" rows="2" class="text-body sm:text-ui" />
                </div>
              </div>
            </fieldset>
            <div class="flex flex-wrap gap-2">
              <Button type="submit" size="sm" class="text-ui" :disabled="action('world').busy">{{ action('world').busy ? '正在保存…' : action('world').uncertain ? '核对保存结果' : '保存修改' }}</Button>
              <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="locked('world')" @click="delete worldEdits[projectId]; resetAction('world')">取消</Button>
            </div>
          </form>
          <template v-else>
            <p class="whitespace-pre-wrap break-words text-body leading-relaxed text-ink">{{ STUDIO.canvas.profile?.summary || '还没有世界简介——可以直接在左侧告诉 AI 你想要的故事氛围，或点击右上角手动编辑。' }}</p>
            <dl v-if="bibleRows.length" class="space-y-3 border-t border-line pt-4">
              <div v-for="[label, value] in bibleRows" :key="label" class="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
                <dt class="text-meta text-ink-2">{{ label }}</dt>
                <dd class="min-w-0 whitespace-pre-wrap break-words text-ui leading-relaxed text-ink">{{ value }}</dd>
              </div>
            </dl>
          </template>
          <p v-if="action('world').error" role="alert" class="text-ui text-brand">{{ action('world').error }}</p>
          <Button v-if="!worldEdit && action('world').uncertain" type="button" variant="outline" size="sm" class="text-ui" :disabled="action('world').busy" @click="retryAction('world', ['world', 'assets'])">核对保存结果</Button>
          <p v-if="action('world').message" role="status" class="text-meta text-ink-2">{{ action('world').message }}</p>

          <div data-canvas-gallery class="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <figure v-for="image in gallery" :key="image.assetId" :data-resource-id="image.assetId" tabindex="-1" class="min-w-0 space-y-2">
              <Button type="button" variant="ghost" class="block aspect-[4/3] h-auto w-full overflow-hidden rounded-lg border border-line bg-side p-0 sm:h-auto coarse:h-auto" :aria-label="`查看参考图：${image.label}`" @click="showImage(image, $event)">
                <img v-if="!brokenImages[image.assetId]" :src="assetContentHref(image.assetId)" :alt="image.label" loading="lazy" decoding="async" class="h-full w-full object-cover" @error="brokenImages[image.assetId] = true" />
                <span v-else class="block whitespace-normal p-3 text-meta text-ink-2">图片暂时无法读取</span>
              </Button>
              <figcaption class="min-w-0"><Badge variant="outline" class="max-w-full whitespace-normal break-words border-line bg-side text-meta text-ink-2">{{ image.master ? '主视觉母图' : image.label }}</Badge></figcaption>
            </figure>
            <div class="flex aspect-[4/3] min-h-44 min-w-0 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-side p-3" :class="{ 'border-brand': dragging }" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="dropImage">
              <Upload class="size-5 text-ink-2" aria-hidden="true" />
              <label :for="`${uid}-upload`" class="text-center text-ui font-medium text-ink">{{ action('upload').busy ? '正在上传…' : '上传参考图' }}</label>
              <Input :id="`${uid}-upload`" type="file" :accept="ASSET_ACCEPT.image" :disabled="action('upload').busy" class="h-auto max-w-full text-body sm:text-meta" @change="pickImage($event)" />
              <p class="text-center text-meta text-ink-2">也可拖入图片 · 不超过 8 MiB</p>
            </div>
          </div>
          <p v-if="action('upload').error" role="alert" class="text-ui text-brand">{{ action('upload').error }}</p>
          <p v-if="action('upload').message" role="status" class="text-meta text-ink-2">{{ action('upload').message }}</p>
        </section>

        <section v-if="filter === 'all' || filter === 'cast'" data-canvas-section="cast" tabindex="-1" class="min-w-0 space-y-6 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'ring-1 ring-brand/40': isHighlighted('cast') }">
          <h2 class="text-head font-semibold text-ink">人物与地点卡片</h2>
          <p v-if="!allCards.length" class="text-ui leading-relaxed text-ink-2">还没有角色或地点——跟左侧 AI 聊聊主角或场景，卡片会直接出现在这里。</p>
          <template v-for="group in cardGroups" :key="group.key">
            <div v-if="group.cards.length" class="space-y-3">
              <h3 class="text-ui font-semibold text-ink-2">{{ group.title }}</h3>
              <div class="grid items-start gap-4 sm:grid-cols-2">
                <article v-for="card in group.cards" :key="card.key" :data-canvas-card="card.kind" :data-resource-id="card.id" tabindex="-1" class="min-w-0 space-y-4 rounded-lg border border-line bg-paper p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'border-brand ring-1 ring-brand/40': isHighlighted(card.kind, card.id) || isHighlighted('cast', card.id) }">
                  <header class="flex min-w-0 items-start gap-3">
                    <img v-if="card.model.visualRefAssetIds[0] && !brokenImages[card.model.visualRefAssetIds[0]]" :src="assetContentHref(card.model.visualRefAssetIds[0])" :alt="`${card.name}的参考图`" loading="lazy" decoding="async" class="size-16 shrink-0 rounded-md border border-line object-cover" @error="brokenImages[card.model.visualRefAssetIds[0]] = true" />
                    <span v-else class="flex size-16 shrink-0 items-center justify-center rounded-md border border-line bg-side text-head text-ink-2" aria-hidden="true">{{ Array.from(card.name)[0] || '待' }}</span>
                    <div class="min-w-0 flex-1 space-y-2">
                      <h4 class="break-words text-head font-medium text-ink">{{ card.name || '未命名角色' }}</h4>
                      <div class="flex flex-wrap gap-1">
                        <Badge v-if="card.kind === 'entity'" variant="outline" class="border-line text-meta text-ink-2">{{ card.kindLabel }}</Badge>
                        <Badge v-if="imageRefs(card.source.entries).length" variant="outline" class="border-line text-meta text-ink-2">{{ imageRefs(card.source.entries).length }} 张参考图</Badge>
                        <Badge v-if="cardEdit(card)" variant="outline" class="border-line text-meta text-brand">未保存</Badge>
                      </div>
                    </div>
                  </header>
                  <p class="line-clamp-3 whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ card.model.appearanceSpec || card.model.notes.find(note => note.text)?.text || ('summary' in card.source ? card.source.summary : card.source.description) || '可以聊聊外貌、经历与故事里的关系。' }}</p>
                  <div class="flex flex-wrap gap-1">
                    <Button type="button" variant="outline" size="sm" class="text-ui" :aria-label="`围绕 TA 聊：${card.name}`" @click="setStudioFocus({ kind: card.kind, id: card.id, label: card.name })"><MessageCircle class="size-4" aria-hidden="true" />围绕 TA 聊</Button>
                    <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="locked(card.key) || action(`upload:${card.key}`).busy" :aria-expanded="!!cardEdit(card)?.open" @click="editCard(card)">{{ cardEdit(card)?.open ? '收起编辑' : '编辑卡片' }}</Button>
                  </div>
                  <form v-if="cardEdit(card)?.open" class="space-y-4 border-t border-line pt-4" @submit.prevent="saveCard(card)">
                    <fieldset :disabled="locked(card.key) || action(`upload:${card.key}`).busy" class="min-w-0 space-y-4">
                      <div class="space-y-2">
                        <label :for="`${uid}-${card.key}-name`" class="text-ui font-medium text-ink">名字</label>
                        <Input :id="`${uid}-${card.key}-name`" v-model="cardEdit(card)!.name" required :maxlength="300" class="text-body sm:text-ui" />
                      </div>
                      <div class="space-y-2">
                        <label :for="`${uid}-${card.key}-appearance`" class="text-ui font-medium text-ink">外貌与材质约束</label>
                        <Textarea :id="`${uid}-${card.key}-appearance`" v-model="cardEdit(card)!.model.appearanceSpec" :maxlength="100000" rows="3" class="text-body sm:text-ui" />
                      </div>
                      <div v-for="(note, index) in cardEdit(card)!.model.notes" :key="note.key" class="space-y-2">
                        <label :for="`${uid}-${card.key}-note-${index}`" class="text-ui font-medium text-ink">{{ note.label || `补充说明 ${index + 1}` }}</label>
                        <Textarea :id="`${uid}-${card.key}-note-${index}`" v-model="note.text" :maxlength="100000" rows="3" class="text-body sm:text-ui" />
                      </div>
                      <Button type="button" variant="ghost" size="sm" class="text-ui" @click="addNote(card)"><Plus class="size-4" aria-hidden="true" />添加说明</Button>
                      <div class="space-y-2">
                        <label :for="`${uid}-${card.key}-image`" class="text-ui font-medium text-ink">上传视觉参考图</label>
                        <Input :id="`${uid}-${card.key}-image`" type="file" :accept="ASSET_ACCEPT.image" class="h-auto text-body sm:text-ui" @change="pickImage($event, card)" />
                        <label v-if="gallery.length" :for="`${uid}-${card.key}-attach`" class="block text-ui text-ink-2">或选择已有参考图</label>
                        <select v-if="gallery.length" :id="`${uid}-${card.key}-attach`" class="min-h-11 w-full min-w-0 rounded-md border border-input bg-paper px-2 py-2 text-body text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:text-ui" @change="attachImage(card, $event)">
                          <option value="">选择图片</option>
                          <option v-for="(image, index) in gallery" :key="image.assetId" :value="image.assetId" :disabled="cardEdit(card)!.model.visualRefAssetIds.includes(image.assetId)">{{ index + 1 }} · {{ image.label }}</option>
                        </select>
                        <div v-if="cardEdit(card)!.model.visualRefAssetIds.length" class="flex flex-wrap gap-2">
                          <img v-for="assetId in cardEdit(card)!.model.visualRefAssetIds" :key="assetId" :src="assetContentHref(assetId)" alt="已选参考图" loading="lazy" class="size-16 rounded-md border border-line object-cover" />
                        </div>
                      </div>
                    </fieldset>
                    <p v-if="action(`upload:${card.key}`).error" role="alert" class="text-ui text-brand">{{ action(`upload:${card.key}`).error }}</p>
                    <p v-if="action(`upload:${card.key}`).message" role="status" class="text-meta text-ink-2">{{ action(`upload:${card.key}`).message }}</p>
                    <div class="flex flex-wrap gap-2">
                      <Button type="submit" size="sm" class="text-ui" :disabled="action(card.key).busy || action(`upload:${card.key}`).busy">{{ action(card.key).busy ? '正在保存…' : action(card.key).uncertain ? '核对保存结果' : card.kind === 'character' ? '保存角色' : '保存设定' }}</Button>
                      <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="locked(card.key) || action(`upload:${card.key}`).busy" @click="cancelCard(card)">取消</Button>
                    </div>
                  </form>
                  <p v-if="action(card.key).error" role="alert" class="text-ui text-brand">{{ action(card.key).error }}</p>
                  <Button v-if="!cardEdit(card) && action(card.key).uncertain" type="button" variant="outline" size="sm" class="text-ui" :disabled="action(card.key).busy" @click="retryAction(card.key, ['cast', 'assets'])">核对保存结果</Button>
                  <p v-if="action(card.key).message" role="status" class="text-meta text-ink-2">{{ action(card.key).message }}</p>
                </article>
              </div>
            </div>
          </template>
        </section>

        <section v-if="filter === 'all' || filter === 'story'" data-canvas-section="story" tabindex="-1" class="min-w-0 space-y-6 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'ring-1 ring-brand/40': isHighlighted('story') }">
          <h2 class="text-head font-semibold text-ink">章节正文</h2>
          <p v-if="!chapters.length || !STUDIO.canvas.scenes.length" class="text-ui leading-relaxed text-ink-2">还没有章节正文——可以直接让左侧 AI 起草第一章第一幕。</p>
          <article v-for="chapter in chapters" :key="chapter.chapterId" :data-resource-id="chapter.chapterId" tabindex="-1" class="space-y-4">
            <h3 class="text-head font-medium text-ink">{{ chapter.title }}</h3>
            <p v-if="!chapter.scenes.length" class="text-ui text-ink-2">这一章还没有场景，继续聊聊接下来发生的事。</p>
            <article v-for="scene in chapter.scenes" :key="scene.sceneId" data-canvas-card="scene" :data-resource-id="scene.sceneId" tabindex="-1" class="min-w-0 space-y-5 rounded-lg border border-line bg-paper p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :class="{ 'border-brand ring-1 ring-brand/40': isHighlighted('scene', scene.sceneId) || isHighlighted('story', scene.sceneId) }">
              <header class="space-y-3">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="min-w-0 break-words text-head font-medium text-ink">{{ scene.title }}</h4>
                  <Badge variant="outline" class="border-line bg-side text-meta text-ink-2">{{ scene.adopted ? '已定稿' : '草稿中' }}</Badge>
                  <Badge v-if="storyEdit(scene)" variant="outline" class="border-line text-meta text-brand">未保存</Badge>
                </div>
                <p v-if="scene.time || scene.place" class="text-meta text-ink-2">{{ [scene.time, scene.place].filter(Boolean).join(' · ') }}</p>
                <div class="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" class="text-ui" @click="setStudioFocus({ kind: 'scene', id: scene.sceneId, label: scene.title })"><MessageCircle class="size-4" aria-hidden="true" />围绕本幕聊</Button>
                  <div v-if="sceneVersions(scene).length >= 2" class="min-w-0 max-w-full">
                    <label :for="`${uid}-${scene.sceneId}-version`" class="sr-only">{{ scene.title }}的稿件版本</label>
                    <select :id="`${uid}-${scene.sceneId}-version`" :value="activeDraft(scene) ? draftKey(activeDraft(scene)!) : ''" :disabled="!!storyEdit(scene) || locked(`scene:${scene.sceneId}`)" class="min-h-11 max-w-full rounded-md border border-input bg-paper px-2 py-2 text-body text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-8 sm:text-ui coarse:min-h-11" @change="chooseDraft(scene, $event)">
                      <option v-for="(draft, index) in sceneVersions(scene)" :key="draftKey(draft)" :value="draftKey(draft)">{{ index + 1 }} · {{ draft.title }}{{ scene.adopted && draftKey(scene.adopted) === draftKey(draft) ? '（已定稿）' : '（候选稿）' }}</option>
                    </select>
                  </div>
                  <Button v-if="activeDraft(scene) && !adoptedDraft(scene)" type="button" size="sm" class="text-ui" :disabled="!!storyEdit(scene) || locked(`scene:${scene.sceneId}`)" @click="adopt(scene)">{{ action(`scene:${scene.sceneId}`).busy ? '正在定稿…' : '定稿' }}</Button>
                  <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="historicDraft(scene) || locked(`scene:${scene.sceneId}`)" :aria-expanded="!!storyEdit(scene)?.open" @click="editStory(scene)"><Pencil class="size-4" aria-hidden="true" />{{ storyEdit(scene)?.open ? '收起编辑' : '编辑正文' }}</Button>
                </div>
                <p v-if="historicDraft(scene)" class="text-meta text-ink-2">正在阅读先前定稿的内容。选择较新的候选稿后可以继续编辑。</p>
                <p v-else-if="scene.adopted && !adoptedDraft(scene)" class="text-meta text-ink-2">当前展示候选稿，尚未替换已定稿的内容。</p>
              </header>
              <form v-if="storyEdit(scene)?.open" class="space-y-3" @submit.prevent="saveStory(scene)">
                <label :for="`${uid}-${scene.sceneId}-body`" class="text-ui font-medium text-ink">{{ scene.title }} · 正文</label>
                <Textarea :id="`${uid}-${scene.sceneId}-body`" v-model="storyEdit(scene)!.body" :disabled="locked(`scene:${scene.sceneId}`)" required :maxlength="100000" rows="12" class="min-h-64 whitespace-pre-wrap text-body leading-relaxed text-ink sm:text-body" />
                <div class="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" class="text-ui" :disabled="action(`scene:${scene.sceneId}`).busy">{{ action(`scene:${scene.sceneId}`).busy ? '正在保存…' : action(`scene:${scene.sceneId}`).uncertain ? '核对保存结果' : '保存修改' }}</Button>
                  <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="locked(`scene:${scene.sceneId}`)" @click="delete storyEdits[scopeKey(projectId, scene.sceneId)]; resetAction(`scene:${scene.sceneId}`)">取消</Button>
                </div>
              </form>
              <p v-else class="mx-auto max-w-prose whitespace-pre-wrap break-words leading-relaxed text-body text-ink">{{ activeDraft(scene)?.body || '还没有正文。可以点击「编辑正文」写下第一句，也可以让 AI 从这里开始。' }}</p>
              <p v-if="action(`scene:${scene.sceneId}`).error" role="alert" class="text-ui text-brand">{{ action(`scene:${scene.sceneId}`).error }}</p>
              <Button v-if="!storyEdit(scene) && action(`scene:${scene.sceneId}`).uncertain" type="button" variant="outline" size="sm" class="text-ui" :disabled="action(`scene:${scene.sceneId}`).busy" @click="retryAction(`scene:${scene.sceneId}`, ['story'])">核对保存结果</Button>
              <p v-if="action(`scene:${scene.sceneId}`).message" role="status" class="text-meta text-ink-2">{{ action(`scene:${scene.sceneId}`).message }}</p>
            </article>
          </article>
        </section>
      </template>
    </div>

    <Dialog :open="!!lightbox" @update:open="value => { if (!value) lightbox = null }">
      <DialogContent class="max-w-4xl max-h-[90vh] overflow-y-auto overscroll-contain border-line bg-paper sm:max-w-4xl" :show-close-button="false" @close-auto-focus="restoreImageFocus">
        <DialogHeader class="min-w-0 text-left">
          <DialogTitle class="break-words text-head text-ink">{{ lightbox?.label || '参考图片' }}</DialogTitle>
          <DialogDescription class="text-ui text-ink-2">查看完整参考图，也可以将它设为作品的主视觉母图。</DialogDescription>
        </DialogHeader>
        <img v-if="lightbox" :src="assetContentHref(lightbox.assetId)" :alt="lightbox.label" class="max-h-[60vh] w-full rounded-lg border border-line bg-side object-contain" />
        <p v-if="worldEdit" class="text-ui text-ink-2">世界设定还有未保存的修改，请先保存或取消，再设置母图。</p>
        <p v-if="action('world').error" role="alert" class="text-ui text-brand">{{ action('world').error }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" class="text-ui" @click="lightbox = null">关闭</Button>
          <Button type="button" class="text-ui" :disabled="!lightbox || !STUDIO.canvas.profile || !!worldEdit || action('world').busy || (!action('world').uncertain && masterIds[0] === lightbox.assetId)" @click="lightbox && setMaster(lightbox.assetId)">{{ action('world').busy ? '正在设置…' : action('world').uncertain ? '核对设置结果' : lightbox && masterIds[0] === lightbox.assetId ? '已设为主视觉母图' : '设为主视觉母图' }}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
