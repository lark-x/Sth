<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  CheckIcon as Check,
  FolderIcon as Folder,
  PencilIcon as Pencil,
  PlusIcon as Plus,
  TrashIcon as Trash2,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import { AtelierSheet } from '../components/atelier'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog'
import { Button } from '../components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import type { GalleryAlbum, GalleryItem, GalleryUsage } from './gallery-api'

const props = defineProps<{
  ideasOpen: boolean
  ideas: { branchId: string; title: string; updatedAt: number }[]
  albumDialogOpen: boolean
  albums: GalleryAlbum[]
  busy: boolean
  albumPickerOpen: boolean
  albumPickerSelected: string[]
  trashTarget: { keys: string[]; items: GalleryItem[]; closeDetail?: boolean } | null
  trashUsages: GalleryUsage[]
  albumDeleteTarget: GalleryAlbum | null
}>()

const emit = defineEmits<{
  'update:ideasOpen': [value: boolean]
  openIdea: [branchId: string]
  'update:albumDialogOpen': [value: boolean]
  createAlbum: [name: string]
  selectAlbum: [albumId: string]
  renameAlbum: [album: GalleryAlbum, name: string]
  askDeleteAlbum: [album: GalleryAlbum]
  'update:albumPickerOpen': [value: boolean]
  toggleAlbumPick: [albumId: string]
  applyAlbumPicker: []
  cancelTrash: []
  confirmTrash: []
  cancelDeleteAlbum: []
  confirmDeleteAlbum: []
}>()

const newAlbumName = ref('')
const editingAlbumId = ref('')
const editingAlbumName = ref('')

watch(() => props.albumDialogOpen, open => {
  if (!open) return
  newAlbumName.value = ''
  editingAlbumId.value = ''
  editingAlbumName.value = ''
})

function submitNewAlbum() {
  const name = newAlbumName.value.trim()
  if (!name || props.busy) return
  emit('createAlbum', name)
  newAlbumName.value = ''
}

function startRename(album: GalleryAlbum) {
  editingAlbumId.value = album.albumId
  editingAlbumName.value = album.name
}

function cancelRename() {
  editingAlbumId.value = ''
  editingAlbumName.value = ''
}

function submitRename(album: GalleryAlbum) {
  const name = editingAlbumName.value.trim()
  if (!name || props.busy) return
  emit('renameAlbum', album, name)
  cancelRename()
}
</script>

<template>
  <Dialog :open="props.ideasOpen" @update:open="emit('update:ideasOpen', $event)">
    <AtelierSheet class="max-h-[82dvh] md:max-w-md" @close="emit('update:ideasOpen', false)">
      <template #header>
        <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">最近构思</DialogTitle>
          <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭最近构思" @click="emit('update:ideasOpen', false)">
            <X class="size-4.5" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <DialogDescription v-if="!props.ideas.length" class="px-4 py-6 text-center text-ui text-ink-3">写下第一条感想后，可以在这里继续对话。</DialogDescription>
      <DialogDescription v-else class="sr-only">选择一条历史构思继续对话。</DialogDescription>
      <div v-if="props.ideas.length" class="scroll-sth min-h-0 overflow-y-auto overscroll-contain p-4">
        <div class="ios-group ios-list [--ios-divider-inset:1rem]">
          <button
            v-for="idea in props.ideas"
            :key="idea.branchId"
            type="button"
            class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition active:bg-chip hover:bg-sel-side"
            @click="emit('openIdea', idea.branchId)"
          >
            <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ idea.title }}</span>
            <span class="shrink-0 text-meta tabular-nums text-ink-3">{{ new Date(idea.updatedAt).toLocaleDateString() }}</span>
          </button>
        </div>
      </div>
    </AtelierSheet>
  </Dialog>

  <Dialog :open="props.albumDialogOpen" @update:open="emit('update:albumDialogOpen', $event)">
    <AtelierSheet class="md:max-w-lg" @close="emit('update:albumDialogOpen', false)">
      <template #header>
        <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">相册</DialogTitle>
          <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭相册" @click="emit('update:albumDialogOpen', false)">
            <X class="size-4.5" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <div class="scroll-sth min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4">
        <DialogDescription class="px-1 text-meta text-ink-3">一张图片可以加入多个相册；移出相册不会删除图片。</DialogDescription>
        <form class="flex gap-2" @submit.prevent="submitNewAlbum">
          <Input v-model="newAlbumName" maxlength="80" placeholder="新相册名称" aria-label="新相册名称" class="rounded-full bg-chip border-0 px-4" />
          <Button type="submit" class="shrink-0 rounded-full px-4" :disabled="props.busy || !newAlbumName.trim()">
            <Plus class="size-4" aria-hidden="true" />新建
          </Button>
        </form>
        <div v-if="props.albums.length" class="ios-group ios-list [--ios-divider-inset:2.75rem]">
          <div v-for="album in props.albums" :key="album.albumId" class="flex min-h-12 items-center gap-1 px-2 py-1">
            <template v-if="editingAlbumId === album.albumId">
              <Input
                v-model="editingAlbumName"
                maxlength="80"
                class="flex-1 border-0 bg-chip rounded-lg"
                :aria-label="`重命名 ${album.name}`"
                @keydown.enter.prevent="submitRename(album)"
                @keydown.escape.prevent="cancelRename"
              />
              <Button type="button" variant="ghost" size="icon" class="rounded-full" aria-label="保存相册名称" :disabled="props.busy" @click="submitRename(album)">
                <Check class="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" class="rounded-full" aria-label="取消重命名" @click="cancelRename">
                <X class="size-4" aria-hidden="true" />
              </Button>
            </template>
            <template v-else>
              <button
                type="button"
                class="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 text-left transition active:bg-chip"
                @click="emit('selectAlbum', album.albumId)"
              >
                <Folder class="size-4.5 shrink-0 text-ink-3" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ album.name }}</span>
                <span class="rounded-full bg-chip px-2 py-0.5 text-cap tabular-nums text-ink-3">{{ album.itemCount }}</span>
              </button>
              <Button type="button" variant="ghost" size="icon" class="rounded-full text-ink-2" :aria-label="`重命名 ${album.name}`" @click="startRename(album)">
                <Pencil class="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" class="rounded-full text-ink-2" :aria-label="`删除 ${album.name}`" @click="emit('askDeleteAlbum', album)">
                <Trash2 class="size-4" aria-hidden="true" />
              </Button>
            </template>
          </div>
        </div>
        <p v-else class="ios-group px-4 py-5 text-center text-ui text-ink-3">还没有相册，先创建一个。</p>
      </div>
    </AtelierSheet>
  </Dialog>

  <Dialog :open="props.albumPickerOpen" @update:open="emit('update:albumPickerOpen', $event)">
    <AtelierSheet class="max-h-[82dvh] md:max-w-md" @close="emit('update:albumPickerOpen', false)">
      <template #header>
        <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">加入相册</DialogTitle>
          <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭加入相册" @click="emit('update:albumPickerOpen', false)">
            <X class="size-4.5" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <div class="scroll-sth min-h-0 space-y-3 overflow-y-auto overscroll-contain p-4">
        <DialogDescription class="px-1 text-meta text-ink-3">选择要加入的相册，可一次选择多个。</DialogDescription>
        <div class="ios-group ios-list [--ios-divider-inset:2.75rem]">
          <button
            v-for="album in props.albums"
            :key="album.albumId"
            type="button"
            class="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition active:bg-chip"
            :class="props.albumPickerSelected.includes(album.albumId) && 'bg-accent-brand-soft/45'"
            :aria-pressed="props.albumPickerSelected.includes(album.albumId)"
            @click="emit('toggleAlbumPick', album.albumId)"
          >
            <Folder class="size-4.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ album.name }}</span>
            <span class="rounded-full bg-chip px-2 py-0.5 text-cap tabular-nums text-ink-3">{{ album.itemCount }}</span>
            <span
              v-if="props.albumPickerSelected.includes(album.albumId)"
              class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
              aria-hidden="true"
            >
              <Check class="size-3.5 stroke-[2.5]" />
            </span>
            <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
          </button>
        </div>
      </div>
      <template #footer>
        <div class="flex shrink-0 gap-2 border-t border-line px-4 py-3">
          <Button type="button" variant="outline" class="h-11 flex-1 rounded-full" @click="emit('update:albumPickerOpen', false)">取消</Button>
          <Button type="button" class="h-11 flex-1 rounded-full" :disabled="props.busy || !props.albumPickerSelected.length" @click="emit('applyAlbumPicker')">加入</Button>
        </div>
      </template>
    </AtelierSheet>
  </Dialog>

  <AlertDialog :open="Boolean(props.trashTarget)" @update:open="value => { if (!value) emit('cancelTrash') }">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>移入回收站？</AlertDialogTitle>
        <AlertDialogDescription>
          将移动 {{ props.trashTarget?.items.length ?? 0 }} 张图片。图片可从回收站恢复，已有作品仍能读取引用版本。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div v-if="props.trashUsages.length" class="rounded-xl bg-side p-3">
        <p class="text-cap font-medium text-ink-3">作品引用</p>
        <ul class="mt-1 space-y-1 text-ui text-ink-2">
          <li v-for="usage in props.trashUsages" :key="`${usage.projectId}:${usage.kind}`">
            {{ usage.title }} · {{ usage.kind === 'illustration' ? '插图' : '参考' }}
          </li>
        </ul>
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel>取消</AlertDialogCancel>
        <AlertDialogAction class="bg-destructive text-destructive-foreground hover:bg-destructive/90" @click="emit('confirmTrash')">
          移入回收站
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>

  <AlertDialog :open="Boolean(props.albumDeleteTarget)" @update:open="value => { if (!value) emit('cancelDeleteAlbum') }">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>删除相册？</AlertDialogTitle>
        <AlertDialogDescription>
          将删除相册「{{ props.albumDeleteTarget?.name }}」及其成员关系，不会删除相册中的图片。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>取消</AlertDialogCancel>
        <AlertDialogAction class="bg-destructive text-destructive-foreground hover:bg-destructive/90" @click="emit('confirmDeleteAlbum')">
          删除相册
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
