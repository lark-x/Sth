<script setup lang="ts">
import { computed, inject, reactive, watch } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { GENERATION, createDefinition, definitionDraft, discardDefinitionDraft, loadGenerationDetail, markDefinitionDirty, saveDefinition, saveDefinitionDraft } from './store'
import type { PlanDetail, RequirementDetail, TemplateDetail, TemplateField } from './types'

const props = defineProps<{ kind: 'template' | 'requirement' | 'plan', id?: string, revision?: number, isNew?: boolean }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })

const isNew = computed(() => props.isNew === true)
const historical = computed(() => props.revision !== undefined)
const current = computed(() => isNew.value ? null : GENERATION.detail as TemplateDetail | RequirementDetail | PlanDetail | null)
const state = computed(() => isNew.value ? 'ready' : GENERATION.detailState)
const editing = computed(() => !historical.value && (isNew.value || GENERATION.detailState === 'ready'))

const key = computed(() => isNew.value ? 'new' : props.id!)
const dirty = computed(() => GENERATION.dirty[`${props.kind}:${key.value}`])
const saveState = computed(() => GENERATION.save[`${props.kind}:${key.value}`])
const conflict = computed(() => GENERATION.conflict[`${props.kind}:${key.value}`])

const KIND_LABEL: Record<string, string> = { template: '内容模板', requirement: '写作要求', plan: '生成方案' }
const TEMPLATE_KINDS: [string, string][] = [['diary', '日记'], ['short-story', '短篇'], ['screenplay', '剧本'], ['shot-list', '分镜'], ['custom', '自定义']]
const FIELD_TYPES: [string, string][] = [['text', '文本'], ['integer', '整数'], ['boolean', '开关']]
const RESPONSE_FORMATS: [string, string][] = [['json-object', 'JSON 对象'], ['json-schema', 'JSON Schema']]

// 草稿本体存领域 store（切换条目、离页后再回来都不丢）；这里只做读写视图
interface DefinitionDraft {
  title: string
  templateKind: TemplateDetail['kind']
  fields: TemplateField[]
  viewpoint: string
  tone: string
  constraintsText: string
  provider: string
  model: string
  temperature: number | undefined
  topP: number | undefined
  maxOutputTokens: number | undefined
  responseFormat: '' | 'json-object' | 'json-schema'
}
function emptyDraft(): DefinitionDraft {
  return {
    title: '', templateKind: 'custom', fields: [{ key: '', label: '', type: 'text' }],
    viewpoint: '', tone: '', constraintsText: '',
    provider: '', model: '', temperature: undefined, topP: undefined, maxOutputTokens: undefined, responseFormat: '',
  }
}
const draft = reactive<DefinitionDraft>(definitionDraft<DefinitionDraft>(props.kind, key.value) ?? emptyDraft())

function resetDraft() {
  // 服务端版本是草稿的唯一来源：保存成功、放弃草稿、改用最新版本时走这里
  if (isNew.value) {
    Object.assign(draft, emptyDraft(), { fields: [{ key: '', label: '', type: 'text' }] })
    return
  }
  const c = current.value
  if (!c) return
  draft.title = c.title
  if (props.kind === 'template') {
    const t = c as TemplateDetail
    draft.templateKind = t.kind
    draft.fields = t.fields.map(f => ({ ...f }))
  } else if (props.kind === 'requirement') {
    const r = c as RequirementDetail
    draft.viewpoint = r.viewpoint ?? ''
    draft.tone = r.tone ?? ''
    draft.constraintsText = (r.constraints ?? []).join('\n')
  } else {
    const p = c as PlanDetail
    draft.provider = p.provider
    draft.model = p.model
    draft.temperature = p.parameters.temperature
    draft.topP = p.parameters.topP
    draft.maxOutputTokens = p.parameters.maxOutputTokens
    draft.responseFormat = p.parameters.responseFormat ?? ''
  }
}
/** 上一次的草稿存在 store：切换条目、离页再回来都先恢复；没有存过的才用服务端版本重置 */
function hydrateDraft() {
  const kept = definitionDraft<DefinitionDraft>(props.kind, key.value)
  if (!kept) { resetDraft(); return }
  Object.assign(draft, kept, { fields: kept.fields.map(f => ({ ...f })) })
}

watch(() => [props.kind, props.id, props.revision, isNew.value] as ['template' | 'requirement' | 'plan', string | undefined, number | undefined, boolean], async ([kind, id, revision]) => {
  if (isNew.value) { hydrateDraft(); return }
  if (!id) return
  // 失效检查：请求完成前已换到另一个定义时，迟到的结果不得重置当前草稿
  const target = id
  try {
    await loadGenerationDetail(kind, target, revision)
    if (props.kind !== kind || props.id !== target || props.revision !== revision || isNew.value) return
    hydrateDraft()
  } catch { /* 错误状态由模板展示 */ }
}, { immediate: true })

// 草稿本体写回领域 store：组件卸载、页面切换后仍可恢复，离页提示只看 store 的 dirty
watch(draft, value => { saveDefinitionDraft(props.kind, key.value, JSON.parse(JSON.stringify(value)) as Record<string, unknown>) }, { deep: true })

function draftInput(): Record<string, unknown> {
  if (props.kind === 'template') {
    return {
      title: draft.title,
      kind: draft.templateKind,
      fields: draft.fields.map(f => ({ ...f })),
    }
  }
  if (props.kind === 'requirement') {
    const constraints = draft.constraintsText.split('\n').map(s => s.trim()).filter(Boolean)
    return {
      title: draft.title,
      ...(draft.viewpoint.trim() ? { viewpoint: draft.viewpoint } : {}),
      ...(draft.tone.trim() ? { tone: draft.tone } : {}),
      ...(constraints.length ? { constraints } : {}),
    }
  }
  const parameters: Record<string, unknown> = {}
  // number 输入清空时 v-model.number 会写入 '' 而非 undefined：空串不能当数值提交（schema 400），按「未填」略过
  const numeric = (v: number | '' | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const temperature = numeric(draft.temperature)
  const topP = numeric(draft.topP)
  const maxOutputTokens = numeric(draft.maxOutputTokens)
  if (temperature !== undefined) parameters.temperature = temperature
  if (topP !== undefined) parameters.topP = topP
  if (maxOutputTokens !== undefined) parameters.maxOutputTokens = maxOutputTokens
  if (draft.responseFormat) parameters.responseFormat = draft.responseFormat
  return { title: draft.title, executor: 'openai-compatible', provider: draft.provider, model: draft.model, parameters }
}

function addField() {
  draft.fields.push({ key: '', label: '', type: 'text' })
  markDefinitionDirty(props.kind, key.value)
}
// templates.update 的字段按类型分支是 additionalProperties:false：text 只认 maxLength、integer 只认 minimum/maximum、boolean 不带参数。
// 切换类型时按新分支重建字段，只保留共用元数据（key/label/description/required）与新类型允许的参数，旧参数不带过去（否则 400）。
function fieldTypeChange(field: TemplateField, type: string) {
  const shared = { key: field.key, label: field.label, ...(field.description ? { description: field.description } : {}), ...(field.required !== undefined ? { required: field.required } : {}) }
  const prev = field as unknown as Record<string, unknown>
  if (type === 'text') Object.assign(field, shared, { type: 'text', ...(typeof prev.maxLength === 'number' ? { maxLength: prev.maxLength } : {}) })
  else if (type === 'integer') Object.assign(field, shared, { type: 'integer', ...(typeof prev.minimum === 'number' ? { minimum: prev.minimum } : {}), ...(typeof prev.maximum === 'number' ? { maximum: prev.maximum } : {}) })
  else Object.assign(field, shared, { type: 'boolean' })
  // 删掉旧分支残留的参数键（v-model 先把 type 改了，这里把不属于新类型的键清掉）
  for (const k of Object.keys(field) as (keyof TemplateField)[]) {
    if (!['key', 'label', 'description', 'required', 'type', 'maxLength', 'minimum', 'maximum'].includes(k as string)) delete (field as Record<string, unknown>)[k as string]
  }
  if (type !== 'text') delete (field as Record<string, unknown>).maxLength
  if (type !== 'integer') { delete (field as Record<string, unknown>).minimum; delete (field as Record<string, unknown>).maximum }
  markDefinitionDirty(props.kind, key.value)
}
function removeField(i: number) {
  draft.fields.splice(i, 1)
  markDefinitionDirty(props.kind, key.value)
}
function dirtyMark() {
  markDefinitionDirty(props.kind, key.value)
}

const canSave = computed(() => {
  if (!draft.title.trim()) return false
  if (props.kind === 'template') return draft.fields.length >= 1 && draft.fields.every(f => f.key.trim() && f.label.trim())
  if (props.kind === 'plan') return !!draft.provider.trim() && !!draft.model.trim()
  return true
})

function collectionHref() {
  return props.kind === 'template' ? '/templates' : props.kind === 'requirement' ? '/writing-requirements' : '/generation-plans'
}
function back() {
  discardDefinitionDraft(props.kind, key.value)
  navigate(collectionHref())
}

async function save() {
  const kind = props.kind
  const id = isNew.value ? undefined : props.id
  const sentKey = key.value
  const sentInput = draftInput()
  const result = isNew.value
    ? await createDefinition(kind, sentInput)
    : await saveDefinition(kind, id!, sentInput, GENERATION.revisions[`${kind}:${id!}`] ?? current.value?.revision)
  if (!result) return
  const rec = result as unknown as Record<string, unknown>
  if (isNew.value) {
    // 新建成功：把保存期间继续输入的内容迁移到新 ID，再跳转；新详情由 watch 恢复该草稿
    const newId = (rec.templateId ?? rec.requirementId ?? rec.planId) as string | undefined
    const stillEditing = JSON.stringify(draftInput()) !== JSON.stringify(sentInput)
    discardDefinitionDraft(kind, 'new')
    if (stillEditing && newId) saveDefinitionDraft(kind, newId, JSON.parse(JSON.stringify(draft)) as Record<string, unknown>)
    if (newId) navigate(`${collectionHref()}/${encodeURIComponent(newId)}`)
    return
  }
  // 已有定义保存成功：store 已推进服务端基线修订；保存期间又有输入则保留草稿并维持未保存标记
  const stillEditing = JSON.stringify(draftInput()) !== JSON.stringify(sentInput)
  if (stillEditing) markDefinitionDirty(kind, sentKey)
}

async function keepMine() {
  // 409 后以读到的最新修订为基准重发我的草稿
  const c = conflict.value
  if (!c) return
  const kind = props.kind
  const sentKey = key.value
  const sentInput = draftInput()
  const result = await saveDefinition(kind, props.id!, sentInput, c.revision)
  if (!result) return
  const stillEditing = JSON.stringify(draftInput()) !== JSON.stringify(sentInput)
  if (stillEditing) markDefinitionDirty(kind, sentKey)
}

async function takeTheirs() {
  if (!conflict.value) return
  discardDefinitionDraft(props.kind, key.value)
  await loadGenerationDetail(props.kind, props.id!)
  resetDraft()
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" :aria-label="`返回${KIND_LABEL[kind]}列表`" class="-ml-2 flex-none text-ink-2" data-nav data-current="true" @click="back()"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">{{ isNew ? `新建${KIND_LABEL[kind]}` : (current?.title ?? KIND_LABEL[kind]) }}</h1>
      <span v-if="historical" class="flex-none rounded-sm bg-chip px-2 py-1 text-meta text-ink-2">历史修订 {{ props.revision }} · 只读</span>
      <span v-else-if="current" class="flex-none rounded-sm bg-chip px-2 py-1 text-meta text-ink-2">修订 {{ current.revision }}</span>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-10 pt-4 sm:px-14">
        <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="state === 'error'" class="text-ui text-ink-2">
          <p>{{ KIND_LABEL[kind] }}没有读出来。</p>
          <p class="mt-1 text-meta text-ink-3">{{ GENERATION.detailError }}</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadGenerationDetail(props.kind, props.id!, props.revision)">重试</Button>
        </div>

        <!-- 历史修订只读 -->
        <template v-else-if="historical && current">
          <div class="mx-auto max-w-[36em] space-y-5">
            <pre class="whitespace-pre-wrap rounded-md border border-line p-3 text-ui text-ink-2">{{ JSON.stringify(current, null, 2) }}</pre>
          </div>
        </template>

        <!-- 编辑/新建表单 -->
        <template v-else-if="editing">
          <div class="mx-auto max-w-[36em] space-y-5">
            <label class="block">
              <span class="mb-1.5 block text-ui text-ink-2">标题</span>
              <Input v-model="draft.title" placeholder="未命名" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
            </label>

            <template v-if="kind === 'template'">
              <label class="block">
                <span class="mb-1.5 block text-ui text-ink-2">类型</span>
                <select v-model="draft.templateKind" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-ui sm:h-9 coarse:h-11" @change="dirtyMark">
                  <option v-for="[v, l] in TEMPLATE_KINDS" :key="v" :value="v">{{ l }}</option>
                </select>
              </label>
              <div>
                <div class="mb-2 flex items-center justify-between">
                  <span class="text-ui text-ink-2">字段</span>
                  <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" @click="addField">添加字段</Button>
                </div>
                <div v-for="(field, fi) in draft.fields" :key="fi" class="mb-3 rounded-md border border-line p-3">
                  <div class="grid grid-cols-2 gap-2">
                    <Input v-model="field.key" placeholder="key" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                    <Input v-model="field.label" placeholder="标签" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                    <select v-if="field.type !== 'sections'" :value="field.type" class="h-11 rounded-md border border-input bg-paper px-3 text-ui sm:h-9 coarse:h-11" @change="fieldTypeChange(field, ($event.target as HTMLSelectElement).value)">
                      <option v-for="[v, l] in FIELD_TYPES" :key="v" :value="v">{{ l }}</option>
                    </select>
                    <span v-else class="flex h-11 items-center px-3 text-ui text-ink-3 sm:h-9">字段组</span>
                    <label class="flex h-11 items-center gap-2 text-ui text-ink-2 sm:h-9">
                      <input v-model="field.required" type="checkbox" class="size-4 shrink-0 accent-ink coarse:size-11" @change="dirtyMark">必填
                    </label>
                  </div>
                  <div class="mt-2 flex justify-end">
                    <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" :disabled="draft.fields.length <= 1" @click="removeField(fi)">移除</Button>
                  </div>
                </div>
              </div>
            </template>

            <template v-else-if="kind === 'requirement'">
              <label class="block">
                <span class="mb-1.5 block text-ui text-ink-2">视角</span>
                <Textarea v-model="draft.viewpoint" rows="3" class="text-ui leading-relaxed" @input="dirtyMark" />
              </label>
              <label class="block">
                <span class="mb-1.5 block text-ui text-ink-2">语气</span>
                <Textarea v-model="draft.tone" rows="3" class="text-ui leading-relaxed" @input="dirtyMark" />
              </label>
              <label class="block">
                <span class="mb-1.5 block text-ui text-ink-2">约束（每行一条）</span>
                <Textarea v-model="draft.constraintsText" rows="4" class="text-ui leading-relaxed" @input="dirtyMark" />
              </label>
            </template>

            <template v-else>
              <div class="grid grid-cols-2 gap-3">
                <label class="block">
                  <span class="mb-1.5 block text-ui text-ink-2">供应商别名</span>
                  <Input v-model="draft.provider" placeholder="服务端配置的别名" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                </label>
                <label class="block">
                  <span class="mb-1.5 block text-ui text-ink-2">模型</span>
                  <Input v-model="draft.model" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                </label>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <label class="block">
                  <span class="mb-1.5 block text-ui text-ink-2">temperature</span>
                  <Input v-model.number="draft.temperature" type="number" min="0" max="2" step="0.1" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                </label>
                <label class="block">
                  <span class="mb-1.5 block text-ui text-ink-2">topP</span>
                  <Input v-model.number="draft.topP" type="number" min="0" max="1" step="0.05" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                </label>
                <label class="block">
                  <span class="mb-1.5 block text-ui text-ink-2">最大输出</span>
                  <Input v-model.number="draft.maxOutputTokens" type="number" min="1" class="h-11 text-ui sm:h-9" @input="dirtyMark" />
                </label>
              </div>
              <label class="block">
                <span class="mb-1.5 block text-ui text-ink-2">响应格式</span>
                <select v-model="draft.responseFormat" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-ui sm:h-9 coarse:h-11" @change="dirtyMark">
                  <option value="">默认</option>
                  <option v-for="[v, l] in RESPONSE_FORMATS" :key="v" :value="v">{{ l }}</option>
                </select>
              </label>
            </template>

            <div v-if="saveState === 'conflict'" role="alert" class="rounded-md border border-brand/30 bg-brand/5 p-3 text-ui text-ink-2">
              <p>这份{{ KIND_LABEL[kind] }}在别处改过了<template v-if="conflict">，最新是修订 {{ conflict.revision }}</template>。你的改动还在这里，没有丢。</p>
              <div class="mt-2 flex gap-1">
                <Button variant="ghost" size="sm" class="text-ink" :disabled="!conflict" @click="keepMine">保留我的改动</Button>
                <Button variant="ghost" size="sm" class="text-ink-2" :disabled="!conflict" @click="takeTheirs">改用最新版本</Button>
              </div>
            </div>
            <p v-else-if="saveState === 'uncertain'" role="status" class="text-meta text-brand">保存结果未确认，再次保存会先核对上一笔</p>
            <p v-else-if="saveState === 'error'" role="status" class="text-meta text-brand">没有保存</p>

            <div class="flex gap-2">
              <Button class="h-11 bg-brand text-brand-foreground hover:bg-brand/90 sm:h-9" :disabled="!canSave || saveState === 'saving'" @click="save">
                {{ saveState === 'saving' ? '正在保存' : isNew ? '创建' : '保存修订' }}
              </Button>
              <Button variant="ghost" class="h-11 text-ink-2 sm:h-9" @click="back()">取消</Button>
            </div>
            <p v-if="dirty" class="text-meta text-ink-3">有未保存的改动</p>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
