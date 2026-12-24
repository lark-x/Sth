<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  ExclamationCircleIcon as AlertCircle,
  CheckIcon as Check,
  ClockIcon as Clock,
  FolderIcon as Folder,
  FolderPlusIcon as FolderPlus,
  HeartIcon as Heart,
  PhotoIcon as Images,
  PlusIcon as Plus,
  ArrowPathIcon as RefreshCw,
  ArrowUturnLeftIcon as RotateCcw,
  MagnifyingGlassIcon as Search,
  SparklesIcon as Sparkles,
  StopIcon as Square,
  TrashIcon as Trash2,
  ArrowUpTrayIcon as Upload,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import { HeartIcon as HeartSolid } from '@heroicons/vue/24/solid'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { ApiError, invoke, describe as describeError } from '../api/invoke'
import { uploadAssetFile } from '../api/assets'
import { useRouter } from '../navigation/context'
import MobileMenuButton from '../layouts/MobileMenuButton.vue'
import GalleryCompareView from './GalleryCompareView.vue'
import GalleryDetailView from './GalleryDetailView.vue'
import GalleryDialogs from './GalleryDialogs.vue'
import * as galleryApi from './gallery-api'
import type { GalleryAlbum, GalleryDetail, GalleryItem, GalleryScope, GalleryUsage } from './gallery-api'
import { downloadOriginal, shareSanitized } from './gallery-media'

const ideas = ref<{ branchId: string; title: string; updatedAt: number }[]>([])
const ideasOpen = ref(false)
const methodLabels: Record<string, string> = { edit: '原图修改', generate: '直接生成', redraw: '按词重画', import: '导入图片' }

async function openIdeas() {
  try {
    ideas.value = (await invoke<{ items: typeof ideas.value }>('art.idea.list', {})).items
    ideasOpen.value = true
  } catch (cause) {
    notify(friendlyError(cause))
  }
}

function imageTitle(item: GalleryItem) {
  return item.origin === 'generated' ? item.prompt?.slice(0, 40) || '生成图片' : item.name || '导入图片'
}

const emit = defineEmits<{ (event: 'compose', imageKey?: string): void }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const wide = useMediaQuery('(min-width: 96rem)')
const main = ref<HTMLElement>()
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
const { navigate, back, routePath, navDirection } = useRouter()
const galleryDirection = ref<'push' | 'pop'>(navDirection.value === 'pop' ? 'pop' : 'push')
const galleryTransition = computed(() => galleryDirection.value === 'pop' ? 'gallery-pop' : 'gallery-push')
function setPageHidden(el: Element, hidden: boolean) {
  el.toggleAttribute('inert', hidden)
  if (hidden) el.setAttribute('aria-hidden', 'true')
  else el.removeAttribute('aria-hidden')
}

const albumDialogOpen = ref(false)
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

const dayFormatter = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
const fullFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})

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


function dateValue(item: GalleryItem) {
  const value = item.createdAt ? Date.parse(item.createdAt) : Number.NaN
  return Number.isFinite(value) ? value : 0
}

function dayKey(value: number) {
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function sameDay(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

function dayLabel(value: number) {
  if (!value) return '较早导入'
  const date = new Date(value)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(date, today)) return '今天'
  if (sameDay(date, yesterday)) return '昨天'
  return dayFormatter.format(date)
}

function clockText(item: GalleryItem, group?: readonly GalleryItem[]) {
  const value = dateValue(item)
  if (!value) return '已导入'
  const date = new Date(value)
  const base = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (!group) return base
  const minute = base
  const sameMinute = group.filter(other => {
    const time = dateValue(other)
    if (!time) return false
    const otherDate = new Date(time)
    return `${String(otherDate.getHours()).padStart(2, '0')}:${String(otherDate.getMinutes()).padStart(2, '0')}` === minute
  }).length > 1
  return sameMinute ? `${base}:${String(date.getSeconds()).padStart(2, '0')}` : base
}

function fullTime(item: GalleryItem) {
  const value = dateValue(item)
  return value ? fullFormatter.format(new Date(value)) : '时间未知'
}

function aspectNumber(item: GalleryItem) {
  if (item.width && item.height) return item.width / item.height
  const ratio = ratios.value[item.key]
  return ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : 0.8
}

function onImageLoad(item: GalleryItem, event: Event) {
  const image = event.target as HTMLImageElement
  if (image.naturalWidth > 0 && image.naturalHeight > 0) {
    ratios.value = { ...ratios.value, [item.key]: image.naturalWidth / image.naturalHeight }
  }
}

function distribute(groupItems: readonly GalleryItem[]) {
  const columns = Array.from({ length: columnCount.value }, () => ({ items: [] as GalleryItem[], height: 0 }))
  for (const item of groupItems) {
    let target = 0
    for (let index = 1; index < columns.length; index += 1) {
      if (columns[index].height < columns[target].height - 0.0001) target = index
    }
    columns[target].items.push(item)
    columns[target].height += 1 / aspectNumber(item) + 0.14
  }
  return columns
}

const groups = computed(() => {
  const map = new Map<string, { key: string; label: string; items: GalleryItem[] }>()
  for (const item of items.value) {
    const value = dateValue(item)
    const key = value ? dayKey(value) : 'unknown'
    const existing = map.get(key)
    if (existing) existing.items.push(item)
    else map.set(key, { key, label: dayLabel(value), items: [item] })
  }
  return [...map.values()].map(group => ({ ...group, columns: distribute(group.items) }))
})

const emptyTitle = computed(() => {
  if (query.value.trim()) return '没有找到匹配的图片'
  if (scope.value === 'trash') return '回收站是空的'
  if (scope.value === 'favorites') return '还没有收藏图片'
  if (scope.value === 'album') return '这个相册还没有图片'
  return '图库还是空的'
})

const emptyText = computed(() => {
  if (query.value.trim()) return '换一个关键词，或清除筛选后再看看。'
  if (scope.value === 'trash') return '移入回收站的图片会保留在这里，可随时恢复。'
  if (scope.value === 'favorites') return '在图片详情里点爱心，就能把想留下的画面收在这里。'
  if (scope.value === 'album') return '从图片详情或批量管理把图片加入这个相册。'
  return '导入一张图片，或从一个想法开始生成新的画面。'
})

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
  try {
    const result = await galleryApi.loadGallery({
      scope: scope.value,
      ...(scope.value === 'album' && albumFilter.value ? { albumId: albumFilter.value } : {}),
      ...(query.value.trim() ? { query: query.value.trim() } : {}),
    })
    if (sequence !== listSequence) return
    items.value = result.items
    total.value = result.total
    selectedKeys.value = selectedKeys.value.filter(key => items.value.some(item => item.key === key))
    await loadAlbums(true)
    if (detailKey.value) {
      const key = detailKey.value
      const fresh = await galleryApi.readGallery(key)
      if (detailKey.value === key) detail.value = fresh
    }
  } catch (value) {
    if (sequence === listSequence) error.value = friendlyError(value)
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
  scrollBeforeDetail.value = main.value?.scrollTop ?? 0
  anchorKey.value = key
  const element = cardElement(key)
  const mainTop = main.value?.getBoundingClientRect().top ?? 0
  anchorTop.value = element ? element.getBoundingClientRect().top - mainTop : 0
  const image = element?.querySelector<HTMLImageElement>('[data-gallery-thumbnail]')
  if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: false }
  saveGalleryMemory()
}

function heroElement() {
  return main.value?.querySelector<HTMLImageElement>('[data-gallery-hero]')
}

async function animateSharedImage(source: { rect: DOMRect; element?: HTMLElement; src: string; returning: boolean }) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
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

  const first = source.element?.isConnected ? source.element.getBoundingClientRect() : source.rect
  const last = target
  const start = first
  const end = last
  const keyframes = [
    { left: start.left + 'px', top: start.top + 'px', width: start.width + 'px', height: start.height + 'px', borderRadius: '12px' },
    { left: end.left + 'px', top: end.top + 'px', width: end.width + 'px', height: end.height + 'px', borderRadius: '16px' },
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
  if (!main.value) return
  main.value.scrollTop = scrollBeforeDetail.value
  const element = cardElement(anchorKey.value)
  if (element) {
    const mainTop = main.value.getBoundingClientRect().top
    const currentTop = element.getBoundingClientRect().top - mainTop
    main.value.scrollTop += currentTop - anchorTop.value
  }
}

const detailScroll = new Map<string, number>()

function openImage(key: string) {
  galleryDirection.value = 'push'
  if (!detail.value && !detailLoading.value) captureListPosition(key)
  else {
    const image = heroElement()
    if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: false }
  }
  navigate('/gallery?image=' + encodeURIComponent(key), { transition: 'push' })
}

function closeDetail() {
  galleryDirection.value = 'pop'
  const image = heroElement()
  if (image) pendingSharedImage.value = { rect: image.getBoundingClientRect(), element: image, src: image.currentSrc || image.src, returning: true }
  saveGalleryMemory()
  back('/gallery')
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
  if (detailKey.value && main.value && !compareOpen.value && !detailLoading.value) {
    detailScroll.set(detailKey.value, main.value.scrollTop)
  }
  const params = new URL(routePath.value, location.origin).searchParams
  if (params.has('compose')) return
  const key = params.get('image')
  compareOpen.value = false
  if (key) {
    if (detailKey.value !== key) {
      if (!detail.value) main.value?.scrollTo({ top: 0 })
      await loadDetail(key)
    }
    if (request !== detailRequest) return
    if (detailKey.value !== key) return
    if (!params.has('compare')) {
      await nextTick()
      if (request !== detailRequest) return
      main.value?.scrollTo({ top: detailScroll.get(key) ?? 0 })
      const shared = pendingSharedImage.value
      if (shared && !shared.returning) {
        pendingSharedImage.value = undefined
        void animateSharedImage(shared)
      }
    }
    if (params.has('compare') && detail.value?.source) {
      compareOpen.value = true
    }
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
  if (shared?.returning) {
    pendingSharedImage.value = undefined
    void animateSharedImage(shared)
  }
}

watch(routePath, syncLocation)


function applyScope(next: GalleryScope) {
  if (next === 'album') {
    openAlbumDialog()
    return
  }
  scope.value = next
  albumFilter.value = ''
  selecting.value = false
  selectedKeys.value = []
  void reload()
}

function selectAlbum(albumId: string) {
  scope.value = 'album'
  albumFilter.value = albumId
  albumDialogOpen.value = false
  selecting.value = false
  selectedKeys.value = []
  query.value = ''
  void reload()
}

function toggleSelecting() {
  selecting.value = !selecting.value
  if (!selecting.value) selectedKeys.value = []
}

function isSelected(key: string) {
  return selectedKeys.value.includes(key)
}

function toggleSelected(key: string) {
  if (isSelected(key)) selectedKeys.value = selectedKeys.value.filter(item => item !== key)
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

async function confirmTrash() {
  const target = trashTarget.value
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

function openAlbumDialog() {
  albumDialogOpen.value = true
  void loadAlbums(true)
}

async function createNewAlbum(rawName: string) {
  const name = rawName.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    await galleryApi.createAlbum(name)
    notify('已创建相册')
    await loadAlbums(true)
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

async function confirmDeleteAlbum() {
  const target = albumDeleteTarget.value
  if (!target) return
  busy.value = true
  try {
    await galleryApi.deleteAlbum(target.albumId, target.revision)
    albumDeleteTarget.value = null
    if (scope.value === 'album' && albumFilter.value === target.albumId) {
      scope.value = 'all'
      albumFilter.value = ''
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
  if (!albums.value.length) {
    openAlbumDialog()
    return
  }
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
  if (!albumPickerSelected.value.length) {
    notify('请先选择相册')
    return
  }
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

function closeCompare() {
  galleryDirection.value = 'pop'
  back('/gallery?image=' + encodeURIComponent(detailKey.value))
}

function composeNew() {
  emit('compose')
}

function composeFrom(key: string) {
  emit('compose', key)
}

function selectIdea() {
  const keys = detail.value?.versions.filter(item => !item.deletedAt).map(item => item.key) ?? []
  if (!keys.length) return
  pendingSelection = keys
  navigate('/gallery', { transition: 'pop', replace: true })
}

watch(query, () => {
  if (!loadedOnce.value) return
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    selecting.value = false
    selectedKeys.value = []
    void reload(true)
  }, 260)
})

onMounted(async () => {
  restoreGalleryMemory()
  await reload()
  await syncLocation()
  const params = new URL(routePath.value, location.origin).searchParams
  if (!params.has('image') && !params.has('compare') && !params.has('compose')) await restoreListPosition()
})

onBeforeUnmount(() => {
  if (noticeTimer) clearTimeout(noticeTimer)
  if (searchTimer) clearTimeout(searchTimer)
  sharedAnimation?.cancel()
  if (main.value && !detail.value) scrollBeforeDetail.value = main.value.scrollTop
  if (detailKey.value && main.value && !compareOpen.value) detailScroll.set(detailKey.value, main.value.scrollTop)
  saveGalleryMemory()
})

defineExpose({ openImage, reload })
</script>

<template>
  <main ref="main" data-gallery-page class="scroll-sth relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-paper text-ink">
    <input
      ref="fileInput"
      class="sr-only"
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      multiple
      @change="onFilesPicked"
    />

    <Transition :name="galleryTransition"
      @before-leave="setPageHidden($event, true)"
      @before-enter="setPageHidden($event, false)">
    <section v-if="!detail && !compareOpen" key="gallery-list" class="min-h-0 flex-1">
      <header v-if="!desktop" class="mobile-header sticky top-0 z-30 bg-paper">
        <MobileMenuButton />
        <h1 class="mobile-title">图库</h1>
        <div class="mobile-pill">
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button type="button" variant="ghost" size="icon" aria-label="图库操作">
                <Plus class="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="composeNew">
                <Sparkles class="size-4" aria-hidden="true" />新建构思
              </DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="openIdeas"><Clock class="size-4" />最近构思</DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="openFilePicker">
                <Upload class="size-4" aria-hidden="true" />导入图片
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div class="mx-auto w-full max-w-[96rem] px-4 pb-24 pt-3 lg:px-10 lg:pb-12 lg:pt-8">
        <header class="hidden items-end justify-between gap-4 lg:flex">
          <div class="space-y-1.5">

            <h1 class="page-title text-ink">图库</h1>
            <p class="text-meta text-ink-3">{{ total }} 张图片</p>
          </div>
          <div class="flex items-center gap-2">
            <Button type="button" variant="ghost" @click="openIdeas"><Clock class="size-4" />最近构思</Button>
            <Button type="button" variant="outline" :disabled="uploading" @click="openFilePicker">
              <Upload class="size-4" aria-hidden="true" />{{ uploading ? '导入中…' : '导入图片' }}
            </Button>
            <Button type="button" @click="composeNew">
              <Plus class="size-4" aria-hidden="true" />新建构思
            </Button>
          </div>
        </header>

        <div class="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto lg:mt-6">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            class="shrink-0 rounded-full px-3"
            :class="scope === 'all' ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : 'bg-chip text-ink-2 hover:bg-sel-side'"
            :aria-pressed="scope === 'all'"
            @click="applyScope('all')"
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
            @click="applyScope('favorites')"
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
            @click="openAlbumDialog"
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
            @click="applyScope('trash')"
          >
            <Trash2 class="hidden size-4 sm:block" aria-hidden="true" />回收站
          </Button>
          <Button
            v-if="scope === 'album' && currentAlbum"
            type="button"
            size="sm"
            variant="ghost"
            class="shrink-0 rounded-full bg-accent-brand-soft px-3 text-accent-brand"
            @click="applyScope('all')"
          >
            {{ currentAlbum.name }}<X class="size-3.5" aria-hidden="true" />
          </Button>

          <div class="ml-auto flex shrink-0 items-center sm:gap-1.5">
            <div v-if="searchOpen" class="relative hidden sm:block">
              <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
              <Input v-model="query" class="w-44 pl-8" placeholder="搜索图库" aria-label="搜索图库" />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              class="rounded-full"
              :aria-label="searchOpen ? '收起搜索' : '搜索图库'"
              :aria-expanded="searchOpen"
              @click="searchOpen = !searchOpen"
            >
              <Search class="size-4" aria-hidden="true" />
            </Button>
            <Button v-if="items.length" type="button" variant="ghost" size="sm" class="rounded-full max-sm:px-2" @click="toggleSelecting">
              {{ selecting ? '完成' : '选择' }}
            </Button>
          </div>
        </div>

        <label v-if="searchOpen" class="relative mt-2 block sm:hidden">
          <Search class="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <Input v-model="query" type="search" class="mobile-search w-full" placeholder="搜索图库" aria-label="搜索图库" />
        </label>

        <div v-if="selecting" class="mt-3 flex items-center gap-2 text-meta text-ink-3">
          <Button type="button" variant="ghost" size="sm" @click="selectAll">
            {{ allSelected ? '取消全选' : '全选当前' }}
          </Button>
          <span>已选 {{ selectedKeys.length }} 张</span>
        </div>

        <div v-if="error" role="alert" class="mt-4 flex items-center gap-3 rounded-xl border border-destructive/30 bg-paper px-3 py-2 text-ui text-brand">
          <AlertCircle class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ error }}</span>
          <Button type="button" variant="ghost" size="sm" @click="reload()">
            <RefreshCw class="size-3.5" aria-hidden="true" />重试
          </Button>
        </div>

        <div v-if="loading && !items.length" class="flex min-h-72 flex-col items-center justify-center gap-3 text-ui text-ink-3" role="status">
          <RefreshCw class="size-5 animate-spin" aria-hidden="true" />
          正在读取图库…
        </div>

        <div v-else-if="!items.length && loadedOnce" class="flex min-h-72 flex-col items-center justify-center px-6 text-center">
          <div class="mb-4 flex size-14 items-center justify-center rounded-2xl bg-side text-ink-2">
            <Images class="size-7" aria-hidden="true" />
          </div>
          <h2 class="text-head font-semibold text-ink">{{ emptyTitle }}</h2>
          <p class="mt-2 max-w-md text-ui text-ink-2">{{ emptyText }}</p>
          <div v-if="scope !== 'trash'" class="mt-5 flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" :disabled="uploading" @click="openFilePicker">
              <Upload class="size-4" aria-hidden="true" />导入图片
            </Button>
            <Button type="button" @click="composeNew">
              <Sparkles class="size-4" aria-hidden="true" />新建构思
            </Button>
          </div>
        </div>

        <div v-else class="mt-4 space-y-8">
          <section v-for="group in groups" :key="group.key">
            <div class="mb-3 flex items-baseline justify-between gap-3">
              <h2 class="text-ui font-semibold text-ink">{{ group.label }}</h2>
              <span class="text-meta text-ink-3">{{ group.items.length }} 张</span>
            </div>
            <div class="grid items-start gap-3" :class="columnClass">
              <div v-for="(column, columnIndex) in group.columns" :key="columnIndex" class="flex min-w-0 flex-col gap-3">
                <article v-for="item in column.items" :key="item.key" :data-gallery-card="item.key" class="group relative min-w-0">
                  <button
                    type="button"
                    class="relative block w-full overflow-hidden rounded-xl bg-side text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    :aria-label="selecting ? `选择 ${imageTitle(item)}` : `查看 ${imageTitle(item)}`"
                    @click="selecting ? toggleSelected(item.key) : openImage(item.key)"
                  >
                    <img
                      :src="item.contentHref"
                      :alt="item.name || '图库图片'"
                      data-gallery-thumbnail
                      :class="sharedImageVisible ? '' : 'opacity-0'"
                      loading="lazy"
                      decoding="async"
                      class="block w-full object-cover transition duration-200 group-hover:scale-[1.01] motion-reduce:transition-none"
                      :style="{ aspectRatio: String(aspectNumber(item)) }"
                      @load="onImageLoad(item, $event)"
                    />
                    <span
                      v-if="item.origin === 'generated'"
                      class="absolute top-2 left-2 rounded-full bg-paper p-1.5 text-ink shadow-sm"
                      title="生成图片"
                    >
                      <Sparkles class="size-3.5" aria-hidden="true" />
                    </span>
                    <span
                      v-else
                      class="absolute top-2 left-2 rounded-full bg-paper p-1.5 text-ink shadow-sm"
                      title="导入图片"
                    >
                      <Upload class="size-3.5" aria-hidden="true" />
                    </span>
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
                      :class="isSelected(item.key) ? 'bg-primary text-primary-foreground' : ''"
                    >
                      <Check v-if="isSelected(item.key)" class="size-4" aria-hidden="true" />
                      <Square v-else class="size-4" aria-hidden="true" />
                    </span>
                    <span
                      v-if="item.deletedAt"
                      class="absolute bottom-2 left-2 rounded-full bg-destructive px-2 py-0.5 text-cap text-destructive-foreground"
                    >
                      回收站
                    </span>
                  </button>
                  <div class="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-meta text-ink-3">
                    <span class="truncate">{{ imageTitle(item) }}</span>
                    <span class="shrink-0">{{ clockText(item, group.items) }}</span>
                  </div>
                </article>
              </div>
            </div>
          </section>
        </div>
      </div>

      <div
        v-if="selecting && selectedKeys.length"
        class="sticky bottom-0 z-30 border-t border-line bg-paper px-4 py-3 lg:px-10"
      >
        <div class="mx-auto flex max-w-[96rem] flex-wrap items-center gap-2">
          <span class="mr-auto text-meta text-ink-2">已选 {{ selectedKeys.length }} 张</span>
          <Button v-if="scope !== 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="toggleFavoriteSelected">
            <Heart class="size-3.5" aria-hidden="true" />{{ allSelectedFavorite ? '取消收藏' : '收藏' }}
          </Button>
          <Button v-if="scope !== 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="openAlbumPicker('batch')">
            <FolderPlus class="size-3.5" aria-hidden="true" />加入相册
          </Button>
          <Button v-if="scope === 'album' && albumFilter" type="button" variant="outline" size="sm" :disabled="busy" @click="removeSelectedFromAlbum">
            <X class="size-3.5" aria-hidden="true" />移出相册
          </Button>
          <Button v-if="scope === 'trash'" type="button" variant="outline" size="sm" :disabled="busy" @click="restoreSelected">
            <RotateCcw class="size-3.5" aria-hidden="true" />恢复
          </Button>
          <Button v-else type="button" variant="destructive" size="sm" :disabled="busy" @click="askTrashSelected">
            <Trash2 class="size-3.5" aria-hidden="true" />移入回收站
          </Button>
        </div>
      </div>
    </section>

    <GalleryCompareView
      v-else-if="compareOpen && detail?.source"
      key="gallery-compare"
      :detail="detail as GalleryDetail & { source: GalleryItem }"
      :full-time="fullTime"
      @close="closeCompare"
    />

    <GalleryDetailView
      v-else
      :key="'gallery-detail-' + detailKey"
      :detail="detail"
      :detail-loading="detailLoading"
      :busy="busy"
      :scope="scope"
      :current-album="currentAlbum"
      :shared-image-visible="sharedImageVisible"
      :method-labels="methodLabels"
      :image-title="imageTitle"
      :full-time="fullTime"
      :clock-text="clockText"
      @close="closeDetail"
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
    />
    </Transition>

    <GalleryDialogs
      v-model:ideas-open="ideasOpen"
      :ideas="ideas"
      v-model:album-dialog-open="albumDialogOpen"
      :albums="albums"
      :busy="busy"
      v-model:album-picker-open="albumPickerOpen"
      :album-picker-selected="albumPickerSelected"
      :trash-target="trashTarget"
      :trash-usages="trashUsages"
      :album-delete-target="albumDeleteTarget"
      @open-idea="branchId => { ideasOpen = false; navigate('/gallery?compose=&branch=' + encodeURIComponent(branchId)) }"
      @create-album="createNewAlbum"
      @select-album="selectAlbum"
      @rename-album="saveRenameAlbum"
      @ask-delete-album="askDeleteAlbum"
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
