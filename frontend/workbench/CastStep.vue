<script lang="ts">
import { newUuid } from '../lib/uuid'
import { reactive } from 'vue'
import type { Character } from '../characters/types'
import type { Entity, EntityKind, Relation } from '../entities/types'
import { entriesToCardModel, cardModelToEntries, isCardModelEqual, type CardMediaModel } from '../projects/card-mapper'

type CastKind = 'character' | 'entity'
type CastDocument = Character | Entity
type CastForm = { name: string, intro: string, kind: EntityKind, slug: string, parentEntityId: string, media: CardMediaModel }
type CastEditor = {
  key: string, projectId: string, kind: CastKind, id?: string, document?: CastDocument,
  base: CastForm, form: CastForm, saving: boolean, uncertain: boolean, error: string,
  conflict: boolean, latest?: CastDocument, conflictLoading: boolean, restored?: boolean,
  relations: Relation[], relationLoading: boolean, relationBusy: boolean, relationPending: boolean, relationError: string,
}
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const draftStorageKey = 'sth.workbench.castDrafts.v1'
function blankForm(): CastForm {
  return { name: '', intro: '', kind: 'location', slug: '', parentEntityId: '', media: entriesToCardModel([]) }
}
function documentForm(document: CastDocument): CastForm {
  return { name: document.name, intro: 'entityId' in document ? document.summary : document.persona ?? document.description ?? '',
    kind: 'entityId' in document ? document.kind : 'location', slug: 'entityId' in document ? document.slug ?? '' : '',
    parentEntityId: 'entityId' in document ? document.parentEntityId ?? '' : '', media: entriesToCardModel(document.entries) }
}
function sameForm(a: CastForm, b: CastForm) {
  return a.name === b.name && a.intro === b.intro && a.kind === b.kind && a.slug === b.slug
    && a.parentEntityId === b.parentEntityId && isCardModelEqual(a.media, b.media)
}
function dirtyEditor(editor: CastEditor) { return !sameForm(editor.form, editor.base) }
function storedEditors(): Record<string, CastEditor> {
  try {
    const stored = JSON.parse(sessionStorage.getItem(draftStorageKey) ?? '{}') as Record<string, CastEditor>
    const result: Record<string, CastEditor> = {}
    for (const [key, editor] of Object.entries(stored)) {
      if (!editor?.form?.media || !editor.base?.media || !editor.projectId || !['character', 'entity'].includes(editor.kind)) continue
      result[key] = { ...editor, key, saving: false, uncertain: editor.uncertain || editor.saving, restored: true,
        conflictLoading: false, relationLoading: false, relationBusy: false, relationPending: editor.relationPending || editor.relationBusy }
    }
    return result
  } catch { return {} }
}
// This module-local store survives step unmounts without changing the standalone detail-page stores.
const castEditors = reactive(storedEditors())
function persistEditors() {
  try {
    const kept = Object.entries(castEditors).filter(([, e]) => dirtyEditor(e) || !e.id || e.saving || e.uncertain || e.conflict || e.relationBusy || e.relationPending)
    if (kept.length) sessionStorage.setItem(draftStorageKey, JSON.stringify(Object.fromEntries(kept)))
    else sessionStorage.removeItem(draftStorageKey)
  } catch { /* Memory drafts and beforeunload protection remain available. */ }
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowLeft, ArrowRight, Plus } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { Badge } from '../components/ui/badge'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged, pendingWritesLoad } from '../api/invoke'
import { assetContentHref, readAsset, type AssetMetadata } from '../api/assets'
import { REFERENCE_KIND_LABEL, resolveReferenceLabel, type ReferenceValue } from '../api/references'
import CastMap from './CastMap.vue'
import { KIND_LABEL, RELATION_LABEL, type RelationKind } from '../entities/types'
import { addSimpleNote } from '../projects/card-mapper'
import { generateSlug } from '../lib/humanize'

const props = defineProps<{ projectId: string, focusKind?: CastKind, focusId?: string }>()
const emit = defineEmits<{ nextStep: [], changed: [] }>()
const uid = useId()
const tab = ref<CastKind>('character')
const query = ref('')
const includePersonal = ref(false)
const characters = ref<Character[]>([])
const entities = ref<Entity[]>([])
const listLoading = ref(false)
const listErrors = reactive({ character: '', entity: '' })
const selectedKey = ref('')
const detailShown = ref(false)
const detailLoading = ref(false)
const detailError = ref('')
const failedSelection = ref<{ kind: CastKind, id: string }>()
const more = ref<HTMLDetailsElement>()
const relationKind = ref<RelationKind>('located_in')
const relationTarget = ref('')
const assetNames = reactive<Record<string, string>>({})
const mediaErrors = reactive<Record<string, boolean>>({})
const referenceLabels = reactive<Record<string, string>>({})
const entityNames = reactive<Record<string, string>>({})
let disposed = false, listSequence = 0, selectionSequence = 0
const editor = computed(() => castEditors[selectedKey.value])
const cardModel = computed(() => editor.value?.form.media)
const dirty = computed(() => editor.value ? dirtyEditor(editor.value) : false)
const blocked = computed(() => Boolean(editor.value && (editor.value.saving || editor.value.conflict || editor.value.relationBusy)))
const status = computed(() => {
  const e = editor.value
  if (!e) return ''
  if (e.saving) return '正在保存…'
  if (e.uncertain) return '保存结果未确认 · 草稿已保留'
  if (e.conflict) return '版本已更新 · 你的改动已保留'
  if (dirty.value) return '有未保存修改'
  return e.document ? `已保存 · 修订 ${e.document.revision}` : '新建草稿 · 尚未保存'
})
const saveDisabled = computed(() => !editor.value || blocked.value || editor.value.relationPending || (!dirty.value && !editor.value.uncertain))
const selectClass = 'h-11 w-full min-w-0 rounded-md border border-input bg-paper px-3 text-body text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45 disabled:opacity-50 sm:h-9 sm:text-ui coarse:h-11'
const inScope = (item: CastDocument) => item.projectId === props.projectId || (includePersonal.value && !item.projectId)
const scopedCharacters = computed(() => characters.value.filter(inScope))
const scopedEntities = computed(() => entities.value.filter(inScope))
const nodes = computed(() => [
  ...scopedCharacters.value.map(c => ({ id: c.characterId, name: c.name, kind: 'character' as const })),
  ...scopedEntities.value.map(e => ({ id: e.entityId, name: e.name, kind: 'entity' as const })),
])
const counts = computed(() => ({ character: scopedCharacters.value.length, entity: scopedEntities.value.length }))
const roster = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  const items: CastDocument[] = tab.value === 'character' ? scopedCharacters.value : scopedEntities.value
  return items.map(item => ({ id: documentId(item), name: item.name,
    preview: 'entityId' in item ? item.summary : item.persona ?? item.description ?? '',
    kind: 'entityId' in item ? KIND_LABEL[item.kind] : '', personal: !item.projectId,
    portrait: item.entries?.find(e => e.role === 'visual_ref')?.blocks.find(b => b.type === 'image')?.assetId,
    missingVisual: !item.entries?.some(entry => entry.role === 'visual_ref' && entry.exportPolicy !== 'exclude' && entry.blocks.some(block => block.type === 'image')),
  })).filter(item => !needle || `${item.name}\n${item.preview}\n${item.kind}`.toLocaleLowerCase().includes(needle))
})
const newDrafts = computed(() => Object.values(castEditors).filter(e => e.projectId === props.projectId && e.kind === tab.value && !e.id))
const entityChoices = computed(() => entities.value.filter(item => inScope(item) && item.entityId !== editor.value?.id))
const references = computed(() => cardModel.value ? entriesToCardModel(cardModelToEntries(cardModel.value)).references : [])
const refKey = (block: ReferenceValue) => JSON.stringify([block.kind, block.id, block.revision])
const historyHref = computed(() => editor.value?.id ? `/${editor.value.kind === 'character' ? 'characters' : 'entities'}/${encodeURIComponent(editor.value.id)}` : '')
const documentId = (item: CastDocument) => 'entityId' in item ? item.entityId : item.characterId
const writeKey = (e: CastEditor) => `castContent:${e.key}`
const relationKey = (e: CastEditor) => `castRelation:${e.projectId}:${e.id}`

async function allPages<T>(operationId: string, input: object): Promise<T[]> {
  const result: T[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<{ items: T[] }>(operationId, { ...input, limit: 50, offset })
    result.push(...page.items)
    if (page.items.length < 50) return result
  }
}
async function loadRoster() {
  const sequence = ++listSequence, projectId = props.projectId, personal = includePersonal.value
  listLoading.value = true
  listErrors.character = ''; listErrors.entity = ''
  const read = async <T extends CastDocument>(kind: CastKind) => {
    const scoped = await allPages<T>(`${kind}.list`, { projectId })
    const shared = personal ? (await allPages<T>(`${kind}.list`, {})).filter(item => !item.projectId) : []
    return [...new Map([...scoped, ...shared].map(item => [documentId(item), item])).values()]
  }
  const results = await Promise.allSettled([read<Character>('character'), read<Entity>('entity')])
  if (disposed || sequence !== listSequence) return
  const [characterResult, entityResult] = results
  if (characterResult.status === 'fulfilled') characters.value = characterResult.value
  else listErrors.character = describe(characterResult.reason)
  if (entityResult.status === 'fulfilled') entities.value = entityResult.value
  else listErrors.entity = describe(entityResult.reason)
  listLoading.value = false
}
function upsert(item: CastDocument) {
  if (disposed || (item.projectId && item.projectId !== props.projectId)) return
  if ('entityId' in item) {
    if (entities.value.some(e => e.entityId === item.entityId && e.revision > item.revision)) return
    entities.value = [item, ...entities.value.filter(e => e.entityId !== item.entityId)]
    entityNames[item.entityId] = item.name
  } else if (!characters.value.some(c => c.characterId === item.characterId && c.revision > item.revision)) {
    characters.value = [item, ...characters.value.filter(c => c.characterId !== item.characterId)]
  }
}
function createEditor(kind: CastKind, document?: CastDocument): CastEditor {
  const base = document ? documentForm(document) : blankForm()
  const key = JSON.stringify([props.projectId, kind, document ? documentId(document) : newUuid()])
  castEditors[key] = { key, projectId: props.projectId, kind, id: document ? documentId(document) : undefined,
    document: document ? copy(document) : undefined, base: copy(base), form: copy(base), saving: false, uncertain: false,
    error: '', conflict: false, conflictLoading: false, relations: [], relationLoading: false, relationBusy: false, relationPending: false, relationError: '' }
  return castEditors[key]!
}
function focusPart(suffix: string) {
  void nextTick(() => {
    if (!disposed) document.getElementById(`${uid}-${suffix}`)?.focus({ preventScroll: true })
  })
}
function selectCached(e: CastEditor, show = true) {
  selectionSequence++
  selectedKey.value = e.key; tab.value = e.kind; detailShown.value = show
  detailLoading.value = false; detailError.value = ''; failedSelection.value = undefined
  relationTarget.value = ''
  if (show) focusPart('detail-title')
  if (e.kind === 'entity' && e.id) void loadRelations(e)
  if (e.conflict && !e.latest) void loadConflict(e)
}
async function selectItem(kind: CastKind, id: string, show = true) {
  const cached = Object.values(castEditors).find(e => e.projectId === props.projectId && e.kind === kind && e.id === id)
  if (cached && (dirtyEditor(cached) || cached.saving || cached.conflict || cached.uncertain || cached.relationBusy || cached.relationPending)) {
    selectCached(cached, show)
    return
  }
  const sequence = ++selectionSequence, projectId = props.projectId
  tab.value = kind; selectedKey.value = ''; detailShown.value = show; detailLoading.value = true; detailError.value = ''
  failedSelection.value = { kind, id }
  try {
    const item = await invoke<CastDocument>(`${kind}.read`, { [kind === 'character' ? 'characterId' : 'entityId']: id })
    if (disposed || sequence !== selectionSequence || projectId !== props.projectId) return
    if (item.projectId && item.projectId !== projectId) throw new Error('这项内容属于其他作品，请回到所属作品查看。')
    if (!item.projectId) includePersonal.value = true
    upsert(item)
    selectCached(createEditor(kind, item), show)
  } catch (error) {
    if (!disposed && sequence === selectionSequence) detailError.value = error instanceof ApiError ? describe(error) : (error as Error).message
  } finally { if (!disposed && sequence === selectionSequence) detailLoading.value = false }
}
function createItem() {
  selectCached(createEditor(tab.value))
  persistEditors()
  focusPart('name')
}
function switchTab(kind: CastKind) {
  if (tab.value === kind) return
  selectionSequence++; tab.value = kind; query.value = ''; selectedKey.value = ''
  detailShown.value = false; detailLoading.value = false; detailError.value = ''
}
function backToList() { detailShown.value = false; focusPart('search') }
function revert() {
  const e = editor.value
  if (!e || blocked.value || e.uncertain || e.relationPending) return
  e.form = copy(e.base); e.error = ''; persistEditors(); focusPart('name')
}
function contentInput(e: CastEditor): Record<string, unknown> {
  const value = e.form
  const common = { name: value.name, entries: cardModelToEntries(value.media) }
  if (e.kind === 'character') return { ...common, persona: value.intro }
  return { ...common, kind: value.kind, summary: value.intro,
    ...(e.id ? { slug: value.slug || null, parentEntityId: value.parentEntityId || null }
      : { ...(value.slug ? { slug: value.slug } : {}), ...(value.parentEntityId ? { parentEntityId: value.parentEntityId } : {}) }) }
}
function acceptSaved(e: CastEditor, saved: CastDocument, sent?: CastForm) {
  if (!saved || !Number.isSafeInteger(saved.revision) || !documentId(saved)) throw new ApiError('network', 0, 'truncated', '保存结果未确认')
  const unchanged = sent && sameForm(e.form, sent)
  e.id = documentId(saved); e.document = copy(saved); e.base = documentForm(saved)
  if (unchanged) e.form = copy(e.base)
  e.uncertain = false; e.error = ''
  upsert(saved); persistEditors()
  if (!disposed && props.projectId === e.projectId) emit('changed')
}
async function save() {
  const e = editor.value
  if (!e || saveDisabled.value) return
  if (!e.form.name.trim()) { e.error = '请填写名称。'; focusPart('name'); return }
  if (e.kind === 'entity' && e.form.slug && !/^[a-z][a-z0-9_-]{0,63}$/.test(e.form.slug)) {
    e.error = '导出代号应以小写字母开头，可含数字、短横线或下划线，最多 64 个字符。'
    if (more.value) more.value.open = true
    focusPart('slug'); return
  }
  e.saving = true; e.error = ''; persistEditors()
  try {
    const key = writeKey(e), pending = loggedPending(key)
    if (pending) {
      const payload = pendingWritesLoad()[key]?.payload
      const sent = payload ? JSON.parse(payload) as CastForm : undefined
      const { result } = await onceLogged<CastDocument>(key, pending, pending.operationId, pending.input, payload)
      acceptSaved(e, result, sent)
      // Do not send a second, changed intent after the author has left this editor.
      if (disposed || editor.value !== e || !dirtyEditor(e)) return
    }
    const sent = copy(e.form)
    const input = e.id ? { ...contentInput(e), [e.kind === 'character' ? 'characterId' : 'entityId']: e.id, expectedRevision: e.document!.revision }
      : { ...contentInput(e), projectId: e.projectId }
    const { result } = await onceLogged<CastDocument>(key, undefined, `${e.kind}.${e.id ? 'revise' : 'create'}`, input, JSON.stringify(sent))
    acceptSaved(e, result, sent)
    if (e.kind === 'entity' && e.id && !disposed) void loadRelations(e)
  } catch (error) {
    if (error instanceof UncertainError || (error instanceof ApiError && error.kind === 'network')) {
      e.uncertain = true; e.error = '保存结果未确认。请重试保存，系统会先核对上次回执。'
    } else if (error instanceof ApiError && error.code === `${e.kind}_revision_conflict`) {
      e.uncertain = false; e.conflict = true; await loadConflict(e)
    } else { e.uncertain = false; e.error = describe(error) }
  } finally { e.saving = false; persistEditors() }
}
async function loadConflict(e: CastEditor) {
  if (!e.id || e.conflictLoading) return
  e.conflictLoading = true
  try {
    e.latest = await invoke<CastDocument>(`${e.kind}.read`, { [e.kind === 'character' ? 'characterId' : 'entityId']: e.id })
    e.error = ''
  } catch (error) { e.error = `最新版本读取失败：${describe(error)}。请重新读取。` }
  finally { e.conflictLoading = false; persistEditors() }
}
function keepMine() {
  const e = editor.value
  if (!e?.latest || e.saving) return
  const old = e.base, local = e.form, next = documentForm(e.latest)
  for (const key of ['name', 'intro', 'kind', 'slug', 'parentEntityId'] as const) {
    if (local[key] !== old[key]) Object.assign(next, { [key]: local[key] })
  }
  if (local.media.appearanceSpec !== old.media.appearanceSpec) next.media.appearanceSpec = local.media.appearanceSpec
  for (const key of ['visualRefAssetIds', 'voiceRefAssetIds'] as const) {
    const removed = old.media[key].filter(id => !local.media[key].includes(id))
    const added = local.media[key].filter(id => !old.media[key].includes(id))
    next.media[key] = [...new Set([...next.media[key].filter(id => !removed.includes(id)), ...added])]
  }
  const identity = (note: CardMediaModel['notes'][number]) => note.entryId ?? note.key
  const noteData = (note: CardMediaModel['notes'][number]) => JSON.stringify([note.label, note.text, note.isWip])
  for (const before of old.media.notes) {
    const ours = local.media.notes.find(note => identity(note) === identity(before))
    const index = next.media.notes.findIndex(note => identity(note) === identity(before))
    if (!ours) { if (index >= 0) next.media.notes.splice(index, 1); continue }
    if (noteData(ours) === noteData(before)) continue
    if (index < 0) next.media.notes.push(copy(ours))
    else {
      const latest = next.media.notes[index]!
      for (const key of ['label', 'text', 'isWip'] as const) if (ours[key] !== before[key]) Object.assign(latest, { [key]: ours[key] })
      if (ours.isWip !== before.isWip) {
        if (ours.isWip) latest.exportPolicy = 'exclude'
        else if (latest.exportPolicy === 'exclude') delete latest.exportPolicy
      }
    }
  }
  for (const note of local.media.notes) {
    if (!old.media.notes.some(before => identity(before) === identity(note))) {
      const added = copy(note)
      added.key = addSimpleNote(next.media).key
      next.media.notes.push(added)
    }
  }
  e.document = copy(e.latest); e.base = documentForm(e.latest); e.form = next
  e.latest = undefined; e.conflict = false; e.error = ''; persistEditors()
  void save()
}
function takeLatest() {
  const e = editor.value
  if (!e?.latest || e.saving) return
  const latest = e.latest
  e.document = copy(latest); e.base = documentForm(latest); e.form = copy(e.base)
  e.latest = undefined; e.conflict = false; e.error = ''; e.uncertain = false
  upsert(latest); persistEditors(); focusPart('name')
  if (e.kind === 'entity') void loadRelations(e)
}
function addVisualRef(asset: AssetMetadata) {
  if (blocked.value || asset.kind !== 'image' || !cardModel.value) return
  assetNames[asset.assetId] = asset.name || '参考图'
  if (!cardModel.value.visualRefAssetIds.includes(asset.assetId)) cardModel.value.visualRefAssetIds.push(asset.assetId)
}
function addVoiceRef(asset: AssetMetadata) {
  if (blocked.value || asset.kind !== 'audio' || !cardModel.value) return
  assetNames[asset.assetId] = asset.name || '声音参考'
  if (!cardModel.value.voiceRefAssetIds.includes(asset.assetId)) cardModel.value.voiceRefAssetIds.push(asset.assetId)
}
function addNote() {
  if (!cardModel.value || blocked.value) return
  const note = addSimpleNote(cardModel.value)
  cardModel.value.notes.push(note); focusPart(`note-${note.key}-title`)
}
function removeNote(index: number) { cardModel.value?.notes.splice(index, 1); focusPart('add-note') }
function toggleWip(note: CardMediaModel['notes'][number], event: Event) {
  note.isWip = (event.target as HTMLInputElement).checked
  // An explicit include policy overrides role defaults on export; the checkbox promises exclusion.
  if (note.isWip) note.exportPolicy = 'exclude'
  else if (note.exportPolicy === 'exclude') delete note.exportPolicy
}
function nameOf(id: string) { return entities.value.find(item => item.entityId === id)?.name || entityNames[id] || '正在读取设定名称…' }
async function loadRelations(e: CastEditor) {
  if (!e.id || e.relationLoading) return
  e.relationLoading = true; e.relationError = ''
  e.relationPending = Boolean(loggedPending(relationKey(e)))
  try {
    e.relations = await allPages<Relation>('entity.relation.list', { entityId: e.id, direction: 'both' })
    const ids = [...new Set(e.relations.flatMap(relation => [relation.fromEntityId, relation.toEntityId]))]
    await Promise.allSettled(ids.filter(id => !entities.value.some(item => item.entityId === id)).map(async id => {
      try { entityNames[id] = (await invoke<Entity>('entity.read', { entityId: id })).name }
      catch { entityNames[id] = '名称暂不可用' }
    }))
  } catch (error) { e.relationError = describe(error) }
  finally { e.relationLoading = false }
}
async function changeRelation(action: 'add' | 'remove', toEntityId = relationTarget.value, relation = relationKind.value) {
  const e = editor.value
  if (!e?.id || e.kind !== 'entity' || blocked.value || e.uncertain || (dirty.value && !e.relationPending)) return
  const key = relationKey(e), pending = loggedPending(key)
  if (!pending && !toEntityId) { e.relationError = '请选择目标实体。'; focusPart('relation-target'); return }
  e.relationBusy = true; e.relationError = ''; persistEditors()
  try {
    const sent = copy(e.form)
    const { result } = await onceLogged<{ entity: Entity }>(key, pending, pending?.operationId ?? `entity.relation.${action}`,
      pending?.input ?? { fromEntityId: e.id, toEntityId, relation, expectedRevision: e.document!.revision })
    // Replaying an uncertain relation acknowledges only that original intent.
    acceptSaved(e, result.entity, dirtyEditor(e) ? undefined : sent)
    e.relationPending = false
    if (!disposed && editor.value === e) relationTarget.value = ''
    await loadRelations(e)
  } catch (error) {
    e.relationPending = Boolean(loggedPending(key))
    if (error instanceof ApiError && error.code === 'entity_revision_conflict') {
      e.conflict = true; await loadConflict(e)
    } else e.relationError = error instanceof UncertainError ? '关系操作结果未确认，请先核对上次操作。' : describe(error)
  } finally { e.relationBusy = false; persistEditors() }
}
function composingEnter(event: KeyboardEvent) { if (event.isComposing && event.key === 'Enter') event.preventDefault() }
function revealInvalid(event: Event) { if (more.value?.contains(event.target as Node)) more.value.open = true }
function beforeUnload(event: BeforeUnloadEvent) {
  if (Object.values(castEditors).some(e => dirtyEditor(e) || e.saving || e.uncertain || e.relationBusy || e.relationPending)) {
    persistEditors(); event.preventDefault(); event.returnValue = ''
  }
}
watch(castEditors, persistEditors, { deep: true })
watch(includePersonal, () => { void loadRoster() })
watch(() => [props.projectId, props.focusKind, props.focusId] as const, async ([projectId, kind, id], previous) => {
  const projectChanged = !previous || previous[0] !== projectId
  if (projectChanged) {
    selectionSequence++; selectedKey.value = ''; detailShown.value = false; detailError.value = ''; detailLoading.value = false
    characters.value = []; entities.value = []; query.value = ''; tab.value = kind ?? 'character'
    void loadRoster()
  }
  if (kind) tab.value = kind
  if (kind && id) { query.value = ''; await selectItem(kind, id) }
  else if (projectChanged) {
    const draft = Object.values(castEditors).find(e => e.projectId === projectId && (dirtyEditor(e) || !e.id || e.uncertain || e.conflict || e.relationPending))
    if (draft) selectCached(draft, false)
  }
}, { immediate: true })
watch(() => editor.value?.key, () => { if (more.value) more.value.open = false })
watch(() => editor.value?.form.parentEntityId, async id => {
  if (!id || entities.value.some(item => item.entityId === id)) return
  try { entityNames[id] = (await invoke<Entity>('entity.read', { entityId: id })).name }
  catch { entityNames[id] = '名称暂不可用（保留原有上级）' }
})
watch(() => [cardModel.value?.visualRefAssetIds ?? [], cardModel.value?.voiceRefAssetIds ?? []].flat(), async ids => {
  await Promise.allSettled(ids.filter(id => !assetNames[id]).map(async id => {
    try { const asset = await readAsset(id); assetNames[id] = asset.name || (asset.kind === 'image' ? '参考图' : '声音参考') }
    catch { assetNames[id] = '名称暂不可用' }
  }))
}, { immediate: true })
watch(references, async values => {
  await Promise.allSettled(values.map(async ({ block }) => {
    const key = refKey(block)
    if (!referenceLabels[key]) referenceLabels[key] = await resolveReferenceLabel(block.kind, block.id, block.revision)
  }))
}, { immediate: true })
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => {
  disposed = true; selectionSequence++; listSequence++; persistEditors()
  window.removeEventListener('beforeunload', beforeUnload)
})
</script>

<template>
  <div class="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
    <aside aria-label="作品角色与设定名单" class="min-w-0 rounded-lg border border-line bg-paper p-5" :class="detailShown ? 'hidden lg:block' : 'block'">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-head font-semibold text-ink">人物与地点</h2>
        <CastMap :key="projectId" :project-id="projectId" :nodes="nodes" :selected="editor?.id" @select="selectItem" />
      </div>
      <div role="group" aria-label="名单类型" class="flex rounded-md border border-line bg-side p-1">
        <Button v-for="kind in (['character', 'entity'] as const)" :key="kind" type="button" variant="ghost"
          class="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-2 text-ui" :class="{ 'bg-sel-paper-strong': tab === kind }"
          :aria-pressed="tab === kind" @click="switchTab(kind)">{{ kind === 'character' ? '角色' : '地点与物品' }} ({{ counts[kind] }})</Button>
      </div>
      <Button type="button" variant="default" class="mt-4 w-full text-ui" @click="createItem">
        <Plus class="size-4" aria-hidden="true" />{{ tab === 'character' ? '新建角色' : '新建设定' }}
      </Button>
      <search class="mt-5 space-y-2">
        <label :for="`${uid}-search`" class="text-ui text-ink-2">搜索{{ tab === 'character' ? '角色' : '设定' }}</label>
        <Input :id="`${uid}-search`" v-model="query" type="search" maxlength="500" autocomplete="off" placeholder="名称或简介"
          class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11" />
      </search>
      <label :for="`${uid}-personal`" class="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-meta text-ink-2">
        <input :id="`${uid}-personal`" v-model="includePersonal" type="checkbox" class="size-4 accent-ink" />包含个人跨作品
      </label>
      <p v-if="listLoading" role="status" class="py-3 text-ui text-ink-2">正在读取名单…</p>
      <div v-if="listErrors[tab]" class="space-y-2 py-3">
        <p role="alert" class="text-ui text-brand">{{ listErrors[tab] }}</p>
        <Button type="button" variant="outline" class="text-ui" @click="loadRoster">重新读取名单</Button>
      </div>
      <ul aria-label="可审阅条目" class="mt-2 max-h-[60dvh] space-y-1 overflow-y-auto p-1">
        <li v-for="draft in newDrafts" :key="draft.key">
          <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-start whitespace-normal py-3 text-left text-ui"
            :aria-pressed="selectedKey === draft.key" :class="{ 'bg-sel-paper-strong': selectedKey === draft.key }" @click="selectCached(draft)">
            <span class="min-w-0 break-words">{{ draft.form.name || (draft.kind === 'character' ? '未命名角色' : '未命名设定') }}<span class="mt-1 block text-meta text-brand">未保存草稿</span></span>
          </Button>
        </li>
        <li v-for="item in roster" :key="item.id">
          <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-start whitespace-normal py-3 text-left text-ui"
            :aria-pressed="editor?.id === item.id && editor.kind === tab" :class="{ 'bg-sel-paper-strong': editor?.id === item.id && editor.kind === tab }"
            @click="selectItem(tab, item.id)">
            <img v-if="item.portrait && !mediaErrors[item.portrait]" :src="assetContentHref(item.portrait)" alt="" loading="lazy" class="size-14 shrink-0 rounded-md object-cover" @error="mediaErrors[item.portrait] = true" />
            <span class="min-w-0 flex-1 space-y-1">
              <span class="block break-words text-row font-medium text-ink">{{ item.name }}</span>
              <span class="line-clamp-2 break-words text-meta text-ink-2">{{ item.preview || '尚未填写简介' }}</span>
              <span class="flex flex-wrap items-center gap-2 text-meta text-ink-2">
                <Badge v-if="item.kind" variant="outline" class="text-meta">{{ item.kind }}</Badge>
                <span v-if="item.personal">跨作品</span><span v-if="item.missingVisual">待补参考图</span>
              </span>
            </span>
          </Button>
        </li>
      </ul>
      <p v-if="!listLoading && !listErrors[tab] && !roster.length && !newDrafts.length" class="py-4 text-ui text-ink-2">
        {{ query ? '没有匹配内容，试试其他关键词。' : tab === 'character' ? '这个作品还没有角色，从新建角色开始。' : '这个作品还没有地点或物品，从新建设定开始。' }}
      </p>
      <Button type="button" variant="outline" class="mt-4 h-auto min-h-11 w-full whitespace-normal text-ui" @click="emit('nextStep')">
        下一步：章节与正文<ArrowRight class="size-4" aria-hidden="true" />
      </Button>
    </aside>

    <section class="min-w-0 space-y-5" aria-label="角色与设定工作台" :class="detailShown ? 'block' : 'hidden lg:block'">
      <Button type="button" variant="ghost" class="text-ui lg:hidden" @click="backToList"><ArrowLeft class="size-4" aria-hidden="true" />返回列表</Button>
      <p v-if="detailLoading" role="status" class="rounded-lg border border-line bg-paper p-5 text-ui text-ink-2">正在读取内容…</p>
      <div v-else-if="detailError" class="space-y-3 rounded-lg border border-line bg-paper p-5">
        <p role="alert" class="text-ui text-brand">{{ detailError }}</p>
        <Button v-if="failedSelection" type="button" variant="outline" class="text-ui" @click="selectItem(failedSelection.kind, failedSelection.id)">重新读取内容</Button>
      </div>
      <form v-else-if="editor && cardModel" :key="editor.key" aria-label="编辑角色与设定" class="min-w-0 space-y-5"
        @submit.prevent="save" @keydown="composingEnter" @invalid.capture="revealInvalid">
        <header class="space-y-3 rounded-lg border border-line bg-paper p-5">
          <div class="min-w-0">
            <h2 :id="`${uid}-detail-title`" tabindex="-1" class="break-words text-head font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45">
              {{ editor.form.name || (editor.kind === 'character' ? '新建角色' : '新建设定') }}
            </h2>
            <p role="status" class="mt-1 text-meta" :class="dirty || editor.uncertain || editor.conflict ? 'text-brand' : 'text-ink-2'">{{ status }}</p>
            <div v-if="editor.restored" role="status" class="flex flex-wrap items-center gap-2 text-ui text-ink-2">
              <span>{{ editor.conflict ? '已恢复未保存草稿，基础修订已过期。你的输入仍保留。' : '已恢复上次未保存的草稿。' }}</span>
              <Button type="button" variant="ghost" size="sm" @click="revert">丢弃本地草稿</Button>
            </div>
            <p v-if="editor.document && !editor.document.projectId" class="mt-1 text-meta text-ink-2">跨作品内容 · 修改会用于所有引用它的作品</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" variant="default" class="text-ui" :disabled="saveDisabled">{{ editor.saving ? '正在保存…' : '保存修改' }}</Button>
            <Button type="button" variant="outline" class="text-ui" :disabled="!dirty || blocked || editor.uncertain || editor.relationPending" @click="revert">还原</Button>
            <Button type="button" variant="outline" class="h-auto min-h-11 whitespace-normal text-ui sm:min-h-9" @click="emit('nextStep')">
              下一步：章节与正文<ArrowRight class="size-4" aria-hidden="true" />
            </Button>
          </div>
          <p v-if="editor.error" role="alert" class="text-ui text-brand">{{ editor.error }}</p>
        </header>

        <div v-if="editor.conflict" role="alert" class="space-y-3 rounded-lg border border-line bg-paper p-5">
          <p class="text-ui text-ink">这项内容已在别处更新{{ editor.latest ? `到修订 ${editor.latest.revision}` : '' }}。你的改动仍保留在这里。</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" class="h-auto min-h-11 whitespace-normal text-ui" :disabled="!editor.latest || editor.saving" @click="keepMine">保留我的改动（以新版为基线再保存）</Button>
            <Button type="button" variant="ghost" class="text-ui" :disabled="!editor.latest || editor.saving" @click="takeLatest">改用最新版本</Button>
            <Button v-if="!editor.latest" type="button" variant="outline" class="text-ui" :disabled="editor.conflictLoading" @click="loadConflict(editor)">{{ editor.conflictLoading ? '正在读取…' : '重新读取最新版本' }}</Button>
          </div>
        </div>

        <div :inert="blocked" class="min-w-0 space-y-5">
          <section class="space-y-4 rounded-lg border border-line bg-paper p-5">
            <h3 class="text-head font-semibold text-ink">基本档案</h3>
            <div class="grid min-w-0 gap-4" :class="editor.kind === 'entity' ? 'sm:grid-cols-2' : ''">
              <div class="min-w-0 space-y-1.5">
                <label :for="`${uid}-name`" class="text-ui text-ink-2">名称（必填）</label>
                <Input :id="`${uid}-name`" v-model="editor.form.name" name="name" required maxlength="300" class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11" placeholder="填写名称" />
              </div>
              <div v-if="editor.kind === 'entity'" class="min-w-0 space-y-1.5">
                <label :for="`${uid}-kind`" class="text-ui text-ink-2">类型</label>
                <select :id="`${uid}-kind`" v-model="editor.form.kind" name="kind" :class="selectClass"><option v-for="(label, value) in KIND_LABEL" :key="value" :value="value">{{ label }}</option></select>
              </div>
            </div>
            <div class="space-y-1.5">
              <label :for="`${uid}-intro`" class="text-ui text-ink-2">{{ editor.kind === 'character' ? '人物简介' : '一句话设定简介' }}</label>
              <Textarea :id="`${uid}-intro`" v-model="editor.form.intro" name="intro" rows="4" maxlength="100000" class="text-body sm:text-ui" :placeholder="editor.kind === 'character' ? '这个人是谁，有什么重要特征？' : '它是什么，在故事里有什么作用？'" />
            </div>
          </section>

          <section class="space-y-6 rounded-lg border border-line bg-paper p-5">
            <h3 class="text-head font-semibold text-ink">视觉与声音参考</h3>
            <div class="space-y-3">
              <h4 class="text-ui font-medium text-ink">视觉参考图</h4>
              <AssetPickerUpload :key="`${editor.key}-images`" mode="picker" kind="image" label="上传或选择参考图" :exclude-ids="cardModel.visualRefAssetIds" @select="addVisualRef" />
              <ul v-if="cardModel.visualRefAssetIds.length" aria-label="已选视觉参考图" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <li v-for="(id, index) in cardModel.visualRefAssetIds" :key="id" class="min-w-0 space-y-2">
                  <img v-if="!mediaErrors[id]" :src="assetContentHref(id)" :alt="assetNames[id] || `视觉参考图 ${index + 1}`" loading="lazy" class="aspect-square w-full rounded-md bg-side object-contain" @error="mediaErrors[id] = true" />
                  <p v-else class="rounded-md bg-side p-4 text-ui text-ink-2">参考图暂时无法预览，引用仍保留。</p>
                  <div class="flex min-w-0 items-center gap-2"><span class="min-w-0 flex-1 break-words text-meta text-ink-2">{{ assetNames[id] || `参考图 ${index + 1}` }}</span><Button type="button" variant="ghost" class="text-ui" :aria-label="`移除参考图 ${index + 1}`" @click="cardModel.visualRefAssetIds.splice(index, 1)">移除</Button></div>
                </li>
              </ul>
            </div>
            <div class="space-y-2">
              <label :for="`${uid}-appearance`" class="text-ui font-medium text-ink">外貌 / 材质硬约束</label>
              <p :id="`${uid}-appearance-help`" class="text-meta text-ink-2">写明绝对不能画错的特征（发色、服饰、材质、体态），将自动传给画图模型。</p>
              <Textarea :id="`${uid}-appearance`" v-model="cardModel.appearanceSpec" name="appearance" rows="5" maxlength="100000" class="text-body sm:text-ui" :aria-describedby="`${uid}-appearance-help`" placeholder="例如：左眼下有一颗痣，始终佩戴旧银耳环。" />
            </div>
            <div class="space-y-3">
              <h4 class="text-ui font-medium text-ink">声音参考（可选）</h4>
              <AssetPickerUpload :key="`${editor.key}-audio`" mode="picker" kind="audio" label="上传或选择声音参考" :exclude-ids="cardModel.voiceRefAssetIds" @select="addVoiceRef" />
              <ul v-if="cardModel.voiceRefAssetIds.length" aria-label="已选声音参考" class="space-y-4">
                <li v-for="(id, index) in cardModel.voiceRefAssetIds" :key="id" class="min-w-0 space-y-2">
                  <div class="flex items-center gap-2"><span class="min-w-0 flex-1 break-words text-ui text-ink-2">{{ assetNames[id] || `声音参考 ${index + 1}` }}</span><Button type="button" variant="ghost" class="text-ui" :aria-label="`移除声音参考 ${index + 1}`" @click="cardModel.voiceRefAssetIds.splice(index, 1)">移除</Button></div>
                  <audio controls preload="none" :src="assetContentHref(id)" :aria-label="`试听${assetNames[id] || `声音参考 ${index + 1}`}`" class="w-full min-w-0 max-w-full" @error="mediaErrors[id] = true" />
                  <p v-if="mediaErrors[id]" class="text-meta text-ink-2">音频暂时无法播放，引用仍保留。</p>
                </li>
              </ul>
            </div>
          </section>

          <section class="space-y-5 rounded-lg border border-line bg-paper p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="text-head font-semibold text-ink">补充笔记与关系</h3>
              <Button :id="`${uid}-add-note`" type="button" variant="outline" class="text-ui" @click="addNote"><Plus class="size-4" aria-hidden="true" />记一条笔记</Button>
            </div>
            <p v-if="!cardModel.notes.length" class="text-ui text-ink-2">记录性格、经历、关联线索，或暂时不采用的想法。</p>
            <div v-for="(note, index) in cardModel.notes" :key="note.key" class="space-y-3 rounded-md border border-line p-4">
              <div class="space-y-1.5"><label :for="`${uid}-note-${note.key}-title`" class="text-ui text-ink-2">标题</label><Input :id="`${uid}-note-${note.key}-title`" v-model="note.label" :name="`note-title-${index}`" maxlength="300" placeholder="这条笔记讲什么？" class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11" /></div>
              <div class="space-y-1.5"><label :for="`${uid}-note-${note.key}-text`" class="text-ui text-ink-2">内容</label><Textarea :id="`${uid}-note-${note.key}-text`" v-model="note.text" :name="`note-text-${index}`" rows="4" maxlength="100000" class="text-body sm:text-ui" /></div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label :for="`${uid}-note-${note.key}-wip`" class="flex min-h-11 cursor-pointer items-center gap-2 text-meta text-ink-2"><input :id="`${uid}-note-${note.key}-wip`" :checked="note.isWip" type="checkbox" class="size-4 accent-ink" @change="toggleWip(note, $event)" />标为废案（不导出）</label>
                <Badge v-if="note.extraBlocks.length" variant="outline" class="text-meta">含 {{ note.extraBlocks.length }} 项关联内容</Badge>
                <Button type="button" variant="ghost" class="text-ui" :aria-label="`移除笔记 ${note.label || index + 1}`" @click="removeNote(index)">移除</Button>
              </div>
            </div>
            <div v-if="editor.kind === 'entity' && editor.id" class="space-y-4 border-t border-line pt-5">
              <h4 class="text-ui font-semibold text-ink">空间与势力关系</h4>
              <p class="text-meta text-ink-2">关系单独保存。{{ dirty ? '请先保存上方修改，再调整关系。' : '从其他设定指向这里的关系，可到对应设定中修改。' }}</p>
              <p v-if="editor.relationLoading" role="status" class="text-ui text-ink-2">正在读取关系…</p>
              <ul v-else-if="editor.relations.length" class="space-y-2">
                <li v-for="relation in editor.relations" :key="relation.relationId" class="flex min-w-0 items-start gap-2">
                  <div class="min-w-0 flex-1 break-words py-2 text-ui text-ink-2"><p>{{ nameOf(relation.fromEntityId) }} · {{ RELATION_LABEL[relation.relation] }} · {{ nameOf(relation.toEntityId) }}</p><p v-if="relation.note" class="mt-1 text-meta">{{ relation.note }}</p></div>
                  <Button v-if="relation.fromEntityId === editor.id" type="button" variant="ghost" class="text-ui" :disabled="dirty || editor.uncertain || editor.relationPending" :aria-label="`移除${RELATION_LABEL[relation.relation]}${nameOf(relation.toEntityId)}的关系`" @click="changeRelation('remove', relation.toEntityId, relation.relation)">移除</Button>
                </li>
              </ul>
              <p v-else class="text-ui text-ink-2">还没有关系。</p>
              <div class="flex flex-wrap items-end gap-3">
                <div class="min-w-0 flex-1 space-y-1.5"><label :for="`${uid}-relation-kind`" class="text-ui text-ink-2">关系类型</label><select :id="`${uid}-relation-kind`" v-model="relationKind" :class="selectClass" :disabled="dirty || editor.uncertain || editor.relationPending"><option v-for="(label, value) in RELATION_LABEL" :key="value" :value="value">{{ label }}</option></select></div>
                <div class="min-w-0 flex-1 basis-40 space-y-1.5"><label :for="`${uid}-relation-target`" class="text-ui text-ink-2">目标实体</label><select :id="`${uid}-relation-target`" v-model="relationTarget" :class="selectClass" :disabled="dirty || editor.uncertain || editor.relationPending"><option value="">选择目标实体</option><option v-for="item in entityChoices" :key="item.entityId" :value="item.entityId">{{ item.name }} · {{ KIND_LABEL[item.kind] }}{{ !item.projectId ? ' · 跨作品' : '' }}</option></select></div>
                <Button type="button" variant="outline" class="text-ui" :disabled="dirty || editor.uncertain || editor.relationPending || !relationTarget" @click="changeRelation('add')">添加关系</Button>
              </div>
              <p v-if="editor.relationError" role="alert" class="text-ui text-brand">{{ editor.relationError }}</p>
              <Button v-if="editor.relationPending" type="button" variant="outline" class="text-ui" @click="changeRelation('add')">核对上次关系操作</Button>
              <Button v-else-if="editor.relationError" type="button" variant="ghost" class="text-ui" @click="loadRelations(editor)">重新读取关系</Button>
            </div>
            <p v-else-if="editor.kind === 'entity'" class="text-meta text-ink-2">保存这项设定后，可添加空间与势力关系。</p>
          </section>

          <details ref="more" class="min-w-0 rounded-lg border border-line bg-paper p-5">
            <summary class="min-h-11 cursor-pointer rounded-sm py-2 text-ui font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45">更多与导出选项</summary>
            <div class="mt-4 space-y-5">
              <template v-if="editor.kind === 'entity'">
                <div class="space-y-1.5">
                  <label :for="`${uid}-slug`" class="text-ui text-ink-2">导出代号</label>
                  <div class="flex flex-wrap items-center gap-2"><Input :id="`${uid}-slug`" v-model="editor.form.slug" name="slug" maxlength="64" pattern="[a-z][a-z0-9_\-]{0,63}" autocapitalize="none" :spellcheck="false" placeholder="例如 north-harbor" class="h-11 min-w-0 flex-1 basis-40 text-body sm:h-9 sm:text-ui coarse:h-11" :aria-describedby="`${uid}-slug-hint`" /><Button type="button" variant="outline" class="text-ui" :disabled="!editor.form.name.trim()" @click="editor.form.slug = generateSlug(editor.form.name, editor.form.kind)">自动生成</Button></div>
                  <p :id="`${uid}-slug-hint`" class="text-meta text-ink-2">以小写字母开头，可含数字、短横线或下划线，最多 64 个字符。</p>
                </div>
                <div class="space-y-1.5"><label :for="`${uid}-parent`" class="text-ui text-ink-2">上级实体</label><select :id="`${uid}-parent`" v-model="editor.form.parentEntityId" name="parentEntityId" :class="selectClass"><option value="">无上级实体</option><option v-if="editor.form.parentEntityId && !entityChoices.some(item => item.entityId === editor!.form.parentEntityId)" :value="editor.form.parentEntityId">{{ nameOf(editor.form.parentEntityId) }}</option><option v-for="item in entityChoices" :key="item.entityId" :value="item.entityId">{{ item.name }} · {{ KIND_LABEL[item.kind] }}</option></select></div>
              </template>
              <div class="space-y-3">
                <h4 class="text-ui font-medium text-ink">已有引用</h4>
                <p v-if="!references.length" class="text-ui text-ink-2">还没有关联引用。</p>
                <ul v-else class="space-y-4"><li v-for="(reference, index) in references" :key="`${refKey(reference.block)}-${index}`" class="space-y-1 break-words text-ui text-ink"><p>{{ referenceLabels[refKey(reference.block)] || '正在读取引用名称…' }}</p><p class="text-meta text-ink-2">{{ REFERENCE_KIND_LABEL[reference.block.kind] }} · 修订 {{ reference.block.revision }}{{ reference.entryLabel ? ` · ${reference.entryLabel}` : '' }}</p><blockquote v-if="reference.block.excerpt" class="whitespace-pre-wrap text-ui text-ink-2">{{ reference.block.excerpt }}</blockquote></li></ul>
              </div>
              <Button v-if="historyHref" as-child variant="outline" class="text-ui"><a :href="historyHref">查看完整历史修订</a></Button>
            </div>
          </details>
        </div>
      </form>
      <div v-else class="space-y-3 rounded-lg border border-line bg-paper p-5">
        <h2 class="text-head font-semibold text-ink">审阅角色与设定</h2>
        <p class="text-ui text-ink-2">从名单选择一项，直接修改档案、补充参考素材与笔记；也可以在这里新建。</p>
        <Button type="button" variant="outline" class="text-ui" @click="createItem">{{ tab === 'character' ? '新建角色' : '新建设定' }}</Button>
      </div>
    </section>
  </div>
</template>
