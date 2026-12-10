<script setup lang="ts">
import { replaceCreatedRoute } from '../router'
import { computed, inject, reactive, ref, watch } from 'vue'
import { ArrowLeft, Pencil, Plus } from '@lucide/vue'
import EntrySemantics from './EntrySemantics.vue'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import ReferencePicker from '../components/ReferencePicker.vue'
import { REFERENCE_KIND_LABEL, resolveReferenceCandidate, resolveReferenceLabel, type ReferenceValue } from '../api/references'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CHARACTERS, beginEdit, cancelEdit, discardDraft, displayName, draftOf, keepMine, loadCharacter, markDirty, restorePendingWrites, saveCharacter, saveDraft, takeTheirs } from './store'
import type { CharacterBlock, CharacterEntry, CharacterRef } from './types'

const props = defineProps<{ characterId?: string, revision?: number, projectId?: string, isNew?: boolean }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })

const isNew = computed(() => props.isNew === true)
const current = computed(() => isNew.value ? null : CHARACTERS.current)
const restored = ref(false)
const state = computed(() => !restored.value ? 'loading' : isNew.value ? 'ready' : CHARACTERS.detailState)
// URL 带 revision 参数即视为历史快照，只读。不与 current.revision 比较：读历史修订后两者本就相等。
const historical = computed(() => props.revision !== undefined)
const editing = computed(() => !historical.value && (isNew.value || CHARACTERS.editing === props.characterId))

// 本地草稿：编辑期间不直接改 store 里的当前角色
const draft = reactive({
  name: '',
  persona: '',
  entries: [] as CharacterEntry[],
})

const draftKey = () => (isNew.value ? 'new' : props.characterId ?? 'new')
const referenceKinds: CharacterRef['kind'][] = ['source', 'scene', 'draft', 'diary', 'character', 'judgment']
// Stateful pickers must follow their block when an earlier block or entry is removed.
const editorKeys = new WeakMap<object, symbol>()
function editorKey(item: object) {
  let key = editorKeys.get(item)
  if (!key) { key = Symbol(); editorKeys.set(item, key) }
  return key
}
function referenceValue(block: CharacterBlock): CharacterRef {
  return { type: 'reference', kind: block.kind ?? 'source', id: block.id ?? '', revision: block.revision ?? 1,
    ...(block.excerpt !== undefined ? { excerpt: block.excerpt } : {}), ...(block.range ? { range: block.range } : {}) }
}
function markBlockDirty() {
  markDirty(props.characterId ?? 'new')
  // Picking the already selected asset/reference must not leave an unsaved warning.
  if (unchanged.value) discardDraft(draftKey())
}
function updateReference(block: CharacterBlock, value: ReferenceValue) {
  if (value.kind === 'entity') return
  Object.assign(block, value)
  // Changing the target or excerpt must also clear stale quote offsets.
  if (value.excerpt === undefined) delete block.excerpt
  if (value.range === undefined) delete block.range
  markBlockDirty()
}
const referenceKey = (block: CharacterBlock) => JSON.stringify([block.kind, block.id, block.revision])
const referenceLabels = ref<Record<string, { title: string, href?: string }>>({})
const readReferences = computed(() => editing.value || state.value !== 'ready' ? []
  : current.value?.entries.flatMap(entry => entry.blocks.filter(block => block.type === 'reference')) ?? [])
watch(readReferences, (blocks, _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  referenceLabels.value = {}
  for (const block of new Map(blocks.map(block => [referenceKey(block), block])).values()) {
    const key = referenceKey(block)
    const { kind, id, revision } = referenceValue(block)
    // Both helpers share the same cached request; href always pins the resolved revision.
    void Promise.all([resolveReferenceLabel(kind, id, revision),
      resolveReferenceCandidate(kind, id, revision).then(target => target.href).catch(() => undefined),
    ]).then(([title, href]) => { if (active) referenceLabels.value[key] = { title, href } })
  }
}, { immediate: true })

function resetDraft() {
  // 之前离页/切换留下的草稿优先恢复：未保存的输入不能因为换页就丢
  const stored = draftOf(draftKey())
  if (stored) {
    draft.name = stored.name
    draft.persona = stored.persona
    draft.entries = stored.entries.map(e => ({ ...e, blocks: e.blocks.map(b => ({ ...b })) }))
    return
  }
  if (isNew.value) {
    draft.name = ''
    draft.persona = ''
    draft.entries = []
    return
  }
  const c = current.value
  if (!c) return
  draft.name = c.authorName ?? ''
  draft.persona = c.persona ?? c.description ?? ''
  draft.entries = c.entries.map(e => ({ ...e, blocks: e.blocks.map(b => ({ ...b })) }))
}

/** 输入变化立即持久到 store 草稿；草稿与服务器一致（或无改动）时不留快照 */
watch(draft, () => {
  if (!editing.value) return
  if (unchanged.value) { discardDraft(draftKey()); return }
  saveDraft(draftKey(), {
    name: draft.name,
    persona: draft.persona,
    entries: draft.entries.map(e => ({ ...e, blocks: e.blocks.map(b => ({ ...b })) })),
  })
}, { deep: true })

watch(() => [props.characterId, props.revision, isNew.value] as [string | undefined, number | undefined, boolean], async ([characterId, revision], _, onCleanup) => {
  let liveRoute = true
  restored.value = false
  onCleanup(() => { liveRoute = false })
  await restorePendingWrites()
  if (!liveRoute) return
  restored.value = true
  if (isNew.value) {
    beginEdit('new')
    resetDraft()
    return
  }
  if (!characterId) return
  if (CHARACTERS.editing !== characterId || revision !== undefined) cancelEdit()
  // 组件自己的失效检查：store 的序号只管「最后一次调用」，组件若在请求完成前已换到
  // 另一个角色（但角色数变化触发的重渲染复用同一序号），迟到的结果不得重置草稿
  const target = characterId
  try {
    await loadCharacter(target, revision)
    if (!liveRoute) return
    resetDraft()
  } catch { /* 错误状态由模板展示 */ }
}, { immediate: true })

let savingSnapshot: symbol | null = null
watch(() => current.value, () => { if (savingSnapshot === null && !editing.value) resetDraft() })

function addEntry() {
  draft.entries.push({ label: '', blocks: [{ type: 'text', text: '' }] })
  markDirty(props.characterId ?? 'new')
}
function addBlock(entry: CharacterEntry, type: CharacterBlock['type']) {
  const block: CharacterBlock = type === 'text' ? { type: 'text', text: '' }
    : type === 'image' ? { type: 'image', assetId: '' }
    : type === 'audio' ? { type: 'audio', assetId: '' }
    : { type: 'reference', kind: 'source', id: '', revision: 1 }
  entry.blocks.push(block)
  markDirty(props.characterId ?? 'new')
}
function removeBlock(entry: CharacterEntry, index: number) {
  entry.blocks.splice(index, 1)
  markDirty(props.characterId ?? 'new')
}
function removeEntry(index: number) {
  draft.entries.splice(index, 1)
  markDirty(props.characterId ?? 'new')
}

const dirty = computed(() => CHARACTERS.dirty[props.characterId ?? 'new'])
const saveState = computed(() => CHARACTERS.save[props.characterId ?? 'new'])
const conflict = computed(() => CHARACTERS.conflict[props.characterId ?? 'new'])

const unchanged = computed(() => {
  if (isNew.value) return !draft.name.trim() && !draft.persona.trim() && !draft.entries.length
  const c = current.value
  if (!c) return true
  return draft.name === (c.authorName ?? '')
    && draft.persona === (c.persona ?? c.description ?? '')
    && JSON.stringify(draft.entries) === JSON.stringify(c.entries)
})

function draftInput() {
  return {
    name: draft.name,
    persona: draft.persona,
    entries: draft.entries.map(entry => ({ ...entry, blocks: entry.blocks.map(block => ({ ...block })) })),
    ...(isNew.value && props.projectId ? { projectId: props.projectId } : {}),
  }
}
async function save() {
  const key = isNew.value ? 'new' : props.characterId!
  const input = draftInput()
  const sent = JSON.stringify(input)
  const attempt = savingSnapshot = Symbol()
  try {
    const result = await saveCharacter(key, input, isNew.value ? undefined : current.value?.revision)
    if (!result) return
    if (JSON.stringify(draftInput()) !== sent) {
      saveDraft(result.characterId, { name: draft.name, persona: draft.persona, entries: draft.entries.map(e => ({ ...e, blocks: e.blocks.map(b => ({ ...b })) })) })
      // 迟到结果只推进服务器版本，不覆盖请求期间形成的新草稿
      beginEdit(result.characterId)
      markDirty(result.characterId)
    }
    if (isNew.value) replaceCreatedRoute('characters', result.characterId)
  } finally {
    if (savingSnapshot === attempt) savingSnapshot = null
  }
}

function assetHref(block: CharacterBlock) {
  return block.assetId ? `/api/web/assets/${block.assetId}/content` : ''
}

function backHref() {
  return props.projectId ? `/characters?projectId=${encodeURIComponent(props.projectId)}` : '/characters'
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回角色列表" class="-ml-2 flex-none text-ink-2" as="a" :href="backHref()" data-nav data-current="true" @click.prevent="navigate(backHref())"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">
        {{ isNew ? '新建角色' : displayName(current) }}
      </h1>
      <span v-if="historical" class="flex-none text-meta text-ink-3">历史修订 {{ props.revision }} · 只读</span>
      <Button v-else-if="!editing && current && state === 'ready'" variant="ghost" size="sm" class="h-11 flex-none text-ui text-ink-2 sm:h-8" @click="beginEdit(current.characterId)"><Pencil class="size-4" />编辑</Button>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-10 pt-4 sm:px-14">
        <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="state === 'error'" class="text-ui text-ink-2">
          <p>角色没有读出来。</p>
          <p class="mt-1 text-meta text-ink-3">{{ CHARACTERS.detailError }}</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadCharacter(props.characterId!, props.revision)">重试</Button>
        </div>

        <template v-else-if="editing">
          <div class="mx-auto max-w-[36em] space-y-5">
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">名称</span>
              <Input v-model="draft.name" placeholder="未命名角色" class="h-11 text-base sm:h-9 sm:text-ui" @input="markDirty(props.characterId ?? 'new')" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">人物简介</span>
              <Textarea v-model="draft.persona" rows="4" class="text-base leading-relaxed sm:text-ui" @input="markDirty(props.characterId ?? 'new')" />
            </label>

            <div>
              <div class="mb-2 flex items-center justify-between">
                <span class="text-ui text-ink-2">条目</span>
                <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" @click="addEntry"><Plus class="size-4" />添加条目</Button>
              </div>
              <div v-for="(entry, ei) in draft.entries" :key="editorKey(entry)" class="mb-6" data-entry>
                <div class="mb-2 flex items-center gap-2">
                  <Input v-model="entry.label" placeholder="条目标签" class="h-11 flex-1 text-base sm:h-9 sm:text-ui" @input="markDirty(props.characterId ?? 'new')" />
                  <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" @click="removeEntry(ei)">移除</Button>
                </div>
                <EntrySemantics :entry="entry" editing @change="value => { Object.assign(entry, value); markDirty(props.characterId ?? 'new') }" />
                <div v-for="(block, bi) in entry.blocks" :key="editorKey(block)" class="mb-3 flex items-start gap-2">
                  <template v-if="block.type === 'text'">
                    <Textarea v-model="block.text" rows="2" class="min-w-0 flex-1 text-base leading-relaxed sm:text-ui" @input="markDirty(props.characterId ?? 'new')" />
                  </template>
                  <template v-else-if="block.type === 'image' || block.type === 'audio'">
                    <AssetPickerUpload v-model="block.assetId" mode="single" :kind="block.type" class="min-w-0 flex-1" @update:model-value="markBlockDirty" />
                  </template>
                  <template v-else>
                    <ReferencePicker :model-value="referenceValue(block)" :allowed-kinds="referenceKinds" class="min-w-0 flex-1" @update:model-value="value => updateReference(block, value)" />
                  </template>
                  <Button variant="ghost" size="icon-sm" aria-label="移除块" class="h-11 w-11 flex-none text-ink-2 sm:h-9 sm:w-9" @click="removeBlock(entry, bi)">×</Button>
                </div>
                <div class="flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" class="h-11 text-meta text-ink-2 sm:h-8" @click="addBlock(entry, 'text')">+ 文本</Button>
                  <Button variant="ghost" size="sm" class="h-11 text-meta text-ink-2 sm:h-8" @click="addBlock(entry, 'image')">+ 图片</Button>
                  <Button variant="ghost" size="sm" class="h-11 text-meta text-ink-2 sm:h-8" @click="addBlock(entry, 'audio')">+ 音频</Button>
                  <Button variant="ghost" size="sm" class="h-11 text-meta text-ink-2 sm:h-8" @click="addBlock(entry, 'reference')">+ 引用</Button>
                </div>
              </div>
            </div>

            <div v-if="saveState === 'conflict'" role="alert" class="text-ui text-ink-2">
              <p>这个角色在别处改过了<template v-if="conflict">，最新是修订 {{ conflict.revision }}</template>。你的改动还在这里，没有丢。</p>
              <div class="mt-2 flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" class="text-ink" :disabled="!conflict" @click="keepMine(props.characterId!)">保留我的改动</Button>
                <Button variant="ghost" size="sm" class="text-ink-2" :disabled="!conflict" @click="takeTheirs(props.characterId!); resetDraft()">改用最新版本</Button>
              </div>
            </div>
            <p v-else-if="saveState === 'uncertain' || saveState === 'error'" role="status" class="text-meta text-brand">{{ saveState === 'uncertain' ? '保存结果未确认，稍后再试' : '没有保存' }}</p>

            <div class="flex gap-2">
              <Button variant="ghost" class="h-11 sm:h-9" :disabled="unchanged || saveState === 'saving' || saveState === 'conflict'" @click="save">{{ saveState === 'saving' ? '正在保存' : '保存' }}</Button>
              <Button variant="ghost" class="h-11 sm:h-9" @click="cancelEdit(props.characterId ?? 'new'); resetDraft()">取消</Button>
            </div>
          </div>
        </template>

        <template v-else-if="current">
          <div class="mx-auto max-w-[36em]">
            <p v-if="current.persona ?? current.description" class="whitespace-pre-wrap text-body text-ink">{{ current.persona ?? current.description }}</p>
            <p v-else class="text-body text-ink-3">还没有人物简介。</p>

            <div v-if="current.entries.length" class="mt-10 space-y-8">
              <section v-for="entry in current.entries" :key="entry.entryId" class="border-t border-line pt-5">
                <h3 class="text-head font-semibold">{{ entry.label }}</h3>
                <EntrySemantics :entry="entry" />
                <div class="mt-3 space-y-3">
                  <template v-for="(block, bi) in entry.blocks" :key="bi">
                    <p v-if="block.type === 'text'" class="whitespace-pre-wrap text-body text-ink">{{ block.text }}</p>
                    <img v-else-if="block.type === 'image' && block.assetId" :src="assetHref(block)" :alt="entry.label" class="max-w-full rounded-md" />
                    <audio v-else-if="block.type === 'audio' && block.assetId" :src="assetHref(block)" controls class="w-full" />
                    <div v-else-if="block.type === 'reference'" class="break-words text-ui text-ink-2">
                      <p class="text-meta text-ink-3">引用{{ REFERENCE_KIND_LABEL[block.kind ?? 'source'] }} · 修订 {{ block.revision }}</p>
                      <a v-if="referenceLabels[referenceKey(block)]?.href" :href="referenceLabels[referenceKey(block)]?.href"
                        class="inline-block min-h-11 min-w-11 max-w-full break-words rounded-sm py-2 underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 sm:py-1 coarse:min-h-11">{{ referenceLabels[referenceKey(block)]?.title }}</a>
                      <p v-else class="mt-1">{{ referenceLabels[referenceKey(block)]?.title ?? '正在读取引用…' }}</p>
                      <p v-if="block.excerpt" class="mt-1 whitespace-pre-wrap">{{ block.excerpt }}</p>
                    </div>
                  </template>
                </div>
              </section>
            </div>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
