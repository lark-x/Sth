<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { CheckIcon as Check, ChevronDownIcon as ChevronDown, DocumentDuplicateIcon as Copy, PencilIcon } from '@/components/icons'
import { AtelierDisclosure } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { assetContentHref, type AssetMetadata } from '../api/assets'
import { describe } from '../api/invoke'
import { LIBRARY, loadLibrary } from '../library/library'
import { generateSlug, PROJECT_KIND_LABEL } from '../lib/humanize'
import { STUDIO_SHELL } from '../layouts/studio-state'
import {
  PROJECTS, cancelEdit, discardDraft, fromProfile, keepMine, loadAssets, loadConflict,
  loadProfile, restorePendingWrites, saveDraft, saveProfile, takeTheirs,
} from '../settings/projects'
import { BIBLE_FIELDS, type ProfileDraft, type StyleBible } from '../settings/project-types'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ nextStep: [] }>()
const uid = useId()
const profile = computed(() => PROJECTS.profiles[props.projectId])
const dirty = computed(() => !!PROJECTS.drafts[props.projectId])
const saveState = computed(() => PROJECTS.save[props.projectId])
const ready = ref(false)
const loadError = ref('')
const restored = ref(false)
const stale = ref(false)
const baseline = ref('')
const failedImages = ref<string[]>([])
const form = ref<HTMLFormElement>()
const draft = reactive<ProfileDraft>({ kind: 'standalone', slug: '', parentProjectId: '', summary: '', styleBible: {} })
type BibleKey = Exclude<keyof StyleBible, 'masterAssetIds'>
const CORE_BIBLE_KEYS = new Set<BibleKey>(['aesthetic', 'paletteKeywords', 'lightingMood', 'negativeConstraints'])
const coreBibleFields = computed(() => BIBLE_FIELDS.filter(field => CORE_BIBLE_KEYS.has(field.key)))
const advancedBibleFields = computed(() => BIBLE_FIELDS.filter(field => !CORE_BIBLE_KEYS.has(field.key)))
const hasAdvancedBible = computed(() =>
  advancedBibleFields.value.some(field => Boolean(bibleText[field.key]?.trim()) || Boolean(inheritedHint(field.key))),
)
const bibleCopied = ref(false)
const mobileEditMode = ref(false)
// Keep separators while typing array fields; normalizing the displayed value would eat Enter/comma.
const bibleText = reactive<Partial<Record<BibleKey, string>>>({})
const parent = computed(() => PROJECTS.profiles[draft.parentProjectId])
const parentBible = computed(() => parent.value?.resolvedStyleBible ?? parent.value?.styleBible ?? {})
const masterIds = computed(() => draft.styleBible.masterAssetIds ?? parentBible.value.masterAssetIds ?? [])
const parentOptions = computed(() => LIBRARY.projects.filter(project => project.projectId !== props.projectId))
const parentName = computed(() => LIBRARY.projects.find(project => project.projectId === draft.parentProjectId)?.title
  ?? parent.value?.title ?? profile.value?.parentChain?.find(project => project.projectId === draft.parentProjectId)?.title ?? '上级作品')
const selectClass = 'h-11 w-full min-w-0 rounded-lg border border-line bg-paper px-3 text-body text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 sm:h-9 sm:text-ui coarse:h-11'
const disclosureClass = 'cursor-pointer rounded-sm py-3 text-ui text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'
let hydrating = false
let loadSequence = 0

const saveStatus = computed(() => {
  if (!ready.value) return '正在读取设定…'
  if (saveState.value === 'saving') return '正在保存…'
  if (saveState.value === 'conflict') return '版本冲突 · 改动已保留'
  if (saveState.value === 'uncertain') return '保存结果待确认 · 改动已保留'
  if (dirty.value) return '未保存修改'
  if (saveState.value === 'error') return '保存失败 · 请重试'
  return profile.value ? `已保存 · 修订 ${profile.value.revision}` : '设定未能读取'
})

function display(value: StyleBible[keyof StyleBible]) {
  return Array.isArray(value) ? value.join('\n') : value ?? ''
}
function reset() {
  if (!profile.value) return
  hydrating = true
  const initial = fromProfile(profile.value)
  baseline.value = JSON.stringify(initial)
  Object.assign(draft, JSON.parse(JSON.stringify(PROJECTS.drafts[props.projectId]?.value ?? initial)))
  restored.value = !!PROJECTS.drafts[props.projectId]
  stale.value = !!PROJECTS.drafts[props.projectId] && PROJECTS.drafts[props.projectId]!.revision !== profile.value.revision
  for (const field of BIBLE_FIELDS) bibleText[field.key] = display(draft.styleBible[field.key])
  hydrating = false
}
async function refreshProfile() {
  const id = props.projectId, sequence = ++loadSequence
  ready.value = false
  loadError.value = ''
  try {
    await restorePendingWrites()
    if (sequence !== loadSequence) return
    await loadProfile(id)
    if (sequence !== loadSequence || props.projectId !== id) return
    reset()
  } catch (error) {
    if (sequence === loadSequence) loadError.value = describe(error)
  } finally {
    if (sequence === loadSequence) ready.value = true
  }
}
watch(() => props.projectId, () => {
  failedImages.value = []
  mobileEditMode.value = false
  void refreshProfile()
}, { immediate: true, flush: 'sync' })
watch([dirty, restored, saveState], ([isDirty, isRestored, state]) => {
  if (!STUDIO_SHELL.desktop && (isDirty || isRestored || state === 'conflict' || state === 'uncertain')) {
    mobileEditMode.value = true
  }
})
watch(draft, () => {
  if (hydrating || !ready.value || !profile.value) return
  if (JSON.stringify(draft) === baseline.value && !['saving', 'uncertain', 'conflict'].includes(saveState.value ?? '')) discardDraft(props.projectId)
  else saveDraft(props.projectId, draft)
}, { deep: true, flush: 'sync' })
watch([ready, () => draft.parentProjectId], ([loaded, id]) => {
  if (loaded && id && id !== props.projectId) void loadProfile(id)
}, { immediate: true })
if (!LIBRARY.projects.length || LIBRARY.state === 'error') void loadLibrary().catch(() => {})
void loadAssets()
onBeforeUnmount(() => { loadSequence++ })

function setBible(key: BibleKey, value: string | number, array?: boolean) {
  bibleText[key] = String(value)
  // An absent field inherits; keep existing explicit empty overrides until the author edits them.
  if (!String(value).trim()) delete draft.styleBible[key]
  else Object.assign(draft.styleBible, { [key]: array ? String(value).split(/[,，\n]/).map(item => item.trim()).filter(Boolean) : String(value) })
}
function inherit(key: keyof StyleBible) {
  delete draft.styleBible[key]
  if (key !== 'masterAssetIds') bibleText[key] = ''
}
const visibleBibleFields = computed(() => BIBLE_FIELDS.map(field => {
  const inherited = draft.parentProjectId && draft.styleBible[field.key] === undefined
  const value = inherited ? display(parentBible.value[field.key]) : bibleText[field.key]?.trim()
  return { ...field, inherited, value }
}).filter(field => field.value))

function inheritedHint(key: BibleKey) {
  if (!draft.parentProjectId || draft.styleBible[key] !== undefined) return ''
  const value = display(parentBible.value[key])
  return value ? `沿用「${parentName.value}」：${value}` : `留空沿用「${parentName.value}」`
}
function sourceName(key: keyof StyleBible) {
  const id = profile.value?.styleBibleSources?.[key]?.inheritedFromProjectId
  if (!id || id === props.projectId) return '本作品'
  return profile.value?.parentChain?.find(project => project.projectId === id)?.title
    ?? LIBRARY.projects.find(project => project.projectId === id)?.title ?? '上级作品'
}
function addMasterAsset(asset: AssetMetadata) {
  if (!ready.value || saveState.value === 'conflict' || asset.kind !== 'image') return
  const ids = masterIds.value
  if (ids.length >= 16 || ids.includes(asset.assetId)) return
  if (!PROJECTS.assets.some(item => item.assetId === asset.assetId)) PROJECTS.assets.push(asset)
  draft.styleBible.masterAssetIds = [...ids, asset.assetId]
}
function removeMasterAsset(id: string) {
  draft.styleBible.masterAssetIds = masterIds.value.filter(value => value !== id)
}
function assetName(id: string, index: number) {
  return PROJECTS.assets.find(asset => asset.assetId === id)?.name || `视觉母图 ${index + 1}`
}
async function save() {
  if (!ready.value || !dirty.value || saveState.value === 'saving' || saveState.value === 'conflict') return
  const id = props.projectId, sequence = loadSequence
  await saveProfile(id, draft)
  if (sequence === loadSequence && props.projectId === id) reset()
}
function restore() {
  if (saveState.value === 'saving' || saveState.value === 'uncertain' || saveState.value === 'conflict') return
  cancelEdit(props.projectId)
  reset()
}
async function resolveConflict(choice: 'mine' | 'theirs') {
  if (!PROJECTS.conflict[props.projectId]) return
  if (choice === 'mine') keepMine(props.projectId)
  else takeTheirs(props.projectId)
  reset()
  await nextTick()
  form.value?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true })
}
async function copyBiblePrompt() {
  const title = profile.value?.title || '本作品'
  const lines = [
    `请依据《${title}》的视觉圣经与画风约束生成或校验画面设定，如需调整请调用 project.profile.revise：`,
    ...BIBLE_FIELDS.map(field => `- ${field.label}：${bibleText[field.key]?.trim() || inheritedHint(field.key) || '（待补充）'}`),
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    bibleCopied.value = true
    setTimeout(() => { bibleCopied.value = false }, 2200)
  } catch { /* clipboard unavailable */ }
}
function stopImeSubmit(event: KeyboardEvent) {
  if (event.key === 'Enter' && event.isComposing) event.preventDefault()
}
</script>

<template>
  <form ref="form" class="mx-auto min-w-0 max-w-5xl space-y-5 md:space-y-7" :aria-labelledby="`${uid}-heading`" :aria-busy="!ready || saveState === 'saving'" @submit.prevent="save" @keydown="stopImeSubmit">
    <header class="flex flex-wrap items-center justify-between gap-3" :class="!STUDIO_SHELL.desktop && !mobileEditMode && 'sr-only'">
      <div class="min-w-0 space-y-1">
        <h2 :id="`${uid}-heading`" class="page-title text-ink max-md:sr-only">世界与画风</h2>
        <p role="status" class="text-meta" :class="dirty || saveState === 'uncertain' || saveState === 'conflict' ? 'text-brand' : 'text-ink-3'">{{ saveStatus }}</p>
      </div>
      <div v-if="STUDIO_SHELL.desktop || mobileEditMode" class="flex flex-wrap items-center gap-1.5 md:gap-2">
        <Button v-if="!STUDIO_SHELL.desktop && mobileEditMode && !dirty && !['saving', 'uncertain', 'conflict'].includes(saveState ?? '')" type="button" variant="ghost" size="sm" class="min-h-11 rounded-full text-ui" @click="mobileEditMode = false">收起编辑</Button>
        <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" :disabled="!ready || !dirty || ['saving', 'uncertain', 'conflict'].includes(saveState ?? '')" @click="restore">还原</Button>
        <Button type="submit" :variant="dirty || saveState === 'uncertain' ? 'default' : 'outline'" size="sm" class="min-h-11 rounded-full px-4 font-semibold text-ui sm:min-h-8" :disabled="!ready || !dirty || saveState === 'saving' || saveState === 'conflict'">{{ saveState === 'saving' ? '正在保存…' : '保存修改' }}</Button>
      </div>
    </header>

    <p v-if="!ready" class="text-ui text-ink-2">正在恢复草稿并读取作品设定…</p>
    <div v-else-if="loadError || !profile" class="atelier-card space-y-3 rounded-2xl p-5">
      <p role="alert" class="text-ui text-brand">{{ loadError || PROJECTS.error[projectId] || '作品设定没有读出来。' }}</p>
      <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="refreshProfile">重新读取设定</Button>
    </div>
    <template v-else>
      <div v-if="restored" role="status" class="flex flex-wrap items-center gap-2 rounded-xl bg-side px-4 py-3 text-ui text-ink-2">
        <span>{{ stale ? '已恢复未保存草稿，但服务器修订已推进。你的输入仍保留，请核对后处理。' : '已恢复上次未保存的草稿。' }}</span>
        <Button v-if="saveState !== 'conflict'" variant="ghost" size="sm" @click="restore">丢弃本地草稿</Button>
      </div>
      <div v-if="PROJECTS.state[projectId] === 'error'" class="space-y-2">
        <p role="alert" class="text-ui text-brand">{{ PROJECTS.error[projectId] }} 当前仍保留已读内容和本地改动。</p>
        <Button type="button" variant="outline" size="sm" class="text-ui" @click="refreshProfile">重新读取设定</Button>
      </div>
      <div v-if="saveState === 'conflict'" role="alert" class="space-y-3 rounded-xl border border-line bg-side p-5">
        <h3 class="text-ui font-semibold text-brand">作品设定在别处改过了</h3>
        <p class="text-ui leading-relaxed text-ink-2">你的改动仍保留在这里。保留后请再点「保存修改」，或改用最新版本。</p>
        <div class="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" class="text-ui" :disabled="!PROJECTS.conflict[projectId]" @click="resolveConflict('mine')">保留我的改动</Button>
          <Button type="button" variant="ghost" size="sm" class="text-ui" :disabled="!PROJECTS.conflict[projectId]" @click="resolveConflict('theirs')">改用最新版本</Button>
          <Button v-if="!PROJECTS.conflict[projectId]" type="button" variant="outline" size="sm" class="text-ui" @click="loadConflict(projectId)">重新读取最新版本</Button>
        </div>
      </div>
      <p v-if="saveState === 'uncertain'" class="text-ui text-brand">保存结果尚未确认。再次保存会先核对回执，当前改动不会丢失。</p>
      <p v-else-if="PROJECTS.error[projectId] && PROJECTS.state[projectId] !== 'error'" role="alert" class="text-ui text-brand">{{ PROJECTS.error[projectId] }}</p>

      <div v-if="!STUDIO_SHELL.desktop && !mobileEditMode" data-world-mobile-readonly class="space-y-6">
        <section class="space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 class="text-title font-semibold text-ink [overflow-wrap:anywhere]">{{ profile.title }}</h2>
              <p class="mt-1 text-meta text-ink-3 [overflow-wrap:anywhere]">
                {{ PROJECT_KIND_LABEL[draft.kind] }}<span v-if="draft.parentProjectId"> · 继承自 {{ parentName }}</span>
              </p>
            </div>
            <Button type="button" variant="outline" class="min-h-11 shrink-0 rounded-xl" aria-label="在手机上临时编辑" @click="mobileEditMode = true">
              <PencilIcon aria-hidden="true" />编辑
            </Button>
          </div>
          <p v-if="draft.summary.trim()" class="text-body leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{{ draft.summary.trim() }}</p>
        </section>

        <section v-if="masterIds.length" class="space-y-3" aria-label="视觉母图">
          <h3 class="mobile-section px-1">视觉母图</h3>
          <ul role="list" class="grid grid-cols-2 gap-3">
            <li v-for="(id, index) in masterIds" :key="id" class="min-w-0 space-y-1.5">
              <img v-if="!failedImages.includes(id)" :src="assetContentHref(id)" :alt="assetName(id, index)" loading="lazy" class="aspect-square w-full rounded-xl border border-line bg-side object-contain" @error="failedImages.push(id)" />
              <div v-else class="flex aspect-square items-center justify-center rounded-xl border border-line bg-side p-3 text-center text-meta text-ink-2">预览不可用</div>
              <p class="truncate text-meta text-ink-2">{{ assetName(id, index) }}</p>
            </li>
          </ul>
        </section>

        <section class="space-y-3 border-t border-line pt-4" aria-label="视觉圣经">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-head font-semibold text-ink">视觉圣经</h3>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-xl px-3 text-ui" @click="copyBiblePrompt">
              <Check v-if="bibleCopied" class="size-3.5 text-accent-brand" aria-hidden="true" />
              <Copy v-else class="size-3.5" aria-hidden="true" />
              <span>{{ bibleCopied ? '已复制' : '复制指令' }}</span>
            </Button>
          </div>
          <dl v-if="visibleBibleFields.length" class="space-y-5">
            <div v-for="field in visibleBibleFields" :key="field.key" class="space-y-1">
              <dt class="text-meta font-medium text-ink-3">{{ field.label }}<span v-if="field.inherited"> · 沿用上级</span></dt>
              <dd class="text-body leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{{ field.value }}</dd>
            </div>
          </dl>
          <p v-else class="text-row leading-relaxed text-ink-2">点「编辑」添加参考图、色调和画风要求，或复制指令交给 AI 整理。</p>
        </section>
      </div>
      <fieldset v-else :disabled="saveState === 'conflict'" class="min-w-0 space-y-8">
        <legend class="sr-only">作品档案与视觉设定</legend>
        <section class="min-w-0 space-y-4 border-t border-line pt-4 md:pt-6" :aria-labelledby="`${uid}-basic`">
          <h3 :id="`${uid}-basic`" class="text-head font-semibold tracking-tight text-ink">作品基本档案</h3>
          <div class="space-y-1.5 rounded-xl bg-side/70 p-3.5 transition focus-within:bg-side focus-within:ring-1 focus-within:ring-ring/25">
            <label :for="`${uid}-summary`" class="block text-meta font-medium text-ink-2">作品简介</label>
            <Textarea :id="`${uid}-summary`" v-model="draft.summary" name="summary" rows="3" :maxlength="100000" placeholder="这个世界讲述什么故事？" class="border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0 sm:text-ui" />
          </div>
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div class="min-w-0 space-y-1.5">
              <label :for="`${uid}-kind`" class="block text-meta font-medium text-ink-2">作品类型</label>
              <DropdownMenu :modal="false">
                <DropdownMenuTrigger as-child>
                  <Button :id="`${uid}-kind`" type="button" variant="outline" class="min-h-11 w-full justify-between rounded-lg bg-paper font-normal sm:min-h-9">
                    <span class="truncate">{{ PROJECT_KIND_LABEL[draft.kind] }}</span>
                    <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="w-56 bg-paper">
                  <DropdownMenuRadioGroup v-model="draft.kind" aria-label="作品类型">
                    <DropdownMenuRadioItem v-for="(label, kind) in PROJECT_KIND_LABEL" :key="kind" :value="kind">{{ label }}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div class="min-w-0 space-y-1.5">
              <label :for="`${uid}-parent`" class="block text-meta font-medium text-ink-2">上级作品（母宇宙）</label>
              <DropdownMenu :modal="false">
                <DropdownMenuTrigger as-child>
                  <Button :id="`${uid}-parent`" type="button" variant="outline" class="min-h-11 w-full justify-between rounded-lg bg-paper font-normal sm:min-h-9">
                    <span class="truncate">{{ draft.parentProjectId ? parentName : '无上级作品' }}</span>
                    <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="max-h-64 w-64 overflow-y-auto bg-paper">
                  <DropdownMenuRadioGroup v-model="draft.parentProjectId" aria-label="上级作品">
                    <DropdownMenuRadioItem value="">无上级作品</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem v-if="draft.parentProjectId && !parentOptions.some(project => project.projectId === draft.parentProjectId)" :value="draft.parentProjectId">{{ parentName }}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem v-for="project in parentOptions" :key="project.projectId" :value="project.projectId">{{ project.title }}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div v-if="LIBRARY.state === 'error'" class="space-y-2">
            <p class="text-meta text-ink-2">上级作品列表暂时未能读取，当前选择已保留。</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="loadLibrary().catch(() => {})">重新读取作品列表</Button>
          </div>
          <AtelierDisclosure title="高级导出设置（导出代号）" class="border-t border-line pt-2" summary-class="text-ui font-medium text-ink-2">
            <div class="space-y-2 pt-2">
              <label :for="`${uid}-slug`" class="block text-meta font-medium text-ink-2">导出代号（可选）</label>
              <p :id="`${uid}-slug-hint`" class="text-meta text-ink-3">以英文字母开头，可含小写字母、数字、短横线和下划线，最多 64 个字符。</p>
              <div class="flex flex-wrap gap-2">
                <Input :id="`${uid}-slug`" v-model="draft.slug" name="slug" pattern="[a-z][a-z0-9_\-]{0,63}" :maxlength="64" autocapitalize="none" autocorrect="off" :spellcheck="false" :aria-describedby="`${uid}-slug-hint`" placeholder="如 cedar-ford" class="min-w-0 flex-1 basis-40 rounded-lg bg-paper text-body sm:text-ui" />
                <Button type="button" variant="outline" class="min-h-11 rounded-lg text-ui sm:min-h-9" @click="draft.slug = generateSlug(profile.title)">自动生成</Button>
              </div>
            </div>
          </AtelierDisclosure>
        </section>

        <section class="min-w-0 space-y-4 border-t border-line pt-7" :aria-labelledby="`${uid}-masters`">
          <h3 :id="`${uid}-masters`" class="text-head font-semibold tracking-tight text-ink">视觉母图画廊</h3>
          <AssetPickerUpload v-if="masterIds.length < 16 && saveState !== 'conflict'" :key="projectId" compact mode="picker" kind="image" label="上传或选择视觉母图" :exclude-ids="masterIds" @select="addMasterAsset" />
          <p v-else-if="masterIds.length >= 16" class="text-meta text-ink-2">已选 16 张视觉母图，移除一张后可以继续添加。</p>
          <p v-if="draft.parentProjectId && draft.styleBible.masterAssetIds === undefined && masterIds.length" class="text-meta text-ink-2">当前沿用「{{ parentName }}」的视觉母图，添加或移除后将使用本作品的选择。</p>
          <ul v-if="masterIds.length" role="list" aria-label="已选视觉母图" class="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <li v-for="(id, index) in masterIds" :key="id" class="min-w-0 space-y-2">
              <img v-if="!failedImages.includes(id)" :src="assetContentHref(id)" :alt="assetName(id, index)" loading="lazy" class="aspect-square w-full rounded-xl border border-line bg-side object-contain" @error="failedImages.push(id)" />
              <div v-else class="flex aspect-square items-center justify-center rounded-xl border border-line bg-side p-3 text-center text-meta text-ink-2">预览暂时不可用</div>
              <div class="flex items-center justify-between gap-2">
                <p class="min-w-0 truncate text-meta text-ink-2">{{ assetName(id, index) }}</p>
                <Button type="button" variant="ghost" size="sm" class="min-h-11 shrink-0 rounded-full text-meta text-ink-2 sm:min-h-8" :aria-label="`移除：${assetName(id, index)}`" @click="removeMasterAsset(id)">移除</Button>
              </div>
            </li>
          </ul>
          <p v-else class="text-ui text-ink-2">还没有视觉母图。上传一张参考图，为后续创作定下画面基调。</p>
          <Button v-if="draft.parentProjectId && draft.styleBible.masterAssetIds !== undefined" type="button" variant="ghost" size="sm" class="min-h-11 rounded-full text-meta text-ink-2 sm:min-h-8" @click="inherit('masterAssetIds')">恢复沿用上级母图</Button>
          <div v-if="PROJECTS.assetsError" class="space-y-2">
            <p class="text-meta text-ink-2">部分图片名称未能读取，仍可查看或上传母图。</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="loadAssets">重新读取图片名称</Button>
          </div>
        </section>

        <section class="min-w-0 space-y-5 border-t border-line pt-7" :aria-labelledby="`${uid}-bible`">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 flex-1 space-y-1">
              <h3 :id="`${uid}-bible`" class="text-head font-semibold tracking-tight text-ink">视觉圣经</h3>
              <p class="text-ui leading-relaxed text-ink-2">定下这个世界的审美、色调与禁止项，供生图和排版遵循{{ draft.parentProjectId ? '；留空项自动沿用上级母宇宙' : '' }}。</p>
            </div>
            <Button type="button" variant="outline" size="sm" class="min-h-11 shrink-0 rounded-lg text-ui sm:min-h-8" @click="copyBiblePrompt">
              <Transition name="icon-pop" mode="out-in">
                <Check v-if="bibleCopied" key="copied" class="size-3.5 text-accent-brand" aria-hidden="true" />
                <Copy v-else key="copy" class="size-3.5" aria-hidden="true" />
              </Transition>
              <span>{{ bibleCopied ? '已复制指令' : '复制画风指令给 AI' }}</span>
            </Button>
          </div>
          <div v-if="draft.parentProjectId && PROJECTS.state[draft.parentProjectId] === 'error'" class="space-y-2">
            <p class="text-meta text-ink-2">上级视觉设定暂时未能读取；保存仍会按上级设定继承。</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="loadProfile(draft.parentProjectId)">重新读取上级设定</Button>
          </div>
          <div class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div
              v-for="field in coreBibleFields"
              :key="field.key"
              class="min-w-0 space-y-1.5 rounded-xl bg-side/70 p-4 transition focus-within:bg-side focus-within:ring-1 focus-within:ring-ring/25"
            >
              <label :for="`${uid}-${field.key}`" class="block text-meta font-semibold text-ink-2">{{ field.label }}</label>
              <p v-if="field.array || inheritedHint(field.key)" :id="`${uid}-${field.key}-hint`" class="whitespace-pre-wrap break-words text-meta text-ink-3">{{ [field.array ? '逗号或换行分隔，最多 16 项，每项最多 1000 字。' : '', inheritedHint(field.key)].filter(Boolean).join('\n') }}</p>
              <Textarea :id="`${uid}-${field.key}`" :name="field.key" :model-value="bibleText[field.key] ?? ''" rows="3" :maxlength="field.array ? undefined : 100000" :aria-describedby="field.array || inheritedHint(field.key) ? `${uid}-${field.key}-hint` : undefined" class="rounded-none border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0 sm:text-ui" @update:model-value="value => setBible(field.key, value, field.array)" />
              <Button v-if="draft.parentProjectId && draft.styleBible[field.key] !== undefined" type="button" variant="ghost" size="sm" class="min-h-11 px-1.5 py-0.5 text-meta text-ink-2 sm:min-h-7 sm:h-auto" :aria-label="`恢复沿用上级：${field.label}`" @click="inherit(field.key)">恢复沿用上级</Button>
            </div>
          </div>
          <AtelierDisclosure :default-open="hasAdvancedBible" title="更多世界观细节（时代文化、建筑材质、构图与备注）" class="border-t border-line pt-2" summary-class="text-ui font-medium text-ink-2">
            <div class="grid grid-cols-1 gap-3.5 pt-2 md:grid-cols-2">
              <div
                v-for="field in advancedBibleFields"
                :key="field.key"
                class="min-w-0 space-y-1.5 rounded-xl bg-side/70 p-4 transition focus-within:bg-side focus-within:ring-1 focus-within:ring-ring/25"
              >
                <label :for="`${uid}-${field.key}`" class="block text-meta font-semibold text-ink-2">{{ field.label }}</label>
                <p v-if="field.array || inheritedHint(field.key)" :id="`${uid}-${field.key}-hint`" class="whitespace-pre-wrap break-words text-meta text-ink-3">{{ [field.array ? '逗号或换行分隔，最多 16 项，每项最多 1000 字。' : '', inheritedHint(field.key)].filter(Boolean).join('\n') }}</p>
                <Textarea :id="`${uid}-${field.key}`" :name="field.key" :model-value="bibleText[field.key] ?? ''" rows="3" :maxlength="field.array ? undefined : 100000" :aria-describedby="field.array || inheritedHint(field.key) ? `${uid}-${field.key}-hint` : undefined" class="rounded-none border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0 sm:text-ui" @update:model-value="value => setBible(field.key, value, field.array)" />
                <Button v-if="draft.parentProjectId && draft.styleBible[field.key] !== undefined" type="button" variant="ghost" size="sm" class="min-h-11 px-1.5 py-0.5 text-meta text-ink-2 sm:min-h-7 sm:h-auto" :aria-label="`恢复沿用上级：${field.label}`" @click="inherit(field.key)">恢复沿用上级</Button>
              </div>
            </div>
          </AtelierDisclosure>
          <AtelierDisclosure v-if="profile.parentChain?.length" title="合并后的最终视觉圣经" class="border-t border-line pt-2" summary-class="text-ui font-medium text-ink-2">
            <p class="my-2 break-words text-meta text-ink-2">{{ profile.parentChain.map(project => project.title).join(' → ') }} → {{ profile.title }} · 已保存版本{{ dirty ? '（当前改动保存后更新）' : '' }}</p>
            <dl class="space-y-4 py-2" data-resolved-bible>
              <div v-for="(value, key) in profile.resolvedStyleBible" :key="key">
                <dt class="text-meta font-medium text-ink-2">{{ BIBLE_FIELDS.find(field => field.key === key)?.label ?? '视觉母图' }} · {{ sourceName(key) }}</dt>
                <dd class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ key === 'masterAssetIds' ? (value as string[]).map((id, index) => assetName(id, index)).join('、') || '空' : display(value) || '空' }}</dd>
              </div>
            </dl>
          </AtelierDisclosure>
        </section>
      </fieldset>
    </template>
  </form>
</template>
