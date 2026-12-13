<script setup lang="ts">
// 本幕关联记录面板：直接在章节工作区内将未编入记录编入当前场景，或移出已有引用。
import { computed, ref, watch } from 'vue'
import type { RecordPin } from '../../src/library/record-pin-contracts.ts'
import type { Scene } from '../../src/story/contracts.ts'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import { all } from '../api/paginate'
import type { Diary } from '../api/types'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { useRouter } from '../navigation/context'
import { excerptOf } from '../writing/text'

const MAX_RECORDS = 20

const props = defineProps<{ scene: Scene; locked?: boolean }>()
const emit = defineEmits<{ updated: [scene: Scene] }>()
const { navigate } = useRouter()

const pickerOpen = ref(false)
const showAll = ref(false)
const query = ref('')
const listLoading = ref(false)
const listError = ref('')
const candidates = ref<Diary[]>([])

const busy = ref(false)
const uncertain = ref(!!loggedPending(`scene-records:${props.scene.sceneId}`))
const conflict = ref(false)
const error = ref('')
const notice = ref('')
let listTicket = 0

const pinned = computed(() => props.scene.records ?? [])
const pinnedIds = computed(() => new Set(pinned.value.map(pin => pin.noteId)))
const atLimit = computed(() => pinned.value.length >= MAX_RECORDS)
const effectiveLocked = computed(() => !!props.locked || busy.value)

const filteredCandidates = computed(() => {
  const q = query.value.trim().toLocaleLowerCase()
  return candidates.value.filter(item => {
    if (pinnedIds.value.has(item.noteId)) return false
    if (!q) return true
    return (
      item.title.toLocaleLowerCase().includes(q) ||
      item.body.toLocaleLowerCase().includes(q) ||
      (item.diaryDate ?? '').toLocaleLowerCase().includes(q)
    )
  })
})

const logKey = () => `scene-records:${props.scene.sceneId}`

async function loadCandidates() {
  if (!pickerOpen.value) return
  const ticket = ++listTicket
  listLoading.value = true
  listError.value = ''
  try {
    const items = await all<Diary>('diary.list', showAll.value ? {} : { unusedOnly: true })
    if (ticket !== listTicket) return
    candidates.value = items
  } catch (err) {
    if (ticket === listTicket) listError.value = describe(err)
  } finally {
    if (ticket === listTicket) listLoading.value = false
  }
}

watch(
  () => props.scene.sceneId,
  () => {
    listTicket++
    pickerOpen.value = false
    candidates.value = []
    listError.value = ''
    error.value = ''
    notice.value = ''
    conflict.value = false
    uncertain.value = !!loggedPending(logKey())
  },
)

watch([pickerOpen, showAll], ([open]) => {
  if (open) void loadCandidates()
})

function plainPins(): RecordPin[] {
  return pinned.value.map(({ noteId, revision, excerpt }) => ({
    noteId,
    revision,
    ...(excerpt === undefined ? {} : { excerpt }),
  }))
}

async function applyRecords(nextRecords: RecordPin[] | null, successText: string) {
  if (effectiveLocked.value) return
  const pending = loggedPending(logKey())
  if (!pending && nextRecords === null) return
  const input = pending?.input ?? {
    sceneId: props.scene.sceneId,
    expectedRevision: props.scene.revision,
    records: nextRecords ?? [],
  }
  busy.value = true
  error.value = ''
  notice.value = ''
  conflict.value = false
  try {
    const { result } = await onceLogged<Scene>(logKey(), pending, 'scene.revise', input)
    uncertain.value = false
    notice.value = successText
    emit('updated', result)
    if (pickerOpen.value) void loadCandidates()
  } catch (err) {
    uncertain.value = err instanceof UncertainError
    if (err instanceof ApiError && err.code === 'scene_revision_conflict') {
      conflict.value = true
      error.value = '本幕设定已在别处更新，请刷新后再试。'
    } else {
      error.value = uncertain.value ? '保存结果尚未确认，请点击核对上次操作。' : describe(err)
    }
  } finally {
    busy.value = false
  }
}

function pinRecord(diary: Diary) {
  if (atLimit.value || pinnedIds.value.has(diary.noteId) || uncertain.value) return
  const next: RecordPin[] = [...plainPins(), { noteId: diary.noteId, revision: diary.revision }]
  void applyRecords(next, `已编入「${diary.title}」。`)
}

function unpinRecord(noteId: string, title: string) {
  if (uncertain.value) return
  const next = plainPins().filter(pin => pin.noteId !== noteId)
  void applyRecords(next, `已移出「${title}」。`)
}

async function refreshScene() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const fresh = await invoke<Scene>('scene.read', { sceneId: props.scene.sceneId })
    conflict.value = false
    emit('updated', fresh)
  } catch (err) {
    error.value = describe(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section data-scene-records class="min-w-0 space-y-3 border-t border-line pt-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-row font-semibold">本幕编入的记录</h3>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="bg-paper"
        :disabled="effectiveLocked || uncertain"
        :aria-expanded="pickerOpen"
        @click="pickerOpen = !pickerOpen"
      >
        {{ pickerOpen ? '收起记录列表' : '编入记录' }}
      </Button>
    </div>

    <ul v-if="pinned.length" role="list" class="space-y-2 text-ui">
      <li v-for="pin in pinned" :key="`${pin.noteId}-${pin.revision}`" class="flex items-start justify-between gap-2 border-b border-line pb-2 last:border-b-0 last:pb-0">
        <div class="min-w-0 flex-1 space-y-0.5">
          <a
            :href="pin.href"
            class="block break-words text-ui text-ink hover:underline"
            @click.prevent="navigate(pin.href)"
          >
            {{ pin.title }}
          </a>
          <p class="text-meta text-ink-3">修订 {{ pin.revision }}</p>
          <p v-if="pin.excerpt" class="break-words text-meta text-ink-2">「{{ pin.excerpt }}」</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="shrink-0"
          :aria-label="`移出记录 ${pin.title}`"
          :disabled="effectiveLocked || uncertain"
          @click="unpinRecord(pin.noteId, pin.title)"
        >
          移出
        </Button>
      </li>
    </ul>
    <p v-else class="text-ui text-ink-2">本幕尚未编入任何记录。</p>

    <div v-if="error" role="alert" class="space-y-2">
      <p class="text-ui text-brand">{{ error }}</p>
      <Button v-if="conflict" type="button" variant="outline" size="sm" :disabled="busy" @click="refreshScene">刷新本幕</Button>
      <Button v-else-if="uncertain" type="button" variant="outline" size="sm" :disabled="busy" @click="applyRecords(null, '已核对记录变动。')">核对上次操作</Button>
    </div>
    <p v-if="notice" role="status" class="text-meta text-ink-2">{{ notice }}</p>

    <div v-if="pickerOpen" class="space-y-3 rounded-md border border-line bg-side p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="记录范围" class="flex flex-wrap gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            :class="!showAll ? 'bg-sel-paper-strong text-ink font-medium' : 'text-ink-2'"
            :aria-pressed="!showAll"
            @click="showAll = false"
          >
            未编入
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            :class="showAll ? 'bg-sel-paper-strong text-ink font-medium' : 'text-ink-2'"
            :aria-pressed="showAll"
            @click="showAll = true"
          >
            全部记录
          </Button>
        </div>
        <Button type="button" variant="ghost" size="sm" :disabled="listLoading" @click="loadCandidates">刷新</Button>
      </div>

      <Input
        v-model="query"
        type="search"
        aria-label="筛选记录"
        placeholder="筛选记录标题或正文"
        class="bg-paper text-body sm:text-ui"
      />

      <p v-if="atLimit" class="text-meta text-ink-2">一幕最多编入 {{ MAX_RECORDS }} 条记录。</p>
      <p v-if="listLoading" role="status" class="text-meta text-ink-2">正在读取记录…</p>
      <div v-else-if="listError" role="alert" class="space-y-1">
        <p class="text-meta text-brand">{{ listError }}</p>
        <Button type="button" variant="ghost" size="sm" @click="loadCandidates">重试读取</Button>
      </div>
      <p v-else-if="!filteredCandidates.length" class="text-meta text-ink-2">
        {{ query.trim() ? '没有匹配的记录。' : showAll ? '没有更多可编入的记录。' : '未编入的记录都已编入。' }}
      </p>
      <ul v-else role="list" class="max-h-60 space-y-2 overflow-y-auto">
        <li v-for="diary in filteredCandidates" :key="diary.noteId" class="flex items-start justify-between gap-2 rounded border border-line bg-paper p-2.5">
          <div class="min-w-0 flex-1 space-y-0.5">
            <p class="break-words text-ui font-medium text-ink">{{ diary.title }}</p>
            <p v-if="diary.diaryDate" class="text-meta text-ink-3">{{ diary.diaryDate }} · 修订 {{ diary.revision }}</p>
            <p v-if="diary.body" class="line-clamp-2 break-words text-meta text-ink-2">{{ excerptOf(diary.body, 80) }}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="shrink-0"
            :aria-label="`编入记录 ${diary.title}`"
            :disabled="effectiveLocked || uncertain || atLimit"
            @click="pinRecord(diary)"
          >
            编入
          </Button>
        </li>
      </ul>
    </div>
  </section>
</template>
