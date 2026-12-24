<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onLongPress, useEventListener } from '@vueuse/core'
import { BookOpenIcon as BookOpenText, EllipsisHorizontalIcon as Ellipsis, MapPinIcon as MapPin, BookOpenIcon as NotebookPen, UserIcon as UserRound } from '@/components/icons/solar'
import {
  BookOpenIcon as IconBooks,
  ClipboardDocumentCheckIcon as IconTasks,
  Cog6ToothIcon as IconSettings,
  DocumentTextIcon as IconRecords,
  MagnifyingGlassIcon as IconSearch,
  PencilSquareIcon as IconCompose,
  PhotoIcon as IconGallery,
  XMarkIcon as IconClose,
} from '@/components/icons/solar'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { projectTitle } from '../library/library'
import { APP_VERSION_LABEL } from '../lib/version'
import { currentVisit, forgetVisit, visitHref, visitKey, visits, type Visit } from './visits'

const props = defineProps<{ open: boolean; dragging?: boolean; active: boolean }>()
const emit = defineEmits<{ close: []; search: []; go: [path: string] }>()
const scrim = ref<HTMLElement>()
const panel = ref<HTMLElement>()
defineExpose({
  setDragOffset(offset: number, extent: number) {
    const safeExtent = Math.max(1, extent)
    const clamped = Math.max(0, Math.min(offset, safeExtent))
    if (panel.value) {
      panel.value.style.transform = `translate3d(${clamped - safeExtent}px, 0, 0)`
    }
    if (scrim.value) {
      scrim.value.style.opacity = String((clamped / safeExtent) * 0.42)
    }
  },
  clearDragStyle() {
    if (panel.value) {
      panel.value.style.transform = ''
      panel.value.style.transition = ''
    }
    if (scrim.value) {
      scrim.value.style.opacity = ''
      scrim.value.style.transition = ''
    }
  },
  getElements() {
    return { panel: panel.value, scrim: scrim.value }
  },
})
const query = ref('')
const searchOpen = ref(false)
const menu = ref('')
const editing = ref('')
const alias = ref('')
const showAll = ref(false)
const icons = { art: IconGallery, project: IconBooks, scene: IconRecords, story: BookOpenText, question: BookOpenText, character: UserRound, entity: MapPin, diary: NotebookPen }
const labels = { art: '构思', project: '作品', scene: '正文', story: '故事', question: '问题', character: '人物', entity: '设定', diary: '记录' }
const matches = computed(() => {
  const search = query.value.trim().toLocaleLowerCase()
  return visits.value.filter(item => [item.alias, item.title, labels[item.kind], projectTitle(item.projectId)].join(' ').toLocaleLowerCase().includes(search))
})
const pinned = computed(() => matches.value.filter(item => item.pinned))
const recent = computed(() => matches.value.filter(item => !item.pinned))
const visibleRecent = computed(() => showAll.value ? recent.value : recent.value.slice(0, 10))
const hasMoreRecent = computed(() => !showAll.value && recent.value.length > 10)
const groups = computed(() => {
  const rows: [string, Visit[]][] = []
  if (pinned.value.length) rows.push(['置顶', pinned.value])
  if (visibleRecent.value.length) rows.push(['最近', visibleRecent.value])
  return rows
})

function focusManage(key: string) {
  void nextTick(() => {
    const buttons = Array.from(panel.value?.querySelectorAll<HTMLElement>('[data-manage]') ?? [])
    buttons.find(button => button.dataset.manage === key)?.focus({ preventScroll: true })
  })
}
function openSearch() {
  editing.value = ''
  searchOpen.value = true
  void nextTick(() => {
    const input = panel.value?.querySelector<HTMLInputElement>('[data-search-input]')
    input?.focus({ preventScroll: true })
    input?.select()
  })
}
function closeSearch() {
  searchOpen.value = false
  query.value = ''
  void nextTick(() => panel.value?.querySelector<HTMLElement>('[data-search-toggle]')?.focus({ preventScroll: true }))
}
function toggleSearch() {
  if (searchOpen.value) closeSearch()
  else openSearch()
}
function rename(item: Visit) {
  editing.value = visitKey(item)
  alias.value = item.alias || item.title
  void nextTick(() => panel.value?.querySelector<HTMLInputElement>('[data-alias]')?.select())
}
function saveName(item: Visit) {
  const key = visitKey(item)
  item.alias = alias.value.trim() || undefined
  editing.value = ''
  focusManage(key)
}
function cancelRename(item: Visit) {
  editing.value = ''
  alias.value = ''
  focusManage(visitKey(item))
}
function showMenu(event: Event) {
  const key = (event.target as Element).closest<HTMLElement>('[data-visit]')?.dataset.visit
  if (key) menu.value = key
}
onLongPress(panel, showMenu, { delay: 500, distanceThreshold: 10 })
useEventListener('keydown', event => {
  if (event.isComposing) return
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLocaleLowerCase() === 'f') {
    if (event.defaultPrevented) return
    event.preventDefault()
    openSearch()
    return
  }
  if (event.key !== 'Escape' || event.defaultPrevented || menu.value) return
  event.preventDefault()
  if (editing.value) {
    const key = editing.value
    editing.value = ''
    focusManage(key)
  } else if (searchOpen.value) closeSearch()
  else emit('close')
})
watch(() => props.active, active => {
  if (active) void nextTick(() => panel.value?.focus({ preventScroll: true }))
}, { immediate: true })
</script>

<template>
  <div class="mobile-library-backdrop absolute inset-0 z-40"
    :class="{ 'mobile-library--dragging': dragging }"
    :inert="!active || undefined"
    @click.self="emit('close')">
    <div ref="scrim" class="mobile-library-scrim pointer-events-none absolute inset-0 bg-black" :class="{ 'mobile-library-scrim--open': open }" aria-hidden="true" />
    <aside ref="panel" role="dialog" tabindex="-1" data-state="open" aria-label="Sth 最近访问"
      class="mobile-library relative flex h-full w-4/5 max-w-80 flex-col border-r border-line bg-side shadow-md outline-none"
      :class="{ 'mobile-library--open': open }">
      <header class="mobile-header border-b border-line">
        <h2 class="flex min-w-0 items-center gap-2 text-row font-semibold tracking-tight">
          <img src="../../web/assets/app-icon.svg" class="size-7 shrink-0" alt="" />
          <span>Sth</span>
          <span class="text-meta font-normal text-ink-3" data-app-version>{{ APP_VERSION_LABEL }}</span>
        </h2>
        <div class="flex shrink-0 items-center gap-1">
          <Button type="button" variant="ghost" size="icon" data-search-toggle aria-controls="mobile-history-search"
            :aria-expanded="searchOpen" aria-label="展开搜索" title="搜索最近访问 (Ctrl+F)"
            class="size-11 rounded-full sm:size-11" @click="toggleSearch">
            <IconSearch class="size-5" />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label="关闭导航"
            class="size-11 rounded-full sm:size-11" @click="emit('close')">
            <IconClose class="size-5" />
          </Button>
        </div>
      </header>
      <div v-if="searchOpen" id="mobile-history-search" class="shrink-0 border-b border-line px-4 py-2.5">
        <label class="relative block">
          <IconSearch class="pointer-events-none absolute top-3 left-3.5 size-5 text-ink-3" />
          <Input v-model="query" data-search-input type="search" aria-label="搜索最近访问" placeholder="搜索最近访问"
            class="mobile-search" @keydown.esc.stop.prevent="closeSearch" />
        </label>
      </div>
      <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-2">
        <div v-if="!searchOpen" class="border-b border-line pb-2">
          <Button variant="ghost" class="h-12 w-full justify-start gap-2.5 px-3 text-row font-normal sm:h-12" @click="emit('search')">
            <IconSearch class="size-4.5 text-ink-3" />全站搜索
          </Button>
          <Button variant="ghost" class="h-12 w-full justify-start gap-2.5 px-3 text-row font-normal sm:h-12" @click="emit('go', '/jobs')">
            <IconTasks class="size-4.5 text-ink-3" />任务
          </Button>
        </div>
        <p v-if="!groups.length" class="px-3 py-8 text-ui text-ink-3">{{ query ? '没有匹配的内容' : '还没有访问记录' }}</p>
        <section v-for="[group, items] in groups" :key="group">
          <h3 class="px-3 pt-4 pb-1.5 text-meta font-medium text-ink-3">{{ group }}</h3>
          <div v-for="item in items" :key="visitKey(item)" class="group flex items-center rounded-xl hover:bg-chip"
            :class="(currentVisit === visitKey(item) || menu === visitKey(item)) && 'bg-chip'">
            <form v-if="editing === visitKey(item)" class="flex h-12 w-full items-center" @submit.prevent="saveName(item)">
              <Input v-model="alias" data-alias aria-label="侧栏名称" maxlength="100" :placeholder="item.title"
                @keydown.esc.stop.prevent="cancelRename(item)" />
              <Button variant="ghost" type="submit">完成</Button>
            </form>
            <template v-else>
              <Button type="button" variant="ghost" :data-visit="visitKey(item)" :aria-label="labels[item.kind] + ' · ' + (item.alias || item.title)"
                :aria-current="currentVisit === visitKey(item) ? 'page' : undefined"
                class="h-12 min-w-0 flex-1 justify-start gap-2.5 rounded-xl px-3 text-row font-normal select-none hover:bg-transparent sm:h-12"
                @contextmenu.prevent="showMenu" @click="!menu && emit('go', visitHref(item)!)">
                <component :is="icons[item.kind]" class="size-4.5 shrink-0 text-ink-3" />
                <span class="truncate">{{ item.alias || item.title }}</span>
              </Button>
              <DropdownMenu :modal="false" :open="menu === visitKey(item)" @update:open="menu = $event ? visitKey(item) : ''">
                <DropdownMenuTrigger as-child>
                  <Button type="button" size="icon" variant="ghost" :data-manage="visitKey(item)"
                    :aria-label="'管理 ' + (item.alias || item.title)"
                    class="pointer-events-none size-12 rounded-full text-ink-2 opacity-0 pointer-coarse:pointer-events-auto pointer-coarse:opacity-70 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 sm:size-12"
                    :class="menu === visitKey(item) && 'pointer-events-auto opacity-100'">
                    <Ellipsis class="size-5" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" class="rounded-2xl p-1.5" @close-auto-focus="editing && $event.preventDefault()">
                  <DropdownMenuItem class="min-h-11" @select="item.pinned = !item.pinned">{{ item.pinned ? '取消置顶' : '置顶' }}</DropdownMenuItem>
                  <DropdownMenuItem class="min-h-11" @select="rename(item)">修改侧栏名称</DropdownMenuItem>
                  <DropdownMenuItem class="min-h-11" @select="forgetVisit(item)">从最近访问移除</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </template>
          </div>
          <Button v-if="group === '最近' && hasMoreRecent" type="button" variant="ghost"
            class="my-1 h-11 w-full justify-start rounded-xl px-3 text-ui text-ink-3 sm:h-11" @click="showAll = true">
            查看全部
          </Button>
        </section>
      </div>
      <footer class="mobile-library-footer flex shrink-0 items-center justify-between gap-2 border-t border-line px-4 py-2">
        <Button type="button" variant="ghost" size="icon" aria-label="设置" title="设置"
          class="size-11 rounded-2xl text-ink-2 sm:size-11" @click="emit('go', '/settings')">
          <IconSettings class="size-5" />
        </Button>
        <Button type="button" class="h-11 gap-2 rounded-full px-4 sm:h-11"
          @click="emit('go', '/diaries/new')">
          <IconCompose class="size-5" />
          新建记录
        </Button>
      </footer>
    </aside>
  </div>
</template>

<style scoped>
.mobile-library-footer {
  min-height: calc(74px + env(safe-area-inset-bottom, 0px));
  padding-top: 0.5rem;
  padding-bottom: calc(0.625rem + env(safe-area-inset-bottom, 0px));
}
@media (max-height: 500px) {
  .mobile-library-footer {
    min-height: calc(62px + env(safe-area-inset-bottom, 0px));
    padding-top: 0.375rem;
    padding-bottom: calc(0.375rem + env(safe-area-inset-bottom, 0px));
  }
}
</style>
