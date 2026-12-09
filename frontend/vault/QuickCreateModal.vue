<script lang="ts">
import { reactive } from 'vue'
import type { AssetMetadata, AssetKind } from '../api/assets'
import type { PendingOp } from '../api/invoke'
import type { EntityKind } from '../entities/types'
import type { VaultInspectorTarget } from './types'

type CreateKind = 'character' | 'entity' | 'scene' | 'asset' | 'fact'
type RefreshSection = 'cast' | 'story' | 'assets' | 'world' | 'canon'
interface CreationSession {
  name: string
  persona: string
  appearance: string
  summary: string
  entityKind: EntityKind
  chapterId: string
  chapterTitle: string
  body: string
  note: string
  key: string
  generatedKey: string
  valueType: 'boolean' | 'string'
  booleanValue: boolean
  textValue: string
  file?: File
  fileKind: AssetKind
  uploaded?: AssetMetadata
  master: boolean
  busy: boolean
  error: string
  progress: string
  completed: Record<string, unknown>
  pending?: PendingOp & { stage: string }
  target?: VaultInspectorTarget
}
// Closing and reopening the modal retains input and confirmed intermediate IDs.
const creationSessions = reactive(new Map<string, CreationSession>())
</script>

<script setup lang="ts">
import { newUuid } from '../lib/uuid'
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Upload, X } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog'
import { ASSET_ACCEPT, assetContentHref, uploadAssetFile } from '../api/assets'
import { ApiError, describe, invoke, newStep, receipt } from '../api/invoke'
import type { ChapterSummary, Scene } from '../api/types'
import type { Character } from '../characters/types'
import { KIND_LABEL, type Entity } from '../entities/types'
import { cardModelToEntries, entriesToCardModel } from '../projects/card-mapper'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile } from '../settings/project-types'
import { VAULT, openInspector, refreshVaultSection } from './store'

const props = defineProps<{ open: boolean; projectId: string; initialKind?: CreateKind }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; created: [target: VaultInspectorTarget] }>()
const uid = useId()
const fileInput = ref<HTMLInputElement>()
const kind = ref<CreateKind>(props.initialKind ?? 'character')
const kinds: { value: CreateKind; label: string }[] = [
  { value: 'character', label: '人物' }, { value: 'entity', label: '地点与设定' },
  { value: 'scene', label: '章节场景' }, { value: 'asset', label: '上传素材' }, { value: 'fact', label: '世界事实' },
]
const entityKinds: EntityKind[] = ['location', 'faction', 'item', 'concept', 'creature']
const scope = computed(() => `${props.projectId}:${kind.value}`)
const state = computed(() => {
  if (!creationSessions.has(scope.value)) creationSessions.set(scope.value, {
    name: '', persona: '', appearance: '', summary: '', entityKind: 'location', chapterId: '', chapterTitle: '', body: '',
    note: '', key: '', generatedKey: `fact_${Date.now()}_${newUuid().slice(0, 8)}`,
    valueType: 'boolean', booleanValue: true, textValue: '', fileKind: 'image', master: false,
    busy: false, error: '', progress: '', completed: {},
  })
  return creationSessions.get(scope.value)!
})
const chapters = computed(() => VAULT.snapshot.projectId === props.projectId ? VAULT.snapshot.chapters : [])
const locked = computed(() => state.value.busy || !!state.value.pending)
const partial = computed(() => Object.keys(state.value.completed).length > 0 || !!state.value.uploaded)
const dragging = ref(false)
const preview = ref('')
const finished = ref(false)
let opener: HTMLElement | null = null
let mounted = true
let previewTicket = 0

watch(() => [props.open, props.projectId] as const, ([open]) => {
  if (open) {
    kind.value = props.initialKind ?? 'character'; finished.value = false
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
}, { immediate: true })
watch(() => state.value.file, file => {
  const ticket = ++previewTicket
  preview.value = ''
  // CSP permits data images, but neither blob images nor local audio URLs.
  if (!file || state.value.fileKind !== 'image') return
  const reader = new FileReader()
  reader.onload = () => { if (mounted && ticket === previewTicket && typeof reader.result === 'string') preview.value = reader.result }
  reader.readAsDataURL(file)
}, { immediate: true })
onBeforeUnmount(() => { mounted = false; previewTicket++ })

function requestOpen(value: boolean) {
  if (!value && state.value.busy) { state.value.progress = '正在保存，请稍候再关闭。'; return }
  emit('update:open', value)
}
function closeAutoFocus(event: Event) {
  event.preventDefault()
  if (finished.value) return
  if (opener?.isConnected) opener.focus({ preventScroll: true })
}
function chooseKind(value: CreateKind) {
  if (state.value.busy) return
  kind.value = value; dragging.value = false
}
function selectFile(file?: File) {
  if (!file || locked.value || state.value.uploaded) return
  state.value.file = file
  state.value.fileKind = kind.value === 'character' ? 'image' : /^(audio\/)/i.test(file.type) || /\.(wav|mp3|ogg|flac)$/i.test(file.name) ? 'audio' : 'image'
  if (state.value.fileKind === 'audio') state.value.master = false
  state.value.error = ''
}
function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  selectFile(input.files?.[0]); input.value = ''
}
function onDrop(event: DragEvent) {
  dragging.value = false
  if ((event.dataTransfer?.files.length ?? 0) > 1) { state.value.error = '请一次选择一个文件。'; return }
  selectFile(event.dataTransfer?.files[0])
}

function validate(form: CreationSession, selected: CreateKind): string {
  if (!props.projectId) return '请先打开一个作品，再创建内容。'
  if (['character', 'entity', 'scene'].includes(selected) && !form.name.trim()) return selected === 'scene' ? '请填写场景标题。' : '请填写名称。'
  if (selected === 'scene' && !form.chapterId && !form.chapterTitle.trim()) return '请选择已有章节，或填写新章节标题。'
  if (selected === 'asset' && !form.file && !form.uploaded) return '请先选择要上传的图片或音频。'
  if (selected === 'fact' && !form.note.trim()) return '请填写事实描述。'
  if (selected === 'fact' && form.key.trim() && !/^[a-z][a-z0-9_.-]{0,63}$/.test(form.key.trim())) return '事实标识须以小写字母开头，只含小写字母、数字、点、横线或下划线，最多 64 个字符。'
  return ''
}

async function writeStage<T>(form: CreationSession, stage: string, operationId: string, input: object): Promise<T> {
  if (Object.hasOwn(form.completed, stage)) return form.completed[stage] as T
  const previous = form.pending
  if (previous && previous.stage !== stage) throw new Error('请先核对上一步保存结果，再继续创建')
  const pending = previous ?? { stage, operationId, input: JSON.parse(JSON.stringify(input)) as object, stepId: newStep() }
  form.pending = pending
  try {
    const landed = previous ? await receipt<T>(pending.operationId, pending.stepId) : null
    const result = landed ?? await invoke<T>(pending.operationId, pending.input, { write: true, stepId: pending.stepId })
    form.completed[stage] = result; form.pending = undefined
    return result
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'network')) form.pending = undefined
    throw error
  }
}

async function submit() {
  const form = state.value, selected = kind.value, projectId = props.projectId, ownScope = scope.value
  if (form.busy) return
  form.error = validate(form, selected)
  if (form.error) return
  form.busy = true; form.progress = '正在保存…'
  const touched = new Set<RefreshSection>()
  const isCurrent = () => mounted && props.open && props.projectId === projectId && scope.value === ownScope
  try {
    if ((selected === 'character' || selected === 'asset') && form.file && !form.uploaded) {
      form.progress = '正在上传素材…'
      form.uploaded = await uploadAssetFile(form.file, selected === 'character' ? 'image' : form.fileKind)
      touched.add('assets')
    }
    if (selected === 'character') {
      const model = entriesToCardModel([])
      model.appearanceSpec = form.appearance
      if (form.uploaded) model.visualRefAssetIds.push(form.uploaded.assetId)
      const result = await writeStage<Character>(form, 'character', 'character.create', { projectId, name: form.name.trim(), persona: form.persona, entries: cardModelToEntries(model) })
      touched.add('cast'); form.target = { kind: 'character', id: result.characterId }
    } else if (selected === 'entity') {
      const result = await writeStage<Entity>(form, 'entity', 'entity.create', { projectId, name: form.name.trim(), kind: form.entityKind, summary: form.summary })
      touched.add('cast'); form.target = { kind: 'entity', id: result.entityId }
    } else if (selected === 'scene') {
      let chapterId = form.chapterId
      if (!chapterId) {
        form.progress = '正在创建章节…'
        const result = await writeStage<ChapterSummary>(form, 'chapter', 'chapter.create', { projectId, title: form.chapterTitle.trim() })
        chapterId = result.chapterId; touched.add('story')
      }
      form.progress = '正在创建场景…'
      const scene = await writeStage<Scene>(form, 'scene', 'chapter.scene.create', { chapterId, title: form.name.trim() })
      touched.add('story'); form.target = { kind: 'scene', id: scene.sceneId }
      if (form.body.trim()) {
        form.progress = '正在保存正文…'
        await writeStage(form, 'draft', 'draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: form.name.trim(), body: form.body })
      }
    } else if (selected === 'asset') {
      const asset = form.uploaded
      if (!asset) throw new Error('文件尚未上传，请重新选择文件')
      touched.add('assets'); form.target = { kind: 'asset', id: asset.assetId }
      if (form.master && asset.kind === 'image') {
        form.progress = '正在设置主视觉母图…'
        // Re-read before appending, retaining every other profile field and image.
        const profile = await invoke<ProjectProfile>('project.profile.read', { projectId, resolveInheritance: true })
        const ids = [...new Set([...(profile.resolvedStyleBible?.masterAssetIds ?? profile.styleBible?.masterAssetIds ?? []), asset.assetId])]
        if (ids.length > 16) throw new Error('图片已上传，但主视觉母图最多 16 张。可取消勾选后完成上传')
        await writeStage(form, 'master', 'project.profile.revise', { projectId, expectedRevision: profile.revision, kind: profile.kind, slug: profile.slug, parentProjectId: profile.parentProjectId, styleBible: { ...profile.styleBible, masterAssetIds: ids } })
        touched.add('world')
      }
    } else {
      const result = await writeStage<StoryFact>(form, 'fact', 'story.fact.set', { projectId, key: form.key.trim() || form.generatedKey, expectedRevision: 0, scope: 'world', note: form.note.trim(), valueType: form.valueType, value: form.valueType === 'boolean' ? form.booleanValue : form.textValue })
      touched.add('canon'); form.target = { kind: 'fact', id: result.factId }
    }
    form.progress = '正在刷新作品…'
    // Each refresh also reloads provenance and an already-open inspector timeline.
    for (const section of touched) await refreshVaultSection(projectId, section)
    touched.clear()
    const created = form.target
    if (created && isCurrent()) {
      finished.value = true
      creationSessions.delete(ownScope)
      emit('update:open', false)
      emit('created', { ...created })
      if (VAULT.activeProjectId === projectId) await openInspector(created)
      await nextTick()
    }
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'conflict') form.error = '内容已在别处更新，你的输入与已完成的步骤均已保留。请核对后重试；新事实请换一个未使用的标识。'
    else if (error instanceof ApiError && error.kind === 'network') form.error = '保存结果尚未确认，你的输入仍保留。点击“核对并继续”会先查询原请求回执，避免重复创建。'
    else form.error = `${error instanceof ApiError ? describe(error) : error instanceof Error ? error.message : describe(error)}。输入与已完成的步骤均已保留。`
  } finally {
    for (const section of touched) await refreshVaultSection(projectId, section)
    form.busy = false; form.progress = ''
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="requestOpen">
    <DialogContent :show-close-button="false" class="max-h-dvh max-w-lg gap-0 overflow-y-auto overscroll-contain border-line bg-paper p-5 shadow-none sm:p-6" data-vault-quick-create @close-auto-focus="closeAutoFocus" @escape-key-down="event => { if (state.busy) event.preventDefault() }" @interact-outside="event => { event.preventDefault() }">
      <DialogHeader class="space-y-2 pr-12">
        <DialogTitle class="text-head font-semibold text-ink">添加创作内容</DialogTitle>
        <DialogDescription class="text-ui text-ink-2">{{ VAULT.snapshot.projectId === projectId ? VAULT.snapshot.profile?.title || '当前作品' : '当前作品' }} · 保存后即可查看详情与修改足迹。</DialogDescription>
      </DialogHeader>
      <Button variant="ghost" size="icon" class="absolute right-3 top-3 min-h-11 min-w-11" aria-label="关闭新建窗口" :disabled="state.busy" @click="requestOpen(false)"><X aria-hidden="true" /></Button>
      <div role="group" aria-label="创建内容类型" class="my-5 flex flex-wrap gap-2 border-b border-line pb-5">
        <Button v-for="option in kinds" :key="option.value" type="button" :variant="kind === option.value ? 'default' : 'outline'" size="sm" class="rounded-full" :disabled="state.busy" :aria-pressed="kind === option.value" @click="chooseKind(option.value)">{{ option.label }}</Button>
      </div>
      <form class="min-w-0 space-y-5" @submit.prevent="submit">
        <fieldset :disabled="locked" class="min-w-0 space-y-4">
          <template v-if="kind === 'character'">
            <div class="space-y-2"><label :for="`${uid}-name`" class="text-ui font-medium text-ink">姓名（必填）</label><Input :id="`${uid}-name`" v-model="state.name" required :maxlength="300" :disabled="!!state.completed.character" placeholder="人物叫什么名字？" /></div>
            <div class="space-y-2"><label :for="`${uid}-persona`" class="text-ui font-medium text-ink">人物设定</label><Textarea :id="`${uid}-persona`" v-model="state.persona" :maxlength="100000" rows="3" placeholder="性格、经历与动机" /></div>
            <div class="space-y-2"><label :for="`${uid}-appearance`" class="text-ui font-medium text-ink">外貌与材质约束</label><Textarea :id="`${uid}-appearance`" v-model="state.appearance" :maxlength="100000" rows="3" placeholder="轮廓、衣着、材质与需要保留的细节" /></div>
            <div class="space-y-2"><label :for="`${uid}-cover`" class="block text-ui font-medium text-ink">封面参考图（可选）</label><input :id="`${uid}-cover`" ref="fileInput" type="file" :accept="ASSET_ACCEPT.image" :disabled="!!state.uploaded" class="hidden" @change="onFileChange" /><Button type="button" variant="outline" :disabled="!!state.uploaded" @click="fileInput?.click()">选择封面图片</Button><p class="text-meta text-ink-2">PNG、JPEG、GIF、WebP，单张不超过 8 MiB。</p></div>
            <figure v-if="preview || state.uploaded" class="space-y-2"><img :src="state.uploaded ? assetContentHref(state.uploaded.assetId) : preview" alt="所选人物封面参考图" class="max-h-52 w-full rounded-lg bg-side object-contain" /><figcaption class="break-words text-meta text-ink-2">{{ state.uploaded?.name || state.file?.name }}</figcaption></figure>
          </template>
          <template v-else-if="kind === 'entity'">
            <div class="space-y-2"><label :for="`${uid}-name`" class="text-ui font-medium text-ink">名称（必填）</label><Input :id="`${uid}-name`" v-model="state.name" required :maxlength="300" placeholder="为这项设定命名" /></div>
            <fieldset class="space-y-2"><legend class="text-ui font-medium text-ink">设定类型</legend><div class="flex flex-wrap gap-2"><Button v-for="value in entityKinds" :key="value" type="button" size="sm" :variant="state.entityKind === value ? 'default' : 'outline'" :aria-pressed="state.entityKind === value" @click="state.entityKind = value">{{ KIND_LABEL[value] }}</Button></div></fieldset>
            <div class="space-y-2"><label :for="`${uid}-summary`" class="text-ui font-medium text-ink">概要</label><Textarea :id="`${uid}-summary`" v-model="state.summary" rows="5" :maxlength="100000" placeholder="它在世界中扮演什么角色？" /></div>
          </template>
          <template v-else-if="kind === 'scene'">
            <fieldset :disabled="!!state.completed.chapter || !!state.completed.scene" class="space-y-2"><legend class="text-ui font-medium text-ink">所属章节</legend><div class="flex max-h-44 flex-wrap gap-2 overflow-y-auto"><Button v-for="chapter in chapters" :key="chapter.chapterId" type="button" size="sm" :variant="state.chapterId === chapter.chapterId ? 'default' : 'outline'" :aria-pressed="state.chapterId === chapter.chapterId" class="h-auto min-h-11 max-w-full whitespace-normal text-left" @click="state.chapterId = chapter.chapterId">{{ chapter.title }}</Button><Button type="button" size="sm" :variant="!state.chapterId ? 'default' : 'outline'" :aria-pressed="!state.chapterId" @click="state.chapterId = ''">新建章节</Button></div></fieldset>
            <div v-if="!state.chapterId" class="space-y-2"><label :for="`${uid}-chapter`" class="text-ui font-medium text-ink">新章节标题（必填）</label><Input :id="`${uid}-chapter`" v-model="state.chapterTitle" required :maxlength="300" :disabled="!!state.completed.chapter" placeholder="例如：第一章 · 归途" /></div>
            <div class="space-y-2"><label :for="`${uid}-name`" class="text-ui font-medium text-ink">场景标题（必填）</label><Input :id="`${uid}-name`" v-model="state.name" required :maxlength="300" :disabled="!!state.completed.scene" /></div>
            <div class="space-y-2"><label :for="`${uid}-body`" class="text-ui font-medium text-ink">初稿正文（可选）</label><Textarea :id="`${uid}-body`" v-model="state.body" rows="6" :maxlength="100000" placeholder="先写几句话，也可以稍后开始。" /></div>
          </template>
          <template v-else-if="kind === 'asset'">
            <div class="space-y-4 rounded-lg border border-dashed border-line bg-side p-5" :class="dragging ? 'ring-2 ring-ring' : ''" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
              <Upload aria-hidden="true" class="size-6 text-ink-2" />
              <p class="text-ui text-ink">将图片或音频拖到这里，或选择文件。</p>
              <label :for="`${uid}-asset`" class="block text-ui font-medium text-ink">上传素材（必选）</label>
              <input :id="`${uid}-asset`" ref="fileInput" type="file" :accept="`${ASSET_ACCEPT.image},${ASSET_ACCEPT.audio}`" :disabled="!!state.uploaded" class="hidden" @change="onFileChange" />
              <Button type="button" variant="outline" :disabled="!!state.uploaded" @click="fileInput?.click()">选择图片或音频</Button>
              <p class="text-meta text-ink-2">图片：PNG、JPEG、GIF、WebP；音频：WAV、MP3、OGG、FLAC。单个文件不超过 8 MiB。</p>
            </div>
            <figure v-if="state.file || state.uploaded" class="space-y-2"><img v-if="state.fileKind === 'image' && (preview || state.uploaded)" :src="state.uploaded ? assetContentHref(state.uploaded.assetId) : preview" alt="所选上传素材预览" class="max-h-60 w-full rounded-lg bg-side object-contain" /><audio v-else-if="state.uploaded?.kind === 'audio'" controls preload="none" :src="assetContentHref(state.uploaded.assetId)" aria-label="所选音频预览" class="w-full min-w-0" /><figcaption class="break-words text-meta text-ink-2">{{ state.uploaded?.name || state.file?.name }}</figcaption></figure>
            <label v-if="state.fileKind === 'image' && (state.file || state.uploaded)" :for="`${uid}-master`" class="flex min-h-11 cursor-pointer items-center gap-3 text-ui text-ink"><input :id="`${uid}-master`" v-model="state.master" type="checkbox" class="size-4 shrink-0 accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />同时设为主视觉母图</label>
          </template>
          <template v-else>
            <div class="space-y-2"><label :for="`${uid}-note`" class="text-ui font-medium text-ink">事实描述（必填）</label><Textarea :id="`${uid}-note`" v-model="state.note" required :maxlength="4000" rows="4" placeholder="例如：河谷在冬季封山。" /></div>
            <div class="space-y-2"><label :for="`${uid}-key`" class="text-ui font-medium text-ink">事实标识（可选）</label><Input :id="`${uid}-key`" v-model="state.key" :maxlength="64" pattern="[a-z][a-z0-9_.\-]{0,63}" placeholder="留空自动生成" :aria-describedby="`${uid}-key-hint`" /><p :id="`${uid}-key-hint`" class="text-meta text-ink-2">便于引用这条事实；使用小写字母、数字、点、横线或下划线。</p></div>
            <fieldset class="space-y-2"><legend class="text-ui font-medium text-ink">值的类型</legend><div class="flex gap-2"><Button type="button" size="sm" :variant="state.valueType === 'boolean' ? 'default' : 'outline'" :aria-pressed="state.valueType === 'boolean'" @click="state.valueType = 'boolean'">是／否</Button><Button type="button" size="sm" :variant="state.valueType === 'string' ? 'default' : 'outline'" :aria-pressed="state.valueType === 'string'" @click="state.valueType = 'string'">文字</Button></div></fieldset>
            <fieldset v-if="state.valueType === 'boolean'" class="space-y-2"><legend class="text-ui font-medium text-ink">事实值</legend><div class="flex gap-2"><Button type="button" :variant="state.booleanValue ? 'default' : 'outline'" :aria-pressed="state.booleanValue" @click="state.booleanValue = true">是</Button><Button type="button" :variant="!state.booleanValue ? 'default' : 'outline'" :aria-pressed="!state.booleanValue" @click="state.booleanValue = false">否</Button></div></fieldset>
            <div v-else class="space-y-2"><label :for="`${uid}-value`" class="text-ui font-medium text-ink">事实值</label><Textarea :id="`${uid}-value`" v-model="state.textValue" rows="3" :maxlength="4000" /></div>
          </template>
        </fieldset>
        <p v-if="state.error" role="alert" class="break-words text-ui text-brand">{{ state.error }}</p>
        <p v-if="state.busy" role="status" class="text-ui text-ink-2">{{ state.progress }}</p>
        <p v-else-if="partial && state.error" class="text-meta text-ink-2">已完成的上传或创建步骤会直接复用，继续操作不会重复新建。</p>
        <div class="flex flex-wrap justify-end gap-2 border-t border-line pt-4"><Button type="button" variant="ghost" :disabled="state.busy" @click="requestOpen(false)">取消</Button><Button type="submit" :disabled="state.busy || !projectId">{{ state.busy ? '正在保存…' : state.pending ? '核对并继续' : partial ? '继续完成' : kind === 'asset' ? '上传素材' : '创建' }}</Button></div>
      </form>
    </DialogContent>
  </Dialog>
</template>
