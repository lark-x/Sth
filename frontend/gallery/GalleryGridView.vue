<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ExclamationCircleIcon as AlertCircle,
  CheckIcon as Check,
  ChevronLeftIcon as ChevronLeft,
  ClockIcon as Clock,
  FolderIcon as Folder,
  FolderPlusIcon as FolderPlus,
  HeartIcon as Heart,
  GalleryIcon as Images,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  ArrowPathIcon as RefreshCw,
  ArrowUturnLeftIcon as RotateCcw,
  MagnifyingGlassIcon as Search,
  SparklesIcon as Sparkles,
  StopIcon as Square,
  TrashIcon as Trash2,
  ArrowUpTrayIcon as Upload,
  XMarkIcon as X,
  HeartSolidIcon as HeartSolid,
} from '@/components/icons'
import { AtelierActionSheet, AtelierSegmented, type ActionSheetItem, type SegmentOption } from '../components/atelier'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import MobileSettingsButton from '../layouts/MobileSettingsButton.vue'
import GalleryAlbumsView from './GalleryAlbumsView.vue'
import type { GalleryAlbum, GalleryItem, GalleryScope } from './gallery-api'
import { aspectNumber, clockText, imageTitle } from './gallery-format'

const props = defineProps<{
  desktop: boolean
  items: readonly GalleryItem[]
  total: number
  loading: boolean
  loadedOnce: boolean
  error: string
  scope: GalleryScope
  albumFilter: string
  query: string
  searchOpen: boolean
  albums: readonly GalleryAlbum[]
  currentAlbum: GalleryAlbum | undefined
  ratios: Readonly<Record<string, number>>
  selecting: boolean
  selectedKeys: readonly string[]
  allSelected: boolean
  allSelectedFavorite: boolean
  columnClass: string
  groups: ReadonlyArray<{
    key: string
    label: string
    items: readonly GalleryItem[]
    columns: ReadonlyArray<{ items: readonly GalleryItem[]; height: number }>
  }>
  emptyTitle: string
  emptyText: string
  busy: boolean
  uploading: boolean
  sharedImageVisible: boolean
}>()

const emit = defineEmits<{
  'update:query': [value: string]
  'update:searchOpen': [value: boolean]
  composeNew: []
  openIdeas: []
  openFilePicker: []
  applyScope: [scope: GalleryScope]
  selectAlbum: [albumId: string]
  openCreateAlbum: []
  openRenameAlbum: [album: GalleryAlbum]
  askDeleteAlbum: [album: GalleryAlbum]
  toggleSelecting: []
  selectAll: []
  reload: []
  toggleSelected: [key: string]
  openImage: [key: string]
  imageLoad: [item: GalleryItem, event: Event]
  toggleFavoriteSelected: []
  openAlbumPickerBatch: []
  removeSelectedFromAlbum: []
  restoreSelected: []
  askTrashSelected: []
}>()

const mobileSearch = ref<HTMLElement>()
watch(() => props.searchOpen, open => {
  if (open && !props.desktop) mobileSearch.value?.querySelector('input')?.focus({ preventScroll: true })
}, { flush: 'post' })

const mobileAlbumView = computed(() => !props.desktop && props.scope === 'album' && Boolean(props.albumFilter))
const mobileScopeOptions = computed<SegmentOption<GalleryScope>[]>(() => [
  { value: 'all', label: '全部' },
  { value: 'favorites', label: '收藏' },
  { value: 'album', label: '相册', badge: props.albums.length || undefined },
  { value: 'trash', label: '回收站' },
])

function applyMobileScope(scope: GalleryScope) {
  emit('applyScope', scope)
}

const addSheetOpen = ref(false)
const albumSheetOpen = ref(false)
const addSheetItems = computed<ActionSheetItem[]>(() => [
  { id: 'compose', label: '新建构思', icon: Sparkles },
  { id: 'ideas', label: '最近构思', icon: Clock },
  { id: 'import', label: '导入图片', icon: Upload },
])
const albumSheetItems = computed<ActionSheetItem[]>(() => [
  { id: 'rename', label: '重命名', group: 0 },
  { id: 'delete', label: '删除相册', destructive: true, group: 1 },
])
function onAddSheetSelect(id: string) {
  if (id === 'compose') emit('composeNew')
  else if (id === 'ideas') emit('openIdeas')
  else if (id === 'import') emit('openFilePicker')
}
function onAlbumSheetSelect(id: string) {
  if (!props.currentAlbum) return
  if (id === 'rename') emit('openRenameAlbum', props.currentAlbum)
  else if (id === 'delete') emit('askDeleteAlbum', props.currentAlbum)
}
</script>

<template>
  <section class="min-h-0 flex-1">
    <header v-if="mobileAlbumView" data-album-header class="mobile-header sticky top-0 z-30 gap-1 border-b border-line/60 bg-canvas">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="-ml-2 min-h-11 shrink-0 rounded-full px-2 text-ink-2"
        aria-label="返回全部相册"
        @click="emit('applyScope', 'album')"
      >
        <ChevronLeft class="size-5" aria-hidden="true" /><span>相册</span>
      </Button>
      <h1 class="min-w-0 flex-1 truncate px-1 text-center text-body font-semibold text-ink">{{ currentAlbum?.name ?? '相册' }}</h1>
      <div class="mobile-pill">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          :aria-label="searchOpen ? '收起搜索' : '搜索图库'"
          :aria-expanded="searchOpen"
          @click="emit('update:searchOpen', !searchOpen)"
        >
          <Search class="size-4.5" aria-hidden="true" />
        </Button>
        <Button v-if="items.length" type="button" variant="ghost" size="sm" class="px-2.5 text-row text-ink-2" @click="emit('toggleSelecting')">
          {{ selecting ? '完成' : '选择' }}
        </Button>
        <Button
          v-if="currentAlbum"
          type="button"
          variant="ghost"
          size="icon"
          aria-label="相册操作"
          aria-haspopup="dialog"
          :aria-expanded="albumSheetOpen"
          @click="albumSheetOpen = true"
        >
          <MoreHorizontal class="size-5" aria-hidden="true" />
        </Button>
      </div>
    </header>
    <header v-else-if="!desktop" class="mobile-header sticky top-0 z-30 bg-canvas">
      <div class="flex min-w-0 items-baseline gap-2.5">
        <h1 class="mobile-root-title shrink-0">图库</h1>
        <span v-if="total && scope !== 'album'" class="truncate text-meta tabular-nums text-ink-3 max-[359px]:hidden">{{ total }} 张</span>
      </div>
      <div class="mobile-pill">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          :aria-label="searchOpen ? '收起搜索' : '搜索图库'"
          :aria-expanded="searchOpen"
          @click="emit('update:searchOpen', !searchOpen)"
        >
          <Search class="size-4.5" aria-hidden="true" />
        </Button>
        <Button v-if="items.length && scope !== 'album'" type="button" variant="ghost" size="sm" class="px-2.5 text-row text-ink-2" @click="emit('toggleSelecting')">
          {{ selecting ? '完成' : '选择' }}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="图库操作"
          aria-haspopup="dialog"
          :aria-expanded="addSheetOpen"
          @click="addSheetOpen = true"
        >
          <Plus class="size-5" aria-hidden="true" />
        </Button>
        <MobileSettingsButton />
      </div>
    </header>

    <div class="mx-auto w-full max-w-[88rem] px-4 pt-1 pb-8 sm:px-8 md:pt-8 lg:px-10 lg:pb-12">
      <header class="hidden items-center justify-between gap-4 md:flex">
        <div class="flex min-w-0 items-baseline gap-3">
          <h1 class="page-title shrink-0 text-ink">图库</h1>
          <p class="truncate text-ui tabular-nums text-ink-3">
            {{ scope === 'album' && !albumFilter ? `${albums.length} 个相册` : scope === 'album' && currentAlbum ? `${currentAlbum.name} · ${total} 张图片` : `${total} 张图片` }}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Button type="button" variant="ghost" @click="emit('openIdeas')"><Clock class="size-4" />最近构思</Button>
          <Button type="button" variant="outline" :disabled="uploading" @click="emit('openFilePicker')">
            <Upload class="size-4" aria-hidden="true" />{{ uploading ? '导入中…' : '导入图片' }}
          </Button>
          <Button type="button" variant="default" class="min-h-10" @click="emit('composeNew')">
            <Plus class="size-4" aria-hidden="true" />新建构思
          </Button>
        </div>
      </header>

      <AtelierSegmented
        v-if="!desktop && !mobileAlbumView"
        data-gallery-filters
        :model-value="scope"
        :options="mobileScopeOptions"
        aria-label="图库分类"
        full-width
        @update:model-value="applyMobileScope"
      />
      <div v-if="desktop && !mobileAlbumView" data-gallery-filters class="mt-1 grid grid-cols-4 items-center gap-1.5 max-md:[&>button]:min-h-11 max-md:[&>button]:min-w-0 max-md:[&>button]:px-1 md:mt-6 md:flex">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="shrink-0 rounded-full px-3"
          :class="scope === 'all' ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
          :aria-pressed="scope === 'all'"
          @click="emit('applyScope', 'all')"
        >
          <Images class="hidden size-4 sm:block" aria-hidden="true" />全部
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="shrink-0 rounded-full px-3"
          :class="scope === 'favorites' ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
          :aria-pressed="scope === 'favorites'"
          @click="emit('applyScope', 'favorites')"
        >
          <Heart class="hidden size-4 sm:block" aria-hidden="true" />收藏
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="shrink-0 rounded-full px-3"
          :class="scope === 'album' ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
          :aria-pressed="scope === 'album'"
          @click="emit('applyScope', 'album')"
        >
          <Folder class="hidden size-4 sm:block" aria-hidden="true" />相册
          <span v-if="albums.length && desktop" class="opacity-70">{{ albums.length }}</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="shrink-0 rounded-full px-3"
          :class="scope === 'trash' ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
          :aria-pressed="scope === 'trash'"
          @click="emit('applyScope', 'trash')"
        >
          <Trash2 class="hidden size-4 sm:block" aria-hidden="true" />回收站
        </Button>

        <div v-if="desktop" class="ml-auto flex shrink-0 items-center gap-1.5">
          <div v-if="searchOpen" class="relative hidden sm:block">
            <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              :model-value="query"
              class="w-44 pl-8"
              placeholder="搜索图库"
              aria-label="搜索图库"
              @update:model-value="emit('update:query', String($event))"
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="rounded-full"
            :aria-label="searchOpen ? '收起搜索' : '搜索图库'"
            :aria-expanded="searchOpen"
            @click="emit('update:searchOpen', !searchOpen)"
          >
            <Search class="size-4" aria-hidden="true" />
          </Button>
          <Button v-if="items.length && !(scope === 'album' && !albumFilter)" type="button" variant="ghost" size="sm" class="rounded-full max-sm:px-2" @click="emit('toggleSelecting')">
            {{ selecting ? '完成' : '选择' }}
          </Button>
        </div>
      </div>

      <label v-if="searchOpen && !desktop" ref="mobileSearch" class="relative mt-2 block" @keydown.esc.stop="emit('update:searchOpen', false)">
        <Search class="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <Input
          :model-value="query"
          type="search"
          class="mobile-search w-full"
          placeholder="搜索图库"
          aria-label="搜索图库"
          @update:model-value="emit('update:query', String($event))"
        />
      </label>

      <GalleryAlbumsView
        v-if="scope === 'album' && !albumFilter"
        :albums="albums"
        :query="query"
        :loading="loading"
        :loaded-once="loadedOnce"
        :busy="busy"
        @select-album="emit('selectAlbum', $event)"
        @create-album="emit('openCreateAlbum')"
        @rename-album="emit('openRenameAlbum', $event)"
        @delete-album="emit('askDeleteAlbum', $event)"
      />

      <template v-else>
        <p v-if="mobileAlbumView && currentAlbum && groups.length > 1" class="text-meta tabular-nums text-ink-3">{{ total }} 张图片</p>
        <div v-if="scope === 'album' && albumFilter && currentAlbum && !mobileAlbumView" data-album-header class="mt-3 flex items-center gap-2 rounded-2xl bg-side/70 px-2 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="shrink-0 rounded-full px-2.5 text-ink-2"
            aria-label="返回全部相册"
            @click="emit('applyScope', 'album')"
          >
            <ChevronLeft class="size-4" aria-hidden="true" />相册
          </Button>
          <h2 class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">{{ currentAlbum.name }}</h2>
          <span class="shrink-0 text-meta tabular-nums text-ink-3">{{ total }} 张</span>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button type="button" variant="ghost" size="icon" class="size-9 shrink-0 rounded-full text-ink-2" aria-label="相册操作">
                <MoreHorizontal class="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="emit('openRenameAlbum', currentAlbum)">
                重命名
              </DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="emit('askDeleteAlbum', currentAlbum)">
                删除相册
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div v-if="selecting" class="mt-3 flex items-center gap-2 text-meta text-ink-3">
          <Button type="button" variant="ghost" size="sm" @click="emit('selectAll')">
            {{ allSelected ? '取消全选' : '全选当前' }}
          </Button>
          <span>已选 {{ selectedKeys.length }} 张</span>
        </div>

        <div v-if="error" role="alert" class="mt-4 flex items-center gap-3 rounded-xl border border-destructive/30 bg-paper px-3 py-2 text-ui text-brand">
          <AlertCircle class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ error }}</span>
          <Button type="button" variant="ghost" size="sm" @click="emit('reload')">
            <RefreshCw class="size-3.5" aria-hidden="true" />重试
          </Button>
        </div>

        <div v-if="loading && !items.length" class="flex min-h-72 flex-col items-center justify-center gap-3 text-ui text-ink-3" role="status">
          <RefreshCw class="size-5 animate-spin" aria-hidden="true" />
          正在读取图库…
        </div>

        <div v-else-if="!items.length && loadedOnce" class="workspace-empty">
          <Images aria-hidden="true" />
          <h2 class="text-head font-semibold text-ink">{{ emptyTitle }}</h2>
          <p class="max-w-md text-ui text-ink-2">{{ emptyText }}</p>
          <div v-if="scope !== 'trash' && !desktop" class="mt-2 flex flex-wrap justify-center gap-2">
            <Button v-if="scope === 'album' && albumFilter" type="button" variant="outline" @click="emit('applyScope', 'album')">
              返回相册列表
            </Button>
            <Button type="button" variant="outline" :disabled="uploading" @click="emit('openFilePicker')">
              <Upload class="size-4" aria-hidden="true" />导入图片
            </Button>
            <Button type="button" variant="default" @click="emit('composeNew')">
              <Sparkles class="size-4" aria-hidden="true" />新建构思
            </Button>
          </div>
        </div>

        <div v-else class="space-y-4 md:mt-4 md:space-y-8">
        <section v-for="(group, groupIndex) in groups" :key="group.key">
          <div class="mobile-group-heading md:mb-3 md:flex md:items-baseline md:justify-between md:gap-3">
            <h2 class="text-row font-semibold text-ink md:text-head">{{ group.label }}</h2>
            <span class="text-meta tabular-nums text-ink-3">{{ group.items.length }} 张</span>
          </div>
          <div class="grid items-start gap-3 md:gap-5" :class="columnClass">
            <div v-for="(column, columnIndex) in group.columns" :key="columnIndex" class="flex min-w-0 flex-col gap-4 md:gap-6">
              <article v-for="(item, itemIndex) in column.items" :key="item.key" :data-gallery-card="item.key" class="group relative min-w-0">
                <button
                  type="button"
                  class="relative block w-full overflow-hidden rounded-xl bg-side text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  :aria-label="selecting ? `选择 ${imageTitle(item)}` : `查看 ${imageTitle(item)}`"
                  :aria-pressed="selecting ? selectedKeys.includes(item.key) : undefined"
                  @click="selecting ? emit('toggleSelected', item.key) : emit('openImage', item.key)"
                >
                  <img
                    :src="item.contentHref"
                    :alt="item.name || '图库图片'"
                    data-gallery-thumbnail
                    :class="sharedImageVisible ? '' : 'opacity-0'"
                    :loading="groupIndex === 0 && itemIndex === 0 ? 'eager' : 'lazy'"
                    decoding="async"
                    class="block w-full object-cover transition duration-200 group-hover:scale-[1.01] motion-reduce:transition-none"
                    :style="{ aspectRatio: String(aspectNumber(item, ratios)) }"
                    @load="emit('imageLoad', item, $event)"
                  />
                  <span
                    v-if="item.favorite"
                    class="absolute top-2 right-2 rounded-full bg-paper p-1.5 text-brand shadow-sm"
                    title="已收藏"
                  >
                    <HeartSolid class="size-3.5" aria-hidden="true" />
                  </span>
                  <span
                    v-if="selecting"
                    class="absolute right-2 bottom-2 flex size-7 items-center justify-center rounded-full border border-paper bg-paper text-ink shadow-sm"
                    :class="selectedKeys.includes(item.key) ? 'bg-primary text-primary-foreground' : ''"
                  >
                    <Check v-if="selectedKeys.includes(item.key)" class="size-4" aria-hidden="true" />
                    <Square v-else class="size-4" aria-hidden="true" />
                  </span>
                  <span
                    v-if="item.deletedAt"
                    class="absolute bottom-2 left-2 rounded-full bg-destructive px-2 py-0.5 text-cap text-destructive-foreground"
                  >
                    回收站
                  </span>
                </button>
                <div class="mt-1.5 min-w-0 space-y-0.5 px-0.5">
                  <p class="truncate text-ui font-medium text-ink" :title="imageTitle(item)">{{ imageTitle(item) }}</p>
                  <p class="flex items-center gap-1.5 text-cap tabular-nums text-ink-3">
                    <span>{{ clockText(item, group.items) }}</span>
                    <span aria-hidden="true">·</span>
                    <span>{{ item.origin === 'generated' ? 'AI 生成' : '导入' }}</span>
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>
      </div>
      </template>
    </div>

    <div
      v-if="selecting && selectedKeys.length"
      class="sticky bottom-0 z-30 border-t border-line bg-paper px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] lg:px-10 lg:py-3"
    >
      <div class="mx-auto flex max-w-[96rem] flex-wrap items-center gap-2">
        <span class="mr-auto text-meta text-ink-2">已选 {{ selectedKeys.length }} 张</span>
        <Button v-if="scope !== 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="emit('toggleFavoriteSelected')">
          <Heart class="size-3.5" aria-hidden="true" />{{ allSelectedFavorite ? '取消收藏' : '收藏' }}
        </Button>
        <Button v-if="scope !== 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="emit('openAlbumPickerBatch')">
          <FolderPlus class="size-3.5" aria-hidden="true" />加入相册
        </Button>
        <Button v-if="scope === 'album' && albumFilter" type="button" variant="outline" size="sm" :disabled="busy" @click="emit('removeSelectedFromAlbum')">
          <X class="size-3.5" aria-hidden="true" />移出相册
        </Button>
        <Button v-if="scope === 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="emit('restoreSelected')">
          <RotateCcw class="size-3.5" aria-hidden="true" />恢复
        </Button>
        <Button v-else type="button" variant="destructive" size="sm" :disabled="busy" @click="emit('askTrashSelected')">
          <Trash2 class="size-3.5" aria-hidden="true" />移入回收站
        </Button>
      </div>
    </div>

    <AtelierActionSheet
      v-if="!desktop"
      v-model:open="addSheetOpen"
      title="图库操作"
      :items="addSheetItems"
      prevent-restore-focus
      @select="onAddSheetSelect"
    />
    <AtelierActionSheet
      v-if="!desktop && currentAlbum"
      v-model:open="albumSheetOpen"
      :title="currentAlbum.name"
      :items="albumSheetItems"
      prevent-restore-focus
      @select="onAlbumSheetSelect"
    />
  </section>
</template>
