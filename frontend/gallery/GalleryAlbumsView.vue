<script setup lang="ts">
import { computed } from 'vue'
import {
  FolderIcon as Folder,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  ArrowPathIcon as RefreshCw,
} from '@/components/icons'
import { Button } from '../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import type { GalleryAlbum } from './gallery-api'

const props = defineProps<{
  albums: readonly GalleryAlbum[]
  query: string
  loading: boolean
  loadedOnce: boolean
  busy: boolean
}>()

const emit = defineEmits<{
  selectAlbum: [albumId: string]
  createAlbum: []
  renameAlbum: [album: GalleryAlbum]
  deleteAlbum: [album: GalleryAlbum]
}>()

const filteredAlbums = computed(() => {
  const needle = props.query.trim().toLowerCase()
  if (!needle) return props.albums
  return props.albums.filter(album => album.name.toLowerCase().includes(needle))
})
</script>

<template>
  <div v-if="props.loading && !props.albums.length" class="flex min-h-72 flex-col items-center justify-center gap-3 text-ui text-ink-3" role="status">
    <RefreshCw class="size-5 animate-spin" aria-hidden="true" />
    正在读取相册…
  </div>

  <div v-else-if="!props.albums.length && props.loadedOnce" class="workspace-empty">
    <Folder aria-hidden="true" />
    <h2 class="text-head font-semibold text-ink">还没有相册</h2>
    <p class="max-w-md text-ui text-ink-2">把参考图和作品画面按主题收进相册。</p>
    <div class="mt-2">
      <Button type="button" variant="default" class="min-h-11 rounded-xl" :disabled="props.busy" @click="emit('createAlbum')">
        <Plus class="size-4" aria-hidden="true" />新建相册
      </Button>
    </div>
  </div>

  <div v-else class="mt-4">
    <div class="flex items-center justify-between gap-3">
      <div class="flex items-baseline gap-2">
        <h2 class="text-head font-semibold text-ink">我的相册</h2>
        <span class="text-meta tabular-nums text-ink-3">{{ filteredAlbums.length }} 个</span>
      </div>
      <Button type="button" variant="outline" size="sm" class="min-h-11 shrink-0 rounded-xl md:min-h-9" :disabled="props.busy" @click="emit('createAlbum')">
        <Plus class="size-4" aria-hidden="true" />新建相册
      </Button>
    </div>

    <p v-if="!filteredAlbums.length" class="mt-12 text-center text-ui text-ink-3">没有找到匹配的相册</p>

    <div v-else data-gallery-albums class="mt-3 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">
      <article v-for="album in filteredAlbums" :key="album.albumId" :data-album-card="album.albumId" class="group min-w-0">
        <button
          type="button"
          class="relative block aspect-square w-full overflow-hidden rounded-2xl border border-line/60 bg-side outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          :aria-label="`打开相册 ${album.name}`"
          @click="emit('selectAlbum', album.albumId)"
        >
          <img
            v-if="album.coverHref"
            :src="album.coverHref"
            :alt="album.name"
            loading="lazy"
            decoding="async"
            class="size-full object-cover transition duration-200 group-hover:scale-[1.02] motion-reduce:transition-none"
          />
          <span v-else class="flex size-full items-center justify-center text-ink-3/60">
            <Folder class="size-10" aria-hidden="true" />
          </span>
        </button>
        <div class="mt-2 flex items-center justify-between gap-1 px-0.5">
          <button
            type="button"
            class="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            @click="emit('selectAlbum', album.albumId)"
          >
            <span class="block truncate text-ui font-medium text-ink">{{ album.name }}</span>
            <span class="mt-0.5 block text-meta tabular-nums text-ink-3">{{ album.itemCount }} 张</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-11 shrink-0 rounded-xl text-ink-3 hover:text-ink md:size-9"
                :aria-label="`管理相册 ${album.name}`"
              >
                <MoreHorizontal class="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="emit('renameAlbum', album)">
                重命名
              </DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="emit('deleteAlbum', album)">
                删除相册
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </article>
    </div>
  </div>
</template>
