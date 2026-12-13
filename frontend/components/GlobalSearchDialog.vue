<script setup lang="ts">
// 全站搜索弹窗（Ctrl/Cmd+K 与顶栏入口）：对接 workspace.search，直达作品标签、记录或任务。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Search } from '@lucide/vue'
import { assetContentHref } from '../api/assets'
import { callOperation, describe } from '../api/invoke'
import type { ResourceKind, ReviewStatus, SearchItem } from '../api/provenance-types'
import { useRouter } from '../navigation/context'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { workbenchHref } from '../router'

const open = defineModel<boolean>('open', { default: false })
const { navigate } = useRouter()

type KindChip = { key: string; label: string; kinds?: ResourceKind[] }
type StatusChip = { key: 'all' | ReviewStatus; label: string }

const kindChips: KindChip[] = [
  { key: 'all', label: '全部' },
  { key: 'diary', label: '记录', kinds: ['diary'] },
  { key: 'draft', label: '正文', kinds: ['draft'] },
  { key: 'scene', label: '场景', kinds: ['scene', 'chapter'] },
  { key: 'character', label: '人物', kinds: ['character'] },
  { key: 'entity', label: '地点与设定', kinds: ['entity'] },
  { key: 'canon', label: '拍板', kinds: ['decision', 'question', 'fact'] },
  { key: 'asset', label: '素材', kinds: ['asset'] },
]

const statusChips: StatusChip[] = [
  { key: 'all', label: '全部来源' },
  { key: 'unseen_ai', label: 'AI 新写' },
  { key: 'discuss', label: '待讨论' },
  { key: 'human_draft', label: '我改过' },
]

const kindLabels: Record<ResourceKind, string> = {
  project: '作品',
  character: '人物',
  entity: '地点与设定',
  chapter: '章节',
  scene: '场景',
  draft: '正文',
  decision: '拍板',
  question: '待决问题',
  fact: '世界事实',
  asset: '素材',
  source: '参考资料',
  diary: '记录',
}

const query = ref('')
const kindKey = ref('all')
const statusKey = ref<'all' | ReviewStatus>('all')
const loading = ref(false)
const error = ref('')
const items = ref<SearchItem[]>([])
const total = ref(0)
const inputEl = ref<InstanceType<typeof Input>>()

let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0
let disposed = false

const activeKinds = computed(() => kindChips.find(c => c.key === kindKey.value)?.kinds)

async function runSearch() {
  if (!open.value) return
  const ticket = ++seq
  loading.value = true
  error.value = ''
  try {
    const q = query.value.trim()
    const result = await callOperation('workspace.search', {
      ...(q ? { query: q } : {}),
      ...(activeKinds.value ? { kinds: activeKinds.value } : {}),
      ...(statusKey.value !== 'all' ? { reviewStatus: statusKey.value } : {}),
      limit: 30,
    })
    if (disposed || ticket !== seq || !open.value) return
    items.value = result.items
    total.value = result.total
  } catch (err) {
    if (disposed || ticket !== seq || !open.value) return
    error.value = describe(err)
  } finally {
    if (!disposed && ticket === seq) loading.value = false
  }
}

function scheduleSearch(immediate = false) {
  clearTimeout(timer)
  if (!open.value) return
  if (immediate) void runSearch()
  else timer = setTimeout(() => { void runSearch() }, 180)
}

watch(open, isOpen => {
  if (isOpen) scheduleSearch(true)
  else {
    clearTimeout(timer)
    seq++
  }
}, { immediate: true })

watch([query, kindKey, statusKey], () => {
  if (open.value) scheduleSearch(false)
})

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
  seq++
})

function resolveHref(item: SearchItem): string {
  if (item.resourceKind === 'diary') return `/diaries/${encodeURIComponent(item.resourceId)}`
  if (item.resourceKind === 'project') return workbenchHref(item.resourceId, 'world')
  if ((item.resourceKind === 'character' || item.resourceKind === 'entity') && item.projectId) {
    return workbenchHref(item.projectId, 'cast', item)
  }
  if ((item.resourceKind === 'chapter' || item.resourceKind === 'scene' || item.resourceKind === 'draft') && item.projectId) {
    return workbenchHref(item.projectId, 'story', item)
  }
  if ((item.resourceKind === 'decision' || item.resourceKind === 'question') && item.projectId) {
    return workbenchHref(item.projectId, 'canon', item)
  }
  if (item.resourceKind === 'fact' && item.projectId) {
    return workbenchHref(item.projectId, 'canon')
  }
  if (item.resourceKind === 'asset' && item.projectId) {
    return workbenchHref(item.projectId, 'gallery')
  }
  return item.href
}

function pick(item: SearchItem) {
  const target = resolveHref(item)
  open.value = false
  navigate(target)
}

function focusInput(event: Event) {
  event.preventDefault()
  ;(inputEl.value?.$el as HTMLInputElement | undefined)?.focus()
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[88dvh] flex-col gap-4 overflow-hidden bg-paper sm:max-w-2xl" data-global-search-dialog @open-auto-focus="focusInput">
      <div class="space-y-1 pr-8">
        <DialogTitle>全站搜索</DialogTitle>
        <DialogDescription>查找记录、正文、场景、人物、地点设定、拍板与素材（Ctrl/Cmd + K）</DialogDescription>
      </div>

      <div class="relative">
        <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
        <Input
          ref="inputEl"
          v-model="query"
          type="search"
          data-global-search-input
          aria-label="全站搜索关键词"
          placeholder="输入关键词、标题、人名或台词片段…"
          class="min-h-11 pl-9 text-base sm:text-ui"
        />
      </div>

      <div class="space-y-2">
        <div role="group" aria-label="按内容类型筛选" class="flex flex-wrap gap-1">
          <Button
            v-for="chip in kindChips"
            :key="chip.key"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-md px-2.5 text-meta font-normal sm:min-h-8"
            :class="kindKey === chip.key ? 'bg-sel-paper text-ink font-medium' : 'text-ink-2'"
            :aria-pressed="kindKey === chip.key"
            @click="kindKey = chip.key"
          >
            {{ chip.label }}
          </Button>
        </div>
        <div role="group" aria-label="按审阅状态筛选" class="flex flex-wrap gap-1">
          <Button
            v-for="chip in statusChips"
            :key="chip.key"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-md px-2.5 text-meta font-normal sm:min-h-8"
            :class="statusKey === chip.key ? 'bg-sel-paper text-ink font-medium' : 'text-ink-2'"
            :aria-pressed="statusKey === chip.key"
            @click="statusKey = chip.key"
          >
            {{ chip.label }}
          </Button>
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto border-t border-line pt-3">
        <p v-if="loading" role="status" class="py-4 text-ui text-ink-3">正在搜索工作区…</p>
        <p v-else-if="error" role="alert" class="py-4 text-ui text-brand">{{ error }}</p>
        <p v-else-if="!items.length" role="status" class="py-6 text-center text-ui text-ink-2">没有找到匹配的内容，换个关键词或筛选条件试试。</p>
        <template v-else>
          <p class="mb-2 text-meta text-ink-3">共找到 {{ total }} 项{{ total > items.length ? `，当前显示前 ${items.length} 项` : '' }}</p>
          <ul role="list" class="divide-y divide-line">
            <li v-for="item in items" :key="`${item.resourceKind}:${item.resourceId}`">
              <a
                :href="resolveHref(item)"
                class="flex min-h-11 items-start gap-3 rounded-md px-2 py-3 text-left transition-colors hover:bg-sel-paper focus-visible:outline-2 focus-visible:outline-ring"
                @click.prevent="pick(item)"
              >
                <img
                  v-if="item.thumbnailAssetId"
                  :src="assetContentHref(item.thumbnailAssetId)"
                  alt=""
                  class="size-12 shrink-0 rounded-md bg-side object-cover"
                  loading="lazy"
                />
                <span class="min-w-0 flex-1 space-y-1">
                  <span class="flex flex-wrap items-center gap-2">
                    <span class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2">{{ kindLabels[item.resourceKind] }}</span>
                    <span class="break-words text-ui font-medium text-ink">{{ item.title }}</span>
                  </span>
                  <span v-if="item.excerpt" class="line-clamp-2 block break-words text-meta text-ink-2">{{ item.excerpt }}</span>
                  <ProvenanceBadge v-if="item.provenance" :state="item.provenance" compact hide-legacy />
                </span>
              </a>
            </li>
          </ul>
        </template>
      </div>
    </DialogContent>
  </Dialog>
</template>
