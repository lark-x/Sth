<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDownIcon as ChevronDown } from '@heroicons/vue/24/outline'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import { describe } from '../api/invoke'
import { REFERENCE_KINDS, REFERENCE_KIND_LABEL, resolveReferenceCandidate, searchReferenceCandidates,
  type ReferenceCandidate, type ReferenceKind, type ReferenceValue } from '../api/references'

const props = defineProps<{ modelValue: ReferenceValue, allowedKinds?: ReferenceKind[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: ReferenceValue] }>()
const uid = useId()
const kinds = computed(() => REFERENCE_KINDS.filter(kind => !props.allowedKinds || props.allowedKinds.includes(kind)))
const kind = ref<ReferenceKind>(props.modelValue.kind)
const query = ref('')
const choosing = ref(!props.modelValue.id)
const kindMenu = ref(false)
const manualOpen = ref(false)
const manualId = ref(props.modelValue.id)
const manualRevision = ref<string | number>(props.modelValue.revision)
const manualBusy = ref(false)
const manualError = ref('')
const results = ref<ReferenceCandidate[]>([])
const searching = ref(false)
const searchError = ref('')
const selected = ref<ReferenceCandidate>()
const selectionLoading = ref(false)
const selectionError = ref('')
const refresh = ref(0)
const selectionRefresh = ref(0)
const visibleCount = ref(30)
const changeButton = ref<InstanceType<typeof Button>>()
const kindButton = ref<InstanceType<typeof Button>>()
let disposed = false
let selectionSequence = 0
let manualSequence = 0
const hasSelection = computed(() => Boolean(props.modelValue.id))
const canExcerpt = computed(() => ['source', 'draft', 'diary', 'judgment'].includes(props.modelValue.kind))
const selectedTitle = computed(() => selected.value?.title || (selectionLoading.value ? '正在读取引用…' : `已选${REFERENCE_KIND_LABEL[props.modelValue.kind]}`))

function focusButton(button: typeof changeButton) {
  const element = button.value?.$el
  if (element instanceof HTMLElement) element.focus({ preventScroll: true })
}

function chooseKind(value: ReferenceKind) {
  kind.value = value
  kindMenu.value = false
  manualError.value = ''
  manualId.value = ''
  manualRevision.value = 1
  manualSequence++
  manualBusy.value = false
  focusButton(kindButton)
}

function choose(candidate: ReferenceCandidate) {
  if (!kinds.value.includes(candidate.kind)) return
  selected.value = candidate
  selectionError.value = ''
  manualError.value = ''
  // Keep the existing disclosure trigger mounted so focus survives removing the candidate list.
  focusButton(changeButton)
  choosing.value = false
  manualOpen.value = false
  emit('update:modelValue', { type: 'reference', kind: candidate.kind, id: candidate.id, revision: candidate.revision })
}

function updateExcerpt(value: string | number) {
  const { excerpt: _excerpt, range: _range, ...reference } = props.modelValue
  const text = String(value)
  // A changed quote invalidates its old offset range. The service validates against the pinned text.
  emit('update:modelValue', { ...reference, ...(text.trim() ? { excerpt: text } : {}) })
}

async function applyManual() {
  if (manualBusy.value || !kinds.value.includes(kind.value)) return
  const id = manualId.value.trim()
  const revision = Number(manualRevision.value)
  if (!id || id.length > 128 || !Number.isSafeInteger(revision) || revision < 1) {
    manualError.value = '请填写内容 ID（最多 128 个字符）和大于零的整数修订号。'
    return
  }
  const sequence = ++manualSequence
  const requestedKind = kind.value
  manualBusy.value = true
  manualError.value = ''
  try {
    const item = await resolveReferenceCandidate(requestedKind, id, revision)
    if (!disposed && sequence === manualSequence) choose(item)
  } catch (error) {
    if (!disposed && sequence === manualSequence) manualError.value = `无法选择这份内容：${describe(error)}`
  } finally {
    if (!disposed && sequence === manualSequence) manualBusy.value = false
  }
}

function manualEnter(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.isComposing) return
  event.preventDefault()
  void applyManual()
}

function searchEnter(event: KeyboardEvent) {
  // This picker can live inside an author's edit form; searching must not submit that form.
  if (event.key === 'Enter' && !event.isComposing) event.preventDefault()
}

watch(kinds, allowed => {
  if (!allowed.includes(kind.value) && allowed[0]) chooseKind(allowed[0])
}, { immediate: true })
watch(() => [props.modelValue.kind, props.modelValue.id, props.modelValue.revision, selectionRefresh.value] as const, async ([selectedKind, id, revision]) => {
  const sequence = ++selectionSequence
  manualSequence++
  manualBusy.value = false
  selectionLoading.value = false
  selected.value = undefined
  selectionError.value = ''
  manualId.value = id
  manualRevision.value = revision
  if (kinds.value.includes(selectedKind)) kind.value = selectedKind
  if (!id) { choosing.value = true; return }
  selectionLoading.value = true
  try {
    const item = await resolveReferenceCandidate(selectedKind, id, revision)
    if (!disposed && sequence === selectionSequence) selected.value = item
  } catch (error) {
    if (!disposed && sequence === selectionSequence) selectionError.value = `引用暂时无法读取：${describe(error)}`
  } finally {
    if (!disposed && sequence === selectionSequence) selectionLoading.value = false
  }
}, { immediate: true })

watch([kind, query, choosing, refresh, kinds], ([requestedKind, search, open, , allowed], _old, onCleanup) => {
  let stale = false
  results.value = []
  searchError.value = ''
  visibleCount.value = 30
  searching.value = Boolean(open && allowed.includes(requestedKind))
  if (!searching.value) return
  const timer = setTimeout(async () => {
    try {
      const items = await searchReferenceCandidates(requestedKind, search)
      if (!disposed && !stale) results.value = items
    } catch (error) {
      if (!disposed && !stale) searchError.value = `查找失败：${describe(error)}`
    } finally {
      if (!disposed && !stale) searching.value = false
    }
  }, 250)
  onCleanup(() => { stale = true; clearTimeout(timer) })
}, { immediate: true })
watch(() => [manualId.value, manualRevision.value, manualOpen.value, choosing.value], () => {
  manualSequence++
  manualBusy.value = false
  manualError.value = ''
}, { flush: 'sync' })
onBeforeUnmount(() => { disposed = true; manualSequence++; selectionSequence++ })
</script>

<template>
  <fieldset class="min-w-0 space-y-3 bg-paper">
    <legend class="text-ui text-ink-2">引用内容</legend>
    <div v-if="hasSelection" class="min-w-0 space-y-1">
      <p class="break-words text-ui font-medium text-ink">{{ selectedTitle }}</p>
      <p class="text-meta text-ink-2">{{ REFERENCE_KIND_LABEL[modelValue.kind] }} · 修订 {{ modelValue.revision }}</p>
      <p v-if="!kinds.includes(modelValue.kind)" role="alert" class="text-ui text-brand">这个条目不支持所选引用类型，请更换引用。</p>
      <div v-if="selectionError" class="space-y-1">
        <p role="alert" class="text-ui text-brand">{{ selectionError }}</p>
        <Button type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11" @click="selectionRefresh++">重新读取引用</Button>
      </div>
      <Button v-else-if="selected" type="button" variant="ghost" as="a" :href="selected.href"
        class="h-11 text-ui sm:h-9 coarse:h-11" :aria-label="`查看${selected.title}的修订 ${modelValue.revision}`">查看原文</Button>
    </div>
    <Button ref="changeButton" type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11"
      :aria-expanded="choosing" :aria-controls="`${uid}-picker`" @click="choosing = !choosing">
      {{ choosing ? '收起选择' : hasSelection ? '更换引用' : '选择引用' }}
    </Button>
    <div v-if="choosing" :id="`${uid}-picker`" class="space-y-3">
      <p v-if="!kinds.length" class="text-ui text-ink-2">当前条目没有可用的引用类型。</p>
      <template v-else>
        <div class="space-y-2">
          <Button ref="kindButton" type="button" variant="outline" class="h-11 text-ui sm:h-9 coarse:h-11"
            :aria-expanded="kindMenu" :aria-controls="`${uid}-kinds`" @click="kindMenu = !kindMenu">
            引用类型：{{ REFERENCE_KIND_LABEL[kind] }}<ChevronDown class="size-4" aria-hidden="true" />
          </Button>
          <div v-if="kindMenu" :id="`${uid}-kinds`" role="group" aria-label="引用类型" class="flex flex-wrap gap-1">
            <Button v-for="item in kinds" :key="item" type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11"
              :aria-pressed="kind === item" :class="{ 'bg-side': kind === item }" @click="chooseKind(item)">{{ REFERENCE_KIND_LABEL[item] }}</Button>
          </div>
        </div>
        <div class="space-y-1.5">
          <label :for="`${uid}-query`" class="text-ui text-ink-2">查找{{ REFERENCE_KIND_LABEL[kind] }}</label>
          <Input :id="`${uid}-query`" v-model="query" type="search" maxlength="500" autocomplete="off" autocorrect="off" autocapitalize="none"
            :spellcheck="false" placeholder="输入名称或关键词" class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11"
            :aria-controls="`${uid}-results`" @keydown="searchEnter" />
        </div>
        <div :id="`${uid}-results`" :aria-busy="searching" class="space-y-2">
          <p v-if="searching" role="status" class="text-ui text-ink-2">正在查找…</p>
          <div v-else-if="searchError" class="space-y-1">
            <p role="alert" class="text-ui text-brand">{{ searchError }}</p>
            <Button type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11" @click="refresh++">重新查找</Button>
          </div>
          <p v-else-if="!results.length" role="status" class="text-ui text-ink-2">{{ query.trim() ? '没有找到匹配内容，试试其他名称。' : `还没有可选的${REFERENCE_KIND_LABEL[kind]}。` }}</p>
          <template v-else>
            <p role="status" class="text-meta text-ink-2">找到 {{ results.length }} 项</p>
            <ul role="list" class="max-h-64 space-y-1 overflow-y-auto p-1" aria-label="可引用的内容">
              <li v-for="item in results.slice(0, visibleCount)" :key="`${item.kind}:${item.id}:${item.revision}`">
                <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-start whitespace-normal py-2 text-left text-ui"
                  :aria-label="`选择${item.title}，修订 ${item.revision}`" @click="choose(item)">
                  <span class="min-w-0 flex-1 space-y-1">
                    <span class="block break-words text-ink">{{ item.title }}</span>
                    <span v-if="item.subtitle" class="block break-words text-meta text-ink-2">{{ item.subtitle }}</span>
                  </span>
                  <span class="shrink-0 text-meta text-ink-2">修订 {{ item.revision }}</span>
                </Button>
              </li>
            </ul>
            <Button v-if="results.length > visibleCount" type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11"
              @click="visibleCount += 30">显示更多（剩余 {{ results.length - visibleCount }} 项）</Button>
          </template>
        </div>
        <Button type="button" variant="ghost" class="h-11 text-meta text-ink-2 sm:h-9 coarse:h-11"
          :aria-expanded="manualOpen" :aria-controls="`${uid}-manual`" @click="manualOpen = !manualOpen">手动指定 ID</Button>
        <div v-if="manualOpen" :id="`${uid}-manual`" class="space-y-3">
          <p class="text-meta text-ink-2">已有内容 ID 时，可指定需要引用的修订。确认后会先核对内容是否存在。</p>
          <div class="space-y-1.5">
            <label :for="`${uid}-manual-id`" class="text-ui text-ink-2">{{ REFERENCE_KIND_LABEL[kind] }} ID</label>
            <Input :id="`${uid}-manual-id`" v-model="manualId" maxlength="128" autocomplete="off" autocapitalize="none" autocorrect="off" :spellcheck="false"
              class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11" :aria-invalid="Boolean(manualError)" :aria-describedby="manualError ? `${uid}-manual-error` : undefined" @keydown="manualEnter" />
          </div>
          <div class="space-y-1.5">
            <label :for="`${uid}-revision`" class="text-ui text-ink-2">修订号</label>
            <Input :id="`${uid}-revision`" v-model="manualRevision" type="number" min="1" step="1" :max="Number.MAX_SAFE_INTEGER" inputmode="numeric"
              class="h-11 text-body sm:h-9 sm:text-ui coarse:h-11" :aria-invalid="Boolean(manualError)" :aria-describedby="manualError ? `${uid}-manual-error` : undefined" @keydown="manualEnter" />
          </div>
          <p v-if="manualError" :id="`${uid}-manual-error`" role="alert" class="text-ui text-brand">{{ manualError }}</p>
          <Button type="button" variant="outline" class="h-11 text-ui sm:h-9 coarse:h-11" :disabled="manualBusy" @click="applyManual">{{ manualBusy ? '正在核对…' : '使用这份引用' }}</Button>
        </div>
      </template>
    </div>
    <div v-if="hasSelection && canExcerpt" class="space-y-1.5">
      <label :for="`${uid}-excerpt`" class="text-ui text-ink-2">摘录（可选）</label>
      <p :id="`${uid}-excerpt-hint`" class="text-meta text-ink-2">粘贴这份修订中的原文，最多 4000 个字符。</p>
      <Textarea :id="`${uid}-excerpt`" :model-value="modelValue.excerpt ?? ''" maxlength="4000" rows="3"
        class="text-body sm:text-ui" :aria-describedby="`${uid}-excerpt-hint`" @update:model-value="updateExcerpt" />
    </div>
  </fieldset>
</template>
