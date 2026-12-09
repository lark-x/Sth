<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { ArrowLeft, Check, ChevronRight, Circle, Copy } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { assetContentHref, type AssetMetadata } from '../api/assets'
import { LIBRARY, loadLibrary } from '../library/library'
import { CREATION, openCreation } from '../library/creation'
import { formatPackDiagnostic, generateSlug, PROJECT_KIND_LABEL } from '../lib/humanize'
import {
  PROJECTS, cancelEdit, checkPack, discardDraft, fromProfile, keepMine, loadAssets, loadConflict,
  loadProfile, restorePendingWrites, saveDraft, saveProfile, takeTheirs,
} from '../settings/projects'
import { BIBLE_FIELDS, type Diagnostic, type ProfileDraft, type StyleBible } from '../settings/project-types'
import FactsTab from './FactsTab.vue'
import type { ProjectTab } from '../router'

const props = defineProps<{ projectId?: string, initialTab?: ProjectTab, fromSettings?: boolean }>()
const navigate = inject<(path: string) => void>('navigate')!
const domainEscape = inject<() => void>('domainEscape', () => {})
const uid = useId()
const tabs: { value: ProjectTab, label: string }[] = [
  { value: 'overview', label: '概览与章节' }, { value: 'bible', label: '视觉圣经' },
  { value: 'facts', label: '故事事实' }, { value: 'export', label: '导出故事包' },
]
const editTabs = ['overview', 'bible'] as const
const activeTab = ref<ProjectTab>(props.initialTab ?? 'overview')
const selected = computed(() => props.projectId || LIBRARY.projects[0]?.projectId || '')
const profile = computed(() => PROJECTS.profiles[selected.value])
const title = computed(() => LIBRARY.projects.find(p => p.projectId === selected.value)?.title ?? profile.value?.title ?? '作品概览')
const chapters = computed(() => LIBRARY.chapters[selected.value] ?? [])
const result = computed(() => PROJECTS.checks[selected.value])
const dirty = computed(() => !!PROJECTS.drafts[selected.value])
const saveState = computed(() => PROJECTS.save[selected.value])
const ready = ref(false), baseline = ref(''), copied = ref('')
const commandMode = ref<'docker' | 'local'>('docker')
const failedImages = ref<string[]>([])
const draft = reactive<ProfileDraft>({ kind: 'standalone', slug: '', parentProjectId: '', summary: '', styleBible: {} })
let hydrating = false
let loadSequence = 0
const selectClass = 'h-11 w-full min-w-0 rounded-md border border-input bg-paper px-3 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 sm:text-ui coarse:h-11'
const tabClass = 'h-11 flex-none rounded-none border-0 border-b-2 border-transparent px-3 text-ui text-ink-2 shadow-none data-[state=active]:border-ink-2 data-[state=active]:bg-paper data-[state=active]:text-ink data-[state=active]:shadow-none sm:h-9 coarse:h-11'
const counts = { chapters: '章节', scenes: '场景', adoptedScenes: '已采用场景', branches: '分支', entities: '设定实体', relations: '实体关系', characters: '角色', confirmedDecisions: '已确认决定', facts: '故事事实', assets: '图片与音频' } as const

function reset() {
  if (!profile.value) return
  hydrating = true
  const initial = fromProfile(profile.value)
  baseline.value = JSON.stringify(initial)
  Object.assign(draft, JSON.parse(JSON.stringify(PROJECTS.drafts[selected.value]?.value ?? initial)))
  hydrating = false
}
async function refreshProfile() {
  const id = selected.value, sequence = ++loadSequence
  ready.value = false
  if (!id) return
  await restorePendingWrites()
  if (sequence !== loadSequence) return
  await loadProfile(id)
  if (sequence !== loadSequence || selected.value !== id) return
  reset(); ready.value = true
  // The read-only snapshot must never hold up the editable profile.
  if (PROJECTS.state[id] === 'ready') void checkPack(id)
}
watch(selected, () => {
  copied.value = ''; failedImages.value = []
  void refreshProfile()
}, { immediate: true, flush: 'sync' })
watch(() => props.initialTab, value => { activeTab.value = value ?? 'overview' })
watch(draft, () => {
  if (hydrating || !ready.value || !profile.value) return
  if (JSON.stringify(draft) === baseline.value && !['saving', 'uncertain', 'conflict'].includes(saveState.value ?? '')) discardDraft(selected.value)
  else saveDraft(selected.value, draft)
}, { deep: true, flush: 'sync' })
watch([activeTab, ready], ([tab, loaded]) => {
  if (!loaded || !profile.value) return
  void nextTick(() => revealTab(tab))
  if (tab === 'bible') void loadAssets()
  if (tab === 'export' && !dirty.value && saveState.value !== 'saving') void checkPack(selected.value)
})
watch(commandMode, () => { copied.value = '' })
onBeforeUnmount(() => { loadSequence++ })

const milestones = computed(() => {
  const pack = result.value
  const diagnostics = pack ? [...pack.validation.errors, ...pack.validation.warnings] : []
  const bible = profile.value?.resolvedStyleBible ?? profile.value?.styleBible ?? {}
  const hasBible = Object.values(bible).some(value => Array.isArray(value) ? value.length > 0 : !!value?.trim())
  const scope = encodeURIComponent(selected.value)
  return [
    { key: 'bible', label: '设定视觉圣经', complete: hasBible, tab: 'bible' as ProjectTab },
    { key: 'characters', label: '建立核心角色，补充外貌与参考图', complete: pack ? pack.counts.characters > 0 && !diagnostics.some(d => ['character_missing_visual_ref', 'character_missing_appearance_spec', 'missing_asset'].includes(d.code)) : undefined, href: `/characters?projectId=${scope}` },
    { key: 'entities', label: '建立地点与设定实体', complete: pack ? pack.counts.entities > 0 : undefined, href: `/entities?projectId=${scope}` },
    { key: 'chapters', label: '建立章节，采用至少一幕稿件', complete: pack ? pack.counts.chapters > 0 && pack.counts.adoptedScenes > 0 : undefined, href: chapters.value[0] ? chapterHref(chapters.value[0].chapterId) : undefined },
    { key: 'export', label: '导出包自检无错误', complete: pack ? pack.validation.errors.length === 0 : undefined, tab: 'export' as ProjectTab },
  ]
})
function milestoneState(complete: boolean | undefined) {
  return complete === undefined ? (PROJECTS.checking[selected.value] ? '检查中' : '待检查') : complete ? '已完成' : '待补充'
}
function chapterHref(id: string) { return `/chapters/${encodeURIComponent(id)}` }
function projectHref(id: string, tab: ProjectTab = activeTab.value) {
  const params = new URLSearchParams({ tab })
  if (props.fromSettings) { params.set('projectId', id); return `/settings/projects?${params}` }
  return `/projects/${encodeURIComponent(id)}?${params}`
}
function switchProject(event: Event) {
  const control = event.target as HTMLSelectElement, id = control.value
  // Keep the select truthful if the app's unsaved-changes guard cancels navigation.
  control.value = selected.value
  if (id && id !== selected.value) navigate(projectHref(id))
}
async function jumpTab(tab: ProjectTab) {
  changeTab(tab)
  await nextTick()
  document.getElementById(`${uid}-tab-${tab}`)?.focus({ preventScroll: true })
  revealTab(tab)
}
function changeTab(value: string | number) {
  const tab = tabs.find(item => item.value === value)?.value
  if (!tab) return
  activeTab.value = tab
  // Switching views keeps the same profile draft; reload and copied URLs retain the visible tab.
  history.replaceState(history.state, '', projectHref(selected.value, tab))
  window.dispatchEvent(new CustomEvent('sth:navigate', { detail: { identified: true } }))
}
function revealTab(tab: ProjectTab) {
  const trigger = document.getElementById(`${uid}-tab-${tab}`)
  const list = trigger?.closest<HTMLElement>('[role="tablist"]')
  if (!trigger || !list) return
  const target = trigger.getBoundingClientRect(), viewport = list.getBoundingClientRect()
  if (target.left < viewport.left) list.scrollLeft += target.left - viewport.left
  else if (target.right > viewport.right) list.scrollLeft += target.right - viewport.right
}
function followMilestone(item: typeof milestones.value[number]) {
  if (item.tab) void jumpTab(item.tab)
  else if (item.href) navigate(item.href)
  else openCreation('chapter', selected.value)
}
function setBible(key: Exclude<keyof StyleBible, 'masterAssetIds'>, value: string | number, array?: boolean) {
  Object.assign(draft.styleBible, { [key]: array ? String(value).split(/[,，\n]/).map(x => x.trim()).filter(Boolean) : String(value) })
}
function fieldValue(key: keyof StyleBible) { const value = draft.styleBible[key]; return Array.isArray(value) ? value.join('\n') : value ?? '' }
function inherit(key: keyof StyleBible) { delete draft.styleBible[key] }
function addMasterAsset(asset: AssetMetadata) {
  const ids = draft.styleBible.masterAssetIds ?? []
  if (ids.length >= 16 || ids.includes(asset.assetId) || asset.kind !== 'image') return
  if (!PROJECTS.assets.some(item => item.assetId === asset.assetId)) PROJECTS.assets.push(asset)
  draft.styleBible.masterAssetIds = [...ids, asset.assetId]
}
function assetName(id: string, index: number) { return PROJECTS.assets.find(asset => asset.assetId === id)?.name || `视觉母图 ${index + 1}` }
function sourceName(key: keyof StyleBible) {
  const id = profile.value?.styleBibleSources?.[key]?.inheritedFromProjectId
  return LIBRARY.projects.find(p => p.projectId === id)?.title ?? profile.value?.parentChain?.find(p => p.projectId === id)?.title ?? title.value
}
async function save() {
  const id = selected.value, sequence = loadSequence
  await saveProfile(id, draft)
  if (sequence !== loadSequence || selected.value !== id) return
  reset()
  if (!PROJECTS.drafts[id] && !PROJECTS.save[id]) void checkPack(id)
}
function stopImeSubmit(event: KeyboardEvent) { if (event.key === 'Enter' && event.isComposing) event.preventDefault() }
function diagnosticTab(d: Diagnostic): ProjectTab {
  return ['missing_style_bible', 'missing_asset', 'invalid_master_asset_kind'].includes(d.code) ? 'bible' : 'overview'
}
const diagnosticGroups = computed(() => (['errors', 'warnings'] as const).map(kind => ({
  kind, label: kind === 'errors' ? '需要修复' : '可以补充',
  items: (result.value?.validation[kind] ?? []).map(d => {
    const formatted = formatPackDiagnostic(d, { projectId: selected.value })
    const url = formatted.href ? new URL(formatted.href, location.origin) : undefined
    const projectLink = url?.pathname === '/settings/projects' || (url?.pathname.startsWith('/projects/') && url.searchParams.get('step') === 'world')
    const targetId = url?.pathname.startsWith('/projects/') ? decodeURIComponent(url.pathname.slice('/projects/'.length)) : url?.searchParams.get('projectId') ?? selected.value
    const targetTab = tabs.find(tab => tab.value === url?.searchParams.get('tab'))?.value ?? diagnosticTab(d)
    return { ...formatted, tab: projectLink && targetId === selected.value ? targetTab : undefined,
      href: projectLink ? projectHref(targetId, targetTab) : formatted.href }
  }),
})))
function repair(item: typeof diagnosticGroups.value[number]['items'][number]) {
  if (item.tab) void jumpTab(item.tab)
  else if (item.href) navigate(item.href)
}
const command = computed(() => {
  // Refuse shell metacharacters from an invalid deep link.
  if (!/^[a-zA-Z0-9_.:-]+$/.test(selected.value)) return ''
  const args = `--project "${selected.value}" --out ${commandMode.value === 'docker' ? '/tmp/sth-story-pack' : '"./story-pack"'} --strict --deterministic`
  return commandMode.value === 'docker'
    ? `docker compose exec -T web node scripts/export-pack.ts ${args}\ndocker compose cp web:/tmp/sth-story-pack ./story-pack`
    : `npm run export:pack -- ${args}`
})
async function copyCommand() {
  const text = command.value
  if (!text) return
  try { await navigator.clipboard.writeText(text); if (text === command.value) copied.value = '命令已复制' }
  catch { if (text === command.value) copied.value = '剪贴板不可用，请选择命令手动复制。' }
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex min-h-14 flex-none flex-wrap items-center gap-2 px-5 py-2">
      <Button v-if="fromSettings" variant="ghost" size="icon-sm" as="a" href="/settings" aria-label="返回设置" class="-ml-2 flex-none text-ink-2" data-nav data-current="true" @click.prevent="navigate('/settings')"><ArrowLeft class="size-4" aria-hidden="true" /></Button>
      <Button v-else variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 flex-none text-ink-2 sm:hidden" @click="domainEscape"><ArrowLeft class="size-4" aria-hidden="true" /></Button>
      <div v-if="LIBRARY.projects.length && (fromSettings || LIBRARY.projects.length > 1)" class="min-w-0 flex-1 basis-32">
        <h1 class="sr-only">{{ title }} · 作品概览</h1>
        <label :for="`${uid}-project`" class="sr-only">作品</label>
        <select :id="`${uid}-project`" name="project" :value="selected" :class="selectClass" data-nav :data-current="!fromSettings || undefined" @change="switchProject">
          <option v-if="selected && !LIBRARY.projects.some(p => p.projectId === selected)" :value="selected">{{ title }}</option>
          <option v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">{{ project.title }}</option>
        </select>
      </div>
      <h1 v-else data-nav data-current="true" tabindex="-1" class="page-title min-w-0 flex-1 truncate">{{ title }}<span class="sr-only"> · 作品总览</span></h1>
      <span v-if="dirty" role="status" class="flex-none"><span class="block size-1.5 rounded-full bg-brand" aria-hidden="true" /><span class="sr-only">未保存</span></span>
      <Button v-if="LIBRARY.projects.length" type="button" variant="ghost" class="shrink-0 text-ink-2" :disabled="CREATION.busy" @click="openCreation('project')">新建作品</Button>
    </header>
    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-16 pt-3 sm:px-10 lg:px-14"><div class="mx-auto max-w-[42em]">
        <p v-if="LIBRARY.state === 'loading'" role="status" class="text-ui text-ink-2">正在读取作品…</p>
        <div v-else-if="LIBRARY.state === 'error'" class="space-y-2"><p role="alert" class="text-ui text-brand">作品列表没有读出来。</p><Button type="button" variant="ghost" @click="loadLibrary().catch(() => {})">重新读取作品</Button></div>
        <div v-else-if="!LIBRARY.projects.length" class="space-y-3 py-8">
          <h2 class="text-head font-medium text-ink">从一部作品开始</h2>
          <p class="text-ui leading-relaxed text-ink-2">创建作品后，就可以整理世界设定、安排章节，慢慢写出第一个故事。</p>
          <Button type="button" variant="ghost" class="-ml-3 text-ink-2" :disabled="CREATION.busy" @click="openCreation('project')">新建作品</Button>
        </div>
        <p v-else-if="!ready" role="status" class="text-ui text-ink-2">正在读取设定…</p>
        <div v-else-if="PROJECTS.state[selected] === 'error'" class="space-y-2"><p role="alert" class="text-ui text-brand">{{ PROJECTS.error[selected] }}</p><Button type="button" variant="ghost" @click="refreshProfile">重新读取设定</Button></div>
        <Tabs v-else-if="profile" :key="selected" :model-value="activeTab" orientation="horizontal" activation-mode="manual" class="min-w-0 gap-6" @update:model-value="changeTab">
          <TabsList aria-label="作品内容" class="scroll-sth h-auto w-full justify-start overflow-x-auto rounded-none bg-paper p-1">
            <TabsTrigger v-for="tab in tabs" :id="`${uid}-tab-${tab.value}`" :key="tab.value" :value="tab.value" :class="tabClass">{{ tab.label }}</TabsTrigger>
          </TabsList>
          <TabsContent v-for="tab in editTabs" :key="tab" :value="tab" class="min-w-0 space-y-9 focus-visible:ring-2 focus-visible:ring-ring/45">
            <section v-if="tab === 'overview'" :aria-labelledby="`${uid}-checklist`">
              <h2 :id="`${uid}-checklist`" class="text-cap font-semibold text-ink-3">创作就绪清单</h2>
              <p class="mt-2 text-meta text-ink-2">按已保存内容检查，可以从任意一项开始。</p>
              <ul class="mt-2" role="list"><li v-for="item in milestones" :key="item.key">
                <Button type="button" variant="ghost" :as="item.href ? 'a' : 'button'" :href="item.href" class="h-auto min-h-11 w-full justify-start gap-3 whitespace-normal px-0 py-2 text-left text-ui text-ink-2" :disabled="item.key === 'chapters' && !item.href && CREATION.busy" @click.prevent="followMilestone(item)">
                  <Check v-if="item.complete" class="size-4 shrink-0 text-ink-2" aria-hidden="true" /><Circle v-else class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <span class="min-w-0 flex-1 break-words">{{ item.label }}</span><span class="shrink-0 text-meta text-ink-3">{{ milestoneState(item.complete) }}</span><ChevronRight class="size-3.5 shrink-0" aria-hidden="true" />
                </Button>
              </li></ul>
              <div v-if="PROJECTS.checkError[selected]" class="mt-2 text-meta text-ink-2"><p role="status">清单暂时未能更新，仍可继续编辑。</p><Button type="button" variant="ghost" size="sm" :disabled="PROJECTS.checking[selected]" @click="checkPack(selected)">重新检查清单</Button></div>
            </section>
            <form :aria-label="tab === 'overview' ? '作品设定' : '视觉圣经'" class="space-y-5" :aria-busy="saveState === 'saving'" @submit.prevent="save" @keydown="stopImeSubmit">
              <fieldset :disabled="saveState === 'conflict'" class="min-w-0 space-y-5">
                <legend class="mb-3 text-cap font-semibold text-ink-3">{{ tab === 'overview' ? '基本设定' : '视觉圣经' }}</legend>
                <template v-if="tab === 'overview'">
                  <div class="space-y-1.5"><label :for="`${uid}-summary`" class="text-ui text-ink-2">作品简介</label><Textarea :id="`${uid}-summary`" v-model="draft.summary" name="summary" rows="3" :maxlength="100000" class="bg-paper text-body sm:text-ui" /></div>
                  <div class="space-y-1.5"><label :for="`${uid}-kind`" class="block text-ui text-ink-2">作品类型</label><select :id="`${uid}-kind`" v-model="draft.kind" name="kind" :class="selectClass"><option v-for="(label, kind) in PROJECT_KIND_LABEL" :key="kind" :value="kind">{{ label }}</option></select></div>
                  <div class="space-y-1.5"><label :for="`${uid}-parent`" class="block text-ui text-ink-2">上级作品</label><select :id="`${uid}-parent`" v-model="draft.parentProjectId" name="parentProjectId" :class="selectClass"><option value="">无上级作品</option><option v-for="project in LIBRARY.projects.filter(p => p.projectId !== selected)" :key="project.projectId" :value="project.projectId">{{ project.title }}</option></select></div>
                  <div class="space-y-1.5">
                    <label :for="`${uid}-slug`" class="block text-ui text-ink-2">导出代号（可选）</label>
                    <p :id="`${uid}-slug-hint`" class="text-meta text-ink-2">以英文字母开头，可含小写字母、数字、短横线和下划线，最多 64 个字符。</p>
                    <div class="flex flex-wrap gap-2"><Input :id="`${uid}-slug`" v-model="draft.slug" name="slug" pattern="[a-z][a-z0-9_\-]{0,63}" :maxlength="64" autocapitalize="none" autocorrect="off" :spellcheck="false" :aria-describedby="`${uid}-slug-hint`" placeholder="如 cedar-ford" class="min-w-0 flex-1 basis-40 bg-paper text-body sm:text-ui" /><Button type="button" variant="ghost" @click="draft.slug = generateSlug(title)">自动生成</Button></div>
                  </div>
                </template>
                <template v-else>
                  <p class="text-ui leading-relaxed text-ink-2">定义这个世界的画风基调、时代质感、色板、材质与禁止项；未设字段自动沿用上级母宇宙。</p>
                  <p class="text-meta text-ink-2">清空已设置的字段会覆盖为空；选择“使用上级”可恢复继承。</p>
                  <div v-for="field in BIBLE_FIELDS" :key="field.key" class="space-y-1.5">
                    <label :for="`${uid}-${field.key}`" class="block text-ui text-ink-2">{{ field.label }}</label>
                    <p v-if="field.array" :id="`${uid}-${field.key}-hint`" class="text-meta text-ink-2">逗号或换行分隔，最多 16 项。</p>
                    <Textarea :id="`${uid}-${field.key}`" :name="field.key" :model-value="fieldValue(field.key)" rows="2" :maxlength="field.array ? undefined : 100000" :aria-describedby="field.array ? `${uid}-${field.key}-hint` : undefined" class="bg-paper text-body sm:text-ui" @update:model-value="value => setBible(field.key, value, field.array)" />
                    <Button v-if="draft.styleBible[field.key] !== undefined" type="button" variant="ghost" size="sm" :aria-label="`${field.label}：使用上级`" class="text-ink-2" @click="inherit(field.key)">使用上级</Button>
                  </div>
                  <div class="space-y-3">
                    <AssetPickerUpload v-if="(draft.styleBible.masterAssetIds?.length ?? 0) < 16" :key="selected" mode="picker" kind="image" label="视觉母图" :exclude-ids="draft.styleBible.masterAssetIds" @select="addMasterAsset" />
                    <p v-else class="text-meta text-ink-2">已选 16 张视觉母图。移除一张后可以继续添加。</p>
                    <ul v-if="draft.styleBible.masterAssetIds?.length" role="list" class="space-y-3" aria-label="已选视觉母图"><li v-for="(id, index) in draft.styleBible.masterAssetIds" :key="id" class="flex min-w-0 items-center gap-3">
                      <img v-if="!failedImages.includes(id)" :src="assetContentHref(id)" :alt="assetName(id, index)" loading="lazy" class="size-16 shrink-0 rounded object-contain" @error="failedImages.push(id)" /><span v-else class="w-16 shrink-0 text-meta text-ink-2">预览不可用</span>
                      <span class="min-w-0 flex-1 break-words text-ui text-ink-2">{{ assetName(id, index) }}</span><Button type="button" variant="ghost" size="sm" :aria-label="`移除母图：${assetName(id, index)}`" @click="draft.styleBible.masterAssetIds = draft.styleBible.masterAssetIds?.filter(value => value !== id)">移除母图</Button>
                    </li></ul>
                    <Button v-if="draft.styleBible.masterAssetIds !== undefined" type="button" variant="ghost" size="sm" class="text-ink-2" @click="inherit('masterAssetIds')">使用上级母图</Button>
                    <p v-if="PROJECTS.assetsError" class="text-meta text-ink-2">部分图片名称未能读取，仍可查看母图或上传新图。<Button type="button" variant="ghost" size="sm" @click="loadAssets">重新读取名称</Button></p>
                  </div>
                </template>
              </fieldset>
              <div v-if="saveState === 'conflict'" role="alert" class="space-y-2 text-ui text-ink-2"><p>作品设定在别处改过了。你的改动仍保留在这里，请先选择要保留的版本。</p><div class="flex flex-wrap gap-1"><Button type="button" variant="ghost" :disabled="!PROJECTS.conflict[selected]" @click="keepMine(selected); reset()">保留我的改动</Button><Button type="button" variant="ghost" :disabled="!PROJECTS.conflict[selected]" @click="takeTheirs(selected); reset()">改用最新版本</Button><Button v-if="!PROJECTS.conflict[selected]" type="button" variant="ghost" @click="loadConflict(selected)">重新读取</Button></div></div>
              <p v-if="saveState === 'uncertain'" role="status" class="text-meta text-brand">保存结果未确认，再次保存会先核对回执。</p><p v-else-if="PROJECTS.error[selected]" role="alert" class="text-meta text-brand">{{ PROJECTS.error[selected] }}</p>
              <p v-if="dirty" class="text-meta text-ink-2">保存会同时保留基本设定和视觉圣经的改动。</p>
              <div class="flex flex-wrap items-center gap-2"><Button type="submit" variant="ghost" :disabled="!dirty || saveState === 'saving' || saveState === 'conflict'">{{ saveState === 'saving' ? '正在保存' : '保存设定' }}</Button><Button type="button" variant="ghost" :disabled="!dirty || saveState === 'saving'" @click="cancelEdit(selected); reset()">取消改动</Button><p v-if="!dirty && profile.revision" role="status" class="text-meta text-ink-3">已保存 · 修订 {{ profile.revision }}</p></div>
            </form>
            <section v-if="tab === 'overview'" :aria-labelledby="`${uid}-chapters`">
              <div class="flex items-center justify-between gap-2"><h2 :id="`${uid}-chapters`" class="text-cap font-semibold text-ink-3">章节</h2><Button type="button" variant="ghost" size="sm" class="text-ink-2" :disabled="CREATION.busy" @click="openCreation('chapter', selected)">新建章节</Button></div>
              <ul v-if="chapters.length" role="list" class="mt-2"><li v-for="chapter in chapters" :key="chapter.chapterId"><Button variant="ghost" as="a" :href="chapterHref(chapter.chapterId)" class="h-auto min-h-11 w-full justify-between whitespace-normal px-0 py-2 text-left text-ui text-ink-2" @click.prevent="navigate(chapterHref(chapter.chapterId))"><span class="min-w-0 break-words">{{ chapter.title }}</span><ChevronRight class="size-4 shrink-0" aria-hidden="true" /></Button></li></ul>
              <p v-else class="mt-2 text-ui text-ink-2">还没有章节。新建第一章，就可以开始安排场景和稿件。</p>
            </section>
            <section v-else-if="profile.parentChain?.length" :aria-labelledby="`${uid}-merged`">
              <h2 :id="`${uid}-merged`" class="text-cap font-semibold text-ink-3">合并后视觉圣经</h2><p class="mt-2 break-words text-meta text-ink-2">{{ profile.parentChain.map(p => p.title).join(' → ') }} → {{ profile.title }} · 已保存版本</p>
              <dl class="mt-4 space-y-4" data-resolved-bible><div v-for="(value, field) in profile.resolvedStyleBible" :key="field"><dt class="text-cap text-ink-3">{{ BIBLE_FIELDS.find(f => f.key === field)?.label ?? '视觉母图' }} · {{ sourceName(field) }}</dt><dd v-if="field === 'masterAssetIds'" class="mt-2 flex flex-wrap gap-2"><img v-for="(id, index) in (value as string[])" :key="id" :src="assetContentHref(id)" :alt="assetName(id, index)" loading="lazy" class="size-16 rounded object-contain" /><span v-if="!value?.length" class="text-ui text-ink-2">空</span></dd><dd v-else class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ Array.isArray(value) ? value.join('、') || '空' : value || '空' }}</dd></div></dl>
            </section>
          </TabsContent>
          <TabsContent value="facts" class="min-w-0 focus-visible:ring-2 focus-visible:ring-ring/45"><FactsTab :project-id="selected" /></TabsContent>
          <TabsContent value="export" class="min-w-0 space-y-8 focus-visible:ring-2 focus-visible:ring-ring/45">
            <section :aria-labelledby="`${uid}-export`">
              <h2 :id="`${uid}-export`" class="text-cap font-semibold text-ink-3">故事包导出自检</h2><p class="mt-2 text-ui leading-relaxed text-ink-2">检查已保存的故事与素材。补全需要修复的内容后，可以导出供离线使用的故事包。</p>
              <Button type="button" variant="ghost" class="mt-3" :disabled="dirty || saveState === 'saving' || PROJECTS.checking[selected]" @click="checkPack(selected)">{{ PROJECTS.checking[selected] ? '正在检查' : '检查导出包' }}</Button>
              <p v-if="dirty" class="mt-2 text-meta text-ink-2">先到概览或视觉圣经保存设定，再检查导出包。</p><p v-if="PROJECTS.checkError[selected]" role="alert" class="mt-2 text-meta text-brand">{{ PROJECTS.checkError[selected] }}</p>
              <div v-if="result" class="mt-5 space-y-6" data-pack-result>
                <dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-ui" aria-label="故事包内容统计"><div v-for="(label, key) in counts" :key="key" class="flex min-w-0 justify-between gap-2" :data-pack-count="key"><dt class="text-ink-2">{{ label }}</dt><dd class="shrink-0 tabular-nums text-ink">{{ result.counts[key] }}</dd></div></dl>
                <div><h3 class="text-cap text-ink-3">导出包校验指纹</h3><code class="mt-2 block select-all break-all text-meta text-ink-2" data-content-sha>{{ result.contentSha256 }}</code></div>
                <p v-if="!result.validation.errors.length && !result.validation.warnings.length" role="status" class="text-ui text-ink-2">检查通过，没有错误或警告。</p><p v-else-if="!result.validation.errors.length" role="status" class="text-ui text-ink-2">没有阻止导出的错误，以下内容仍可补充。</p>
                <section v-for="group in diagnosticGroups" v-show="group.items.length" :key="group.kind" :data-diagnostics="group.kind">
                  <h3 class="text-cap font-semibold text-ink-3">{{ group.label }}</h3>
                  <ul class="mt-3 space-y-5" role="list"><li v-for="(item, index) in group.items" :key="index" class="space-y-1.5"><h4 class="break-words text-ui font-medium" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ item.title }}</h4><p class="break-words text-ui leading-relaxed text-ink-2">{{ item.detail }}</p><Button v-if="item.href" variant="ghost" size="sm" as="a" :href="item.href" :aria-label="`去补充：${item.title}`" @click.prevent="repair(item)">去补充<ChevronRight class="size-3.5" aria-hidden="true" /></Button></li></ul>
                </section>
              </div>
            </section>
            <section :aria-labelledby="`${uid}-command`" class="space-y-3">
              <h2 :id="`${uid}-command`" class="text-cap font-semibold text-ink-3">离线导出命令</h2>
              <div class="flex flex-wrap gap-2" role="group" aria-label="运行方式"><Button type="button" variant="ghost" size="sm" :aria-pressed="commandMode === 'docker'" :class="{ 'bg-side': commandMode === 'docker' }" @click="commandMode = 'docker'">Docker（9321 容器）</Button><Button type="button" variant="ghost" size="sm" :aria-pressed="commandMode === 'local'" :class="{ 'bg-side': commandMode === 'local' }" @click="commandMode = 'local'">本机源码</Button></div>
              <p class="text-meta leading-relaxed text-ink-2">{{ commandMode === 'docker' ? '在运行 Docker 的电脑上，进入此工作区的 Compose 目录执行。第一行生成故事包，第二行复制到本机 story-pack 文件夹。' : '在运行此工作区的电脑上，进入 Sth 源码目录执行。故事包保存在 story-pack 文件夹中。' }}</p>
              <code v-if="command" class="block select-all whitespace-pre-wrap break-all rounded-md bg-side p-3 text-meta leading-7 text-ink-2" data-export-command>{{ command }}</code><p v-else class="text-meta text-ink-2">当前作品编号无法用于终端命令，请重新选择作品。</p>
              <Button type="button" variant="ghost" :disabled="!command" @click="copyCommand"><Copy class="size-4" aria-hidden="true" />复制命令</Button><p v-if="copied" role="status" class="text-meta text-ink-2">{{ copied }}</p>
            </section>
          </TabsContent>
        </Tabs>
      </div></div>
    </ScrollArea>
  </section>
</template>
