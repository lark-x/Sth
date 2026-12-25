<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ApiError, invoke, describe as describeError } from '../api/invoke'
import { uploadAssetFile } from '../api/assets'
import { readSnapshot, writeSnapshot } from '../lib/local-cache'
import { useRouter, type BackOptions } from '../navigation/context'
import GalleryCompareView from './GalleryCompareView.vue'
import GalleryDetailView from './GalleryDetailView.vue'
import GalleryDialogs from './GalleryDialogs.vue'
import GalleryGridView from './GalleryGridView.vue'
import * as galleryApi from './gallery-api'
import type { GalleryAlbum, GalleryDetail, GalleryItem, GalleryScope, GalleryUsage } from './gallery-api'
import {
  clockText,
  fullTime,
  galleryEmptyCopy,
  groupGalleryItemsByDay,
  imageTitle,
  methodLabels,
} from './gallery-format'
import { downloadOriginal, shareSanitized } from './gallery-media'

const ideas = ref<{ branchId: string; title: string; updatedAt: number }[]>([])
const ideasOpen = ref(false)

async function openIdeas() {
  try {
    ideas.value = (await invoke<{ items: typeof ideas.value }>('art.idea.list', {})).items
    ideasOpen.value = true
  } catch (cause) {
    notify(friendlyError(cause))
  }
}

const props = defineProps<{ detailOnlyKey?: string }>()
const emit = defineEmits<{ (event: 'compose', imageKey?: string): void }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const wide = useMediaQuery('(min-width: 96rem)')
const main = ref<HTMLElement>()
const listScroller = ref<HTMLElement>()
const detailScroller = ref<HTMLElement>()
const fileInput = ref<HTMLInputElement>()

const items = ref<GalleryItem[]>([])
const total = ref(0)
const loading = ref(false)
const loadedOnce = ref(false)
const error = ref('')
const scope = ref<GalleryScope>('all')
const albumFilter = ref('')
const query = ref('')
const searchOpen = ref(false)
const albums = ref<GalleryAlbum[]>([])
const ratios = ref<Record<string, number>>({})

const selecting = ref(false)
const selectedKeys = ref<string[]>([])
const detail = ref<GalleryDetail | null>(null)
const detailKey = ref('')
const detailLoading = ref(false)

const compareOpen = ref(false)
const { navigate, back, replace, routePath, navDirection, skipNextTransition } = useRouter()
const galleryDirection = ref<'push' | 'pop'>(navDirection.value === 'pop' ? 'pop' : 'push')
const galleryTransition = computed(() => galleryDirection.value === 'pop' ? 'gallery-pop' : 'gallery-push')
function setPageHidden(el: Element, hidden: boolean) {
  el.toggleAttribute('inert', hidden)
  if (hidden) el.setAttribute('aria-hidden', 'true')
  else el.removeAttribute('aria-hidden')
}

const albumDialogOpen = ref(false)
const albumRenameTarget = ref<GalleryAlbum | null>(null)
const reopenPickerAfterCreate = ref(false)
const albumPickerOpen = ref(false)
const albumPickerMode = ref<'detail' | 'batch'>('batch')
const albumPickerSelected = ref<string[]>([])
const albumDeleteTarget = ref<GalleryAlbum | null>(null)

const trashTarget = ref<{ keys: string[]; items: GalleryItem[]; closeDetail?: boolean } | null>(null)
const busy = ref(false)
const uploading = ref(false)
const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let searchTimer: ReturnType<typeof setTimeout> | undefined
let pendingSelection: string[] | null = null

const scrollBeforeDetail = ref(0)
const anchorKey = ref('')
const anchorTop = ref(0)
const pendingSharedImage = ref<{ rect: DOMRect; element?: HTMLElement; src: string; returning: boolean }>()
const sharedImageVisible = ref(true)
let detailRequest = 0
let sharedAnimation: Animation | undefined
const detailScroll = new Map<string, number>()

type GalleryMemory = {
  scope: GalleryScope
  albumFilter: string
  query: string
  searchOpen: boolean
  scroll: number
  anchorKey: string
  anchorTop: number
  detailScroll: Record<string, number>
}

const galleryMemory = {} as GalleryMemory
const galleryMemoryKey = 'sth.gallery.mobile.v1'

function readGalleryMemory() {
  Object.assign(galleryMemory, { scope: 'all', albumFilter: '', query: '', searchOpen: false, scroll: 0, anchorKey: '', anchorTop: 0, detailScroll: {} })
  try {
    const raw = sessionStorage.getItem(galleryMemoryKey)
    if (!raw) return
    const saved = JSON.parse(raw) as Partial<GalleryMemory>
    if (saved.scope === 'all' || saved.scope === 'favorites' || saved.scope === 'album' || saved.scope === 'trash') galleryMemory.scope = saved.scope
    if (typeof saved.albumFilter === 'string') galleryMemory.albumFilter = saved.albumFilter
    if (typeof saved.query === 'string') galleryMemory.query = saved.query
    if (typeof saved.searchOpen === 'boolean') galleryMemory.searchOpen = saved.searchOpen
    if (typeof saved.scroll === 'number') galleryMemory.scroll = saved.scroll
    if (typeof saved.anchorKey === 'string') galleryMemory.anchorKey = saved.anchorKey
    if (typeof saved.anchorTop === 'number') galleryMemory.anchorTop = saved.anchorTop
    if (saved.detailScroll && typeof saved.detailScroll === 'object') galleryMemory.detailScroll = saved.detailScroll
  } catch { /* session storage may be unavailable */ }
}

function saveGalleryMemory() {
  galleryMemory.scope = scope.value
  galleryMemory.albumFilter = albumFilter.value
  galleryMemory.query = query.value
  galleryMemory.searchOpen = searchOpen.value
  galleryMemory.scroll = scrollBeforeDetail.value
  galleryMemory.anchorKey = anchorKey.value
  galleryMemory.anchorTop = anchorTop.value
  galleryMemory.detailScroll = Object.fromEntries(detailScroll)
  try { sessionStorage.setItem(galleryMemoryKey, JSON.stringify(galleryMemory)) } catch { /* session storage may be unavailable */ }
}

function restoreGalleryMemory() {
  readGalleryMemory()
  scope.value = galleryMemory.scope
  albumFilter.value = galleryMemory.albumFilter
  query.value = galleryMemory.query
  searchOpen.value = galleryMemory.searchOpen
  scrollBeforeDetail.value = galleryMemory.scroll
  anchorKey.value = galleryMemory.anchorKey
  anchorTop.value = galleryMemory.anchorTop
  detailScroll.clear()
  for (const [key, value] of Object.entries(galleryMemory.detailScroll)) detailScroll.set(key, value)
}

const currentAlbum = computed(() => albums.value.find(album => album.albumId === albumFilter.value))
const currentImageIndex = computed(() => {
  if (props.detailOnlyKey || !detail.value) return -1
  return items.value.findIndex(item => item.key === detail.value?.item.key)
})
const prevImageKey = computed(() => (currentImageIndex.value > 0 ? items.value[currentImageIndex.value - 1]?.key : undefined))
const nextImageKey = computed(() => (
  currentImageIndex.value >= 0 && currentImageIndex.value < items.value.length - 1
    ? items.value[currentImageIndex.value + 1]?.key
    : undefined
))
const detailIsAtTop = () => (detailScroller.value?.scrollTop ?? 0) <= 2

function stepImage(offset: -1 | 1) {
  const target = offset === -1 ? prevImageKey.value : nextImageKey.value
  if (!target || props.detailOnlyKey) return
  const albumPrefix = scope.value === 'album' && albumFilter.value ? `album=${encodeURIComponent(albumFilter.value)}&` : ''
  // Replace history while swiping through photos so Back returns directly to the gallery grid.
  replace(`/gallery?${albumPrefix}image=${encodeURIComponent(target)}`)
}

function onDetailKeydown(event: KeyboardEvent) {
  if (!detail.value || compareOpen.value || props.detailOnlyKey) return
  if (event.defaultPrevented || event.isComposing) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [role="dialog"], [role="alertdialog"], [contenteditable]')) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    stepImage(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    stepImage(1)
  }
}

const selectedItems = computed(() => items.value.filter(item => selectedKeys.value.includes(item.key)))
const allSelected = computed(() => items.value.length > 0 && items.value.every(item => selectedKeys.value.includes(item.key)))
const allSelectedFavorite = computed(() => selectedItems.value.length > 0 && selectedItems.value.every(item => item.favorite))
const trashUsages = computed<GalleryUsage[]>(() => {
  const map = new Map<string, GalleryUsage>()
  for (const item of trashTarget.value?.items ?? []) {
    for (const usage of item.usages) map.set(`${usage.projectId}:${usage.kind}`, usage)
  }
  return [...map.values()]
})
const columnCount = computed(() => (wide.value ? 4 : desktop.value ? 3 : 2))
const columnClass = computed(() => (columnCount.value === 4 ? 'grid-cols-4' : columnCount.value === 3 ? 'grid-cols-3' : 'grid-cols-2'))
const groups = computed(() => groupGalleryItemsByDay(items.value, columnCount.value, ratios.value))
const emptyCopy = computed(() => galleryEmptyCopy(scope.value, query.value))

function friendlyError(value: unknown) {
  if (value instanceof ApiError) return describeError(value)
  if (value instanceof Error && value.message) return value.message
  return describeError(value)
}

function notify(message: string) {
  notice.value = message
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.value = '' }, 2600)
}

function onImageLoad(item: GalleryItem, event: Event) {
  const image = event.target as HTMLImageElement
  if (image.naturalWidth > 0 && image.naturalHeight > 0) {
    ratios.value = { ...ratios.value, [item.key]: image.naturalWidth / image.naturalHeight }
  }
}

async function loadAlbums(quiet = false) {
  try {
    albums.value = (await galleryApi.listAlbums()).items
  } catch (value) {
    if (!quiet) notify(friendlyError(value))
  }
}

let listSequence = 0
async function reload(silent = false) {
  const sequence = ++listSequence
  if (!silent) loading.value = true
  error.value = ''
  const isDefaultView = scope.value === 'all' && !albumFilter.value && !query.value.trim()
  if (isDefaultView && items.value.length === 0) {
    void readSnapshot<{ items: GalleryItem[]; total: number }>('gallery:list:all').then(snapshot => {
      if (sequence !== listSequence || !snapshot?.items?.length || items.value.length > 0) return
      items.value = snapshot.items
      total.value = snapshot.total
      loadedOnce.value = true
    })
  }
  try {
    if (scope.value === 'album' && !albumFilter.value) {
      await loadAlbums()
      if (sequence !== listSequence) return
      items.value = []
      total.value = albums.value.length
      selectedKeys.value = []
      if (detailKey.value) {
        const key = detailKey.value
        const fresh = await galleryApi.readGallery(key)
        if (detailKey.value === key) detail.value = fresh
      }
      return
    }
    const result = await galleryApi.loadGallery({
      scope: scope.value,
      ...(scope.value === 'album' && albumFilter.value ? { albumId: albumFilter.value } : {}),
      ...(query.value.trim() ? { query: query.value.trim() } : {}),
    })
    if (sequence !== listSequence) return
    items.value = result.items
    total.value = result.total
    if (isDefaultView) void writeSnapshot('gallery:list:all', { items: result.items, total: result.total })
    selectedKeys.value = selectedKeys.value.filter(key => items.value.some(item => item.key === key))
    await loadAlbums(true)
    if (detailKey.value) {
      const key = detailKey.value
      const fresh = await galleryApi.readGallery(key)
      if (detailKey.value === key) detail.value = fresh
    }
  } catch (value) {
    if (sequence !== listSequence) return
    if (value instanceof ApiError && value.code === 'gallery_album_not_found' && scope.value === 'album') {
      albumFilter.value = ''
      items.value = []
      await loadAlbums(true)
      total.value = albums.value.length
      return
    }
    error.value = friendlyError(value)
  } finally {
    if (sequence === listSequence) {
      loading.value = false
      loadedOnce.value = true
    }
  }
}

async function loadDetail(key: string, clear = false) {
  detailLoading.value = true
  if (clear) detail.value = null
  detailKey.value = key
  try {
    const result = await galleryApi.readGallery(key)
    if (detailKey.value === key) detail.value = result
  } catch (value) {
    if (detailKey.value !== key) return
    detail.value = null
    notify(friendlyError(value))
  } finally {
    if (detailKey.value === key) detailLoading.value = false
  }
}

function cardElement(key: string) {
  return [...document.querySelectorAll<HTMLElement>('[data-gallery-card]')]
    .find(element => element.dataset.galleryCard === key)
}

function captureListPosition(key: string) {
  scrollBeforeDetail.value = listScroller.value?.scrollTop ?? 0
  anchorKey.value = key
  const element = cardElement(key)
  const mainTop = listScroller.value?.getBoundingClientRect().top ?? 0
  anchorTop.value = element ? element.getBoundingClientRect().top - mainTop : 0
  const image = element?.querySelector<HTMLImageElement>('[data-gallery-thumbnail]')
  if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: false }
  saveGalleryMemory()
}

function heroElement() {
  return main.value?.querySelector<HTMLImageElement>('[data-gallery-hero]')
}

async function animateSharedImage(source: { rect: DOMRect; element?: HTMLElement; src: string; returning: boolean }) {
  if (!desktop.value || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const destination = source.returning
    ? cardElement(anchorKey.value)?.querySelector<HTMLImageElement>('[data-gallery-thumbnail]')
    : heroElement()
  if (!destination) return
  const target = destination.getBoundingClientRect()
  if (target.width < 1 || target.height < 1) return

  sharedAnimation?.cancel()
  const overlay = document.createElement('img')
  overlay.src = source.src
  overlay.alt = ''
  overlay.className = 'gallery-transition-image'
  overlay.setAttribute('aria-hidden', 'true')
  main.value?.append(overlay)
  sharedImageVisible.value = false

  const start = source.element?.isConnected ? source.element.getBoundingClientRect() : source.rect
  const keyframes = [
    { left: start.left + 'px', top: start.top + 'px', width: start.width + 'px', height: start.height + 'px', borderRadius: '12px' },
    { left: target.left + 'px', top: target.top + 'px', width: target.width + 'px', height: target.height + 'px', borderRadius: '16px' },
  ]
  await nextTick()
  const animation = overlay.animate(keyframes, { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' })
  sharedAnimation = animation
  try { await animation.finished } catch { /* navigation may interrupt the shared image transition */ }
  overlay.remove()
  if (sharedAnimation === animation) {
    sharedAnimation = undefined
    sharedImageVisible.value = true
  }
}

async function restoreListPosition() {
  await nextTick()
  if (!listScroller.value) return
  listScroller.value.scrollTop = scrollBeforeDetail.value
  const element = cardElement(anchorKey.value)
  if (element) {
    const mainTop = listScroller.value.getBoundingClientRect().top
    const currentTop = element.getBoundingClientRect().top - mainTop
    listScroller.value.scrollTop += currentTop - anchorTop.value
  }
}

function albumFallbackPath(): string {
  return scope.value === 'album' && albumFilter.value
    ? '/gallery?album=' + encodeURIComponent(albumFilter.value)
    : '/gallery'
}

function composeFallbackPath(): string {
  const url = new URL(routePath.value, location.origin)
  url.searchParams.delete('image')
  url.searchParams.delete('compare')
  return url.pathname + url.search
}

function openImage(key: string) {
  galleryDirection.value = 'push'
  if (props.detailOnlyKey) {
    const base = composeFallbackPath()
    const sep = base.includes('?') ? '&' : '?'
    navigate(`${base}${sep}image=${encodeURIComponent(key)}`, { transition: 'push' })
    return
  }
  if (!detail.value && !detailLoading.value) captureListPosition(key)
  else {
    const image = heroElement()
    if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: false }
  }
  const albumPrefix = scope.value === 'album' && albumFilter.value ? `album=${encodeURIComponent(albumFilter.value)}&` : ''
  navigate(`/gallery?${albumPrefix}image=${encodeURIComponent(key)}`, { transition: 'push' })
}

function closeDetail(opts?: BackOptions) {
  galleryDirection.value = 'pop'
  if (props.detailOnlyKey) {
    back(composeFallbackPath(), opts)
    return
  }
  const image = heroElement()
  if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: true }
  saveGalleryMemory()
  back(albumFallbackPath(), opts)
}

async function applyPendingSelection() {
  const keys = pendingSelection
  if (!keys) return
  pendingSelection = null
  await nextTick()
  if (keys.some(key => !items.value.some(item => item.key === key))) {
    scope.value = 'all'
    albumFilter.value = ''
    query.value = ''
    await reload(true)
  }
  selecting.value = true
  selectedKeys.value = keys.filter(selected => items.value.some(item => item.key === selected))
}

async function syncLocation() {
  const request = ++detailRequest
  const params = new URL(routePath.value, location.origin).searchParams
  if (props.detailOnlyKey) {
    compareOpen.value = params.has('compare') && Boolean(detail.value?.source)
    return
  }
  if (detailKey.value && detailScroller.value && !compareOpen.value && !detailLoading.value) {
    detailScroll.set(detailKey.value, detailScroller.value.scrollTop)
  }
  if (params.has('compose')) return
  const albumParam = params.get('album')
  const key = params.get('image')
  if (albumParam) {
    if (scope.value !== 'album' || albumFilter.value !== albumParam) {
      scope.value = 'album'
      albumFilter.value = albumParam
      selecting.value = false
      selectedKeys.value = []
      query.value = ''
      void reload()
    }
  } else if (!key && scope.value === 'album' && albumFilter.value) {
    albumFilter.value = ''
    selecting.value = false
    selectedKeys.value = []
    void reload()
  }
  compareOpen.value = false
  if (key) {
    if (detailKey.value !== key) {
      if (!detail.value) detailScroller.value?.scrollTo({ top: 0 })
      await loadDetail(key)
    }
    if (request !== detailRequest || detailKey.value !== key) return
    if (!params.has('compare')) {
      await nextTick()
      if (request !== detailRequest) return
      detailScroller.value?.scrollTo({ top: detailScroll.get(key) ?? 0 })
      const shared = pendingSharedImage.value
      if (shared && !shared.returning) {
        pendingSharedImage.value = undefined
        void animateSharedImage(shared)
      }
    }
    if (params.has('compare') && detail.value?.source) compareOpen.value = true
    return
  }
  detail.value = null
  detailKey.value = ''
  detailLoading.value = false
  if (pendingSelection) await applyPendingSelection()
  if (request !== detailRequest) return
  await restoreListPosition()
  if (request !== detailRequest) return
  const shared = pendingSharedImage.value
  if (skipNextTransition.value) {
    pendingSharedImage.value = undefined
  } else if (shared?.returning) {
    pendingSharedImage.value = undefined
    void animateSharedImage(shared)
  }
}

watch(routePath, syncLocation)

function applyScope(next: GalleryScope) {
  const params = new URL(routePath.value, location.origin).searchParams
  if (next === 'album' && params.has('album')) {
    scope.value = 'album'
    albumFilter.value = ''
    selecting.value = false
    selectedKeys.value = []
    back('/gallery')
    return
  }
  scope.value = next
  albumFilter.value = ''
  selecting.value = false
  selectedKeys.value = []
  if (params.has('album')) replace('/gallery')
  void reload()
}

function selectAlbum(albumId: string) {
  scope.value = 'album'
  albumFilter.value = albumId
  selecting.value = false
  selectedKeys.value = []
  query.value = ''
  navigate('/gallery?album=' + encodeURIComponent(albumId), { transition: 'push' })
  void reload()
}

function toggleSelecting() {
  selecting.value = !selecting.value
  if (!selecting.value) selectedKeys.value = []
}

function toggleSelected(key: string) {
  if (selectedKeys.value.includes(key)) selectedKeys.value = selectedKeys.value.filter(item => item !== key)
  else selectedKeys.value = [...selectedKeys.value, key]
}

function selectAll() {
  selectedKeys.value = allSelected.value ? [] : items.value.map(item => item.key)
}

function openFilePicker() {
  fileInput.value?.click()
}

async function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (!files.length) return
  uploading.value = true
  let imported = 0
  try {
    for (const file of files) {
      await uploadAssetFile(file, 'image')
      imported += 1
    }
    notify(`已导入 ${imported} 张图片`)
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    uploading.value = false
  }
}

async function downloadCurrent() {
  if (!detail.value) return
  busy.value = true
  try {
    await downloadOriginal(detail.value.item)
    notify('原图已开始下载')
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function shareCurrent() {
  if (!detail.value) return
  busy.value = true
  try {
    const result = await shareSanitized(detail.value.item)
    if (result === 'shared') notify('已打开分享')
    else if (result === 'downloaded') notify('已下载去元数据副本')
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function toggleFavoriteCurrent() {
  const item = detail.value?.item
  if (!item) return
  busy.value = true
  try {
    await galleryApi.favoriteGallery([item.key], !item.favorite, { [item.key]: item.revision })
    notify(item.favorite ? '已取消收藏' : '已收藏')
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function toggleFavoriteSelected() {
  if (!selectedItems.value.length) return
  const favorite = !allSelectedFavorite.value
  busy.value = true
  try {
    await galleryApi.favoriteGallery(selectedItems.value.map(item => item.key), favorite, galleryApi.revisionsFor(selectedItems.value))
    notify(favorite ? '已收藏所选图片' : '已取消收藏')
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function askTrashSelected() {
  if (!selectedItems.value.length) return
  trashTarget.value = { keys: [...selectedKeys.value], items: [...selectedItems.value] }
}

function askTrashCurrent() {
  const item = detail.value?.item
  if (!item) return
  trashTarget.value = { keys: [item.key], items: [item], closeDetail: true }
}

async function confirmTrash(target = trashTarget.value) {
  if (!target) return
  busy.value = true
  try {
    await galleryApi.trashGallery(target.keys, galleryApi.revisionsFor(target.items))
    notify(target.keys.length === 1 ? '已移入回收站' : `已将 ${target.keys.length} 张图片移入回收站`)
    trashTarget.value = null
    selectedKeys.value = []
    selecting.value = false
    if (target.closeDetail) closeDetail()
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function restoreSelected() {
  if (!selectedItems.value.length) return
  busy.value = true
  try {
    await galleryApi.restoreGallery(selectedItems.value.map(item => item.key), galleryApi.revisionsFor(selectedItems.value))
    notify('已恢复所选图片')
    selectedKeys.value = []
    selecting.value = false
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function restoreCurrent() {
  const item = detail.value?.item
  if (!item) return
  busy.value = true
  try {
    await galleryApi.restoreGallery([item.key], { [item.key]: item.revision })
    notify('已恢复图片')
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function openCreateAlbum(fromPicker = false) {
  albumRenameTarget.value = null
  reopenPickerAfterCreate.value = fromPicker
  albumDialogOpen.value = true
}

function openRenameAlbum(album: GalleryAlbum) {
  albumRenameTarget.value = album
  reopenPickerAfterCreate.value = false
  albumDialogOpen.value = true
}

async function createNewAlbum(rawName: string) {
  const name = rawName.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    const created = await galleryApi.createAlbum(name)
    albumDialogOpen.value = false
    notify('已创建相册')
    await loadAlbums(true)
    if (scope.value === 'album' && !albumFilter.value) total.value = albums.value.length
    if (reopenPickerAfterCreate.value) {
      reopenPickerAfterCreate.value = false
      albumPickerSelected.value = [created.album.albumId]
      albumPickerOpen.value = true
    }
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function saveRenameAlbum(album: GalleryAlbum, rawName: string) {
  const name = rawName.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    await galleryApi.renameAlbum(album.albumId, name, album.revision)
    albumDialogOpen.value = false
    albumRenameTarget.value = null
    notify('已重命名相册')
    await loadAlbums(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function askDeleteAlbum(album: GalleryAlbum) {
  albumDialogOpen.value = false
  albumDeleteTarget.value = album
}

async function confirmDeleteAlbum(target = albumDeleteTarget.value) {
  if (!target) return
  busy.value = true
  try {
    await galleryApi.deleteAlbum(target.albumId, target.revision)
    albumDeleteTarget.value = null
    if (scope.value === 'album' && albumFilter.value === target.albumId) {
      albumFilter.value = ''
      if (new URL(routePath.value, location.origin).searchParams.has('album')) replace('/gallery')
    }
    notify('已删除相册，图片仍保留在图库')
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function openAlbumPicker(mode: 'detail' | 'batch') {
  albumPickerMode.value = mode
  albumPickerSelected.value = []
  if (!albums.value.length) { openCreateAlbum(true); return }
  albumPickerOpen.value = true
}

function toggleAlbumPick(albumId: string) {
  if (albumPickerSelected.value.includes(albumId)) {
    albumPickerSelected.value = albumPickerSelected.value.filter(id => id !== albumId)
  } else {
    albumPickerSelected.value = [...albumPickerSelected.value, albumId]
  }
}

async function applyAlbumPicker() {
  if (!albumPickerSelected.value.length) { notify('请先选择相册'); return }
  const keys = albumPickerMode.value === 'detail' && detail.value
    ? [detail.value.item.key]
    : [...selectedKeys.value]
  if (!keys.length) return
  busy.value = true
  try {
    for (const albumId of albumPickerSelected.value) await galleryApi.addToAlbum(albumId, keys)
    albumPickerOpen.value = false
    notify(`已加入 ${albumPickerSelected.value.length} 个相册`)
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function removeCurrentFromAlbum(album: GalleryAlbum) {
  if (!detail.value) return
  busy.value = true
  try {
    await galleryApi.removeFromAlbum(album.albumId, [detail.value.item.key])
    notify('已移出相册')
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

async function removeCurrentFromFilterAlbum() {
  if (currentAlbum.value) await removeCurrentFromAlbum(currentAlbum.value)
}

async function removeSelectedFromAlbum() {
  if (!albumFilter.value || !selectedKeys.value.length) return
  busy.value = true
  try {
    await galleryApi.removeFromAlbum(albumFilter.value, selectedKeys.value)
    notify('已从当前相册移出')
    selectedKeys.value = []
    selecting.value = false
    await reload(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function openCompare() {
  if (detail.value?.source) {
    galleryDirection.value = 'push'
    navigate(routePath.value + '&compare=1', { transition: 'push' })
  }
}

function closeCompare(opts?: BackOptions) {
  galleryDirection.value = 'pop'
  if (props.detailOnlyKey) {
    const base = composeFallbackPath()
    const sep = base.includes('?') ? '&' : '?'
    back(`${base}${sep}image=${encodeURIComponent(detailKey.value)}`, opts)
    return
  }
  const sep = albumFallbackPath().includes('?') ? '&' : '?'
  back(albumFallbackPath() + sep + 'image=' + encodeURIComponent(detailKey.value), opts)
}

function composeNew() { emit('compose') }
function composeFrom(key: string) { emit('compose', key) }

function selectIdea() {
  const keys = detail.value?.versions.filter(item => !item.deletedAt).map(item => item.key) ?? []
  if (!keys.length) return
  pendingSelection = keys
  navigate('/gallery', { transition: 'pop', replace: true })
}

watch(query, () => {
  if (!loadedOnce.value) return
  if (scope.value === 'album' && !albumFilter.value) return
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    selecting.value = false
    selectedKeys.value = []
    void reload(true)
  }, 260)
})

watch(() => props.detailOnlyKey, async key => {
  if (!key) return
  await loadDetail(key, true)
  await syncLocation()
})

onMounted(async () => {
  window.addEventListener('keydown', onDetailKeydown)
  if (props.detailOnlyKey) {
    await loadDetail(props.detailOnlyKey, true)
    await syncLocation()
    return
  }
  restoreGalleryMemory()
  const params = new URL(routePath.value, location.origin).searchParams
  const albumParam = params.get('album')
  if (albumParam) {
    scope.value = 'album'
    albumFilter.value = albumParam
  }
  await reload()
  await syncLocation()
  if (!params.has('image') && !params.has('compare') && !params.has('compose')) await restoreListPosition()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onDetailKeydown)
  if (noticeTimer) clearTimeout(noticeTimer)
  if (searchTimer) clearTimeout(searchTimer)
  sharedAnimation?.cancel()
  if (props.detailOnlyKey) return
  if (listScroller.value && !detail.value) scrollBeforeDetail.value = listScroller.value.scrollTop
  if (detailKey.value && detailScroller.value && !compareOpen.value) detailScroll.set(detailKey.value, detailScroller.value.scrollTop)
  saveGalleryMemory()
})

defineExpose({ openImage, reload })
</script>

<template>
  <main ref="main" data-gallery-page class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas text-ink md:bg-paper">
    <input
      ref="fileInput"
      class="sr-only"
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      multiple
      @change="onFilesPicked"
    />

    <div
      v-if="!props.detailOnlyKey"
      ref="listScroller"
      class="scroll-sth min-h-0 flex-1 flex-col overflow-y-auto bg-canvas md:bg-paper"
      :class="(detail || detailLoading || compareOpen) ? 'hidden' : 'flex'"
      :inert="Boolean(detail || detailLoading || compareOpen) || undefined"
      :aria-hidden="Boolean(detail || detailLoading || compareOpen) || undefined"
    >
      <GalleryGridView
        v-model:query="query"
        v-model:search-open="searchOpen"
        :desktop="desktop"
        :items="items"
        :total="total"
        :loading="loading"
        :loaded-once="loadedOnce"
        :error="error"
        :scope="scope"
        :album-filter="albumFilter"
        :albums="albums"
        :current-album="currentAlbum"
        :ratios="ratios"
        :selecting="selecting"
        :selected-keys="selectedKeys"
        :all-selected="allSelected"
        :all-selected-favorite="allSelectedFavorite"
        :column-class="columnClass"
        :groups="groups"
        :empty-title="emptyCopy.title"
        :empty-text="emptyCopy.text"
        :busy="busy"
        :uploading="uploading"
        :shared-image-visible="sharedImageVisible"
        @compose-new="composeNew"
        @open-ideas="openIdeas"
        @open-file-picker="openFilePicker"
        @apply-scope="applyScope"
        @select-album="selectAlbum"
        @open-create-album="openCreateAlbum()"
        @open-rename-album="openRenameAlbum"
        @ask-delete-album="askDeleteAlbum"
        @toggle-selecting="toggleSelecting"
        @select-all="selectAll"
        @reload="reload()"
        @toggle-selected="toggleSelected"
        @open-image="openImage"
        @image-load="onImageLoad"
        @toggle-favorite-selected="toggleFavoriteSelected"
        @open-album-picker-batch="openAlbumPicker('batch')"
        @remove-selected-from-album="removeSelectedFromAlbum"
        @restore-selected="restoreSelected"
        @ask-trash-selected="askTrashSelected"
      />
    </div>

    <div
      ref="detailScroller"
      class="scroll-sth min-h-0 flex-1 flex-col overflow-y-auto bg-canvas md:bg-paper"
      :class="((!props.detailOnlyKey && !detail && !detailLoading) || compareOpen) ? 'hidden' : 'flex'"
      :inert="((!props.detailOnlyKey && !detail && !detailLoading) || compareOpen) || undefined"
      :aria-hidden="((!props.detailOnlyKey && !detail && !detailLoading) || compareOpen) || undefined"
    >
      <GalleryDetailView
        v-if="props.detailOnlyKey || detail || detailLoading"
        :key="'gallery-detail-' + (detailKey || props.detailOnlyKey || '')"
        :detail="detail"
        :detail-loading="detailLoading"
        :busy="busy"
        :scope="scope"
        :current-album="currentAlbum"
        :shared-image-visible="sharedImageVisible"
        :method-labels="methodLabels"
        :current-index="currentImageIndex >= 0 ? currentImageIndex + 1 : undefined"
        :total-images="items.length"
        :can-prev="Boolean(prevImageKey)"
        :can-next="Boolean(nextImageKey)"
        :is-at-top="detailIsAtTop"
        :image-title="imageTitle"
        :full-time="fullTime"
        :clock-text="clockText"
        @close="closeDetail()"
        @download="downloadCurrent"
        @share="shareCurrent"
        @toggle-favorite="toggleFavoriteCurrent"
        @open-album-picker="openAlbumPicker('detail')"
        @remove-from-album="removeCurrentFromAlbum"
        @remove-from-filter-album="removeCurrentFromFilterAlbum"
        @select-idea="selectIdea"
        @restore="restoreCurrent"
        @ask-trash="askTrashCurrent"
        @open-image="openImage"
        @open-compare="openCompare"
        @compose-from="composeFrom"
        @prev="stepImage(-1)"
        @next="stepImage(1)"
      />
    </div>

    <Transition :name="skipNextTransition ? '' : galleryTransition"
      @before-leave="setPageHidden($event, true)"
      @before-enter="setPageHidden($event, false)">
      <div v-if="compareOpen && detail?.source" key="gallery-compare" class="scroll-sth absolute inset-0 z-10 overflow-y-auto bg-paper">
        <GalleryCompareView
          :detail="detail as GalleryDetail & { source: GalleryItem }"
          :full-time="fullTime"
          @close="closeCompare()"
        />
      </div>
    </Transition>

    <GalleryDialogs
      v-model:ideas-open="ideasOpen"
      :ideas="ideas"
      v-model:album-dialog-open="albumDialogOpen"
      :album-rename-target="albumRenameTarget"
      :albums="albums"
      :busy="busy"
      v-model:album-picker-open="albumPickerOpen"
      :album-picker-selected="albumPickerSelected"
      :trash-target="trashTarget"
      :trash-usages="trashUsages"
      :album-delete-target="albumDeleteTarget"
      @open-idea="branchId => { ideasOpen = false; navigate('/gallery?compose=&branch=' + encodeURIComponent(branchId)) }"
      @create-album="createNewAlbum"
      @rename-album="saveRenameAlbum"
      @toggle-album-pick="toggleAlbumPick"
      @apply-album-picker="applyAlbumPicker"
      @cancel-trash="trashTarget = null"
      @confirm-trash="confirmTrash"
      @cancel-delete-album="albumDeleteTarget = null"
      @confirm-delete-album="confirmDeleteAlbum"
    />

    <div
      v-if="notice"
      role="status"
      class="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-primary px-4 py-2 text-meta text-primary-foreground shadow-lg"
    >
      {{ notice }}
    </div>
  </main>
</template>

<style scoped>
.gallery-push-enter-active,
.gallery-push-leave-active,
.gallery-pop-enter-active,
.gallery-pop-leave-active {
  transition: transform 240ms var(--ease-out-expo), opacity 200ms ease;
}
.gallery-push-enter-active,
.gallery-pop-leave-active { position: relative; z-index: 2; }
.gallery-push-leave-active,
.gallery-pop-enter-active {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: var(--paper);
}
.gallery-push-enter-from { transform: translate3d(100%, 0, 0); }
.gallery-push-leave-to { transform: translate3d(-18%, 0, 0); opacity: .8; }
.gallery-pop-enter-from { transform: translate3d(-18%, 0, 0); opacity: .8; }
.gallery-pop-leave-to { transform: translate3d(100%, 0, 0); }
.gallery-transition-image {
  position: fixed;
  z-index: 80;
  pointer-events: none;
  object-fit: contain;
  background: var(--side);
}
@media (prefers-reduced-motion: reduce) {
  .gallery-push-enter-active,
  .gallery-push-leave-active,
  .gallery-pop-enter-active,
  .gallery-pop-leave-active { transition: none; }
}
</style>
