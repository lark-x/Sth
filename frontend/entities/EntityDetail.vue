<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, reactive, ref, useId, watch } from 'vue'
import { ArrowLeft, ArrowUp, ArrowDown, Pencil, Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import EntrySemantics from '../characters/EntrySemantics.vue'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import ReferencePicker from '../components/ReferencePicker.vue'
import { REFERENCE_KINDS, REFERENCE_KIND_LABEL, resolveReferenceCandidate, resolveReferenceLabel, type ReferenceValue } from '../api/references'
import { generateSlug } from '../lib/humanize'
import { LIBRARY } from '../library/library'
import { ENTITIES, beginEdit, cancelEdit, changeRelation, discardDraft, emptyDraft, fromEntity, keepMine, loadChoices, loadConflict, loadEntity, loadRelations, restorePendingWrites, saveDraft, saveEntity, takeTheirs } from './store'
import { KIND_LABEL, RELATION_LABEL, entityHref, type EntityBlock, type EntityDraft, type EntityEntry, type EntityKind, type RelationKind } from './types'

const props = defineProps<{ entityId?: string, isNew?: boolean, revision?: number, projectId?: string, kind?: EntityKind, q?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const key = props.entityId ?? 'new'
const ready = ref(false)
const historical = computed(() => props.revision !== undefined)
const current = computed(() => props.isNew ? null : ENTITIES.current?.entityId === props.entityId ? ENTITIES.current : null)
const editing = computed(() => !historical.value && (props.isNew || ENTITIES.editing === key))
const draft = reactive<EntityDraft>(emptyDraft(props.projectId, props.kind))
const uid = useId()
const moreSettingsOpen = ref(false)
const baseline = ref('')
const dirty = computed(() => !!ENTITIES.drafts[key])
const saveState = computed(() => ENTITIES.save[key])
const relation = reactive({ to: '', kind: 'related_to' as RelationKind, note: '' })
const selectClass = 'h-11 w-full min-w-0 rounded-md border border-input bg-paper px-3 text-base sm:text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11'
function reset() {
  const initial = current.value ? fromEntity(current.value) : emptyDraft(props.projectId, props.kind)
  baseline.value = JSON.stringify(initial)
  Object.assign(draft, JSON.parse(JSON.stringify(ENTITIES.drafts[key]?.value ?? initial)))
  moreSettingsOpen.value = Boolean(draft.slug || draft.parentEntityId || draft.attributes.length)
}
function revealInvalidSettings(event: Event) {
  // Open synchronously so native form validation can focus a field the author collapsed.
  const details = event.currentTarget as HTMLDetailsElement
  details.open = true
  moreSettingsOpen.value = true
}
// Keep picker state attached to its block across entry moves and block removals.
const editorKeys = new WeakMap<object, symbol>()
function editorKey(item: object) {
  let key = editorKeys.get(item)
  if (!key) { key = Symbol(); editorKeys.set(item, key) }
  return key
}
function referenceValue(block: EntityBlock): ReferenceValue {
  return { type: 'reference', kind: block.kind ?? 'source', id: block.id ?? '', revision: block.revision ?? 1,
    ...(block.excerpt !== undefined ? { excerpt: block.excerpt } : {}), ...(block.range ? { range: block.range } : {}) }
}
function updateReference(block: EntityBlock, value: ReferenceValue) {
  Object.assign(block, value)
  if (value.excerpt === undefined) delete block.excerpt
  if (value.range === undefined) delete block.range
}
const referenceKey = (block: EntityBlock) => JSON.stringify([block.kind, block.id, block.revision])
const referenceLabels = ref<Record<string, { title: string, href?: string }>>({})
const readReferences = computed(() => !ready.value || editing.value || ENTITIES.detailState !== 'ready' ? []
  : current.value?.entries.flatMap(entry => entry.blocks.filter(block => block.type === 'reference')) ?? [])
watch(readReferences, (blocks, _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  referenceLabels.value = {}
  for (const block of new Map(blocks.map(block => [referenceKey(block), block])).values()) {
    const key = referenceKey(block)
    const { kind, id, revision } = referenceValue(block)
    void Promise.all([resolveReferenceLabel(kind, id, revision),
      resolveReferenceCandidate(kind, id, revision).then(target => target.href).catch(() => undefined),
    ]).then(([title, href]) => { if (active) referenceLabels.value[key] = { title, href } })
  }
}, { immediate: true })
let live = true
onUnmounted(() => { live = false })
onMounted(async () => {
  await restorePendingWrites()
  if (!live) return
  if (!props.isNew) await loadEntity(key, props.revision)
  if (!live) return
  reset(); ready.value = true
  if (props.isNew) beginEdit(key)
  void loadChoices()
  if (!props.isNew) void loadRelations(key)
})
watch(draft, () => {
  if (!ready.value || !editing.value) return
  if (JSON.stringify(draft) === baseline.value && saveState.value !== 'saving' && saveState.value !== 'uncertain') discardDraft(key)
  else saveDraft(key, draft, current.value?.revision)
}, { deep: true })
function edit() { reset(); beginEdit(key) }
function cancel() { cancelEdit(key); reset() }
async function retry() { await loadEntity(key, props.revision); if (live) reset() }
async function save() {
  await saveEntity(key, draft)
  if (!dirty.value) reset()
}
function addEntry() { draft.entries.push({ label: '', blocks: [{ type: 'text', text: '' }] }) }
function addBlock(entry: EntityEntry, type: EntityBlock['type']) {
  entry.blocks.push(type === 'text' ? { type, text: '' } : type === 'reference' ? { type, kind: 'source', id: '', revision: 1 } : { type, assetId: '' })
}
function move(index: number, offset: number) {
  const item = draft.entries.splice(index, 1)[0]!
  draft.entries.splice(index + offset, 0, item)
}
const nameOf = (id: string) => ENTITIES.choices.find(e => e.entityId === id)?.name ?? id
async function addRelation() { if (await changeRelation(key, 'add', relation.to, relation.kind, relation.note)) { relation.to = ''; relation.note = '' } }
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex min-h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" as="a" :href="entityHref(undefined, { projectId, kind, q })" aria-label="返回实体列表" data-nav data-current="true" class="-ml-2 text-ink-2" @click.prevent="navigate(entityHref(undefined, { projectId, kind, q }))"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate">{{ isNew ? '新建实体' : current?.name ?? '设定实体' }}</h1>
      <span v-if="dirty && !historical" aria-label="未保存" class="size-1.5 flex-none rounded-full bg-brand" />
      <Button v-if="!editing && !historical && current" variant="ghost" :disabled="ENTITIES.relationBusy[key]" @click="edit"><Pencil class="size-4" />编辑</Button>
    </header>
    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-12 pt-4 sm:px-14">
        <p v-if="!ready || (!isNew && ENTITIES.detailState === 'loading')" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="!isNew && ENTITIES.detailState === 'error'"><p role="alert" class="text-ui text-brand">{{ ENTITIES.detailError }}</p><Button variant="ghost" @click="retry">重试</Button></div>
        <div v-else class="mx-auto max-w-[36em]">
          <p v-if="historical" class="mb-6 text-meta text-ink-3">历史修订 {{ revision }} · 只读</p>
          <form v-if="editing" aria-label="实体设定" class="space-y-5" @submit.prevent="save">
            <label class="block text-ui text-ink-2">名称<Input v-model="draft.name" required maxlength="300" class="mt-1.5" /></label>
            <label class="block text-ui text-ink-2">类型<select aria-label="类型" v-model="draft.kind" :class="selectClass" class="mt-1.5"><option v-for="(label, value) in KIND_LABEL" :key="value" :value="value">{{ label }}</option></select></label>
            <label v-if="isNew" class="block text-ui text-ink-2">所属作品<select aria-label="所属作品" v-model="draft.projectId" :class="selectClass" class="mt-1.5"><option value="">个人（跨作品使用）</option><option v-for="p in LIBRARY.projects" :key="p.projectId" :value="p.projectId">{{ p.title }}</option></select></label>
            <label class="block text-ui text-ink-2">简介<Textarea v-model="draft.summary" rows="4" class="mt-1.5" /></label>
            <details :open="moreSettingsOpen" class="min-w-0" @toggle="moreSettingsOpen = ($event.target as HTMLDetailsElement).open" @invalid.capture="revealInvalidSettings">
              <summary class="min-h-11 cursor-pointer rounded-sm py-3 text-ui text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/45">更多设置（导出代号、父实体与属性）</summary>
              <div class="space-y-5 pt-3">
                <div class="space-y-1.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label :for="`${uid}-slug`" class="text-ui text-ink-2">导出代号（可选）</label>
                    <Button type="button" variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-9 coarse:h-11" :disabled="!draft.name.trim()" @click="draft.slug = generateSlug(draft.name, draft.kind)">自动生成</Button>
                  </div>
                  <Input :id="`${uid}-slug`" v-model="draft.slug" pattern="[a-z][a-z0-9_\-]{0,63}" maxlength="64" autocapitalize="none" :spellcheck="false" placeholder="如 north-harbor" :aria-describedby="`${uid}-slug-hint`" />
                  <p :id="`${uid}-slug-hint`" class="text-meta text-ink-2">用于导出后识别和关联；以字母开头，可含数字、短横线或下划线。</p>
                </div>
                <label class="block text-ui text-ink-2">父实体<select aria-label="父实体" v-model="draft.parentEntityId" :class="selectClass" class="mt-1.5"><option value="">无</option><option v-for="e in ENTITIES.choices.filter(e => e.entityId !== key)" :key="e.entityId" :value="e.entityId">{{ e.name }}</option></select></label>
                <p v-if="ENTITIES.choicesError" role="alert" class="text-meta text-brand">{{ ENTITIES.choicesError }}<Button type="button" variant="ghost" @click="loadChoices">重新读取实体</Button></p>
                <fieldset class="space-y-3">
                  <legend class="text-cap font-semibold text-ink-3">属性</legend>
                  <div v-for="(a, i) in draft.attributes" :key="i" class="space-y-2" data-attribute>
                    <div class="flex items-end gap-2"><label class="min-w-0 flex-1 text-meta text-ink-2">属性键<Input v-model="a.key" required pattern="[a-zA-Z][a-zA-Z0-9_.\-]{0,63}" placeholder="如 material" class="mt-1" /></label><Button type="button" variant="ghost" aria-label="移除属性" @click="draft.attributes.splice(i, 1)"><X class="size-4" /></Button></div>
                    <div class="grid gap-2 sm:grid-cols-2"><label class="text-meta text-ink-2">值类型<select aria-label="值类型" v-model="a.type" :class="selectClass" class="mt-1"><option value="string">文本</option><option value="number">数字</option><option value="boolean">布尔值</option><option value="array">文本列表（每行一项）</option></select></label>
                      <label class="text-meta text-ink-2">属性值<select aria-label="属性值" v-if="a.type === 'boolean'" v-model="a.value" :class="selectClass" class="mt-1"><option value="false">否</option><option value="true">是</option></select><Textarea v-else-if="a.type === 'array'" v-model="a.value" rows="2" class="mt-1" /><Input v-else v-model="a.value" :type="a.type === 'number' ? 'number' : 'text'" step="any" class="mt-1" /></label></div>
                  </div>
                  <Button type="button" variant="ghost" :disabled="draft.attributes.length >= 32" @click="draft.attributes.push({ key: '', type: 'string', value: '' })">添加属性</Button>
                </fieldset>
              </div>
            </details>
            <fieldset class="space-y-5">
              <legend class="text-cap font-semibold text-ink-3">条目</legend>
              <p class="text-meta text-ink-2">按主题补充文字、图片、音频或引用，再选择用途与是否导出。</p>
              <div v-for="(entry, ei) in draft.entries" :key="editorKey(entry)" data-entry>
                <label class="block text-ui text-ink-2">条目标签<Input v-model="entry.label" class="mt-1.5" /></label>
                <EntrySemantics :entry="entry" editing @change="value => Object.assign(entry, value)" />
                <div v-for="(block, bi) in entry.blocks" :key="editorKey(block)" class="mb-3 flex items-start gap-2">
                  <label v-if="block.type === 'text'" class="min-w-0 flex-1 text-meta text-ink-2">文本<Textarea v-model="block.text" rows="3" class="mt-1" /></label>
                  <AssetPickerUpload v-else-if="block.type === 'image' || block.type === 'audio'" v-model="block.assetId" mode="single" :kind="block.type" class="min-w-0 flex-1" />
                  <ReferencePicker v-else :model-value="referenceValue(block)" :allowed-kinds="REFERENCE_KINDS" class="min-w-0 flex-1" @update:model-value="value => updateReference(block, value)" />
                  <Button type="button" variant="ghost" size="icon" aria-label="移除块" class="mt-5 flex-none" @click="entry.blocks.splice(bi, 1)"><X class="size-4" /></Button>
                </div>
                <div class="flex flex-wrap gap-1"><Button v-for="[type, label] in [['text', '文本'], ['image', '图片'], ['audio', '音频'], ['reference', '引用']]" :key="type" type="button" variant="ghost" size="sm" @click="addBlock(entry, type as EntityBlock['type'])">+ {{ label }}</Button></div>
                <div class="mt-2 flex flex-wrap gap-1"><Button type="button" variant="ghost" size="icon" aria-label="上移条目" :disabled="ei === 0" @click="move(ei, -1)"><ArrowUp class="size-4" /></Button><Button type="button" variant="ghost" size="icon" aria-label="下移条目" :disabled="ei === draft.entries.length - 1" @click="move(ei, 1)"><ArrowDown class="size-4" /></Button><Button type="button" variant="ghost" @click="draft.entries.splice(ei, 1)">移除条目</Button></div>
              </div>
              <Button type="button" variant="ghost" @click="addEntry"><Plus class="size-4" />添加条目</Button>
            </fieldset>
            <div v-if="saveState === 'conflict'" role="alert" class="text-ui text-ink-2">
              <p>这个实体在别处改过了。你的改动还在这里，没有丢。</p>
              <div class="mt-2 flex flex-wrap gap-1"><Button type="button" variant="ghost" :disabled="!ENTITIES.conflict[key]" @click="keepMine(key)">保留我的改动</Button><Button type="button" variant="ghost" :disabled="!ENTITIES.conflict[key]" @click="takeTheirs(key); reset()">改用最新版本</Button><Button v-if="!ENTITIES.conflict[key]" type="button" variant="ghost" @click="loadConflict(key)">重新读取</Button></div>
            </div>
            <p v-if="saveState === 'uncertain'" role="status" class="text-meta text-brand">保存结果未确认，再次保存会先核对回执。</p>
            <p v-else-if="ENTITIES.saveError[key]" role="alert" class="text-meta text-brand">{{ ENTITIES.saveError[key] }}</p>
            <div class="flex gap-2"><Button type="submit" variant="ghost" :disabled="!dirty || saveState === 'saving' || saveState === 'conflict'">{{ saveState === 'saving' ? '正在保存' : '保存' }}</Button><Button type="button" variant="ghost" :disabled="saveState === 'saving'" @click="cancel">取消</Button></div>
          </form>
          <template v-else-if="current">
            <p class="mb-6 text-meta text-ink-3">{{ KIND_LABEL[current.kind] }}<template v-if="current.slug"> · {{ current.slug }}</template></p>
            <p v-if="current.parentEntityId" class="mb-4 text-ui text-ink-2">父实体：{{ nameOf(current.parentEntityId) }}</p>
            <p class="whitespace-pre-wrap text-body text-ink">{{ current.summary || '还没有简介。' }}</p>
            <dl v-if="Object.keys(current.attributes ?? {}).length" class="mt-8 space-y-3"><div v-for="(value, attribute) in current.attributes" :key="attribute"><dt class="text-cap text-ink-3">{{ attribute }}</dt><dd class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ Array.isArray(value) ? value.join('、') : value }}</dd></div></dl>
            <section v-for="entry in current.entries" :key="entry.entryId" class="mt-8"><h2 class="text-cap font-semibold text-ink-3">{{ entry.label }}</h2><EntrySemantics :entry="entry" />
              <div class="mt-3 space-y-3">
                <template v-for="(block, bi) in entry.blocks" :key="bi">
                  <p v-if="block.type === 'text'" class="whitespace-pre-wrap text-body text-ink">{{ block.text }}</p>
                  <img v-else-if="block.type === 'image'" :src="`/api/web/assets/${encodeURIComponent(block.assetId!)}/content`" :alt="entry.label" class="max-w-full" />
                  <audio v-else-if="block.type === 'audio'" :src="`/api/web/assets/${encodeURIComponent(block.assetId!)}/content`" controls class="w-full" />
                  <div v-else class="break-words text-ui text-ink-2">
                    <p class="text-meta text-ink-3">引用{{ REFERENCE_KIND_LABEL[block.kind ?? 'source'] }} · 修订 {{ block.revision }}</p>
                    <a v-if="referenceLabels[referenceKey(block)]?.href" :href="referenceLabels[referenceKey(block)]?.href"
                      class="inline-block min-h-11 min-w-11 max-w-full break-words rounded-sm py-2 underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 sm:py-1 coarse:min-h-11">{{ referenceLabels[referenceKey(block)]?.title }}</a>
                    <p v-else class="mt-1">{{ referenceLabels[referenceKey(block)]?.title ?? '正在读取引用…' }}</p>
                    <p v-if="block.excerpt" class="mt-1 whitespace-pre-wrap">{{ block.excerpt }}</p>
                  </div>
                </template>
              </div>
            </section>
          </template>
          <section v-if="current" class="mt-10" aria-labelledby="relations-heading">
            <h2 id="relations-heading" class="text-cap font-semibold text-ink-3">关系{{ historical ? '（当前关系，不属于内容历史快照）' : '' }}</h2>
            <p class="mt-2 text-meta text-ink-2">{{ editing ? '保存或取消编辑后，可关联其他实体，说明位置、归属或用途。' : '关联其他实体，说明它们之间的位置、归属或用途。' }}</p>
            <p v-if="!ENTITIES.relations[key]?.length" class="mt-3 text-ui text-ink-3">还没有关系。</p>
            <ul class="mt-3 space-y-3"><li v-for="r in ENTITIES.relations[key]" :key="r.relationId" class="flex items-start gap-2" data-relation><div class="min-w-0 flex-1 break-words text-ui text-ink-2"><p>{{ nameOf(r.fromEntityId) }} · {{ RELATION_LABEL[r.relation] }} · {{ nameOf(r.toEntityId) }}</p><p v-if="r.note" class="mt-1 text-meta text-ink-3">{{ r.note }}</p></div><Button v-if="!historical && !editing && r.fromEntityId === key" variant="ghost" :disabled="ENTITIES.relationBusy[key]" @click="changeRelation(key, 'remove', r.toEntityId, r.relation)">移除关系</Button></li></ul>
            <form v-if="!historical && !editing" class="mt-4 space-y-3" aria-label="添加关系" @submit.prevent="addRelation">
              <label class="block text-ui text-ink-2">目标实体<select aria-label="目标实体" v-model="relation.to" required :class="selectClass" class="mt-1.5"><option value="">选择实体</option><option v-for="e in ENTITIES.choices.filter(e => e.entityId !== key)" :key="e.entityId" :value="e.entityId">{{ e.name }}</option></select></label>
              <label class="block text-ui text-ink-2">关系类型<select aria-label="关系类型" v-model="relation.kind" :class="selectClass" class="mt-1.5"><option v-for="(label, value) in RELATION_LABEL" :key="value" :value="value">{{ label }}</option></select></label>
              <label class="block text-ui text-ink-2">关系说明<Input v-model="relation.note" class="mt-1.5" /></label><Button type="submit" variant="ghost" :disabled="ENTITIES.relationBusy[key]">{{ ENTITIES.relationBusy[key] ? '正在保存关系' : '添加关系' }}</Button>
            </form>
            <p v-if="ENTITIES.relationError[key]" role="alert" class="mt-3 text-meta text-brand">{{ ENTITIES.relationError[key] }}</p>
          </section>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
