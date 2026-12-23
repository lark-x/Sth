<script setup lang="ts">
// 碎片「关联与线索」按需抽屉：桌面固定右侧微透抽屉，移动端化作底部滑升玻璃 Sheet。
import { computed, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { CheckIcon as Check, DocumentDuplicateIcon as Copy, LinkIcon as Link2, PlusIcon as Plus, MagnifyingGlassIcon as Search, SparklesIcon as Sparkles, LinkSlashIcon as Unlink, XMarkIcon as X } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { callOperation } from '../api/invoke'
import type { Diary } from '../api/types'
import { useRouter } from '../navigation/context'
import RecordResearchPanel from '@/research/records/RecordResearchPanel.vue'
import {
  RECORDS,
  addNoteToCluster,
  loadRelated,
  removeNoteFromCluster,
  removeRecordLink,
  respondRecordLink,
  saveRecordLink,
} from './store'

const props = defineProps<{
  open: boolean
  note: Diary
}>()

const emit = defineEmits<{
  close: []
  openCreateCluster: []
  selectCluster: [clusterId: string]
}>()

const { navigate } = useRouter()
const wide = useMediaQuery('(min-width: 64rem)')

const linkPickerOpen = ref(false)
const pickerQuery = ref('')
const linkReason = ref('')
const pickerItems = ref<Diary[]>([])
const pickerLoading = ref(false)
const busyKey = ref('')
const copiedAi = ref(false)
const copyFallback = ref('')

const suggested = computed(() => RECORDS.related?.suggested ?? [])
const confirmed = computed(() => RECORDS.related?.confirmed ?? [])
const autoRelated = computed(() => RECORDS.related?.autoRelated ?? [])
const clusters = computed(() => RECORDS.related?.clusters ?? [])

const excludedPartnerIds = computed(() => {
  const set = new Set<string>([props.note.noteId])
  for (const item of confirmed.value) set.add(item.noteId)
  for (const item of suggested.value) set.add(item.noteId)
  return set
})

const availableCandidates = computed(() => {
  const source = pickerItems.value.length ? pickerItems.value : RECORDS.items
  const q = pickerQuery.value.trim().toLocaleLowerCase()
  return source
    .filter(item => !excludedPartnerIds.value.has(item.noteId))
    .filter(item => !q || [item.title, item.body, item.tags?.join(' ') ?? ''].some(v => v.toLocaleLowerCase().includes(q)))
    .slice(0, 20)
})

const availableClusters = computed(() => {
  const currentIds = new Set(clusters.value.map(c => c.clusterId))
  return RECORDS.clusters.filter(c => !currentIds.has(c.clusterId))
})

async function loadPickerItems() {
  pickerLoading.value = true
  try {
    const res = await callOperation('diary.list', { limit: 50 })
    pickerItems.value = res.items
  } catch {
    pickerItems.value = RECORDS.items
  } finally {
    pickerLoading.value = false
  }
}

watch(
  () => props.note.noteId,
  () => {
    linkPickerOpen.value = false
    pickerQuery.value = ''
    linkReason.value = ''
    copiedAi.value = false
    copyFallback.value = ''
  },
)

watch(linkPickerOpen, open => {
  if (open) void loadPickerItems()
})

onMounted(() => {
  if (linkPickerOpen.value) void loadPickerItems()
})

function openRecordTarget(noteId: string) {
  navigate(`/diaries/${encodeURIComponent(noteId)}`)
}

async function acceptSuggestion(linkId: string) {
  busyKey.value = linkId
  await respondRecordLink(linkId, 'confirmed')
  busyKey.value = ''
}

async function dismissSuggestion(linkId: string) {
  busyKey.value = linkId
  await respondRecordLink(linkId, 'dismissed')
  busyKey.value = ''
}

async function unlink(linkId: string) {
  busyKey.value = linkId
  await removeRecordLink(linkId)
  busyKey.value = ''
}

async function linkManually(targetNoteId: string, defaultReason?: string) {
  busyKey.value = targetNoteId
  const reasonText = (linkReason.value.trim() || defaultReason || '').trim()
  const ok = await saveRecordLink(props.note.noteId, targetNoteId, reasonText || undefined)
  if (ok) {
    linkReason.value = ''
    linkPickerOpen.value = false
  }
  busyKey.value = ''
}

async function joinCluster(clusterId: string) {
  busyKey.value = `cluster-add-${clusterId}`
  await addNoteToCluster(clusterId, props.note.noteId)
  busyKey.value = ''
}

async function leaveCluster(clusterId: string) {
  busyKey.value = `cluster-rm-${clusterId}`
  await removeNoteFromCluster(clusterId, props.note.noteId)
  busyKey.value = ''
}

async function copyAnalyzePrompt() {
  const promptText = [
    '请帮我梳理 Sth 碎片库里和这条记录潜在相关的旧碎片。',
    `当前记录：${props.note.title}（noteId ${props.note.noteId}，修订 ${props.note.revision}）`,
    '请先用 diary.read 和 diary.related 读取当前线索，再用 diary.list 检索其余碎片，',
    '把真正有伏笔或人物呼应的碎片通过 diary.link.save 写成关联建议（写清理由），',
    '如果有多条可以串成一条线，也可以用 diary.cluster.create / diary.cluster.revise 建好或更新故事团。',
  ].join('\n')
  copiedAi.value = false
  copyFallback.value = ''
  try {
    await navigator.clipboard.writeText(promptText)
    copiedAi.value = true
  } catch {
    copyFallback.value = promptText
  }
}
</script>

<template>
  <div class="contents" @keydown.escape="emit('close')">
    <Transition name="view-fade">
      <button
        v-if="open"
        type="button"
        aria-label="关闭关联与线索"
        class="fixed max-md:absolute inset-0 z-30 bg-ink/25 backdrop-blur-xs lg:hidden"
        @click="emit('close')"
      />
    </Transition>

    <Transition :name="wide ? 'drawer-right' : 'sheet-up'">
      <aside
        v-if="open"
        aria-label="关联与线索"
        data-record-relations-drawer
        class="atelier-drawer fixed max-md:absolute inset-x-0 bottom-0 z-40 flex max-h-[82dvh] max-md:max-h-[90%] flex-col rounded-t-3xl border-t border-line pb-safe max-md:pb-3 lg:static lg:z-auto lg:h-full lg:max-h-none lg:w-76 lg:shrink-0 lg:rounded-none lg:border-t-0 lg:border-l lg:border-line lg:bg-side/85 lg:pb-0 lg:shadow-none lg:backdrop-blur-none xl:w-96"
      >
      <div class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-input lg:hidden" aria-hidden="true" />

      <div class="flex flex-none items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div class="flex items-center gap-2">
          <Link2 class="size-4 text-accent-brand" aria-hidden="true" />
          <h2 class="text-row font-semibold text-ink">关联与线索</h2>
        </div>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭关联与线索面板" class="min-h-11 min-w-11 rounded-full sm:min-h-8 sm:min-w-8" @click="emit('close')">
          <X class="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div class="scroll-sth min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <p v-if="RECORDS.studioActionError" role="alert" class="rounded-xl border border-brand/40 bg-paper px-3 py-2 text-meta text-brand">
          {{ RECORDS.studioActionError }}
        </p>

        <RecordResearchPanel legacy-only :note-id="note.noteId" :record-body="RECORDS.body" />
        <div class="border-t border-line" aria-hidden="true" />

        <p v-if="RECORDS.relatedState === 'loading' && !RECORDS.related" role="status" class="text-ui text-ink-3">
          正在查找相关碎片…
        </p>
        <div v-else-if="RECORDS.relatedState === 'error'" role="alert" class="space-y-2 rounded-2xl border border-line bg-paper p-3">
          <p class="text-ui text-brand">{{ RECORDS.relatedError }}</p>
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="loadRelated(note.noteId)">
            重试
          </Button>
        </div>

        <template v-else>
          <!-- 1. AI 关联建议 -->
          <section v-if="suggested.length" aria-label="AI 关联建议" class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="flex items-center gap-1.5 text-cap font-semibold tracking-wide text-accent-brand">
                <Sparkles class="size-3.5" aria-hidden="true" />AI 关联建议 ({{ suggested.length }})
              </h3>
            </div>
            <ul role="list" class="space-y-2.5">
              <li v-for="item in suggested" :key="item.linkId" class="space-y-2 rounded-2xl border border-accent-brand/25 bg-accent-brand-soft/45 p-3">
                <div class="flex items-start justify-between gap-2">
                  <a
                    :href="item.href"
                    class="min-w-0 flex-1 break-words text-ui font-semibold text-ink hover:underline"
                    @click.prevent="openRecordTarget(item.noteId)"
                  >
                    {{ item.title }}
                  </a>
                  <span class="shrink-0 rounded-full bg-paper px-2 py-0.5 text-cap font-medium text-ink-2">{{ item.actorLabel }}</span>
                </div>
                <p v-if="item.reason" class="text-meta text-ink">{{ item.reason }}</p>
                <p v-if="item.excerpt" class="line-clamp-2 text-excerpt text-ink-2">{{ item.excerpt }}</p>
                <div class="flex flex-wrap gap-2 pt-0.5">
                  <Button
                    type="button"
                    size="sm"
                    class="min-h-11 rounded-full px-3 text-meta sm:min-h-7"
                    :disabled="busyKey === item.linkId"
                    @click="acceptSuggestion(item.linkId)"
                  >
                    <Check class="size-3.5" aria-hidden="true" />确认关联
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="min-h-11 rounded-full px-3 text-meta text-ink-2 sm:min-h-7"
                    :disabled="busyKey === item.linkId"
                    @click="dismissSuggestion(item.linkId)"
                  >
                    忽略
                  </Button>
                </div>
              </li>
            </ul>
          </section>

          <!-- 2. 已确认关联 -->
          <section aria-label="已确认关联" class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-cap font-semibold tracking-wide text-ink-3">已确认关联 ({{ confirmed.length }})</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-11 rounded-lg px-2.5 text-meta text-accent-brand sm:min-h-7"
                @click="linkPickerOpen = !linkPickerOpen"
              >
                <Plus class="size-3.5" aria-hidden="true" />{{ linkPickerOpen ? '收起' : '关联其他碎片' }}
              </Button>
            </div>

            <div v-if="linkPickerOpen" class="atelier-card space-y-2.5 rounded-2xl p-3">
              <div class="relative">
                <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
                <Input
                  v-model="pickerQuery"
                  type="search"
                  aria-label="搜索要关联的碎片"
                  placeholder="搜索其他碎片…"
                  class="min-h-11 rounded-xl bg-side pl-8 text-base sm:min-h-8 sm:text-meta"
                />
              </div>
              <Input
                v-model="linkReason"
                maxlength="500"
                aria-label="关联说明"
                placeholder="关联理由（可选）"
                class="min-h-11 rounded-xl bg-side text-base sm:min-h-8 sm:text-meta"
              />
              <p v-if="pickerLoading && !availableCandidates.length" class="text-meta text-ink-3">读取碎片中…</p>
              <p v-else-if="!availableCandidates.length" class="text-meta text-ink-3">没有可关联的其他碎片。</p>
              <ul v-else role="list" class="max-h-48 space-y-1.5 overflow-y-auto">
                <li
                  v-for="cand in availableCandidates"
                  :key="cand.noteId"
                  class="flex items-center justify-between gap-2 rounded-xl bg-side/70 px-2.5 py-2"
                >
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-meta font-medium text-ink">{{ cand.title }}</p>
                    <p class="truncate text-cap text-ink-3">{{ cand.body }}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :aria-label="`关联碎片：${cand.title}`"
                    class="min-h-11 shrink-0 rounded-full px-2.5 text-cap sm:min-h-7"
                    :disabled="busyKey === cand.noteId"
                    @click="linkManually(cand.noteId)"
                  >
                    建立关联
                  </Button>
                </li>
              </ul>
            </div>

            <p v-if="!confirmed.length && !linkPickerOpen" class="text-meta text-ink-3">暂无手动或已确认关联。</p>
            <ul v-else-if="confirmed.length" role="list" class="space-y-2">
              <li v-for="item in confirmed" :key="item.linkId" class="atelier-card space-y-1.5 rounded-2xl p-3">
                <div class="flex items-start justify-between gap-2">
                  <a
                    :href="item.href"
                    class="min-w-0 flex-1 break-words text-ui font-medium text-ink hover:underline"
                    @click.prevent="openRecordTarget(item.noteId)"
                  >
                    {{ item.title }}
                  </a>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    :aria-label="`移除与 ${item.title} 的关联`"
                    class="min-h-11 shrink-0 rounded-full px-2 text-cap text-ink-3 hover:text-brand sm:min-h-7"
                    :disabled="busyKey === item.linkId"
                    @click="unlink(item.linkId)"
                  >
                    <Unlink class="size-3" aria-hidden="true" />移除
                  </Button>
                </div>
                <p v-if="item.reason" class="text-meta text-ink-2">{{ item.reason }}</p>
                <p v-if="item.excerpt" class="line-clamp-2 text-excerpt text-ink-3">{{ item.excerpt }}</p>
              </li>
            </ul>
          </section>

          <!-- 3. 可能相关的碎片（系统自动发现） -->
          <section aria-label="可能相关的碎片" class="space-y-2.5">
            <h3 class="text-cap font-semibold tracking-wide text-ink-3">可能相关的碎片 ({{ autoRelated.length }})</h3>
            <p v-if="!autoRelated.length" class="text-meta text-ink-3">还没有检测到标签、人物或关键词相近的其余碎片。</p>
            <ul v-else role="list" class="space-y-2">
              <li v-for="item in autoRelated" :key="item.noteId" class="atelier-inset space-y-2 rounded-2xl p-3">
                <div class="flex items-start justify-between gap-2">
                  <a
                    :href="item.href"
                    class="min-w-0 flex-1 break-words text-ui font-medium text-ink hover:underline"
                    @click.prevent="openRecordTarget(item.noteId)"
                  >
                    {{ item.title }}
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :aria-label="`将 ${item.title} 建立关联`"
                    class="min-h-11 shrink-0 rounded-full px-2.5 text-cap sm:min-h-7"
                    :disabled="busyKey === item.noteId"
                    @click="linkManually(item.noteId, item.reasons.join('；'))"
                  >
                    建立关联
                  </Button>
                </div>
                <p v-if="item.excerpt" class="line-clamp-2 text-excerpt text-ink-2">{{ item.excerpt }}</p>
                <div class="flex flex-wrap gap-1">
                  <span v-for="reason in item.reasons" :key="reason" class="rounded-full bg-paper px-2 py-0.5 text-cap text-ink-2">
                    {{ reason }}
                  </span>
                </div>
              </li>
            </ul>
          </section>

          <!-- 4. 所属故事团 -->
          <section aria-label="所属故事团" class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-cap font-semibold tracking-wide text-ink-3">所属故事团 ({{ clusters.length }})</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-11 rounded-lg px-2.5 text-meta text-accent-brand sm:min-h-7"
                @click="emit('openCreateCluster')"
              >
                <Plus class="size-3.5" aria-hidden="true" />新建故事团
              </Button>
            </div>

            <p v-if="!clusters.length" class="text-meta text-ink-3">这条碎片还没有加入任何故事团。</p>
            <ul v-else role="list" class="space-y-1.5">
              <li
                v-for="cluster in clusters"
                :key="cluster.clusterId"
                class="atelier-card flex items-center justify-between gap-2 rounded-2xl px-3 py-2"
              >
                <button
                  type="button"
                  class="min-w-0 flex-1 text-left text-ui font-medium text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  @click="emit('selectCluster', cluster.clusterId)"
                >
                  <span class="truncate">{{ cluster.title }}</span>
                  <span class="ml-1.5 text-cap text-ink-3">{{ cluster.itemCount }} 条</span>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  :aria-label="`从故事团 ${cluster.title} 移出`"
                  class="min-h-11 shrink-0 rounded-full px-2 text-cap text-ink-3 hover:text-brand sm:min-h-7"
                  :disabled="busyKey === `cluster-rm-${cluster.clusterId}`"
                  @click="leaveCluster(cluster.clusterId)"
                >
                  移出
                </Button>
              </li>
            </ul>

            <div v-if="availableClusters.length" class="space-y-1.5 pt-1">
              <p class="text-cap text-ink-3">快速加入其他故事团：</p>
              <div class="flex flex-wrap gap-1.5">
                <Button
                  v-for="cluster in availableClusters"
                  :key="cluster.clusterId"
                  type="button"
                  variant="outline"
                  size="sm"
                  class="min-h-11 rounded-full px-2.5 text-cap sm:min-h-7"
                  :disabled="busyKey === `cluster-add-${cluster.clusterId}`"
                  @click="joinCluster(cluster.clusterId)"
                >
                  <Plus class="size-3" aria-hidden="true" />{{ cluster.title }}
                </Button>
              </div>
            </div>
          </section>

          <!-- 5. 交给 AI 助手深度梳理 -->
          <section class="border-t border-line pt-4 space-y-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="min-h-11 w-full rounded-full sm:min-h-8"
              @click="copyAnalyzePrompt"
            >
              <Transition name="icon-pop" mode="out-in">
                <Check v-if="copiedAi" key="done" class="size-3.5 text-accent-brand" aria-hidden="true" />
                <Copy v-else key="copy" class="size-3.5" aria-hidden="true" />
              </Transition>
              <span>{{ copiedAi ? '已复制梳理指令' : '复制给 AI：梳理相关碎片' }}</span>
            </Button>
            <div v-if="copyFallback" role="alert" class="space-y-1 rounded-xl border border-line bg-paper p-2.5">
              <p class="text-cap text-brand">无法写入剪贴板，请手动复制：</p>
              <p class="select-all whitespace-pre-wrap break-words text-cap text-ink-2">{{ copyFallback }}</p>
            </div>
          </section>
        </template>
      </div>
    </aside>
    </Transition>
  </div>
</template>
