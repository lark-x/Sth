<script setup lang="ts">
import { computed, inject, reactive, ref, watch } from 'vue'
import { ArrowLeft, Copy } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { LIBRARY, loadLibrary } from '../library/library'
import { CREATION, openCreation } from '../library/creation'
import { PROJECTS, cancelEdit, checkPack, discardDraft, fromProfile, keepMine, loadAssets, loadConflict, loadProfile, restorePendingWrites, saveDraft, saveProfile, takeTheirs } from './projects'
import { BIBLE_FIELDS, type ProfileDraft, type StyleBible } from './project-types'

const props = defineProps<{ projectId?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const selected = computed(() => props.projectId ?? LIBRARY.projects[0]?.projectId ?? '')
const profile = computed(() => PROJECTS.profiles[selected.value])
const result = computed(() => PROJECTS.checks[selected.value])
const dirty = computed(() => !!PROJECTS.drafts[selected.value])
const saveState = computed(() => PROJECTS.save[selected.value])
const ready = ref(false), baseline = ref(''), asset = ref(''), copied = ref('')
const draft = reactive<ProfileDraft>({ kind: 'standalone', slug: '', parentProjectId: '', summary: '', styleBible: {} })
const selectClass = 'mt-1.5 h-11 w-full min-w-0 rounded-md border border-input bg-paper px-3 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11'
const command = computed(() => `npm run export:pack -- --project ${selected.value} --out "./story-pack" --strict --deterministic`)
const counts = { chapters: '章节', scenes: '场景', adoptedScenes: '已采用场景', branches: '分支', entities: '实体', relations: '关系', characters: '角色', confirmedDecisions: '已确认决定', facts: '故事事实', assets: '资源' } as const
function reset() {
  if (!profile.value) return
  const initial = fromProfile(profile.value)
  baseline.value = JSON.stringify(initial)
  Object.assign(draft, JSON.parse(JSON.stringify(PROJECTS.drafts[selected.value]?.value ?? initial)))
}
watch(selected, async (id, _, cleanup) => {
  let live = true
  cleanup(() => { live = false })
  ready.value = false; copied.value = ''; asset.value = ''
  if (!id) return
  await restorePendingWrites()
  await loadProfile(id)
  if (!live) return
  reset(); ready.value = true
  void loadAssets()
}, { immediate: true })
watch(draft, () => {
  if (!ready.value || !profile.value) return
  if (JSON.stringify(draft) === baseline.value && !['saving', 'uncertain'].includes(saveState.value ?? '')) discardDraft(selected.value)
  else saveDraft(selected.value, draft)
}, { deep: true })
function setBible(key: Exclude<keyof StyleBible, 'masterAssetIds'>, value: string | number, array?: boolean) {
  Object.assign(draft.styleBible, { [key]: array ? String(value).split(/[,，\n]/).map(x => x.trim()).filter(Boolean) : String(value) })
}
function fieldValue(key: keyof StyleBible) { const value = draft.styleBible[key]; return Array.isArray(value) ? value.join('\n') : value ?? '' }
function inherit(key: keyof StyleBible) { delete draft.styleBible[key] }
function addAsset() { if (asset.value) draft.styleBible.masterAssetIds = [...new Set([...(draft.styleBible.masterAssetIds ?? []), asset.value])]; asset.value = '' }
async function save() { const id = selected.value; await saveProfile(id, draft); if (selected.value === id && !PROJECTS.drafts[id]) reset() }
async function copy() { try { await navigator.clipboard.writeText(command.value); copied.value = '命令已复制' } catch { copied.value = '剪贴板不可用，请选择命令手动复制。' } }
function sourceName(key: keyof StyleBible) { const id = profile.value?.styleBibleSources?.[key]?.inheritedFromProjectId; return LIBRARY.projects.find(p => p.projectId === id)?.title ?? '' }
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex min-h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" as="a" href="/settings" aria-label="返回设置" class="-ml-2 text-ink-2" data-nav data-current="true" @click.prevent="navigate('/settings')"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate">作品设定与导出</h1><span v-if="dirty" aria-label="未保存" class="size-1.5 flex-none rounded-full bg-brand" />
    </header>
    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-16 pt-4 sm:px-14"><div class="mx-auto max-w-[36em]">
        <p v-if="LIBRARY.state === 'loading'" role="status" class="text-ui text-ink-3">正在读取作品…</p>
        <div v-else-if="LIBRARY.state === 'error'"><p class="text-ui text-ink-2">作品列表没有读出来。</p><Button variant="ghost" @click="loadLibrary().catch(() => {})">重试</Button></div>
        <div v-else-if="!LIBRARY.projects.length">
          <p class="text-ui text-ink-3">还没有作品。创建作品后，可以在这里维护设定并检查导出包。</p>
          <Button variant="ghost" class="-ml-3 mt-2 text-ink-2" :disabled="CREATION.busy" @click="openCreation('project')">新建作品</Button>
        </div>
        <template v-else>
          <div class="flex items-end gap-2">
            <label class="block min-w-0 flex-1 text-ui text-ink-2">作品<select aria-label="作品" :value="selected" :class="selectClass" @change="navigate(`/settings/projects?projectId=${encodeURIComponent(($event.target as HTMLSelectElement).value)}`)"><option v-for="p in LIBRARY.projects" :key="p.projectId" :value="p.projectId">{{ p.title }}</option></select></label>
            <Button variant="ghost" class="shrink-0 text-ink-2" :disabled="CREATION.busy" @click="openCreation('project')">新建作品</Button>
          </div>
          <p v-if="!ready" role="status" class="mt-5 text-ui text-ink-3">正在读取设定…</p>
          <div v-else-if="PROJECTS.state[selected] === 'error'" class="mt-5"><p role="alert" class="text-ui text-brand">{{ PROJECTS.error[selected] }}</p><Button variant="ghost" @click="loadProfile(selected).then(reset)">重试</Button></div>
          <template v-else-if="profile">
            <section class="mt-6" aria-labelledby="chapters-cap">
              <div class="flex items-center justify-between gap-2">
                <h2 id="chapters-cap" class="text-cap font-semibold text-ink-3">章节</h2>
                <Button variant="ghost" size="sm" class="text-ink-2" :disabled="CREATION.busy" @click="openCreation('chapter', selected)">新建章节</Button>
              </div>
              <ul v-if="LIBRARY.chapters[selected]?.length" class="mt-1">
                <li v-for="chapter in LIBRARY.chapters[selected]" :key="chapter.chapterId">
                  <Button variant="ghost" as="a" :href="chapter.href" class="-ml-3 w-full justify-start text-ink-2" @click.prevent="navigate(chapter.href)"><span class="truncate">{{ chapter.title }}</span></Button>
                </li>
              </ul>
              <p v-else class="mt-1 text-meta text-ink-3">还没有章节。</p>
            </section>
            <form aria-label="作品设定" class="mt-8 space-y-5" @submit.prevent="save">
              <h2 class="text-cap font-semibold text-ink-3">作品层级</h2>
              <label class="block text-ui text-ink-2">作品类型<select aria-label="作品类型" v-model="draft.kind" :class="selectClass"><option value="standalone">独立作品</option><option value="universe">母宇宙</option><option value="world">子世界</option></select></label>
              <label class="block text-ui text-ink-2">Slug（可选）<Input v-model="draft.slug" pattern="[a-z][a-z0-9_\-]{0,63}" autocapitalize="none" :spellcheck="false" placeholder="如 cedar-ford" class="mt-1.5" /></label>
              <label class="block text-ui text-ink-2">上级作品<select aria-label="上级作品" v-model="draft.parentProjectId" :class="selectClass"><option value="">无上级作品</option><option v-for="p in LIBRARY.projects.filter(p => p.projectId !== selected)" :key="p.projectId" :value="p.projectId">{{ p.title }}</option></select></label>
              <label class="block text-ui text-ink-2">简介<Textarea v-model="draft.summary" rows="3" class="mt-1.5" /></label>
              <fieldset class="space-y-5 pt-5">
                <legend class="text-cap font-semibold text-ink-3">视觉圣经</legend>
                <p class="text-meta text-ink-3">未设置的字段沿用上级作品。清空已设置的字段会覆盖为空；选择“使用上级”可恢复继承。</p>
                <div v-for="field in BIBLE_FIELDS" :key="field.key">
                  <label class="block text-ui text-ink-2">{{ field.label }}<span v-if="field.array" class="ml-2 text-meta text-ink-3">逗号或换行分隔，最多 16 项</span><Textarea :model-value="fieldValue(field.key)" rows="2" class="mt-1.5" @update:model-value="value => setBible(field.key, value, field.array)" /></label>
                  <Button v-if="draft.styleBible[field.key] !== undefined" type="button" variant="ghost" size="sm" class="mt-1 text-ink-3" @click="inherit(field.key)">使用上级</Button>
                </div>
                <div>
                  <label class="block text-ui text-ink-2">视觉母图<select aria-label="视觉母图" v-model="asset" :class="selectClass"><option value="">选择已有图片</option><option v-for="a in PROJECTS.assets.filter(a => !draft.styleBible.masterAssetIds?.includes(a.assetId))" :key="a.assetId" :value="a.assetId">{{ a.name || a.assetId }}</option></select></label>
                  <Button type="button" variant="ghost" :disabled="!asset || (draft.styleBible.masterAssetIds?.length ?? 0) >= 16" @click="addAsset">添加母图</Button>
                  <ul class="mt-2 space-y-2"><li v-for="id in draft.styleBible.masterAssetIds" :key="id" class="flex items-center gap-3"><img :src="`/api/web/assets/${encodeURIComponent(id)}/content`" alt="" class="size-11 object-contain" /><span class="min-w-0 flex-1 break-words text-ui text-ink-2">{{ PROJECTS.assets.find(a => a.assetId === id)?.name || id }}</span><Button type="button" variant="ghost" @click="draft.styleBible.masterAssetIds = draft.styleBible.masterAssetIds?.filter(x => x !== id)">移除母图</Button></li></ul>
                  <Button v-if="draft.styleBible.masterAssetIds !== undefined" type="button" variant="ghost" size="sm" class="text-ink-3" @click="inherit('masterAssetIds')">使用上级母图</Button>
                  <p v-if="PROJECTS.assetsError" role="alert" class="text-meta text-brand">{{ PROJECTS.assetsError }}<Button type="button" variant="ghost" @click="loadAssets">重新读取图片</Button></p>
                  <p v-else-if="!PROJECTS.assets.length" class="text-meta text-ink-3">还没有可选图片。</p>
                </div>
              </fieldset>
              <div v-if="saveState === 'conflict'" role="alert" class="text-ui text-ink-2"><p>作品设定在别处改过了。你的改动仍保留在这里。</p><div class="mt-2 flex flex-wrap gap-1"><Button type="button" variant="ghost" :disabled="!PROJECTS.conflict[selected]" @click="keepMine(selected)">保留我的改动</Button><Button type="button" variant="ghost" :disabled="!PROJECTS.conflict[selected]" @click="takeTheirs(selected); reset()">改用最新版本</Button><Button v-if="!PROJECTS.conflict[selected]" type="button" variant="ghost" @click="loadConflict(selected)">重新读取</Button></div></div>
              <p v-if="saveState === 'uncertain'" role="status" class="text-meta text-brand">保存结果未确认，再次保存会先核对回执。</p><p v-else-if="PROJECTS.error[selected]" role="alert" class="text-meta text-brand">{{ PROJECTS.error[selected] }}</p>
              <div class="flex flex-wrap gap-2"><Button type="submit" variant="ghost" :disabled="!dirty || saveState === 'saving' || saveState === 'conflict'">{{ saveState === 'saving' ? '正在保存' : '保存设定' }}</Button><Button type="button" variant="ghost" :disabled="saveState === 'saving'" @click="cancelEdit(selected); reset()">取消改动</Button><p v-if="!dirty && profile.revision" role="status" class="self-center text-meta text-ink-3">已保存 · 修订 {{ profile.revision }}</p></div>
            </form>
            <section v-if="profile.parentChain?.length" class="mt-10" aria-labelledby="merged-cap">
              <h2 id="merged-cap" class="text-cap font-semibold text-ink-3">合并后视觉圣经</h2><p class="mt-2 text-meta text-ink-3">{{ profile.parentChain.map(p => p.title).join(' → ') }} → {{ profile.title }} · 已保存版本</p>
              <dl class="mt-4 space-y-4" data-resolved-bible><div v-for="(value, field) in profile.resolvedStyleBible" :key="field"><dt class="text-cap text-ink-3">{{ BIBLE_FIELDS.find(f => f.key === field)?.label ?? '视觉母图' }} · {{ sourceName(field) }}</dt><dd class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ Array.isArray(value) ? value.join('、') || '空' : value || '空' }}</dd></div></dl>
            </section>
            <section class="mt-10" aria-labelledby="export-cap">
              <h2 id="export-cap" class="text-cap font-semibold text-ink-3">Story Pack 导出自检</h2><p class="mt-2 text-meta text-ink-3">检查已保存的内容。离线导出命令在本机终端运行。</p>
              <Button variant="ghost" class="mt-3" :disabled="dirty || saveState === 'saving' || PROJECTS.checking[selected]" @click="checkPack(selected)">{{ PROJECTS.checking[selected] ? '正在检查' : '检查导出包' }}</Button>
              <p v-if="dirty" class="mt-1 text-meta text-ink-3">先保存设定，再检查导出包。</p><p v-if="PROJECTS.checkError[selected]" role="alert" class="mt-2 text-meta text-brand">{{ PROJECTS.checkError[selected] }}</p>
              <div v-if="result" class="mt-5 space-y-5" data-pack-result>
                <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-ui"><div v-for="(label, key) in counts" :key="key" class="flex justify-between gap-2" :data-pack-count="key"><dt class="text-ink-2">{{ label }}</dt><dd class="tabular-nums text-ink">{{ result.counts[key] }}</dd></div></dl>
                <div><p class="text-cap text-ink-3">contentSha256</p><code class="mt-1 block break-all text-meta text-ink-2" data-content-sha>{{ result.contentSha256 }}</code></div>
                <p v-if="!result.validation.errors.length && !result.validation.warnings.length" role="status" class="text-ui text-ink-2">检查通过，没有错误或警告。</p>
                <section v-for="kind in (['errors', 'warnings'] as const)" v-show="result.validation[kind].length" :key="kind" :data-diagnostics="kind"><h3 class="text-cap text-ink-3">{{ kind === 'errors' ? '错误' : '警告' }}</h3><ul class="mt-2 space-y-2"><li v-for="(d, i) in result.validation[kind]" :key="i" class="break-words text-ui" :class="kind === 'errors' ? 'text-brand' : 'text-ink-2'">{{ d.message }}<span v-if="d.resourceId" class="block text-meta text-ink-3">{{ d.resourceKind }} · {{ d.resourceId }}</span></li></ul></section>
              </div>
              <div class="mt-5"><p class="text-cap text-ink-3">离线导出命令</p><code class="mt-2 block select-all break-all text-meta leading-7 text-ink-2" data-export-command>{{ command }}</code><Button variant="ghost" class="mt-2" @click="copy"><Copy class="size-4" />复制命令</Button><p v-if="copied" role="status" class="mt-1 text-meta text-ink-3">{{ copied }}</p></div>
            </section>
          </template>
        </template>
      </div></div>
    </ScrollArea>
  </section>
</template>
