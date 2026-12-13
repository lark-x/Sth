<script setup lang="ts">
// 作品页「人物与地点」工作区：统筹名单切换、继承校验、基本档案、参考素材、笔记关系与冲突解决。
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ArrowLeft, PanelLeft } from '@lucide/vue'
import { assetContentHref } from '../api/assets'
import { STUDIO_SHELL } from '../layouts/studio-state'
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
import {
  acceptCastSaved, applyRelationError, castEditors, copyValue, createCastEditor, dirtyEditor, documentId,
  loadCastConflict, persistEditors, relationKey, resolveCastConflict, saveCastEditor,
  type CastDocument, type CastEditor, type CastKind,
} from './cast-store'

const props = defineProps<{ projectId: string; focusKind?: CastKind; focusId?: string }>()
const emit = defineEmits<{ nextStep: []; changed: [] }>()
const uid = useId()
const desktop = useMediaQuery('(min-width: 64rem)')
const teleportRoster = computed(() => desktop.value && STUDIO_SHELL.sidebarOpen && STUDIO_SHELL.contextReady)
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
const selectClass = 'h-11 w-full min-w-0 rounded-xl border border-line bg-side px-3 text-body text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 sm:h-9 sm:text-ui coarse:h-11'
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
  if (show) focusPart('detail-title')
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

function backToList() { detailShown.value = false; focusPart('search') }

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
    if (more.value) more.value.open = true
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

function toggleWip(note: CardMediaModel['notes'][number], event: Event) {
  note.isWip = (event.target as HTMLInputElement).checked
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
function revealInvalid(event: Event) { if (more.value?.contains(event.target as Node)) more.value.open = true }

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
    const draft = Object.values(castEditors).find(e => e.projectId === projectId && (dirtyEditor(e) || !e.id || e.write.uncertain || e.write.conflict || e.relationPending))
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
onBeforeUnmount(() => {
  disposed = true; selectionSequence++; listSequence++; persistEditors()
})
</script>

<template>
  <div class="flex min-h-0 flex-1 overflow-hidden bg-canvas text-ink">
    <Teleport to="#studio-context-slot" :disabled="!teleportRoster">
      <CastRosterSidebar
        v-model:query="query"
        v-model:include-personal="includePersonal"
        :uid="uid"
        :project-id="projectId"
        :detail-shown="detailShown"
        :embedded="teleportRoster"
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
        @select-cached="selectCached"
        @select-item="selectItem"
        @reload-roster="loadRoster"
      />
    </Teleport>

    <section class="scroll-sth min-h-0 min-w-0 flex-1 overflow-y-auto bg-canvas" aria-label="角色与设定工作台" :class="detailShown ? 'block' : 'hidden lg:block'">
      <div class="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-24 sm:px-8 sm:py-8">
        <div class="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full text-ui lg:hidden" @click="backToList">
            <ArrowLeft class="size-4" aria-hidden="true" />返回列表
          </Button>
          <Button v-if="desktop && !STUDIO_SHELL.sidebarOpen" type="button" variant="ghost" size="sm" class="atelier-pill rounded-full text-meta" @click="STUDIO_SHELL.openSidebar()">
            <PanelLeft class="size-3.5" aria-hidden="true" />展开人物名录
          </Button>
        </div>
        <p v-if="detailLoading" role="status" class="py-8 text-ui text-ink-2">正在读取内容…</p>
        <div v-else-if="detailError" class="atelier-card space-y-3 rounded-3xl p-5">
          <p role="alert" class="text-ui text-brand">{{ detailError }}</p>
          <Button v-if="failedSelection" type="button" variant="outline" size="sm" class="rounded-full text-ui" @click="selectItem(failedSelection.kind, failedSelection.id)">重新读取内容</Button>
        </div>

        <form v-else-if="editor && cardModel" :key="editor.key" aria-label="编辑角色与设定" class="min-w-0 space-y-5" @submit.prevent="save" @keydown="composingEnter" @invalid.capture="revealInvalid">
          <header class="atelier-card flex flex-wrap items-center gap-5 rounded-3xl p-5 sm:p-6">
            <img
              v-if="heroPortrait"
              :src="assetContentHref(heroPortrait)"
              alt=""
              class="h-28 w-22 shrink-0 rounded-2xl border border-line object-cover shadow-xs sm:h-32 sm:w-26"
              @error="mediaErrors[heroPortrait] = true"
            />
            <span
              v-else
              aria-hidden="true"
              class="atelier-inset flex h-28 w-22 shrink-0 items-center justify-center rounded-2xl text-title font-bold text-primary sm:h-32 sm:w-26"
            >
              {{ (editor.form.name || (editor.kind === 'character' ? '角' : '设')).slice(0, 1) }}
            </span>

            <div class="min-w-0 flex-1 space-y-1.5">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <h2 :id="`${uid}-detail-title`" tabindex="-1" class="break-words text-title font-bold tracking-tight text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30">
                    {{ editor.form.name || (editor.kind === 'character' ? '新建角色' : '新建设定') }}
                  </h2>
                  <p role="status" class="mt-0.5 text-meta font-medium" :class="dirty || editor.write.uncertain || editor.write.conflict ? 'text-brand' : 'text-ink-3'">{{ status }}</p>
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" class="rounded-full text-ui" :disabled="!dirty || blocked || editor.write.uncertain || editor.relationPending" @click="revert">还原</Button>
                  <Button type="submit" variant="default" size="sm" class="rounded-full px-4 font-semibold text-ui" :disabled="saveDisabled">{{ editor.write.saving ? '正在保存…' : '保存修改' }}</Button>
                </div>
              </div>
              <p v-if="editor.form.intro" class="line-clamp-2 text-ui text-ink-2">{{ editor.form.intro }}</p>
              <div v-if="editor.restored" role="status" class="mt-2 flex flex-wrap items-center gap-2 text-ui text-ink-2">
                <span>{{ editor.write.conflict ? '已恢复未保存草稿，基础修订已过期。你的输入仍保留。' : '已恢复上次未保存的草稿。' }}</span>
                <Button type="button" variant="ghost" size="sm" @click="revert">丢弃本地草稿</Button>
              </div>
              <p v-if="editor.document && !editor.document.projectId" class="text-meta text-ink-3">跨作品内容 · 修改会用于所有引用它的作品</p>
              <p v-else-if="editor.document?.projectId && editor.document.projectId !== projectId" class="text-meta text-ink-3">继承或引用自所属作品 · 修改将同步更新原作品条目</p>
              <p v-if="editor.write.error" role="alert" class="text-ui text-brand">{{ editor.write.error }}</p>
            </div>
          </header>

          <div v-if="editor.write.conflict" role="alert" class="atelier-card space-y-3 rounded-3xl border-brand/40 p-5">
            <p class="text-ui text-ink">这项内容已在别处更新{{ editor.write.latest ? `到修订 ${editor.write.latest.revision}` : '' }}。你的改动仍保留在这里。</p>
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" class="h-auto min-h-11 whitespace-normal rounded-full text-ui" :disabled="!editor.write.latest || editor.write.saving" @click="keepMine">保留我的改动（以新版为基线再保存）</Button>
              <Button type="button" variant="ghost" size="sm" class="rounded-full text-ui" :disabled="!editor.write.latest || editor.write.saving" @click="takeLatest">改用最新版本</Button>
              <Button v-if="!editor.write.latest" type="button" variant="outline" size="sm" class="rounded-full text-ui" :disabled="editor.write.readingLatest" @click="loadCastConflict(editor, castHooks(editor))">{{ editor.write.readingLatest ? '正在读取…' : '重新读取最新版本' }}</Button>
            </div>
          </div>

          <div :inert="blocked" class="min-w-0 space-y-5">
            <section class="atelier-card space-y-4 rounded-3xl p-5 sm:p-6">
              <h3 class="text-head font-semibold tracking-tight text-ink">基本档案</h3>
              <div class="grid min-w-0 gap-4" :class="editor.kind === 'entity' ? 'sm:grid-cols-2' : ''">
                <div class="min-w-0 space-y-1.5">
                  <label :for="`${uid}-name`" class="block text-meta font-medium text-ink-2">名称（必填）</label>
                  <Input :id="`${uid}-name`" v-model="editor.form.name" name="name" required maxlength="300" class="h-11 rounded-xl bg-side text-body sm:h-9 sm:text-ui coarse:h-11" placeholder="填写名称" />
                </div>
                <div v-if="editor.kind === 'entity'" class="min-w-0 space-y-1.5">
                  <label :for="`${uid}-kind`" class="block text-meta font-medium text-ink-2">类型</label>
                  <select :id="`${uid}-kind`" v-model="editor.form.kind" name="kind" :class="selectClass">
                    <option v-for="(label, value) in KIND_LABEL" :key="value" :value="value">{{ label }}</option>
                  </select>
                </div>
              </div>
              <div class="atelier-inset space-y-1.5 rounded-2xl p-4 transition focus-within:bg-paper focus-within:ring-2 focus-within:ring-ring/25">
                <label :for="`${uid}-intro`" class="block text-meta font-medium text-ink-2">{{ editor.kind === 'character' ? '人物简介' : '一句话设定简介' }}</label>
                <Textarea :id="`${uid}-intro`" v-model="editor.form.intro" name="intro" rows="4" maxlength="100000" class="border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0 sm:text-ui" :placeholder="editor.kind === 'character' ? '这个人是谁，有什么重要特征？' : '它是什么，在故事里有什么作用？'" />
              </div>
            </section>

            <CastMediaSection :uid="uid" :editor-key="editor.key" :card-model="cardModel" :asset-names="assetNames" :media-errors="mediaErrors" @add-visual-ref="addVisualRef" @add-voice-ref="addVoiceRef" />
            <CastNotesRelationsSection v-model:relation-kind="relationKind" v-model:relation-target="relationTarget" :uid="uid" :editor="editor" :card-model="cardModel" :dirty="dirty" :select-class="selectClass" :entity-choices="entityChoices" :name-of="nameOf" @add-note="addNote" @remove-note="removeNote" @toggle-wip="toggleWip" @change-relation="changeRelation" @reload-relations="loadRelations" />

            <details ref="more" class="atelier-card min-w-0 rounded-3xl p-5 sm:p-6">
              <summary class="min-h-11 cursor-pointer rounded-sm py-1 text-ui font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30">更多与导出选项</summary>
              <div class="mt-4 space-y-5">
                <template v-if="editor.kind === 'entity'">
                  <div class="space-y-1.5">
                    <label :for="`${uid}-slug`" class="block text-meta font-medium text-ink-2">导出代号</label>
                    <div class="flex flex-wrap items-center gap-2">
                      <Input :id="`${uid}-slug`" v-model="editor.form.slug" name="slug" maxlength="64" pattern="[a-z][a-z0-9_\-]{0,63}" autocapitalize="none" :spellcheck="false" placeholder="例如 north-harbor" class="h-11 min-w-0 flex-1 basis-40 rounded-xl text-body sm:h-9 sm:text-ui coarse:h-11" :aria-describedby="`${uid}-slug-hint`" />
                      <Button type="button" variant="outline" size="sm" class="rounded-full text-ui" :disabled="!editor.form.name.trim()" @click="editor.form.slug = generateSlug(editor.form.name, editor.form.kind)">自动生成</Button>
                    </div>
                    <p :id="`${uid}-slug-hint`" class="text-meta text-ink-3">以小写字母开头，可含数字、短横线或下划线，最多 64 个字符。</p>
                  </div>
                  <div class="space-y-1.5">
                    <label :for="`${uid}-parent`" class="block text-meta font-medium text-ink-2">上级实体</label>
                    <select :id="`${uid}-parent`" v-model="editor.form.parentEntityId" name="parentEntityId" :class="selectClass">
                      <option value="">无上级实体</option>
                      <option v-if="editor.form.parentEntityId && !entityChoices.some(item => item.entityId === editor!.form.parentEntityId)" :value="editor.form.parentEntityId">{{ nameOf(editor.form.parentEntityId) }}</option>
                      <option v-for="item in entityChoices" :key="item.entityId" :value="item.entityId">{{ item.name }} · {{ KIND_LABEL[item.kind] }}</option>
                    </select>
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
                <Button v-if="historyHref" as-child variant="outline" size="sm" class="rounded-full text-ui"><a :href="historyHref">查看完整历史修订</a></Button>
              </div>
            </details>
          </div>
        </form>
        <div v-else class="atelier-card space-y-3 rounded-3xl px-6 py-12 text-center">
          <h2 class="text-head font-semibold tracking-tight text-ink">审阅角色与设定</h2>
          <p class="text-ui text-ink-2">从左侧名单选择一项，直接修改档案、补充参考素材与笔记；也可以新建一条。</p>
          <Button type="button" variant="outline" size="sm" class="rounded-full text-ui" @click="createItem">{{ tab === 'character' ? '新建角色' : '新建设定' }}</Button>
        </div>
      </div>
    </section>
  </div>
</template>
