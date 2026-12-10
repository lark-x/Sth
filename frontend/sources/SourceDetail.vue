<script setup lang="ts">
import { replaceCreatedRoute } from '../router'
import { computed, inject, reactive, ref, watch } from 'vue'
import { ArrowLeft, Pencil } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { LIBRARY } from '../library/library'
import { KIND_LABEL, SOURCES, beginEdit, cancelEdit, discardDraft, draftOf, keepMine, loadBacklinks, loadConflict, loadHistory, loadImpact, loadSource, markDirty, restoreLocalDraft, restorePendingWrites, saveDraft, saveSource, takeTheirs } from './store'
import type { SourceKind } from './types'
import DocumentExport from '../export/DocumentExport.vue'

const props = defineProps<{ sourceId?: string, revision?: number, projectId?: string, kind?: SourceKind, q?: string, isNew?: boolean }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })

const isNew = computed(() => props.isNew === true)
const current = computed(() => isNew.value ? null : SOURCES.current)
const restored = ref(false)
const state = computed(() => !restored.value ? 'loading' : isNew.value ? 'ready' : SOURCES.detailState)
// URL 带 revision 参数即视为历史快照，只读。不与 current.revision 比较：读历史修订后两者本就相等。
const historical = computed(() => props.revision !== undefined)
const editing = computed(() => !historical.value && (isNew.value || SOURCES.editing === props.sourceId))

const draft = reactive({
  kind: 'setting' as SourceKind,
  title: '',
  body: '',
  origin: '',
  projectIds: [] as string[],
})
const restoredLocal = ref(false)

const draftKey = () => (isNew.value ? 'new' : props.sourceId ?? 'new')

function resetDraft() {
  // 之前离页/切换留下的草稿优先恢复：未保存的输入不能因为换页就丢
  const stored = draftOf(draftKey())
  if (stored) {
    draft.kind = stored.kind
    draft.title = stored.title
    draft.body = stored.body
    draft.origin = stored.origin
    draft.projectIds = [...stored.projectIds]
    return
  }
  // sessionStorage 里的手机本地草稿（被杀进程后恢复）
  const baseRevision = isNew.value ? 0 : current.value?.revision ?? 0
  const local = restoreLocalDraft(draftKey(), baseRevision)
  if (local) {
    draft.kind = local.kind
    draft.title = local.title
    draft.body = local.body
    draft.origin = local.origin
    draft.projectIds = [...local.projectIds]
    restoredLocal.value = true
    return
  }
  restoredLocal.value = false
  if (isNew.value) {
    draft.kind = 'setting'
    draft.title = ''
    draft.body = ''
    draft.origin = ''
    draft.projectIds = props.projectId ? [props.projectId] : []
    return
  }
  const s = current.value
  if (!s) return
  draft.kind = s.kind
  draft.title = s.title
  draft.body = s.body
  draft.origin = s.origin ?? ''
  draft.projectIds = [...s.projectIds]
}

/** 输入变化立即持久到 store 草稿；草稿与服务器一致（或无改动）时不留快照 */
watch(draft, () => {
  if (!editing.value) return
  if (unchanged.value) { discardDraft(draftKey()); return }
  saveDraft(draftKey(), { kind: draft.kind, title: draft.title, body: draft.body, origin: draft.origin, projectIds: [...draft.projectIds] })
}, { deep: true })

watch(() => [props.sourceId, props.revision, isNew.value] as [string | undefined, number | undefined, boolean], async ([sourceId, revision], _, onCleanup) => {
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
  if (!sourceId) return
  if (SOURCES.editing !== sourceId || revision !== undefined) cancelEdit()
  // 与 CharacterDetail 同理：失效后不得重置草稿，也不得为旧目标启动辅助加载
  const target = sourceId
  const live = () => liveRoute && props.sourceId === target && props.revision === revision && !isNew.value
  try {
    await loadSource(target, revision)
    if (!live()) return
    resetDraft()
    void loadHistory(target).catch(() => { /* 辅助信息失败不阻塞正文 */ })
    void loadBacklinks(target).catch(() => { /* 辅助信息失败不阻塞正文 */ })
    void loadImpact(target).catch(() => { /* 辅助信息失败不阻塞正文 */ })
  } catch { /* 错误状态由模板展示 */ }
}, { immediate: true })

let savingSnapshot: symbol | null = null
watch(() => current.value, () => { if (savingSnapshot === null && !editing.value) resetDraft() })

const dirty = computed(() => SOURCES.dirty[props.sourceId ?? 'new'])
const saveState = computed(() => SOURCES.save[props.sourceId ?? 'new'])
const conflict = computed(() => SOURCES.conflict[props.sourceId ?? 'new'])

const unchanged = computed(() => {
  if (isNew.value) return !draft.title.trim() && !draft.body.trim()
  const s = current.value
  if (!s) return true
  return draft.kind === s.kind
    && draft.title === s.title
    && draft.body === s.body
    && draft.origin === (s.origin ?? '')
    && JSON.stringify([...draft.projectIds].sort()) === JSON.stringify([...s.projectIds].sort())
})

function draftInput(): { kind: SourceKind, title: string, body: string, origin?: string | null, projectIds: string[] } {
  const input: { kind: SourceKind, title: string, body: string, origin?: string | null, projectIds: string[] } = {
    kind: draft.kind,
    title: draft.title,
    body: draft.body,
    projectIds: [...draft.projectIds],
  }
  // source.create 不接受 origin: null；修订时传 null 表示清除
  if (isNew.value) {
    if (draft.origin) input.origin = draft.origin
  } else {
    input.origin = draft.origin || null
  }
  return input
}
async function save() {
  const key = isNew.value ? 'new' : props.sourceId!
  const input = draftInput()
  const sent = JSON.stringify(input)
  const attempt = savingSnapshot = Symbol()
  try {
    const result = await saveSource(key, input, isNew.value ? undefined : current.value?.revision)
    if (!result) return
    restoredLocal.value = false
    if (JSON.stringify(draftInput()) !== sent) {
      saveDraft(result.sourceId, { kind: draft.kind, title: draft.title, body: draft.body, origin: draft.origin, projectIds: [...draft.projectIds] })
      // 迟到结果只推进服务器版本，不覆盖请求期间形成的新草稿
      beginEdit(result.sourceId)
      markDirty(result.sourceId)
    }
    if (isNew.value) replaceCreatedRoute('sources', result.sourceId)
  } finally {
    if (savingSnapshot === attempt) savingSnapshot = null
  }
}

function backHref() {
  const params = new URLSearchParams()
  if (props.projectId) params.set('projectId', props.projectId)
  if (props.kind) params.set('kind', props.kind)
  if (props.q) params.set('q', props.q)
  return `/sources${params.size ? `?${params}` : ''}`
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料列表" class="-ml-2 flex-none text-ink-2" as="a" :href="backHref()" data-nav data-current="true" @click.prevent="navigate(backHref())"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">
        {{ isNew ? '新建资料' : current?.title }}
      </h1>
      <span v-if="historical" class="flex-none rounded-sm bg-chip px-2 py-1 text-meta text-ink-2">历史修订 {{ props.revision }} · 只读</span>
      <Button v-else-if="!editing && current && state === 'ready'" variant="ghost" size="sm" class="h-11 flex-none text-ui text-ink-2 sm:h-8" @click="beginEdit(current.sourceId)"><Pencil class="size-4" />编辑</Button>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-10 pt-4 sm:px-14">
        <div v-if="current && state === 'ready'" class="mx-auto mb-3 flex max-w-[36em] justify-end">
          <DocumentExport :target="{ target: 'document', kind: 'source', id: current.sourceId, revision: current.revision }" :dirty="!!dirty || (editing && !unchanged)" />
        </div>
        <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="state === 'error'" class="text-ui text-ink-2">
          <p>资料没有读出来。</p>
          <p class="mt-1 text-meta text-ink-3">{{ SOURCES.detailError }}</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadSource(props.sourceId!, props.revision)">重试</Button>
        </div>

        <template v-else-if="editing">
          <div class="mx-auto max-w-[36em] space-y-5">
            <div v-if="restoredLocal" role="status" class="flex flex-wrap items-center gap-2 rounded-lg bg-side px-3 py-2">
              <span class="text-ui text-ink-2">已恢复上次未保存的草稿</span>
              <Button variant="ghost" size="sm" class="min-h-11 text-ui sm:min-h-8" @click="discardDraft(draftKey()); restoredLocal = false; resetDraft()">丢弃本地草稿</Button>
            </div>
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">类型</span>
              <select v-model="draft.kind" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:h-9 sm:text-ui coarse:h-11" @change="markDirty(props.sourceId ?? 'new')">
                <option v-for="(label, k) in KIND_LABEL" :key="k" :value="k">{{ label }}</option>
              </select>
            </label>
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">标题</span>
              <Input v-model="draft.title" class="h-11 text-base sm:h-9 sm:text-ui" @input="markDirty(props.sourceId ?? 'new')" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">正文</span>
              <Textarea v-model="draft.body" rows="10" class="text-base leading-relaxed sm:text-ui" @input="markDirty(props.sourceId ?? 'new')" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">来源（可选）</span>
              <Input v-model="draft.origin" class="h-11 text-base sm:h-9 sm:text-ui" @input="markDirty(props.sourceId ?? 'new')" />
            </label>
            <fieldset>
              <legend class="mb-1.5 text-ui text-ink-2">所属作品</legend>
              <label v-for="project in LIBRARY.projects" :key="project.projectId" class="flex min-h-11 items-center gap-2 text-ui text-ink sm:min-h-9">
                <input v-model="draft.projectIds" type="checkbox" :value="project.projectId" class="size-4 shrink-0 accent-ink coarse:size-11" @change="markDirty(props.sourceId ?? 'new')" />
                <span>{{ project.title }}</span>
              </label>
              <p class="mt-1 text-meta text-ink-3">不选任何作品就是个人资料。</p>
            </fieldset>

            <div v-if="saveState === 'conflict'" role="alert" class="rounded-md border border-brand/30 bg-brand/5 p-3 text-ui text-ink-2">
              <p>这份资料在别处改过了<template v-if="conflict">，最新是修订 {{ conflict.revision }}</template>。你的改动还在这里，没有丢。</p>
              <div class="mt-2 flex gap-1">
                <Button variant="ghost" size="sm" class="text-ink" :disabled="!conflict" @click="keepMine(props.sourceId!)">保留我的改动</Button>
                <Button variant="ghost" size="sm" class="text-ink-2" :disabled="!conflict" @click="takeTheirs(props.sourceId!); resetDraft()">改用最新版本</Button>
              </div>
            </div>
            <p v-else-if="saveState === 'uncertain' || saveState === 'error'" role="status" class="text-meta text-brand">{{ saveState === 'uncertain' ? '保存结果未确认，稍后再试' : '没有保存' }}</p>

            <div class="flex gap-2">
              <Button class="h-11 flex-1 sm:h-9" :disabled="unchanged || saveState === 'saving' || saveState === 'conflict'" @click="save">{{ saveState === 'saving' ? '正在保存' : '保存' }}</Button>
              <Button variant="outline" class="h-11 sm:h-9" @click="cancelEdit(props.sourceId ?? 'new'); resetDraft()">取消</Button>
            </div>
          </div>
        </template>

        <template v-else-if="current">
          <div class="mx-auto max-w-[36em]">
            <div class="mb-6 flex gap-2 text-meta text-ink-3">
              <span class="rounded-sm bg-chip px-2 py-0.5 text-ink-2">{{ KIND_LABEL[current.kind] }}</span>
              <span v-if="!current.projectIds.length" class="rounded-sm bg-chip px-2 py-0.5 text-ink-2">个人</span>
              <span v-if="current.origin">来源：{{ current.origin }}</span>
            </div>
            <p class="whitespace-pre-wrap text-body text-ink">{{ current.body }}</p>

            <section v-if="SOURCES.history[current.sourceId]?.length" class="mt-10 border-t border-line pt-5">
              <h3 class="text-head font-semibold">历史</h3>
              <ul class="mt-2 space-y-1 text-ui">
                <li v-for="h in SOURCES.history[current.sourceId]" :key="h.revision">
                  <a :href="`/sources/${current.sourceId}?revision=${h.revision}${props.projectId ? `&projectId=${encodeURIComponent(props.projectId)}` : ''}`" class="text-ink-2 underline">修订 {{ h.revision }}</a>
                  <span v-if="h.revision === current.revision" class="ml-2 text-meta text-ink-3">当前</span>
                </li>
              </ul>
            </section>

            <section v-if="SOURCES.backlinks[current.sourceId]?.length" class="mt-10 border-t border-line pt-5">
              <h3 class="text-head font-semibold">引用</h3>
              <ul class="mt-2 space-y-2 text-ui">
                <li v-for="b in SOURCES.backlinks[current.sourceId]" :key="`${b.owner.kind}:${b.owner.id}:${b.owner.revision}:${b.pin.excerpt}`">
                  <a :href="b.owner.href" class="font-semibold text-ink-2">{{ b.owner.title }}</a>
                  <span class="ml-2 text-meta text-ink-3">{{ b.owner.kind }} · 修订 {{ b.owner.revision }}</span>
                  <p class="mt-0.5 text-ink-2">「{{ b.pin.excerpt }}」</p>
                </li>
              </ul>
            </section>

            <section v-if="SOURCES.impact[current.sourceId]?.length" class="mt-10 border-t border-line pt-5">
              <h3 class="text-head font-semibold">影响范围</h3>
              <ul class="mt-2 space-y-2 text-ui">
                <li v-for="i in SOURCES.impact[current.sourceId]" :key="`${i.kind}:${i.id}:${i.revision ?? ''}`">
                  <a :href="i.href" class="font-semibold text-ink-2">{{ i.title }}</a>
                  <span class="ml-2 text-meta text-ink-3">{{ i.kind }} · {{ i.state }}</span>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
