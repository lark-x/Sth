<script setup lang="ts">
// 作品页「人物与地点」工作区：统筹名单切换、继承校验、基本档案、参考素材、笔记关系与冲突解决。
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { useMediaQuery, createReusableTemplate } from '@vueuse/core'
import { ChevronLeftIcon as ChevronLeft, Bars3BottomLeftIcon as PanelLeft } from '@/components/icons/solar'
import { assetContentHref } from '../api/assets'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { useVisit } from '../layouts/visits'
import { useRouter, type BackOptions } from '../navigation/context'
import { workbenchHref } from '../router'
import { AtelierDisclosure, AtelierSelect } from '../components/atelier'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { readAsset, type AssetMetadata } from '../api/assets'
import { ApiError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import { all } from '../api/paginate'
import { getProjectInventory } from '../api/query-cache'
import { REFERENCE_KIND_LABEL, resolveReferenceLabel, type ReferenceValue } from '../api/references'
import type { Character } from '../characters/types'
import { KIND_LABEL, type Entity, type Relation, type RelationKind } from '../entities/types'
import { generateSlug } from '../lib/humanize'
import { addSimpleNote, cardModelToEntries, entriesToCardModel, type CardMediaModel } from '../projects/card-mapper'
import CastMediaSection from './CastMediaSection.vue'
import CastNotesRelationsSection from './CastNotesRelationsSection.vue'
import CastRosterSidebar from './CastRosterSidebar.vue'
import WorkbenchMobileHeader from './WorkbenchMobileHeader.vue'
import {
  acceptCastSaved, applyRelationError, castEditors, copyValue, createCastEditor, dirtyEditor, documentId,
  loadCastConflict, persistEditors, relationKey, resolveCastConflict, saveCastEditor,
  type CastDocument, type CastEditor, type CastKind,
} from './cast-store'

const props = defineProps<{ projectId: string; focusKind?: CastKind; focusId?: string }>()
const emit = defineEmits<{ nextStep: []; changed: [] }>()
const uid = useId()
const [DefineCastDetail, CastDetailPane] = createReusableTemplate()
const desktop = useMediaQuery('(min-width: 64rem)')
const teleportRoster = computed(() => desktop.value && STUDIO_SHELL.contextReady)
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
const failedSelection = ref<{ kind: CastKind; id: string }>()
const moreOpen = ref(false)
const mobileEditMode = ref(false)
const quickNoteTitle = ref('')
const quickNoteBody = ref('')
const quickNoteSaving = ref(false)
const relationKind = ref<RelationKind>('located_in')
const relationTarget = ref('')
const assetNames = reactive<Record<string, string>>({})
const mediaErrors = reactive<Record<string, boolean>>({})
const referenceLabels = reactive<Record<string, string>>({})
const entityNames = reactive<Record<string, string>>({})
let disposed = false, listSequence = 0, selectionSequence = 0

const editor = computed(() => castEditors[selectedKey.value])
const detailPane = ref<HTMLElement>()
useVisit(() => {
  const item = editor.value
  if (!detailShown.value || !item?.id || !item.document) return
  return { kind: item.kind, id: item.id, title: item.document.name, projectId: props.projectId }
}, detailPane)
const cardModel = computed(() => editor.value?.form.media)
const dirty = computed(() => (editor.value ? dirtyEditor(editor.value) : false))
const blocked = computed(() => Boolean(editor.value && (editor.value.write.saving || editor.value.write.conflict || editor.value.relationBusy)))
const status = computed(() => {
  const e = editor.value
  if (!e) return ''
  if (e.write.saving) return '正在保存…'
  if (e.write.uncertain) return '保存结果未确认 · 草稿已保留'
  if (e.write.conflict) return '版本已更新 · 你的改动已保留'
  if (dirty.value) return '有未保存修改'
  return e.document ? `已保存 · 修订 ${e.document.revision}` : '新建草稿 · 尚未保存'
})
const saveDisabled = computed(() => !editor.value || blocked.value || editor.value.relationPending || (!dirty.value && !editor.value.write.uncertain))
const heroPortrait = computed(() => cardModel.value?.visualRefAssetIds.find(id => !mediaErrors[id]))
const kindOptions = computed(() => Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })))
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
  return items
    .map(item => ({
      id: documentId(item),
      name: item.name,
      preview: 'entityId' in item ? item.summary : item.persona ?? item.description ?? '',
      kind: 'entityId' in item ? KIND_LABEL[item.kind] : '',
      personal: !item.projectId,
      portrait: item.entries?.find(e => e.role === 'visual_ref')?.blocks.find(b => b.type === 'image')?.assetId,
      missingVisual: !item.entries?.some(entry => entry.role === 'visual_ref' && entry.exportPolicy !== 'exclude' && entry.blocks.some(block => block.type === 'image')),
    }))
    .filter(item => !needle || `${item.name}\n${item.preview}\n${item.kind}`.toLocaleLowerCase().includes(needle))
})
const newDrafts = computed(() => Object.values(castEditors).filter(e => e.projectId === props.projectId && e.kind === tab.value && !e.id))
const entityChoices = computed(() => entities.value.filter(item => inScope(item) && item.entityId !== editor.value?.id))
const parentOptions = computed(() => {
  const currentId = editor.value?.form.parentEntityId
  const list = [{ value: '', label: '无上级实体' }]
  if (currentId && !entityChoices.value.some(item => item.entityId === currentId)) {
    list.push({ value: currentId, label: nameOf(currentId) })
  }
  for (const item of entityChoices.value) {
    list.push({ value: item.entityId, label: `${item.name} · ${KIND_LABEL[item.kind]}` })
  }
  return list
})
const references = computed(() => (cardModel.value ? entriesToCardModel(cardModelToEntries(cardModel.value)).references : []))
const refKey = (block: ReferenceValue) => JSON.stringify([block.kind, block.id, block.revision])
const historyHref = computed(() => (editor.value?.id ? `/${editor.value.kind === 'character' ? 'characters' : 'entities'}/${encodeURIComponent(editor.value.id)}` : ''))

function castHooks(target: CastEditor) {
  return {
    shouldContinue: (current: CastEditor) => !disposed && editor.value === current,
    onAccepted: (_current: CastEditor, saved: CastDocument) => {
      upsert(saved)
      if (!disposed && props.projectId === target.projectId) emit('changed')
    },
    onTakeLatest: (_current: CastEditor, latest: CastDocument) => {
      upsert(latest)
      focusPart('name')
      if (target.kind === 'entity') void loadRelations(target)
    },
  }
}

async function loadRoster() {
  const sequence = ++listSequence, projectId = props.projectId, personal = includePersonal.value
  listLoading.value = true
  listErrors.character = ''; listErrors.entity = ''
  const read = async <T extends CastDocument>(kind: CastKind) => {
    const scoped = await all<T>(`${kind}.list`, { projectId })
    const shared = personal ? (await all<T>(`${kind}.list`, {})).filter(item => !item.projectId) : []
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
  quickNoteTitle.value = ''
  quickNoteBody.value = ''
  mobileEditMode.value = !e.id || dirtyEditor(e) || Boolean(e.restored) || e.write.conflict || e.write.uncertain
  if (show && !desktop.value) focusPart('detail-title')
  if (e.kind === 'entity' && e.id) void loadRelations(e)
  if (e.write.conflict && !e.write.latest) void loadCastConflict(e, castHooks(e))
}

async function selectItem(kind: CastKind, id: string, show = true) {
  const cached = Object.values(castEditors).find(e => e.projectId === props.projectId && e.kind === kind && e.id === id)
  if (cached && (dirtyEditor(cached) || cached.write.saving || cached.write.conflict || cached.write.uncertain || cached.relationBusy || cached.relationPending)) {
    selectCached(cached, show)
    return
  }
  const sequence = ++selectionSequence, projectId = props.projectId
  tab.value = kind; selectedKey.value = ''; detailShown.value = show; detailLoading.value = true; detailError.value = ''
  failedSelection.value = { kind, id }
  try {
    const item = await invoke<CastDocument>(`${kind}.read`, { [kind === 'character' ? 'characterId' : 'entityId']: id })
    if (disposed || sequence !== selectionSequence || projectId !== props.projectId) return
    if (item.projectId && item.projectId !== projectId) {
      const inventory = await getProjectInventory(projectId)
      if (disposed || sequence !== selectionSequence || projectId !== props.projectId) return
      const inProject = kind === 'character' ? inventory.characters.some(c => c.characterId === id) : inventory.entities.some(e => e.entityId === id)
      if (!inProject) throw new Error('这项内容属于其他作品，请回到所属作品查看。')
    }
    if (!item.projectId) includePersonal.value = true
    upsert(item)
    selectCached(createCastEditor(props.projectId, kind, item), show)
  } catch (error) {
    if (!disposed && sequence === selectionSequence) detailError.value = error instanceof ApiError ? describe(error) : (error as Error).message
  } finally { if (!disposed && sequence === selectionSequence) detailLoading.value = false }
}

function createItem() {
  selectCached(createCastEditor(props.projectId, tab.value))
  persistEditors()
  focusPart('name')
}

function switchTab(kind: CastKind) {
  if (tab.value === kind) return
  selectionSequence++; tab.value = kind; query.value = ''; selectedKey.value = ''
  detailShown.value = false; detailLoading.value = false; detailError.value = ''
}

const { navigate, back, navDirection, skipNextTransition } = useRouter()
const mobileTransition = computed(() => {
  if (skipNextTransition.value) return ''
  return navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
function onBeforeLeave(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
}
function onEnter(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = false
    el.removeAttribute('aria-hidden')
  }
}

function openItem(kind: CastKind, id: string) {
  if (desktop.value) return selectItem(kind, id)
  navigate(workbenchHref(props.projectId, 'cast', { resourceKind: kind, resourceId: id }), { transition: 'push' })
}

function openCached(item: CastEditor) {
  if (item.id && !desktop.value) openItem(item.kind, item.id)
  else selectCached(item)
}

function backToList(opts?: BackOptions) {
  if (props.focusId) back(workbenchHref(props.projectId, 'cast'), opts)
  else detailShown.value = false
}

function revert() {
  const e = editor.value
  if (!e || blocked.value || e.write.uncertain || e.relationPending) return
  e.form = copyValue(e.base); e.write.error = ''; persistEditors(); focusPart('name')
}

async function save() {
  const e = editor.value
  if (!e || saveDisabled.value) return
  if (!e.form.name.trim()) { e.write.error = '请填写名称。'; focusPart('name'); return }
  if (e.kind === 'entity' && e.form.slug && !/^[a-z][a-z0-9_-]{0,63}$/.test(e.form.slug)) {
    e.write.error = '导出代号应以小写字母开头，可含数字、短横线或下划线，最多 64 个字符。'
    moreOpen.value = true
    focusPart('slug'); return
  }
  const ok = await saveCastEditor(e, castHooks(e))
  if (ok && e.kind === 'entity' && e.id && !disposed) void loadRelations(e)
}

function keepMine() {
  const e = editor.value
  if (!e) return
  void resolveCastConflict(e, true, castHooks(e)).then(ok => {
    if (ok && e.kind === 'entity' && e.id && !disposed) void loadRelations(e)
  })
}

function takeLatest() {
  if (editor.value) void resolveCastConflict(editor.value, false, castHooks(editor.value))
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

async function saveQuickNote() {
  const e = editor.value
  const model = cardModel.value
  if (!e || !model || blocked.value || quickNoteSaving.value || !quickNoteBody.value.trim()) return
  const note = addSimpleNote(model)
  note.label = quickNoteTitle.value.trim() || '随手笔记'
  note.text = quickNoteBody.value.trim()
  model.notes.push(note)
  quickNoteSaving.value = true
  try {
    const ok = await saveCastEditor(e, castHooks(e))
    if (ok && !disposed) {
      quickNoteTitle.value = ''
      quickNoteBody.value = ''
    }
  } finally {
    if (!disposed) quickNoteSaving.value = false
  }
}

function toggleWip(note: CardMediaModel['notes'][number], checked: boolean) {
  note.isWip = checked
  if (note.isWip) note.exportPolicy = 'exclude'
  else if (note.exportPolicy === 'exclude') delete note.exportPolicy
}

const nameOf = (id: string) => entities.value.find(item => item.entityId === id)?.name || entityNames[id] || '正在读取设定名称…'

async function loadRelations(e: CastEditor) {
  if (!e.id || e.relationLoading) return
  e.relationLoading = true; e.relationError = ''
  e.relationPending = Boolean(loggedPending(relationKey(e)))
  try {
    e.relations = await all<Relation>('entity.relation.list', { entityId: e.id, direction: 'both' })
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
  if (!e?.id || e.kind !== 'entity' || blocked.value || e.write.uncertain || (dirty.value && !e.relationPending)) return
  const key = relationKey(e), pending = loggedPending(key)
  if (!pending && !toEntityId) { e.relationError = '请选择目标实体。'; focusPart('relation-target'); return }
  e.relationBusy = true; e.relationError = ''; persistEditors()
  try {
    const sent = copyValue(e.form)
    const { result } = await onceLogged<{ entity: Entity }>(key, pending, pending?.operationId ?? `entity.relation.${action}`,
      pending?.input ?? { fromEntityId: e.id, toEntityId, relation, expectedRevision: e.document!.revision })
    acceptCastSaved(e, result.entity, dirtyEditor(e) ? undefined : sent)
    e.relationPending = false
    if (!disposed && editor.value === e) relationTarget.value = ''
    await loadRelations(e)
  } catch (error) {
    applyRelationError(e, error, action, toEntityId, relation)
  } finally { e.relationBusy = false; persistEditors() }
}

function composingEnter(event: KeyboardEvent) { if (event.isComposing && event.key === 'Enter') event.preventDefault() }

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
  if (kind && id) await selectItem(kind, id)
  else if (!projectChanged && previous?.[2] && !desktop.value) {
    selectionSequence++
    detailLoading.value = false
    detailShown.value = false
  }
  else if (projectChanged) {
    const draft = Object.values(castEditors).find(e => e.projectId === projectId && (dirtyEditor(e) || !e.id || e.write.uncertain || e.write.conflict || e.relationPending))
    if (draft) selectCached(draft, false)
  }
}, { immediate: true })
watch(() => editor.value?.key, () => { moreOpen.value = false })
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
watch(
  [desktop, detailShown],
  ([isDesktop, shown]) => {
    STUDIO_SHELL.mobileChromeMode = !isDesktop && shown ? 'contextual' : 'tabs'
  },
  { immediate: true, flush: 'sync' },
)
onBeforeUnmount(() => {
  disposed = true; selectionSequence++; listSequence++; persistEditors()
  STUDIO_SHELL.mobileChromeMode = 'tabs'
})
</script>

<template>
  <div class="flex min-h-0 flex-1 overflow-hidden bg-paper text-ink">
    <Teleport v-if="teleportRoster" to="#studio-context-slot">
      <CastRosterSidebar
        v-model:query="query"
        v-model:include-personal="includePersonal"
        :uid="uid"
        :project-id="projectId"
        :detail-shown="detailShown"
        :embedded="true"
        :tab="tab"
        :counts="counts"
        :nodes="nodes"
        :roster="roster"
        :new-drafts="newDrafts"
        :selected-key="selectedKey"
        :active-editor-id="editor?.id"
        :active-editor-kind="editor?.kind"
        :list-loading="listLoading"
        :list-error="listErrors[tab]"
        :media-errors="mediaErrors"
        @switch-tab="switchTab"
        @create-item="createItem"
        @select-cached="openCached"
        @select-item="openItem"
        @reload-roster="loadRoster"
      />
    </Teleport>

    <DefineCastDetail>
    <section
      ref="detailPane"
      class="scroll-sth min-h-0 min-w-0 flex-1 overflow-y-auto bg-paper"
      aria-label="角色与设定工作台"
    >
      <header v-if="!desktop" class="mobile-header sticky top-0 z-10 bg-paper">
        <Button type="button" variant="ghost" size="icon" aria-label="返回列表"
          class="size-11 rounded-full bg-paper shadow-(--mobile-tool-shadow) sm:size-11" @click="backToList()">
          <ChevronLeft class="size-6" aria-hidden="true" />
        </Button>
        <h1 class="mobile-title">{{ tab === 'character' ? '人物' : '地点与设定' }}</h1>
      </header>
      <div class="mx-auto max-w-4xl space-y-6 px-5 py-4 pb-12 sm:px-10 sm:py-10 lg:space-y-8">
        <div v-if="desktop && !STUDIO_SHELL.sidebarOpen" class="flex items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" class="rounded-lg text-meta" @click="STUDIO_SHELL.openSidebar()">
            <PanelLeft class="size-3.5" aria-hidden="true" />展开人物名录
          </Button>
        </div>
        <p v-if="detailLoading" role="status" class="py-8 text-ui text-ink-2">正在读取内容…</p>
        <div v-else-if="detailError" class="space-y-3 rounded-2xl bg-side p-5">
          <p role="alert" class="text-ui text-brand">{{ detailError }}</p>
          <Button v-if="failedSelection" type="button" variant="outline" size="sm" class="min-h-11 rounded-lg text-ui sm:min-h-8" @click="selectItem(failedSelection.kind, failedSelection.id)">重新读取内容</Button>
        </div>

        <div v-else-if="!desktop && editor && cardModel && !mobileEditMode" data-cast-mobile-readonly class="space-y-6">
          <header class="flex items-start gap-4">
            <img
              v-if="heroPortrait"
              :src="assetContentHref(heroPortrait)"
              alt=""
              class="size-20 shrink-0 rounded-2xl border border-line object-cover shadow-xs"
              @error="mediaErrors[heroPortrait] = true"
            />
            <span
              v-else
              aria-hidden="true"
              class="flex size-20 shrink-0 items-center justify-center rounded-2xl bg-side text-title font-bold text-accent-brand"
            >
              {{ (editor.form.name || (editor.kind === 'character' ? '角' : '设')).slice(0, 1) }}
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <h2 :id="`${uid}-detail-title`" tabindex="-1" class="break-words text-title font-bold tracking-[-0.025em] text-ink outline-none">{{ editor.form.name }}</h2>
              <p class="text-meta text-ink-3">
                {{ editor.kind === 'entity' ? KIND_LABEL[editor.form.kind] : '人物' }}
                <template v-if="editor.document"> · 修订 {{ editor.document.revision }}</template>
              </p>
              <p v-if="editor.document && !editor.document.projectId" class="text-meta text-ink-3">跨作品共享</p>
            </div>
          </header>

          <section class="rounded-2xl bg-side/65 p-4">
            <p class="whitespace-pre-wrap break-words text-body leading-relaxed text-ink">
              {{ editor.form.intro.trim() || '还没有填写简介。' }}
            </p>
          </section>

          <section v-if="cardModel.visualRefAssetIds.length" class="space-y-2.5" aria-label="视觉参考">
            <h3 class="mobile-section px-1">视觉参考</h3>
            <div class="grid grid-cols-3 gap-2.5">
              <img
                v-for="assetId in cardModel.visualRefAssetIds"
                :key="assetId"
                :src="assetContentHref(assetId)"
                :alt="assetNames[assetId] || '参考图'"
                loading="lazy"
                class="aspect-square w-full rounded-xl border border-line bg-side object-cover"
              />
            </div>
          </section>

          <section v-if="cardModel.notes.length" class="space-y-2.5" aria-label="已有笔记">
            <h3 class="mobile-section px-1">笔记</h3>
            <div class="ios-group ios-list overflow-hidden">
              <article v-for="note in cardModel.notes" :key="note.key" class="space-y-1 px-4 py-3">
                <h4 class="text-row font-semibold text-ink">{{ note.label || '随手笔记' }}</h4>
                <p class="whitespace-pre-wrap break-words text-ui text-ink-2">{{ note.text }}</p>
              </article>
            </div>
          </section>

          <section class="space-y-3 rounded-2xl bg-side/70 p-4" aria-label="追加随手笔记">
            <h3 class="text-row font-semibold text-ink">追加一条随手笔记</h3>
            <Input v-model="quickNoteTitle" maxlength="160" placeholder="标题（可选）" class="rounded-xl bg-paper text-field" />
            <Textarea v-model="quickNoteBody" rows="3" maxlength="8000" placeholder="记下灵感、台词或细节…" class="rounded-xl bg-paper text-field" />
            <div class="flex items-center justify-between gap-2">
              <p v-if="editor.write.error" role="alert" class="text-meta text-brand">{{ editor.write.error }}</p>
              <span v-else />
              <Button type="button" size="sm" class="min-h-10 rounded-full px-4 font-medium" :disabled="quickNoteSaving || blocked || !quickNoteBody.trim()" @click="saveQuickNote">
                {{ quickNoteSaving ? '保存中…' : '保存笔记' }}
              </Button>
            </div>
          </section>

          <div class="space-y-3 rounded-2xl border border-dashed border-line bg-side/40 p-4 text-center">
            <p class="text-meta text-ink-2">人物关系图谱、音频参考与导出代号建议在电脑端维护。</p>
            <div class="flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" size="sm" class="min-h-10 rounded-full px-4 text-ui" @click="mobileEditMode = true">完整编辑</Button>
              <Button v-if="historyHref" as-child variant="ghost" size="sm" class="min-h-10 rounded-full px-4 text-ui">
                <a :href="historyHref" @click.prevent="navigate(historyHref, { transition: 'push' })">历史修订</a>
              </Button>
            </div>
          </div>
        </div>

        <form v-else-if="editor && cardModel" :key="editor.key" aria-label="编辑角色与设定" class="min-w-0 space-y-7" @submit.prevent="save" @keydown="composingEnter">
          <section class="space-y-5">
            <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div class="flex min-w-0 flex-1 items-center gap-4 sm:gap-5">
                <img
                  v-if="heroPortrait"
                  :src="assetContentHref(heroPortrait)"
                  alt=""
                  class="size-20 shrink-0 rounded-2xl border border-line object-cover shadow-xs sm:size-24"
                  @error="mediaErrors[heroPortrait] = true"
                />
                <span
                  v-else
                  aria-hidden="true"
                  class="flex size-20 shrink-0 items-center justify-center rounded-2xl bg-side text-title font-bold text-accent-brand sm:size-24"
                >
                  {{ (editor.form.name || (editor.kind === 'character' ? '角' : '设')).slice(0, 1) }}
                </span>

                <div class="min-w-0 flex-1 space-y-1">
                  <label :for="`${uid}-name`" class="sr-only">名称（必填）</label>
                  <Input
                    :id="`${uid}-name`"
                    v-model="editor.form.name"
                    name="name"
                    required
                    maxlength="300"
                    :placeholder="editor.kind === 'character' ? '输入角色名称' : '输入设定名称'"
                    class="h-auto min-h-11 rounded-none border-0 bg-transparent px-0 py-0 text-title font-bold tracking-[-0.025em] text-ink shadow-none focus-visible:ring-0"
                  />
                  <p role="status" class="text-meta font-medium" :class="dirty || editor.write.uncertain || editor.write.conflict ? 'text-brand' : 'text-ink-3'">{{ status }}</p>
                  <p v-if="editor.document && !editor.document.projectId" class="text-meta text-ink-3">跨作品共享 · 修改同步应用于关联作品</p>
                  <p v-else-if="editor.document?.projectId && editor.document.projectId !== projectId" class="text-meta text-ink-3">继承自所属作品</p>
                </div>
              </div>

              <div v-if="desktop && (dirty || editor.write.saving || editor.write.uncertain)" class="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <Button v-if="dirty" type="button" variant="ghost" size="sm" class="min-h-8 rounded-lg text-ui" :disabled="blocked || editor.write.uncertain || editor.relationPending" @click="revert">还原</Button>
                <Button type="submit" :variant="dirty || editor.write.uncertain ? 'default' : 'outline'" size="sm" class="min-h-8 rounded-lg px-4 font-semibold text-ui" :disabled="saveDisabled">{{ editor.write.saving ? '正在保存…' : '保存修改' }}</Button>
              </div>
              <Button v-else-if="!desktop && editor.id && !dirty && !editor.write.saving && !editor.write.uncertain && !editor.write.conflict" type="button" variant="ghost" size="sm" class="min-h-10 self-end rounded-full text-meta text-ink-2" @click="mobileEditMode = false">收起编辑</Button>
            </header>

            <div v-if="editor.restored" role="status" class="flex flex-wrap items-center gap-2 rounded-xl bg-side px-3.5 py-2.5 text-ui text-ink-2">
              <span>{{ editor.write.conflict ? '已恢复未保存草稿，基础修订已过期。你的输入仍保留。' : '已恢复上次未保存的草稿。' }}</span>
              <Button type="button" variant="ghost" size="sm" class="min-h-11 sm:min-h-8" @click="revert">丢弃本地草稿</Button>
            </div>
            <p v-if="editor.write.error" role="alert" class="text-ui text-brand">{{ editor.write.error }}</p>

            <div :inert="blocked" class="space-y-4 border-t border-line pt-5">
              <div v-if="editor.kind === 'entity'" class="flex flex-wrap items-center justify-between gap-3 pb-1">
                <label :for="`${uid}-kind`" class="text-meta font-medium text-ink-2">设定类型</label>
                <div class="w-full sm:w-52">
                  <AtelierSelect :id="`${uid}-kind`" v-model="editor.form.kind" :options="kindOptions" aria-label="设定类型" />
                </div>
              </div>
              <div class="space-y-1.5">
                <label :for="`${uid}-intro`" class="block text-meta font-medium text-ink-2">{{ editor.kind === 'character' ? '人物简介' : '一句话设定简介' }}</label>
                <Textarea :id="`${uid}-intro`" v-model="editor.form.intro" name="intro" rows="3" maxlength="100000" class="rounded-none border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0" :placeholder="editor.kind === 'character' ? '这个人是谁，有什么重要特征？' : '它是什么，在故事里有什么作用？'" />
              </div>
            </div>
          </section>

          <div v-if="editor.write.conflict" role="alert" class="space-y-3 rounded-2xl border border-brand/40 bg-side p-5">
            <p class="text-ui text-ink">这项内容已在别处更新{{ editor.write.latest ? `到修订 ${editor.write.latest.revision}` : '' }}。你的改动仍保留在这里。</p>
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" class="h-auto min-h-11 whitespace-normal rounded-full text-ui" :disabled="!editor.write.latest || editor.write.saving" @click="keepMine">保留我的改动（以新版为基线再保存）</Button>
              <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" :disabled="!editor.write.latest || editor.write.saving" @click="takeLatest">改用最新版本</Button>
              <Button v-if="!editor.write.latest" type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" :disabled="editor.write.readingLatest" @click="loadCastConflict(editor, castHooks(editor))">{{ editor.write.readingLatest ? '正在读取…' : '重新读取最新版本' }}</Button>
            </div>
          </div>

          <div :inert="blocked" class="min-w-0 space-y-6">
            <CastMediaSection :uid="uid" :editor-key="editor.key" :card-model="cardModel" :asset-names="assetNames" :media-errors="mediaErrors" @add-visual-ref="addVisualRef" @add-voice-ref="addVoiceRef" />
            <CastNotesRelationsSection v-model:relation-kind="relationKind" v-model:relation-target="relationTarget" :uid="uid" :editor="editor" :card-model="cardModel" :dirty="dirty" :entity-choices="entityChoices" :name-of="nameOf" @add-note="addNote" @remove-note="removeNote" @toggle-wip="toggleWip" @change-relation="changeRelation" @reload-relations="loadRelations" />

            <AtelierDisclosure v-model:open="moreOpen" title="更多与导出选项" class="border-t border-line pt-4">
              <div class="space-y-5 pt-2">
                <template v-if="editor.kind === 'entity'">
                  <div class="space-y-1.5">
                    <label :for="`${uid}-slug`" class="block text-meta font-medium text-ink-2">导出代号</label>
                    <div class="flex flex-wrap items-center gap-2">
                      <Input :id="`${uid}-slug`" v-model="editor.form.slug" name="slug" maxlength="64" pattern="[a-z][a-z0-9_\-]{0,63}" autocapitalize="none" :spellcheck="false" placeholder="例如 north-harbor" class="h-11 min-w-0 flex-1 basis-40 rounded-lg sm:h-9 coarse:h-11" :aria-describedby="`${uid}-slug-hint`" />
                      <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg text-ui sm:min-h-8" :disabled="!editor.form.name.trim()" @click="editor.form.slug = generateSlug(editor.form.name, editor.form.kind)">自动生成</Button>
                    </div>
                    <p :id="`${uid}-slug-hint`" class="text-meta text-ink-3">以小写字母开头，可含数字、短横线或下划线，最多 64 个字符。</p>
                  </div>
                  <div class="space-y-1.5">
                    <label :for="`${uid}-parent`" class="block text-meta font-medium text-ink-2">上级实体</label>
                    <AtelierSelect :id="`${uid}-parent`" v-model="editor.form.parentEntityId" :options="parentOptions" aria-label="上级实体" />
                  </div>
                </template>
                <div class="space-y-3">
                  <h4 class="text-ui font-medium text-ink">已有引用</h4>
                  <p v-if="!references.length" class="text-ui text-ink-2">还没有关联引用。</p>
                  <ul v-else class="space-y-4">
                    <li v-for="(reference, index) in references" :key="`${refKey(reference.block)}-${index}`" class="space-y-1 break-words text-ui text-ink">
                      <p>{{ referenceLabels[refKey(reference.block)] || '正在读取引用名称…' }}</p>
                      <p class="text-meta text-ink-3">{{ REFERENCE_KIND_LABEL[reference.block.kind] }} · 修订 {{ reference.block.revision }}{{ reference.entryLabel ? ` · ${reference.entryLabel}` : '' }}</p>
                      <blockquote v-if="reference.block.excerpt" class="whitespace-pre-wrap text-ui text-ink-2">{{ reference.block.excerpt }}</blockquote>
                    </li>
                  </ul>
                </div>
                <Button v-if="historyHref" as-child variant="outline" size="sm" class="min-h-11 rounded-lg text-ui sm:min-h-8"><a :href="historyHref" @click.prevent="navigate(historyHref, { transition: 'push' })">查看完整历史修订</a></Button>
              </div>
            </AtelierDisclosure>
          </div>
          <div
            v-if="!desktop && mobileEditMode && (dirty || editor.write.saving || editor.write.uncertain)"
            class="sticky bottom-0 z-20 -mx-5 flex items-center justify-end gap-2 border-t border-line bg-paper px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
          >
            <Button v-if="dirty" type="button" variant="ghost" size="sm" class="min-h-11 rounded-full px-4 text-ui" :disabled="blocked || editor.write.uncertain || editor.relationPending" @click="revert">还原</Button>
            <Button type="submit" size="sm" class="min-h-11 rounded-full px-5 font-semibold text-ui" :disabled="saveDisabled">{{ editor.write.saving ? '正在保存…' : '保存修改' }}</Button>
          </div>
        </form>
        <div v-else class="space-y-3 px-6 py-16 text-center">
          <h2 class="text-head font-semibold tracking-tight text-ink">审阅角色与设定</h2>
          <p class="text-ui text-ink-2">从左侧名单选择一项，直接修改档案或新建条目。</p>
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg text-ui sm:min-h-8" @click="createItem">{{ tab === 'character' ? '新建角色' : '新建设定' }}</Button>
        </div>
      </div>
    </section>
    </DefineCastDetail>

    <CastDetailPane v-if="desktop" />
    <div v-else class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
      <Transition :name="mobileTransition" @before-leave="onBeforeLeave" @enter="onEnter">
        <div v-if="!detailShown" key="cast-list" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
          <WorkbenchMobileHeader :project-id="projectId" step="cast" />
          <CastRosterSidebar
            v-model:query="query"
            v-model:include-personal="includePersonal"
            :uid="uid"
            :project-id="projectId"
            :detail-shown="false"
            :embedded="false"
            :tab="tab"
            :counts="counts"
            :nodes="nodes"
            :roster="roster"
            :new-drafts="newDrafts"
            :selected-key="selectedKey"
            :active-editor-id="editor?.id"
            :active-editor-kind="editor?.kind"
            :list-loading="listLoading"
            :list-error="listErrors[tab]"
            :media-errors="mediaErrors"
            @switch-tab="switchTab"
            @create-item="createItem"
            @select-cached="openCached"
            @select-item="openItem"
            @reload-roster="loadRoster"
          />
        </div>
        <CastDetailPane v-else key="cast-detail" />
      </Transition>
    </div>
  </div>
</template>
