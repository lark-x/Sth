<script setup lang="ts">
// 全站搜索与客户端命令面板（Ctrl/Cmd+K）：支持 ↑↓/Enter 键盘直达、快捷动作与跨资源筛选。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  BookmarkIcon as Bookmark,
  BookOpenIcon as BookOpen,
  BooksIcon,
  QuestionMarkCircleIcon as CircleHelp,
  ArrowUturnLeftIcon as CornerDownLeft,
  EllipsisHorizontalIcon as Ellipsis,
  DocumentTextIcon as FileText,
  PhotoIcon as ImageIcon,
  LinkIcon as Link2,
  MapPinIcon as MapPin,
  NotebookIcon,
  SwatchIcon as Palette,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  FilterIcon,
  UserIcon as User,
  XMarkIcon as X,
} from '@/components/icons'
import { assetContentHref } from '../api/assets'
import { callOperation, describe } from '../api/invoke'
import type { ResourceKind, ReviewStatus, SearchItem } from '../api/provenance-types'
import { currentVisit, forgetVisit, visitHref, visitKey, visits, type Visit } from '../layouts/visits'
import { openCreation } from '../library/creation'
import { projectTitle } from '../library/library'
import { useRouter } from '../navigation/context'
import { workbenchHref } from '../router'
import { reader, themes } from '../workbench/reading'
import { AtelierActionSheet, type ActionSheetItem } from './atelier'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Kbd } from './ui/kbd'

const props = defineProps<{
  embedded?: boolean
}>()
const open = defineModel<boolean>('open', { default: false })
const { navigate } = useRouter()

type KindChip = { key: string; label: string; kinds?: ResourceKind[] }
type StatusChip = { key: 'all' | ReviewStatus; label: string }
interface QuickAction {
  id: string
  label: string
  hint: string
  icon: typeof Plus
  run: () => void
}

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

const kindIcons: Record<ResourceKind, typeof Search> = {
  project: BooksIcon,
  character: User,
  entity: MapPin,
  chapter: BookOpen,
  scene: FileText,
  draft: FileText,
  decision: Bookmark,
  question: CircleHelp,
  fact: Bookmark,
  asset: ImageIcon,
  source: Link2,
  diary: NotebookIcon,
}

const query = ref('')
const kindKey = ref('all')
const statusKey = ref<'all' | ReviewStatus>('all')
const filtersOpen = ref(false)
const loading = ref(false)
const error = ref('')
const searchResults = ref<SearchItem[]>([])
const total = ref(0)
const selectedIndex = ref(0)
const settledKey = ref('')
const inputEl = ref<InstanceType<typeof Input>>()
const listEl = ref<HTMLElement>()

let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0
let disposed = false

const activeKinds = computed(() => kindChips.find(c => c.key === kindKey.value)?.kinds)
const activeKindLabel = computed(() => kindChips.find(c => c.key === kindKey.value)?.label ?? '全部')
const activeStatusLabel = computed(() => statusChips.find(c => c.key === statusKey.value)?.label ?? '全部来源')
const hasFilters = computed(() => kindKey.value !== 'all' || statusKey.value !== 'all')
const activeFilterSummary = computed(() => {
  const labels: string[] = []
  if (kindKey.value !== 'all') labels.push(activeKindLabel.value)
  if (statusKey.value !== 'all') labels.push(activeStatusLabel.value)
  return labels.join(' · ')
})
const searchKey = computed(() => `${query.value.trim().toLocaleLowerCase()}\u0000${kindKey.value}\u0000${statusKey.value}`)
const emptyQuery = computed(() => !query.value.trim())
const showQuickActions = computed(() => !props.embedded && !query.value.trim() && kindKey.value === 'all' && statusKey.value === 'all')

// 移动端内嵌搜索承接本地最近访问（置顶、改名、移除），替代旧左侧抽屉。
const visitKindIcons = {
  art: ImageIcon,
  project: BooksIcon,
  scene: FileText,
  story: BookOpen,
  question: CircleHelp,
  character: User,
  entity: MapPin,
  diary: NotebookIcon,
} as const
const visitKindLabels = {
  art: '构思',
  project: '作品',
  scene: '正文',
  story: '故事',
  question: '问题',
  character: '人物',
  entity: '设定',
  diary: '记录',
} as const
const visitMenu = ref('')
const activeVisit = ref<Visit | null>(null)
const visitSheetOpen = computed({
  get: () => Boolean(activeVisit.value),
  set: value => {
    if (!value) {
      activeVisit.value = null
      visitMenu.value = ''
    }
  },
})
const visitSheetItems = computed<ActionSheetItem[]>(() => {
  const item = activeVisit.value
  if (!item) return []
  return [
    { id: 'pin', label: item.pinned ? '取消置顶' : '置顶', group: 0 },
    { id: 'rename', label: '修改侧栏名称', group: 0 },
    { id: 'remove', label: '从最近访问移除', destructive: true, group: 1 },
  ]
})
const editingVisit = ref('')
const visitAlias = ref('')
const showAllRecentVisits = ref(false)

function openVisitSheet(item: Visit) {
  activeVisit.value = item
  visitMenu.value = visitKey(item)
}

function onVisitSheetSelect(id: string) {
  const item = activeVisit.value
  if (!item) return
  if (id === 'pin') item.pinned = !item.pinned
  else if (id === 'rename') {
    void nextTick(() => renameVisit(item))
  } else if (id === 'remove') forgetVisit(item)
}

const matchedVisits = computed(() => {
  if (!props.embedded || hasFilters.value) return []
  const needle = query.value.trim().toLocaleLowerCase()
  if (!needle) return visits.value
  return visits.value.filter(item =>
    [item.alias, item.title, visitKindLabels[item.kind], projectTitle(item.projectId)]
      .join(' ')
      .toLocaleLowerCase()
      .includes(needle),
  )
})
const pinnedVisits = computed(() => matchedVisits.value.filter(item => item.pinned))
const recentVisits = computed(() => matchedVisits.value.filter(item => !item.pinned))
const visibleRecentVisits = computed(() =>
  showAllRecentVisits.value || !emptyQuery.value ? recentVisits.value : recentVisits.value.slice(0, 10),
)
const hasMoreRecentVisits = computed(() =>
  emptyQuery.value && !showAllRecentVisits.value && recentVisits.value.length > 10,
)
const visitGroups = computed(() => {
  const rows: [string, Visit[]][] = []
  if (pinnedVisits.value.length) rows.push(['置顶', pinnedVisits.value])
  if (visibleRecentVisits.value.length) rows.push(['最近访问', visibleRecentVisits.value])
  return rows
})

function focusVisitManage(key: string) {
  void nextTick(() => {
    const buttons = Array.from(listEl.value?.querySelectorAll<HTMLElement>('[data-manage]') ?? [])
    buttons.find(btn => btn.dataset.manage === key)?.focus({ preventScroll: true })
  })
}

function renameVisit(item: Visit) {
  editingVisit.value = visitKey(item)
  visitAlias.value = item.alias || item.title
  void nextTick(() => listEl.value?.querySelector<HTMLInputElement>('[data-alias]')?.select())
}

function saveVisitAlias(item: Visit) {
  const key = visitKey(item)
  item.alias = visitAlias.value.trim() || undefined
  editingVisit.value = ''
  focusVisitManage(key)
}

function cancelVisitRename(item: Visit) {
  editingVisit.value = ''
  visitAlias.value = ''
  focusVisitManage(visitKey(item))
}

function openVisit(item: Visit) {
  const href = visitHref(item)
  if (!href) return
  navigate(href, { transition: 'push', replace: emptyQuery.value && !hasFilters.value })
}

function cycleTheme() {
  const order = ['day', 'night'] as const
  const current = order.indexOf(reader.theme as (typeof order)[number])
  reader.theme = order[(current + 1) % order.length] ?? 'day'
}

const quickActions = computed<QuickAction[]>(() => {
  if (!showQuickActions.value) return []
  const themeName = themes[reader.theme as keyof typeof themes] ?? '浅色'
  return [
    {
      id: 'new-note',
      label: '新建记录',
      hint: '随手记',
      icon: NotebookIcon,
      run: () => {
        open.value = false
        navigate('/diaries/new')
      },
    },
    {
      id: 'new-project',
      label: '新建作品',
      hint: '书架',
      icon: Plus,
      run: () => {
        open.value = false
        openCreation('project')
      },
    },
    {
      id: 'cycle-theme',
      label: `切换主题（当前：${themeName}）`,
      hint: '外观',
      icon: Palette,
      run: () => {
        cycleTheme()
      },
    },
    {
      id: 'connections',
      label: '管理 AI 连接与配对码',
      hint: '设置',
      icon: Link2,
      run: () => {
        open.value = false
        navigate('/settings/connections')
      },
    },
  ]
})

const items = computed(() => {
  if (!emptyQuery.value || !visitGroups.value.length) return searchResults.value
  const visibleKeys = new Set(visitGroups.value.flatMap(([, rows]) => rows.map(visitKey)))
  return searchResults.value.filter(item => !visibleKeys.has(`${item.resourceKind}:${item.resourceId}`))
})

const totalSelectable = computed(() => quickActions.value.length + items.value.length)

watch([quickActions, items], () => {
  if (selectedIndex.value >= totalSelectable.value) selectedIndex.value = Math.max(0, totalSelectable.value - 1)
})

async function runSearch() {
  if (!open.value) return
  const requestKey = searchKey.value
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
    searchResults.value = result.items
    total.value = result.total
    selectedIndex.value = 0
    settledKey.value = requestKey
  } catch (err) {
    if (disposed || ticket !== seq || !open.value) return
    error.value = describe(err)
    settledKey.value = ''
  } finally {
    if (!disposed && ticket === seq) loading.value = false
  }
}

function scheduleSearch(immediate = false) {
  clearTimeout(timer)
  if (!open.value) return
  // A result for the last query can lead to the same diary without its annotation.
  seq++
  searchResults.value = []
  settledKey.value = ''
  loading.value = true
  if (immediate) void runSearch()
  else timer = setTimeout(() => { void runSearch() }, 180)
}

watch(open, isOpen => {
  if (isOpen) {
    if (!props.embedded) selectedIndex.value = 0
    if (props.embedded) void nextTick(() => focusSearchInput(true))
    if (!props.embedded || settledKey.value !== searchKey.value) scheduleSearch(true)
  } else {
    clearTimeout(timer)
    seq++
    loading.value = false
    visitMenu.value = ''
    editingVisit.value = ''
  }
}, { immediate: true })

watch([query, kindKey, statusKey], () => {
  selectedIndex.value = 0
  if (open.value) scheduleSearch(false)
})

function onWindowKeydown(event: KeyboardEvent) {
  if (!props.embedded || !open.value || event.defaultPrevented || event.isComposing || event.key !== 'Escape') return
  if (visitMenu.value) return
  if (editingVisit.value) {
    event.preventDefault()
    const key = editingVisit.value
    editingVisit.value = ''
    visitAlias.value = ''
    focusVisitManage(key)
    return
  }
  event.preventDefault()
  open.value = false
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown)
})

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
  seq++
  window.removeEventListener('keydown', onWindowKeydown)
})

function resolveHref(item: SearchItem): string {
  if (item.resourceKind === 'diary') return item.href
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
  if (props.embedded) {
    navigate(target, { transition: 'push' })
    return
  }
  open.value = false
  navigate(target)
}

function moveSelection(delta: number) {
  const count = totalSelectable.value
  if (!count) return
  selectedIndex.value = (selectedIndex.value + delta + count) % count
  void nextTick(() => {
    listEl.value?.querySelector<HTMLElement>(`[data-cmd-idx="${selectedIndex.value}"]`)?.scrollIntoView({ block: 'nearest' })
  })
}

function runSelected() {
  const idx = selectedIndex.value
  if (idx < quickActions.value.length) {
    quickActions.value[idx]?.run()
    return
  }
  const item = items.value[idx - quickActions.value.length]
  if (item) pick(item)
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveSelection(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveSelection(-1)
  } else if (event.key === 'Enter' && totalSelectable.value > 0) {
    event.preventDefault()
    runSelected()
  }
}

function focusSearchInput(preventScroll = false) {
  ;(inputEl.value?.$el as HTMLInputElement | undefined)?.focus({ preventScroll })
}

function focusInput(event: Event) {
  event.preventDefault()
  focusSearchInput()
}

function clearFilters() {
  kindKey.value = 'all'
  statusKey.value = 'all'
}

function itemSummary(item: SearchItem) {
  const title = item.title.trim().replace(/\s+/g, ' ')
  const text = (item.summary?.trim() || item.excerpt?.trim() || '').replace(/\s+/g, ' ')
  if (!text) return ''
  const lowerTitle = title.toLocaleLowerCase()
  const lowerText = text.toLocaleLowerCase()
  if (lowerText === lowerTitle) return ''
  if (lowerText.startsWith(lowerTitle)) {
    return text.slice(title.length).replace(/^[\s:：·—\-|]+/, '').trim()
  }
  return text
}
</script>

<template>
  <div
    :class="props.embedded ? 'flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-canvas text-ink' : 'contents'"
    :role="props.embedded ? 'search' : undefined"
    :aria-label="props.embedded ? '全站搜索' : undefined"
    :data-global-search-embedded="props.embedded ? '' : undefined"
  >
    <template v-if="props.embedded">
      <div class="flex shrink-0 items-center gap-1 px-4 py-2 pt-safe safe-top-base-2 sm:px-8">
        <label class="relative min-w-0 flex-1">
          <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-3" />
          <Input
            ref="inputEl"
            v-model="query"
            type="search"
            data-global-search-input
            aria-label="全站搜索关键词"
            placeholder="搜索全部内容"
            class="mobile-search h-11 w-full bg-paper text-field"
            @keydown="onInputKeydown"
          />
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-xl px-2 text-ui text-ink-2"
          :class="filtersOpen || hasFilters ? 'bg-accent-brand-soft text-accent-brand' : ''"
          :aria-expanded="filtersOpen"
          aria-controls="global-search-filters"
          @click="filtersOpen = !filtersOpen"
        >
          <FilterIcon class="size-4" aria-hidden="true" />
          <span>筛选</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-xl px-2 text-ui text-ink-2"
          @click="open = false"
        >
          取消
        </Button>
      </div>

      <div ref="listEl" class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div v-if="filtersOpen" id="global-search-filters" class="mx-3 mt-2 rounded-2xl bg-side/75 p-3">
          <div class="space-y-3">
            <div>
              <p class="mb-1.5 text-cap font-medium text-ink-3">类型</p>
              <div role="group" aria-label="按内容类型筛选" class="flex flex-wrap gap-1.5">
                <Button
                  v-for="chip in kindChips"
                  :key="chip.key"
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-11 rounded-xl px-3 text-ui font-medium"
                  :class="kindKey === chip.key ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
                  :aria-pressed="kindKey === chip.key"
                  @click="kindKey = chip.key"
                >
                  {{ chip.label }}
                </Button>
              </div>
            </div>
            <div>
              <p class="mb-1.5 text-cap font-medium text-ink-3">来源</p>
              <div role="group" aria-label="按来源筛选" class="flex flex-wrap gap-1.5">
                <Button
                  v-for="chip in statusChips"
                  :key="chip.key"
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-11 rounded-xl px-3 text-ui font-medium"
                  :class="statusKey === chip.key ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
                  :aria-pressed="statusKey === chip.key"
                  @click="statusKey = chip.key"
                >
                  {{ chip.label }}
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="hasFilters" class="px-3 pt-2">
          <button
            type="button"
            class="flex min-h-11 max-w-full items-center gap-1.5 rounded-full bg-chip px-3 text-left text-meta text-ink-2 transition active:opacity-75 focus-visible:outline-2 focus-visible:outline-ring"
            :aria-label="`清除筛选：${activeFilterSummary}`"
            @click="clearFilters"
          >
            <span class="min-w-0 truncate">已选：{{ activeFilterSummary }}</span>
            <X class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="shrink-0">清除</span>
          </button>
        </div>

        <section v-for="[groupLabel, groupItems] in visitGroups" :key="groupLabel" :aria-label="groupLabel" class="px-4 pt-3 sm:px-8">
          <h2 class="pb-2 text-row font-semibold text-ink">{{ groupLabel }}</h2>
          <ul role="list" class="ios-group ios-list [--ios-divider-inset:3rem]">
            <li v-for="item in groupItems" :key="visitKey(item)" class="flex min-h-13 items-center pr-1"
              :class="(currentVisit === visitKey(item) || visitMenu === visitKey(item)) && 'bg-chip/70'">
              <form v-if="editingVisit === visitKey(item)" class="flex min-h-13 w-full items-center gap-1.5 px-3 py-1.5" @submit.prevent="saveVisitAlias(item)">
                <Input v-model="visitAlias" data-alias aria-label="侧栏名称" maxlength="100" :placeholder="item.title"
                  class="h-10 min-w-0 flex-1 rounded-xl bg-paper text-field"
                  @keydown.esc.stop.prevent="cancelVisitRename(item)" />
                <Button variant="ghost" size="sm" type="submit" class="min-h-11 shrink-0 rounded-xl px-3 text-accent-brand">完成</Button>
              </form>
              <template v-else>
                <button
                  type="button"
                  :data-visit="visitKey(item)"
                  :aria-label="visitKindLabels[item.kind] + ' · ' + (item.alias || item.title)"
                  :aria-current="currentVisit === visitKey(item) ? 'page' : undefined"
                  class="flex min-h-13 min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-chip focus-visible:outline-2 focus-visible:outline-ring"
                  @click="!visitMenu && openVisit(item)"
                >
                  <component :is="visitKindIcons[item.kind]" class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                  <span class="line-clamp-2 min-w-0 flex-1 text-row font-medium text-ink [overflow-wrap:anywhere]">{{ item.alias || item.title }}</span>
                  <span class="shrink-0 text-meta text-ink-3">{{ visitKindLabels[item.kind] }}</span>
                </button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  :data-manage="visitKey(item)"
                  :aria-label="'管理 ' + (item.alias || item.title)"
                  aria-haspopup="dialog"
                  :aria-expanded="visitMenu === visitKey(item)"
                  class="size-11 shrink-0 rounded-full text-ink-3"
                  @click="openVisitSheet(item)"
                >
                  <Ellipsis class="size-5" aria-hidden="true" />
                </Button>
              </template>
            </li>
          </ul>
          <Button
            v-if="groupLabel === '最近访问' && hasMoreRecentVisits"
            type="button"
            variant="ghost"
            class="mt-1 min-h-11 w-full justify-start rounded-xl px-3 text-ui text-ink-3"
            @click="showAllRecentVisits = true"
          >
            查看全部
          </Button>
        </section>

        <section aria-label="搜索结果" class="px-4 py-4 sm:px-8">
          <p v-if="loading" role="status" class="rounded-2xl bg-side/65 px-4 py-4 text-ui text-ink-3">正在搜索…</p>
          <p v-else-if="error" role="alert" class="rounded-2xl bg-side/65 px-4 py-4 text-ui text-brand">搜索暂时不可用，请稍后重试。</p>
          <p v-else-if="!items.length && !visitGroups.length" role="status" class="rounded-2xl bg-side/65 px-4 py-6 text-center text-ui text-ink-2">
            {{ emptyQuery ? '暂无最近内容' : '没有找到匹配内容' }}
          </p>
          <template v-else-if="items.length">
            <h2 class="pb-2 text-row font-semibold text-ink">{{ emptyQuery ? '工作区最近更新' : '搜索结果' }}</h2>
            <ul role="list" class="ios-group ios-list [--ios-divider-inset:3rem]">
              <li v-for="(item, index) in items" :key="`${item.resourceKind}:${item.resourceId}`">
                <a
                  :href="resolveHref(item)"
                  :data-cmd-idx="index"
                  class="flex min-h-13 items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-chip focus-visible:outline-2 focus-visible:outline-ring"
                  :class="selectedIndex === index && !emptyQuery ? 'bg-chip' : 'hover:bg-sel-paper/60'"
                  @mouseenter="selectedIndex = index"
                  @click.prevent="pick(item)"
                >
                  <component :is="kindIcons[item.resourceKind]" class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                  <span class="min-w-0 flex-1 space-y-0.5">
                    <span class="line-clamp-2 text-row font-medium text-ink [overflow-wrap:anywhere]">{{ item.title }}</span>
                    <span v-if="!emptyQuery && itemSummary(item)" class="block truncate text-meta text-ink-3">{{ itemSummary(item) }}</span>
                  </span>
                  <span class="shrink-0 text-meta text-ink-3">{{ kindLabels[item.resourceKind] }}</span>
                </a>
              </li>
            </ul>
          </template>
        </section>
      </div>

      <AtelierActionSheet
        v-model:open="visitSheetOpen"
        :title="activeVisit ? (activeVisit.alias || activeVisit.title) : undefined"
        :items="visitSheetItems"
        prevent-restore-focus
        @select="onVisitSheetSelect"
      />
    </template>

    <Dialog v-else v-model:open="open">
      <DialogContent
        :show-close-button="false"
        class="flex max-h-[86dvh] flex-col gap-0 overflow-hidden bg-paper/95 p-0 backdrop-blur-xl sm:max-w-2xl"
        data-global-search-dialog
        @open-auto-focus="focusInput"
      >
        <DialogTitle class="sr-only">全站搜索与命令面板</DialogTitle>
        <DialogDescription class="sr-only">查找记录、正文、场景、人物、地点设定、拍板与素材，或执行快捷命令（Ctrl/Cmd + K）</DialogDescription>

        <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <Search aria-hidden="true" class="size-4 shrink-0 text-ink-3" />
          <Input
            ref="inputEl"
            v-model="query"
            type="search"
            data-global-search-input
            aria-label="全站搜索关键词"
            placeholder="搜索记录、正文、人物、拍板，或选择下方快捷动作…"
            class="min-h-10 flex-1 border-0 bg-transparent px-1 text-base shadow-none focus-visible:ring-0 sm:text-ui"
            @keydown="onInputKeydown"
          />
          <button
            type="button"
            aria-label="关闭搜索"
            class="flex min-h-11 shrink-0 items-center rounded-lg px-2 text-meta text-ink-3 transition hover:text-ink focus-visible:outline-2 focus-visible:outline-ring sm:min-h-7"
            @click="open = false"
          >
            <Kbd class="hidden sm:inline-flex">Esc</Kbd>
            <span class="sm:hidden">取消</span>
          </button>
        </div>

        <div class="space-y-1.5 border-b border-line bg-side/50 px-4 py-2">
          <div role="group" aria-label="按内容类型筛选" class="scroll-sth flex items-center gap-1 overflow-x-auto pb-0.5">
            <Button
              v-for="chip in kindChips"
              :key="chip.key"
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-11 shrink-0 rounded-lg px-2.5 text-meta font-normal transition-colors sm:min-h-7"
              :class="kindKey === chip.key ? 'bg-seg-thumb font-medium text-ink ring-1 ring-line' : 'text-ink-2 hover:bg-sel-side'"
              :aria-pressed="kindKey === chip.key"
              @click="kindKey = chip.key"
            >
              {{ chip.label }}
            </Button>
          </div>
          <div role="group" aria-label="按审阅状态筛选" class="scroll-sth flex items-center gap-1 overflow-x-auto">
            <Button
              v-for="chip in statusChips"
              :key="chip.key"
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-11 shrink-0 rounded-lg px-2.5 text-cap font-normal transition-colors sm:min-h-7"
              :class="statusKey === chip.key ? 'bg-accent-brand-soft font-medium text-accent-brand' : 'text-ink-3 hover:text-ink'"
              :aria-pressed="statusKey === chip.key"
              @click="statusKey = chip.key"
            >
              {{ chip.label }}
            </Button>
          </div>
        </div>

        <div ref="listEl" class="scroll-sth min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
          <section v-if="quickActions.length" aria-label="快捷动作" class="space-y-1">
            <p class="px-2 text-cap font-semibold tracking-wide text-ink-3">快捷操作</p>
            <ul role="list" class="space-y-0.5">
              <li v-for="(act, idx) in quickActions" :key="act.id">
                <button
                  type="button"
                  :data-cmd-idx="idx"
                  class="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-ui transition sm:min-h-9"
                  :class="selectedIndex === idx ? 'bg-accent-brand-soft text-accent-brand font-medium' : 'text-ink hover:bg-sel-paper'"
                  @mouseenter="selectedIndex = idx"
                  @click="act.run()"
                >
                  <component :is="act.icon" class="size-4 shrink-0" :class="selectedIndex === idx ? 'text-accent-brand' : 'text-ink-3'" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate">{{ act.label }}</span>
                  <span class="shrink-0 text-cap text-ink-3">{{ act.hint }}</span>
                </button>
              </li>
            </ul>
          </section>

          <section aria-label="搜索结果" class="space-y-1">
            <p v-if="loading" role="status" class="px-2 py-4 text-ui text-ink-3">正在搜索工作区…</p>
            <p v-else-if="error" role="alert" class="px-2 py-4 text-ui text-brand">{{ error }}</p>
            <p v-else-if="!items.length" role="status" class="px-2 py-6 text-center text-ui text-ink-2">没有找到匹配的内容，换个关键词或筛选条件试试。</p>
            <template v-else>
              <p class="px-2 text-cap font-medium text-ink-3">共找到 {{ total }} 项{{ total > items.length ? `，当前显示前 ${items.length} 项` : '' }}</p>
              <ul role="list" class="divide-y divide-line">
                <li v-for="(item, index) in items" :key="`${item.resourceKind}:${item.resourceId}`">
                  <a
                    :href="resolveHref(item)"
                    :data-cmd-idx="quickActions.length + index"
                    class="flex min-h-11 items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring"
                    :class="selectedIndex === quickActions.length + index ? 'bg-sel-paper-strong' : 'hover:bg-sel-paper'"
                    @mouseenter="selectedIndex = quickActions.length + index"
                    @click.prevent="pick(item)"
                  >
                    <img
                      v-if="item.thumbnailAssetId"
                      :src="assetContentHref(item.thumbnailAssetId)"
                      alt=""
                      class="size-11 shrink-0 rounded-lg bg-side object-cover"
                      loading="lazy"
                    />
                    <span class="min-w-0 flex-1 space-y-1">
                      <span class="flex flex-wrap items-center gap-2">
                        <span class="rounded-md bg-chip px-2 py-0.5 text-cap text-ink-2">{{ kindLabels[item.resourceKind] }}</span>
                        <span class="break-words text-ui font-medium text-ink">{{ item.title }}</span>
                      </span>
                      <span v-if="item.excerpt" class="line-clamp-2 break-words text-meta text-ink-2">{{ item.excerpt }}</span>
                      <ProvenanceBadge v-if="item.provenance" :state="item.provenance" compact hide-legacy />
                    </span>
                  </a>
                </li>
              </ul>
            </template>
          </section>
        </div>

        <footer class="hidden items-center justify-between border-t border-line bg-side/40 px-4 py-2 text-cap text-ink-3 sm:flex">
          <span class="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>选择</span>
            <span aria-hidden="true">·</span>
            <Kbd><CornerDownLeft class="size-3" aria-hidden="true" /> Enter</Kbd>
            <span>打开</span>
          </span>
          <span>Sth 命令面板</span>
        </footer>
      </DialogContent>
    </Dialog>
  </div>
</template>
