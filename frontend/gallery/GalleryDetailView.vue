<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowsRightLeftIcon as ArrowLeftRight,
  ChevronLeftIcon as ChevronLeft,
  ChevronRightIcon as ChevronRight,
  ClockIcon as Clock,
  ArrowDownTrayIcon as Download,
  FolderPlusIcon as FolderPlus,
  HeartIcon as Heart,
  HeartSolidIcon as HeartSolid,
  PhotoIcon as Images,
  InformationCircleIcon as Info,
  EllipsisHorizontalIcon as MoreHorizontal,
  ArrowPathIcon as RefreshCw,
  ArrowUturnLeftIcon as RotateCcw,
  ArrowUpOnSquareIcon as Share2,
  SparklesIcon as Sparkles,
  TrashIcon as Trash2,
  XMarkIcon as X,
} from '@/components/icons/solar'
import SaveInspiration from '../art/SaveInspiration.vue'
import { AtelierActionSheet, type ActionSheetItem } from '../components/atelier'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { haptic } from '../lib/haptics'
import type { GalleryAlbum, GalleryDetail, GalleryItem, GalleryScope } from './gallery-api'
import { useGalleryGestures } from './use-gallery-gestures'

const props = defineProps<{
  detail: GalleryDetail | null
  detailLoading: boolean
  busy: boolean
  scope: GalleryScope
  currentAlbum?: GalleryAlbum
  sharedImageVisible: boolean
  methodLabels: Record<string, string>
  currentIndex?: number
  totalImages?: number
  canPrev?: boolean
  canNext?: boolean
  isAtTop?: () => boolean
  imageTitle: (item: GalleryItem) => string
  fullTime: (item: GalleryItem) => string
  clockText: (item: GalleryItem, group?: readonly GalleryItem[]) => string
}>()

const emit = defineEmits<{
  close: []
  download: []
  share: []
  toggleFavorite: []
  openAlbumPicker: []
  removeFromAlbum: [album: GalleryAlbum]
  removeFromFilterAlbum: []
  selectIdea: []
  restore: []
  askTrash: []
  openImage: [key: string]
  openCompare: []
  composeFrom: [key: string]
  prev: []
  next: []
}>()

const infoOpen = ref(false)
const actionSheetOpen = ref(false)

const gestures = useGalleryGestures({
  canPrev: () => Boolean(props.canPrev),
  canNext: () => Boolean(props.canNext),
  isAtTop: () => props.isAtTop?.() ?? true,
  onPrev: () => emit('prev'),
  onNext: () => emit('next'),
  onDismiss: () => emit('close'),
})

const actionSheetItems = computed<ActionSheetItem[]>(() => {
  const detail = props.detail
  if (!detail) return []
  const rows: ActionSheetItem[] = [
    { id: 'album', label: '加入相册', icon: FolderPlus, group: 0 },
  ]
  if (props.scope === 'album' && props.currentAlbum) {
    rows.push({ id: 'remove-album', label: `移出「${props.currentAlbum.name}」`, icon: X, group: 0 })
  }
  if (detail.versions.length > 1) {
    rows.push({ id: 'idea', label: '管理同一构思', icon: Images, group: 0 })
  }
  if (detail.item.deletedAt) {
    rows.push({ id: 'restore', label: '从回收站恢复', icon: RotateCcw, group: 1 })
  } else {
    rows.push({ id: 'trash', label: '移入回收站', icon: Trash2, destructive: true, group: 1 })
  }
  return rows
})

function onActionSheetSelect(id: string) {
  if (id === 'album') emit('openAlbumPicker')
  else if (id === 'remove-album') emit('removeFromFilterAlbum')
  else if (id === 'idea') emit('selectIdea')
  else if (id === 'restore') emit('restore')
  else if (id === 'trash') emit('askTrash')
}

function onToggleFavorite() {
  haptic('light')
  emit('toggleFavorite')
}

watch(() => props.detail?.item.key, () => {
  infoOpen.value = false
  gestures.reset()
})
</script>

<template>
  <section data-gallery-detail class="flex min-h-full flex-col">
    <header class="mobile-header sticky top-0 z-30 flex items-center gap-1 border-b border-line/60 bg-paper px-2 lg:min-h-14 lg:px-6 lg:pt-0">
      <Button type="button" variant="ghost" size="icon" class="-ml-1.5 size-11 rounded-full sm:size-9 lg:ml-0" aria-label="返回上一级" @click="emit('close')">
        <ChevronLeft class="size-5" aria-hidden="true" />
      </Button>
      <div class="min-w-0 flex-1 px-1">
        <p class="truncate text-row font-semibold text-ink lg:text-ui">{{ props.detail ? props.imageTitle(props.detail.item) : '图片详情' }}</p>
      </div>
      <span
        v-if="!STUDIO_SHELL.desktop && props.totalImages && props.totalImages > 1 && props.currentIndex && props.currentIndex > 0"
        data-gallery-index
        class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap font-medium tabular-nums text-ink-2"
      >
        {{ props.currentIndex }} / {{ props.totalImages }}
      </span>
      <div class="hidden items-center gap-0.5 lg:flex">
        <Button type="button" variant="ghost" size="icon" class="size-9 rounded-full" aria-label="下载原图" :disabled="props.busy || !props.detail" @click="emit('download')">
          <Download class="size-4" aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon" class="size-9 rounded-full" aria-label="分享去元数据图片" :disabled="props.busy || !props.detail" @click="emit('share')">
          <Share2 class="size-4" aria-hidden="true" />
        </Button>
        <Button
          v-if="props.detail"
          type="button"
          variant="ghost"
          size="icon"
          class="size-9 rounded-full"
          :aria-label="props.detail.item.favorite ? '取消收藏' : '收藏'"
          :disabled="props.busy"
          @click="onToggleFavorite"
        >
          <component :is="props.detail.item.favorite ? HeartSolid : Heart" class="size-4" :class="props.detail.item.favorite ? 'text-brand' : ''" aria-hidden="true" />
        </Button>
      </div>
      <DropdownMenu v-if="STUDIO_SHELL.desktop && props.detail">
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="ghost" size="icon" class="size-9 rounded-full" aria-label="更多图片操作">
            <MoreHorizontal class="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem class="min-h-8" @select="emit('openAlbumPicker')">
            <FolderPlus class="size-4" aria-hidden="true" />加入相册
          </DropdownMenuItem>
          <DropdownMenuItem v-if="props.scope === 'album' && props.currentAlbum" class="min-h-8" @select="emit('removeFromFilterAlbum')">
            <X class="size-4" aria-hidden="true" />移出「{{ props.currentAlbum.name }}」
          </DropdownMenuItem>
          <DropdownMenuItem v-if="props.detail.versions.length > 1" class="min-h-8" @select="emit('selectIdea')">
            <Images class="size-4" aria-hidden="true" />管理同一构思
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem v-if="props.detail.item.deletedAt" class="min-h-8" @select="emit('restore')">
            <RotateCcw class="size-4" aria-hidden="true" />从回收站恢复
          </DropdownMenuItem>
          <DropdownMenuItem v-else class="min-h-8" @select="emit('askTrash')">
            <Trash2 class="size-4" aria-hidden="true" />移入回收站
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        v-else-if="props.detail"
        type="button"
        variant="ghost"
        size="icon"
        class="-mr-1.5 size-11 rounded-full"
        aria-label="更多图片操作"
        aria-haspopup="dialog"
        :aria-expanded="actionSheetOpen"
        @click="actionSheetOpen = true"
      >
        <MoreHorizontal class="size-5" aria-hidden="true" />
      </Button>
    </header>

    <div v-if="props.detailLoading && !props.detail" class="flex min-h-72 flex-col items-center justify-center gap-3 text-ui text-ink-3" role="status">
      <RefreshCw class="size-5 animate-spin" aria-hidden="true" />
      正在读取图片…
    </div>

    <div v-else-if="props.detail" class="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pt-4 lg:px-8 lg:py-8">
      <div class="grid gap-5 max-lg:mb-auto lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
        <div class="min-w-0">
          <div
            data-pinch-zoom
            class="relative flex max-h-[62dvh] min-h-48 items-center justify-center overflow-hidden rounded-2xl bg-side select-none lg:max-h-[72dvh]"
            :style="gestures.stageStyle.value"
            @touchstart="gestures.onTouchStart"
            @touchmove="gestures.onTouchMove"
            @touchend="gestures.onTouchEnd"
            @touchcancel="gestures.onTouchCancel"
          >
            <img
              :src="props.detail.item.contentHref"
              :alt="props.detail.item.name || '图库图片'"
              data-gallery-hero
              class="max-h-[62dvh] max-w-full object-contain will-change-transform lg:max-h-[72dvh]"
              :class="props.sharedImageVisible ? '' : 'opacity-0'"
              :style="gestures.imageStyle.value"
            />
            <Button
              v-if="gestures.isZoomed.value"
              type="button"
              variant="secondary"
              size="sm"
              class="absolute right-3 bottom-3 min-h-9 rounded-full px-3 text-cap shadow-xs"
              @click.stop="gestures.reset()"
            >
              还原缩放
            </Button>
            <Badge v-if="props.detail.item.deletedAt" variant="destructive" class="absolute top-3 left-3">回收站</Badge>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2 text-meta text-ink-3">
            <span class="inline-flex items-center gap-1.5"><Clock class="size-3.5 shrink-0" aria-hidden="true" />{{ props.fullTime(props.detail.item) }}</span>
            <span class="inline-flex items-center rounded-full bg-chip px-2 py-0.5 text-cap font-medium text-ink-2">{{ props.detail.item.origin === 'generated' ? 'AI 生成' : '导入图片' }}</span>
            <span v-if="props.detail.item.favorite" class="inline-flex items-center gap-1 text-cap font-medium text-brand"><HeartSolid class="size-3" aria-hidden="true" />已收藏</span>
          </div>

          <div v-if="props.detail.source" class="mt-5 rounded-2xl border border-line/60 bg-side/70 p-4">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-cap font-medium text-ink-3">来源图</p>
                <p class="truncate text-ui font-medium text-ink">{{ props.imageTitle(props.detail.source) }}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="relative h-8 coarse:h-8 rounded-full px-3 text-meta after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']"
                @click="emit('openCompare')"
              >
                <ArrowLeftRight class="size-3.5" aria-hidden="true" />对比
              </Button>
            </div>
            <button
              type="button"
              class="mt-3 flex w-full items-center gap-3 rounded-xl bg-paper p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              @click="emit('openImage', props.detail.source.key)"
            >
              <img :src="props.detail.source.contentHref" :alt="props.detail.source.name || '来源图'" class="size-16 shrink-0 rounded-lg object-cover" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-ui text-ink">{{ props.imageTitle(props.detail.source) }}</span>
                <span class="mt-1 block text-meta text-ink-3">{{ props.fullTime(props.detail.source) }}</span>
              </span>
              <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            </button>
          </div>

          <div v-if="props.detail.derived.length" class="mt-6">
            <div class="mb-2 flex items-baseline justify-between gap-3">
              <h2 class="text-meta font-medium text-ink-3">直接衍生</h2>
              <span class="text-cap text-ink-3">{{ props.detail.derived.length }} 张</span>
            </div>
            <div class="scroll-sth flex gap-3 overflow-x-auto pb-2">
              <button
                v-for="child in props.detail.derived"
                :key="child.key"
                type="button"
                class="w-28 shrink-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                @click="emit('openImage', child.key)"
              >
                <img :src="child.contentHref" :alt="child.name || '衍生图片'" class="h-28 w-28 rounded-xl bg-side object-cover" />
                <span class="mt-1 block truncate text-meta text-ink-3">{{ props.clockText(child, props.detail.derived) }}</span>
              </button>
            </div>
          </div>

          <div v-if="props.detail.versions.length > 1" class="mt-6">
            <div class="mb-2 flex items-baseline justify-between gap-3">
              <h2 class="text-meta font-medium text-ink-3">全部版本</h2>
              <span class="text-cap text-ink-3">{{ props.detail.versions.length }} 张</span>
            </div>
            <div class="scroll-sth flex gap-3 overflow-x-auto pb-2">
              <button
                v-for="version in props.detail.versions"
                :key="version.key"
                type="button"
                class="w-28 shrink-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                :aria-current="version.key === props.detail.item.key ? 'true' : undefined"
                @click="emit('openImage', version.key)"
              >
                <span class="relative block">
                  <img :src="version.contentHref" :alt="version.name || '版本图片'" class="h-28 w-28 rounded-xl bg-side object-cover" />
                  <span v-if="version.key === props.detail.item.key" class="absolute inset-0 rounded-xl ring-2 ring-primary ring-offset-2 ring-offset-paper" />
                </span>
                <span class="mt-1 block truncate text-meta text-ink-3">{{ props.clockText(version, props.detail.versions) }}</span>
              </button>
            </div>
          </div>
        </div>

        <aside class="space-y-4">
          <div class="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line/60 bg-side/70">
            <div v-if="props.detail.usages.length" class="px-4 py-3">
              <h2 class="text-meta font-medium text-ink-3">作品用途</h2>
              <ul class="mt-2 space-y-2">
                <li v-for="usage in props.detail.usages" :key="`${usage.projectId}:${usage.kind}`" class="flex items-center justify-between gap-3 text-ui text-ink-2">
                  <span class="min-w-0 truncate">{{ usage.title }}</span>
                  <Badge variant="outline">{{ usage.kind === 'illustration' ? '插图' : '参考' }}</Badge>
                </li>
              </ul>
            </div>

            <div class="px-4 py-3">
              <h2 class="text-meta font-medium text-ink-3">相册</h2>
              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                <Button
                  v-for="album in props.detail.albums"
                  :key="album.albumId"
                  type="button"
                  variant="secondary"
                  size="sm"
                  class="relative h-8 coarse:h-8 rounded-full border border-line/80 bg-paper px-3 text-meta font-normal text-ink shadow-none hover:bg-chip after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']"
                  @click="emit('removeFromAlbum', album)"
                >
                  {{ album.name }}<X class="size-3 text-ink-3" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="relative h-8 coarse:h-8 rounded-full border border-dashed border-input bg-transparent px-3 text-meta font-medium text-ink-2 hover:bg-paper hover:text-ink after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']"
                  @click="emit('openAlbumPicker')"
                >
                  <FolderPlus class="size-3.5" aria-hidden="true" />加入相册
                </Button>
              </div>
              <p v-if="!props.detail.albums.length" class="mt-2 text-cap text-ink-3">还没有加入相册。</p>
            </div>

            <div>
              <button
                type="button"
                class="flex min-h-12 w-full items-center gap-2.5 px-4 py-3 text-left text-ui font-medium text-ink outline-none transition-colors hover:bg-chip/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
                :aria-expanded="infoOpen"
                @click="infoOpen = !infoOpen"
              >
                <Info class="size-4 text-ink-2" aria-hidden="true" />
                <span class="flex-1">详细信息</span>
                <ChevronRight class="size-4 text-ink-3 transition-transform" :class="infoOpen ? 'rotate-90' : ''" aria-hidden="true" />
              </button>
              <div v-if="infoOpen" class="space-y-3.5 border-t border-line/60 bg-paper/55 px-4 py-3.5">
                <div v-if="props.detail.item.prompt">
                  <p class="text-cap font-medium text-ink-3">实际提示词</p>
                  <p class="mt-1 whitespace-pre-wrap break-words text-meta text-ink-2">{{ props.detail.item.prompt }}</p>
                  <SaveInspiration
                    :prompt="props.detail.item.prompt"
                    :image-key="props.detail.item.key"
                    :image-href="props.detail.item.contentHref"
                    :source-text="props.detail.item.sourceText"
                  />
                </div>
                <div v-if="props.detail.item.sourceText">
                  <p class="text-cap font-medium text-ink-3">来源文字</p>
                  <p class="mt-1 whitespace-pre-wrap break-words text-meta text-ink-2">{{ props.detail.item.sourceText }}</p>
                </div>
                <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-meta">
                  <dt class="text-ink-3">图片格式</dt><dd>{{ props.detail.item.contentType.split('/').at(-1)?.toUpperCase() }}</dd>
                  <template v-if="props.detail.item.method">
                    <dt class="text-ink-3">生图方式</dt><dd>{{ props.methodLabels[props.detail.item.method] || props.detail.item.method }}</dd>
                  </template>
                  <template v-if="props.detail.item.service">
                    <dt class="text-ink-3">生图通道</dt><dd>{{ props.detail.item.service === 'comfyui' ? 'ComfyUI' : '模型路由' }}</dd>
                  </template>
                  <template v-for="(value, name) in props.detail.item.parameters" :key="name">
                    <dt class="break-words text-ink-3">{{ name }}</dt><dd class="break-words">{{ value }}</dd>
                  </template>
                </dl>
              </div>
            </div>
          </div>

          <Button type="button" variant="accent" class="hidden h-10 w-full rounded-full text-ui font-medium lg:flex" @click="emit('composeFrom', props.detail.item.key)">
            <Sparkles class="size-4" aria-hidden="true" />继续创作
          </Button>
        </aside>
      </div>

      <div class="gallery-detail-bar sticky bottom-0 z-20 -mx-4 mt-6 flex items-center gap-1 border-t border-line/70 bg-paper px-3 pt-2.5 lg:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          class="size-11 rounded-full text-ink-2"
          :aria-label="props.detail.item.favorite ? '取消收藏' : '收藏'"
          :disabled="props.busy"
          @click="onToggleFavorite"
        >
          <component :is="props.detail.item.favorite ? HeartSolid : Heart" class="size-5" :class="props.detail.item.favorite ? 'text-brand' : ''" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          class="size-11 rounded-full text-ink-2"
          aria-label="分享去元数据图片"
          :disabled="props.busy"
          @click="emit('share')"
        >
          <Share2 class="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          class="size-11 rounded-full text-ink-2"
          aria-label="下载原图"
          :disabled="props.busy"
          @click="emit('download')"
        >
          <Download class="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="accent"
          class="ml-auto h-10 coarse:h-10 rounded-full px-4 text-ui font-medium"
          @click="emit('composeFrom', props.detail.item.key)"
        >
          <Sparkles class="size-4" aria-hidden="true" />继续创作
        </Button>
      </div>
    </div>

    <AtelierActionSheet
      v-if="!STUDIO_SHELL.desktop && props.detail"
      v-model:open="actionSheetOpen"
      :title="props.imageTitle(props.detail.item)"
      :items="actionSheetItems"
      prevent-restore-focus
      @select="onActionSheetSelect"
    />
  </section>
</template>

<style scoped>
.gallery-detail-bar {
  padding-bottom: calc(0.625rem + env(safe-area-inset-bottom, 0px));
}
</style>
