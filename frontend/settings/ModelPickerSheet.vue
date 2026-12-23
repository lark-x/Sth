<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowPathIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
} from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useSheetDrag } from '../lib/sheet-drag'
import type { DiscoveredModel } from './discover'

const PAGE_SIZE = 100

const props = defineProps<{
  open: boolean
  title: string
  role: 'general' | 'image'
  models: DiscoveredModel[]
  selectedId: string
  loading?: boolean
  saving?: boolean
  error?: string
  hasRouterUrl?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  select: [modelId: string]
  refresh: []
}>()

const sheetDrag = useSheetDrag({
  onClose: () => emit('update:open', false),
  disabled: () => Boolean(props.saving),
})

const query = ref('')
const activeChip = ref('all')
const visibleLimit = ref(PAGE_SIZE)
const searchInputRef = ref<HTMLInputElement>()

function groupKeyOf(id: string): string {
  const slash = id.indexOf('/')
  if (slash > 0) return id.slice(0, slash).toLowerCase()
  const match = id.match(/^([a-zA-Z0-9]+)(?:[-:.]|$)/)
  return (match?.[1] ?? id).toLowerCase()
}

const imageCount = computed(() => props.models.filter(item => item.suggestedKind === 'image').length)
const generalCount = computed(() => props.models.filter(item => item.suggestedKind === 'text').length)
const isRoleScoped = computed(() =>
  (props.role === 'image' && imageCount.value > 0) || (props.role === 'general' && generalCount.value > 0),
)
const rolePool = computed(() => {
  if (!isRoleScoped.value) return props.models
  const kind = props.role === 'image' ? 'image' : 'text'
  return props.models.filter(item => item.suggestedKind === kind)
})

const chips = computed(() => {
  const list: Array<{ id: string; label: string }> = []
  if (props.role === 'image' && imageCount.value > 0) {
    list.push({ id: 'image', label: `生图模型 (${imageCount.value})` })
  } else if (props.role === 'general' && generalCount.value > 0 && imageCount.value > 0) {
    list.push({ id: 'general', label: `通用模型 (${generalCount.value})` })
  }
  list.push({ id: 'all', label: `全部 (${props.models.length})` })
  if (rolePool.value.length >= 6) {
    const counts = new Map<string, number>()
    for (const item of rolePool.value) {
      const key = groupKeyOf(item.id)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    if (counts.size >= 2) {
      const top = [...counts.entries()]
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 8)
      for (const [key, count] of top) {
        list.push({ id: `vendor:${key}`, label: `${key} (${count})` })
      }
    }
  }
  return list
})

watch(() => props.open, open => {
  if (!open) return
  query.value = ''
  visibleLimit.value = PAGE_SIZE
  if (props.role === 'image' && imageCount.value > 0) activeChip.value = 'image'
  else if (props.role === 'general' && generalCount.value > 0 && imageCount.value > 0) activeChip.value = 'general'
  else activeChip.value = 'all'
  void nextTick(() => {
    searchInputRef.value?.focus({ preventScroll: true })
  })
})

watch(query, () => {
  visibleLimit.value = PAGE_SIZE
})

watch(activeChip, () => {
  visibleLimit.value = PAGE_SIZE
})

const tokens = computed(() => query.value.trim().toLowerCase().split(/\s+/).filter(Boolean))

function matchesTokens(text: string): boolean {
  if (!tokens.value.length) return true
  const hay = text.toLowerCase()
  return tokens.value.every(token => hay.includes(token))
}

function searchHaystack(item: DiscoveredModel): string {
  return `${item.id} ${item.displayName ?? ''} ${item.ownedBy ?? ''}`
}

function subtitleOf(item: DiscoveredModel): string {
  const parts: string[] = []
  if (item.displayName && item.displayName !== item.id) parts.push(item.displayName)
  if (item.ownedBy && !parts.some(part => part.toLowerCase() === item.ownedBy!.toLowerCase())) {
    parts.push(item.ownedBy)
  }
  return parts.join(' · ')
}

function showImageBadge(item: DiscoveredModel): boolean {
  return item.suggestedKind === 'image' && (props.role === 'general' || activeChip.value !== 'image' || tokens.value.length > 0)
}

const filteredModels = computed(() => {
  const searching = tokens.value.length > 0
  return props.models.filter(item => {
    if (!matchesTokens(searchHaystack(item))) return false
    // Always search across all models when typing so multimodal/vision models are never hidden.
    if (searching || activeChip.value === 'all') return true
    if (activeChip.value === 'image') return item.suggestedKind === 'image'
    if (activeChip.value === 'general') return item.suggestedKind === 'text'
    if (activeChip.value.startsWith('vendor:')) {
      if (isRoleScoped.value && item.suggestedKind !== (props.role === 'image' ? 'image' : 'text')) return false
      return groupKeyOf(item.id) === activeChip.value.slice(7)
    }
    return true
  })
})

const pinnedSelected = computed(() => {
  if (!props.selectedId) return null
  const found = props.models.find(item => item.id === props.selectedId)
  const hay = found ? searchHaystack(found) : props.selectedId
  if (tokens.value.length > 0 && !matchesTokens(hay)) return null
  return found ?? { id: props.selectedId, suggestedKind: props.role === 'image' ? 'image' as const : 'text' as const }
})

const listModels = computed(() => {
  const pinnedId = pinnedSelected.value?.id
  return pinnedId ? filteredModels.value.filter(item => item.id !== pinnedId) : filteredModels.value
})

const visibleModels = computed(() => listModels.value.slice(0, visibleLimit.value))
const remainingCount = computed(() => Math.max(0, listModels.value.length - visibleModels.value.length))

const trimmedQuery = computed(() => query.value.trim())
const canUseCustomQuery = computed(() => {
  const value = trimmedQuery.value
  if (!value) return false
  return !props.models.some(item => item.id === value)
})
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet flex h-[82dvh] max-h-[82dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:h-[82dvh] max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:h-[min(82dvh,42rem)] md:max-w-lg md:rounded-2xl md:border md:border-line"
      @touchstart.passive="sheetDrag.onTouchStart"
      @touchmove="sheetDrag.onTouchMove"
      @touchend="sheetDrag.onTouchEnd()"
      @touchcancel="sheetDrag.onTouchCancel"
    >
      <div data-sheet-handle class="shrink-0">
        <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />

        <header class="relative flex min-h-13 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-10 rounded-full text-ink-2 hover:bg-chip sm:size-9"
            aria-label="刷新模型列表"
            :disabled="loading || !hasRouterUrl"
            @click="emit('refresh')"
          >
            <ArrowPathIcon class="size-4.5" :class="loading && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
          </Button>
          <DialogTitle class="min-w-0 flex-1 truncate text-center text-head font-semibold text-ink">{{ title }}</DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-10 rounded-full text-ink-2 hover:bg-chip sm:size-9"
            aria-label="关闭"
            @click="emit('update:open', false)"
          >
            <XMarkIcon class="size-4.5" aria-hidden="true" />
          </Button>
        </header>
      </div>
      <DialogDescription class="sr-only">搜索并点选模型，点选后立即生效。</DialogDescription>

      <!-- Pinned search bar -->
      <div class="shrink-0 px-4 pt-3 pb-1">
        <label class="relative block">
          <MagnifyingGlassIcon class="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            ref="searchInputRef"
            v-model="query"
            type="search"
            autocomplete="off"
            spellcheck="false"
            aria-label="搜索模型"
            placeholder="搜索模型名或厂商…"
            class="mobile-search h-11 w-full rounded-full border-0 bg-chip pr-10 pl-10 text-field text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-ring/40 md:h-10"
          />
          <button
            v-if="query"
            type="button"
            aria-label="清空搜索"
            class="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-sel-side hover:text-ink"
            @click="query = ''"
          >
            <XMarkIcon class="size-4" aria-hidden="true" />
          </button>
        </label>
      </div>

      <!-- Horizontal vendor/prefix filter chips -->
      <div
        v-if="models.length > 0"
        class="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto px-4 pt-2 pb-1.5"
        role="tablist"
        aria-label="模型筛选"
      >
        <button
          v-for="chip in chips"
          :key="chip.id"
          type="button"
          role="tab"
          :aria-selected="activeChip === chip.id && !tokens.length"
          class="shrink-0 rounded-full px-3 py-1.5 text-meta font-medium whitespace-nowrap transition active:opacity-75"
          :class="activeChip === chip.id && !tokens.length
            ? 'bg-primary text-primary-foreground'
            : 'bg-chip text-ink-2 hover:bg-sel-side hover:text-ink'"
          @click="activeChip = chip.id"
        >
          {{ chip.label }}
        </button>
      </div>

      <!-- Scrollable model list -->
      <div class="scroll-sth min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-2.5">
        <p v-if="error" role="alert" class="rounded-xl bg-brand/5 px-3.5 py-2.5 text-meta text-brand">{{ error }}</p>

        <div v-if="loading && !models.length" role="status" class="ios-group space-y-2.5 px-4 py-4">
          <span class="sr-only">正在拉取模型列表…</span>
          <div class="atelier-skeleton h-5 w-48 animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-5 w-40 animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-5 w-52 animate-pulse" aria-hidden="true" />
        </div>

        <!-- Pinned active model -->
        <section v-if="pinnedSelected" class="space-y-1.5" aria-label="当前使用">
          <p class="px-1 text-cap font-medium text-ink-3">当前使用</p>
          <div class="ios-group">
            <button
              type="button"
              :disabled="saving"
              class="flex min-h-12 w-full items-center gap-3 bg-accent-brand-soft/45 px-3.5 py-2.5 text-left transition active:bg-accent-brand-soft/70"
              @click="emit('select', pinnedSelected.id)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-ui font-medium text-ink">{{ pinnedSelected.id }}</span>
                <span v-if="subtitleOf(pinnedSelected)" class="block truncate text-meta text-ink-3">{{ subtitleOf(pinnedSelected) }}</span>
              </span>
              <span class="flex shrink-0 items-center gap-1.5">
                <span
                  v-if="pinnedSelected.supportsEdit"
                  class="rounded-full bg-prov-ai-soft px-2 py-0.5 text-cap font-medium text-prov-ai"
                >支持改图</span>
                <span
                  v-if="showImageBadge(pinnedSelected)"
                  class="rounded-full bg-paper/80 px-2 py-0.5 text-cap text-ink-3"
                >生图</span>
              </span>
              <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
                <CheckIcon class="size-3.5 stroke-[2.5]" />
              </span>
            </button>
          </div>
        </section>

        <!-- Empty state -->
        <div v-if="!models.length && !loading" class="ios-group px-4 py-5 text-ui text-ink-2">
          {{ hasRouterUrl ? '还没有拉取到模型列表，可点左上角刷新，或在搜索框直接输入模型名。' : '请先返回上一页填写模型路由地址，或在搜索框直接输入模型名。' }}
        </div>

        <!-- Matching results -->
        <section v-else-if="visibleModels.length" class="space-y-1.5" aria-label="可选模型">
          <p v-if="pinnedSelected" class="px-1 text-cap font-medium text-ink-3">全部可选 ({{ listModels.length }})</p>
          <div class="ios-group ios-list [--ios-divider-inset:0.875rem]">
            <button
              v-for="item in visibleModels"
              :key="item.id"
              type="button"
              :disabled="saving"
              class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip hover:bg-sel-side disabled:opacity-50"
              @click="emit('select', item.id)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-ui font-medium text-ink">{{ item.id }}</span>
                <span v-if="subtitleOf(item)" class="block truncate text-meta text-ink-3">{{ subtitleOf(item) }}</span>
              </span>
              <span v-if="item.supportsEdit || showImageBadge(item)" class="flex shrink-0 items-center gap-1.5">
                <span
                  v-if="item.supportsEdit"
                  class="rounded-full bg-prov-ai-soft px-2 py-0.5 text-cap font-medium text-prov-ai"
                >支持改图</span>
                <span
                  v-if="showImageBadge(item)"
                  class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3"
                >生图</span>
              </span>
            </button>
          </div>
          <Button
            v-if="remainingCount > 0"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-10 w-full rounded-xl text-meta text-ink-2"
            @click="visibleLimit += PAGE_SIZE"
          >
            显示其余 {{ remainingCount }} 个模型
          </Button>
        </section>

        <p v-else-if="models.length && !pinnedSelected" class="px-2 py-6 text-center text-meta text-ink-3">
          没有找到匹配的模型
        </p>
      </div>

      <!-- Custom model entry footer -->
      <div v-if="canUseCustomQuery" class="shrink-0 border-t border-line bg-sheet-bg px-4 py-3">
        <Button
          type="button"
          class="h-11 w-full rounded-full text-row font-medium"
          :disabled="saving || !hasRouterUrl"
          @click="emit('select', trimmedQuery)"
        >
          直接使用「{{ trimmedQuery }}」
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
