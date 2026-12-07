<script setup lang="ts">
import { computed, nextTick, useId, watch } from 'vue'
import { ChevronDown, Plus } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  FACT_SCOPE_LABEL, FACT_TYPE_LABEL, cancelFactEdit, confirmFactDelete, editFact, factsFor, formatFactValue,
  generateDraftKey, keepFactChanges, loadFacts, loadFactTargets, readFactConflict, retryFactWrite, submitFact,
  type FactScope, type FactValueType, type StoryFact,
} from './facts'

const props = defineProps<{ projectId: string }>()
const uid = useId()
const state = computed(() => factsFor(props.projectId))
const draft = computed(() => state.value.draft)
const locked = computed(() => state.value.busy || state.value.uncertain)
const scopes: FactScope[] = ['world', 'character', 'entity']
const valueTypes: FactValueType[] = ['boolean', 'integer', 'string']
const targets = computed(() => draft.value?.scope === 'character'
  ? state.value.characters.map(c => ({ id: c.characterId, name: c.name }))
  : state.value.entities.map(e => ({ id: e.entityId, name: e.name })))
const targetId = computed({
  get: () => draft.value?.scope === 'character' ? draft.value.characterId : draft.value?.entityId ?? '',
  set: (value: string) => { if (draft.value?.scope === 'character') draft.value.characterId = value; else if (draft.value) draft.value.entityId = value },
})
const targetName = computed(() => targets.value.find(t => t.id === targetId.value)?.name ?? (targetId.value ? '原有选择（名称暂不可用）' : '按名称选择'))

watch(() => props.projectId, id => { void refresh(id); void loadFactTargets(id) }, { immediate: true })
watch(() => draft.value?.note, () => { if (draft.value && !draft.value.manualKey && !draft.value.original) generateDraftKey(props.projectId) })
async function refresh(id = props.projectId) { await loadFacts(id).catch(() => {}) }
async function begin(fact?: StoryFact) {
  editFact(props.projectId, fact)
  await nextTick()
  document.getElementById(`${uid}-note`)?.focus()
}
async function cancel() {
  cancelFactEdit(props.projectId)
  await nextTick()
  document.getElementById(`${uid}-add`)?.focus()
}
async function save() {
  const id = props.projectId
  const saved = await submitFact(id)
  if (id !== props.projectId) return
  await nextTick()
  document.getElementById(saved ? `${uid}-add` : `${uid}-message`)?.focus()
}
function scopeText(fact: StoryFact) {
  const name = fact.scope === 'character' ? state.value.characters.find(c => c.characterId === fact.characterId)?.name
    : fact.scope === 'entity' ? state.value.entities.find(e => e.entityId === fact.entityId)?.name : undefined
  return name ? `${FACT_SCOPE_LABEL[fact.scope]} · ${name}` : FACT_SCOPE_LABEL[fact.scope]
}
function chooseDelete(fact: StoryFact) { state.value.message = ''; state.value.deleting = fact }
function stopImeSubmit(event: KeyboardEvent) { if (event.key === 'Enter' && event.isComposing) event.preventDefault() }
</script>

<template>
  <section class="min-w-0 bg-paper text-ink" :aria-labelledby="`${uid}-heading`">
    <h2 :id="`${uid}-heading`" class="sr-only">故事事实</h2>
    <p class="text-ui leading-relaxed text-ink-2">记录这个世界里确定不变的事实与状态（如时间规则、人物知情与否），导出后可供游戏读取。</p>
    <Button v-if="!draft" :id="`${uid}-add`" type="button" variant="ghost" size="sm" class="mt-3" :disabled="locked" :aria-expanded="false" :aria-controls="`${uid}-form`" @click="begin()">
      <Plus class="size-4" aria-hidden="true" />添加故事事实
    </Button>

    <form v-if="draft" :id="`${uid}-form`" class="mt-5 space-y-4" :aria-labelledby="`${uid}-form-title`" :aria-busy="state.busy" @submit.prevent="save" @keydown="stopImeSubmit">
      <h3 :id="`${uid}-form-title`" class="text-row font-semibold">{{ draft.original ? '编辑故事事实' : '添加故事事实' }}</h3>
      <fieldset :disabled="locked" class="min-w-0 space-y-4">
        <legend class="sr-only">事实内容</legend>
        <div class="space-y-1.5">
          <label :for="`${uid}-note`" class="text-ui text-ink-2">事实说明</label>
          <Textarea :id="`${uid}-note`" v-model="draft.note" name="note" :maxlength="4000" placeholder="例如：林舟是否知道旧港口的秘密" class="bg-paper text-body sm:text-ui" />
        </div>
        <div class="space-y-1.5">
          <label :for="`${uid}-key`" class="text-ui text-ink-2">导出标识</label>
          <p :id="`${uid}-key-help`" class="text-meta text-ink-2">{{ draft.original ? '标识用于保持同一条事实，保存后不变。' : '填写事实说明后会自动生成，通常无需修改。' }}</p>
          <div class="flex flex-wrap gap-2">
            <Input :id="`${uid}-key`" :model-value="draft.key" name="key" :readonly="!!draft.original || state.conflictPending" :aria-describedby="`${uid}-key-help`" :maxlength="64" autocapitalize="none" :spellcheck="false" class="min-w-0 flex-1 bg-paper text-body sm:text-ui" @update:model-value="draft.key = String($event); draft.manualKey = true" />
            <Button v-if="!draft.original" type="button" variant="ghost" size="sm" :disabled="state.conflictPending" @click="generateDraftKey(projectId)">自动生成标识</Button>
          </div>
        </div>
        <div class="space-y-1.5">
          <label :for="`${uid}-scope`" class="block text-ui text-ink-2">适用范围</label>
          <DropdownMenu :modal="false">
            <DropdownMenuTrigger as-child><Button :id="`${uid}-scope`" type="button" variant="outline" :disabled="locked" class="w-full justify-between bg-paper">{{ FACT_SCOPE_LABEL[draft.scope] }}<ChevronDown class="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="bg-paper">
              <DropdownMenuRadioGroup v-model="draft.scope" aria-label="适用范围">
                <DropdownMenuRadioItem v-for="scope in scopes" :key="scope" :value="scope">{{ FACT_SCOPE_LABEL[scope] }}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div v-if="draft.scope === 'character' || draft.scope === 'entity'" class="space-y-1.5">
          <label :for="`${uid}-target`" class="block text-ui text-ink-2">{{ draft.scope === 'character' ? '所属角色' : '所属实体' }}</label>
          <DropdownMenu :modal="false">
            <DropdownMenuTrigger as-child><Button :id="`${uid}-target`" type="button" variant="outline" :disabled="locked || state.targetsLoading || !targets.length" class="w-full justify-between bg-paper"><span class="truncate">{{ state.targetsLoading ? '正在读取…' : targetName }}</span><ChevronDown class="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="max-h-64 max-w-72 bg-paper">
              <DropdownMenuRadioGroup v-model="targetId" :aria-label="draft.scope === 'character' ? '所属角色' : '所属实体'">
                <DropdownMenuRadioItem v-for="target in targets" :key="target.id" :value="target.id" class="whitespace-normal break-words">{{ target.name }}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <p v-if="!state.targetsLoading && !targets.length && !state.targetsError" class="text-meta text-ink-2">{{ draft.scope === 'character' ? '还没有可选角色，请先在“角色与资料”中创建。' : '还没有可选实体，请先在“角色与资料”中创建地点、物品等设定。' }}</p>
        </div>
        <div class="space-y-1.5">
          <label :for="`${uid}-type`" class="block text-ui text-ink-2">值的类型</label>
          <DropdownMenu :modal="false">
            <DropdownMenuTrigger as-child><Button :id="`${uid}-type`" type="button" variant="outline" :disabled="locked" class="w-full justify-between bg-paper">{{ FACT_TYPE_LABEL[draft.valueType] }}<ChevronDown class="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="bg-paper">
              <DropdownMenuRadioGroup v-model="draft.valueType" aria-label="值的类型">
                <DropdownMenuRadioItem v-for="kind in valueTypes" :key="kind" :value="kind">{{ FACT_TYPE_LABEL[kind] }}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div class="space-y-1.5">
          <label :for="`${uid}-value`" class="block text-ui text-ink-2">事实的值</label>
          <Button v-if="draft.valueType === 'boolean'" :id="`${uid}-value`" type="button" role="switch" :aria-checked="draft.booleanValue" :aria-label="`事实的值：${draft.booleanValue ? '是' : '否'}`" variant="outline" class="bg-paper" @click="draft.booleanValue = !draft.booleanValue">{{ draft.booleanValue ? '是' : '否' }}</Button>
          <template v-else-if="draft.valueType === 'integer'">
            <p :id="`${uid}-number-help`" class="text-meta text-ink-2">填写整数，例如天数或数量。</p>
            <Input :id="`${uid}-value`" v-model="draft.numberValue" name="value" type="number" step="1" :min="Number.MIN_SAFE_INTEGER" :max="Number.MAX_SAFE_INTEGER" required :aria-describedby="`${uid}-number-help`" class="bg-paper text-body sm:text-ui" />
          </template>
          <Textarea v-else :id="`${uid}-value`" v-model="draft.textValue" name="value" :maxlength="4000" class="bg-paper text-body sm:text-ui" />
        </div>
      </fieldset>
      <div v-if="state.conflictPending" class="space-y-2 text-ui text-ink-2">
        <template v-if="state.conflict">
          <p class="break-words">最新内容：{{ state.conflict.note || state.conflict.key }} · {{ formatFactValue(state.conflict) }} · {{ scopeText(state.conflict) }}{{ state.conflict.status === 'deleted' ? '（已删除）' : '' }}</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" :disabled="locked" @click="keepFactChanges(projectId)">{{ state.conflict.status === 'deleted' ? '恢复并保留我的改动' : '保留我的改动' }}</Button>
            <Button type="button" variant="ghost" size="sm" :disabled="locked" @click="cancel">取消本次编辑</Button>
          </div>
        </template>
        <Button v-else type="button" variant="ghost" size="sm" :disabled="state.conflictLoading" @click="readFactConflict(projectId)">{{ state.conflictLoading ? '正在读取最新内容…' : '重新读取最新内容' }}</Button>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" :disabled="locked || state.conflictPending">{{ state.busy ? '正在保存…' : '保存事实' }}</Button>
        <Button type="button" variant="ghost" :disabled="locked" @click="cancel">取消</Button>
      </div>
    </form>

    <p v-if="state.message" :id="`${uid}-message`" tabindex="-1" role="alert" class="mt-3 text-ui text-brand">{{ state.message }}</p>
    <div v-if="state.uncertain" class="mt-3 space-y-2">
      <p class="text-meta text-ink-2">上次操作的结果尚未确认，核对后可以继续编辑。</p>
      <Button type="button" variant="outline" size="sm" :disabled="state.busy" @click="retryFactWrite(projectId)">{{ state.busy ? '正在核对…' : '核对上次操作结果' }}</Button>
    </div>
    <p v-if="state.notice" role="status" class="mt-3 text-meta text-ink-2">{{ state.notice }}</p>
    <div v-if="state.targetsError" class="mt-3 text-meta text-ink-2">
      <p role="alert">角色与实体名称未能读取：{{ state.targetsError }}</p>
      <Button type="button" variant="ghost" size="sm" :disabled="state.targetsLoading" @click="loadFactTargets(projectId)">重试读取名称</Button>
    </div>
    <p v-if="state.state === 'loading'" role="status" class="mt-5 text-ui text-ink-2">正在读取故事事实…</p>
    <div v-if="state.error" class="mt-5">
      <p role="alert" class="text-ui text-brand">列表未能刷新：{{ state.error }}</p>
      <Button type="button" variant="ghost" size="sm" @click="refresh()">重新读取</Button>
    </div>
    <p v-if="state.state === 'ready' && !state.items.length && !draft" class="mt-5 text-ui text-ink-2">还没有故事事实。可以先记下一条世界规则。</p>
    <ul v-if="state.items.length" class="mt-4 divide-y divide-line">
      <li v-for="fact in state.items" :key="fact.factId" class="min-w-0 py-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <h3 class="break-words whitespace-pre-wrap text-row font-medium">{{ fact.note || fact.key }}</h3>
            <p v-if="fact.note" class="mt-1 break-all text-meta text-ink-2">{{ fact.key }}</p>
            <p class="mt-2 whitespace-pre-wrap break-words text-ui">{{ formatFactValue(fact) || '（空文字）' }}</p>
            <Badge variant="secondary" class="mt-2 max-w-full whitespace-normal break-words bg-chip text-ink-2">{{ scopeText(fact) }}</Badge>
          </div>
          <div class="flex flex-wrap gap-1">
            <Button type="button" variant="ghost" size="sm" :disabled="locked || !!draft" :aria-label="`编辑 ${fact.note || fact.key}`" @click="begin(fact)">编辑</Button>
            <Button type="button" variant="ghost" size="sm" :disabled="locked || !!draft" :aria-label="`删除 ${fact.note || fact.key}`" @click="chooseDelete(fact)">删除</Button>
          </div>
        </div>
        <div v-if="state.deleting?.factId === fact.factId" class="mt-3 space-y-2">
          <p class="text-ui text-ink-2">删除这条事实？历史版本仍会保留。</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" :disabled="locked" @click="confirmFactDelete(projectId)">{{ state.busy ? '正在删除…' : '确认删除' }}</Button>
            <Button type="button" variant="ghost" size="sm" :disabled="locked" @click="state.deleting = undefined">取消删除</Button>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>
