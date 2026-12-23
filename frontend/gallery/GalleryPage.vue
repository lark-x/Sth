<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  ExclamationCircleIcon as AlertCircle,
  ArrowsRightLeftIcon as ArrowLeftRight,
  CheckIcon as Check,
  ChevronLeftIcon as ChevronLeft,
  ChevronRightIcon as ChevronRight,
  ClockIcon as Clock,
  ArrowDownTrayIcon as Download,
  FolderIcon as Folder,
  FolderPlusIcon as FolderPlus,
  HeartIcon as Heart,
  PhotoIcon as ImageIcon,
  PhotoIcon as Images,
  InformationCircleIcon as Info,
  Square3Stack3DIcon as Layers,
  EllipsisHorizontalIcon as MoreHorizontal,
  PencilIcon as Pencil,
  PlusIcon as Plus,
  ArrowPathIcon as RefreshCw,
  ArrowUturnLeftIcon as RotateCcw,
  MagnifyingGlassIcon as Search,
  ArrowUpOnSquareIcon as Share2,
  SparklesIcon as Sparkles,
  StopIcon as Square,
  TrashIcon as Trash2,
  ArrowUpTrayIcon as Upload,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import { HeartIcon as HeartSolid } from '@heroicons/vue/24/solid'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Badge } from '../components/ui/badge'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogTitle,
} from '../components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import SaveInspiration from '../art/SaveInspiration.vue'
import { ApiError, invoke, describe as describeError } from '../api/invoke'
import { uploadAssetFile } from '../api/assets'
import { useSheetDrag } from '../lib/sheet-drag'
import { useRouter } from '../navigation/context'
import MobileMenuButton from '../layouts/MobileMenuButton.vue'
import * as galleryApi from './gallery-api'
import type { GalleryAlbum, GalleryDetail, GalleryItem, GalleryScope, GalleryUsage } from './gallery-api'
import { downloadOriginal, shareSanitized } from './gallery-media'

const ideas = ref<{ branchId: string; title: string; updatedAt: number }[]>([])
const ideasOpen = ref(false)
const ideasSheetDrag = useSheetDrag({ onClose: () => { ideasOpen.value = false } })
const albumSheetDrag = useSheetDrag({ onClose: () => { albumDialogOpen.value = false } })
const albumPickerSheetDrag = useSheetDrag({ onClose: () => { albumPickerOpen.value = false } })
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
const infoOpen = ref(false)

const compareOpen = ref(false)
const compareMode = ref<'swipe' | 'split'>('swipe')
const compareTrack = ref<HTMLElement>()
const splitStage = ref<HTMLElement>()
const compareIndex = ref(1)
const { navigate, back, routePath, navDirection } = useRouter()
const galleryDirection = ref<'push' | 'pop'>(navDirection.value === 'pop' ? 'pop' : 'push')
const galleryTransition = computed(() => galleryDirection.value === 'pop' ? 'gallery-pop' : 'gallery-push')
function setPageHidden(el: Element, hidden: boolean) {
  el.toggleAttribute('inert', hidden)
  if (hidden) el.setAttribute('aria-hidden', 'true')
  else el.removeAttribute('aria-hidden')
}
const splitPercent = ref(50)
let splitDragging = false

const albumDialogOpen = ref(false)
const albumPickerOpen = ref(false)
const albumPickerMode = ref<'detail' | 'batch'>('batch')
const albumPickerSelected = ref<string[]>([])
const newAlbumName = ref('')
const editingAlbumId = ref('')
const editingAlbumName = ref('')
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
      infoOpen.value = false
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
      compareMode.value = 'swipe'
      compareIndex.value = 1
      await nextTick()
      // Set the initial comparison pane without a second, surprising entrance slide.
      if (compareTrack.value) compareTrack.value.scrollLeft = compareTrack.value.clientWidth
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
  editingAlbumId.value = ''
  editingAlbumName.value = ''
  newAlbumName.value = ''
  albumDialogOpen.value = true
  void loadAlbums(true)
}

async function createNewAlbum() {
  const name = newAlbumName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    await galleryApi.createAlbum(name)
    newAlbumName.value = ''
    notify('已创建相册')
    await loadAlbums(true)
  } catch (value) {
    notify(friendlyError(value))
  } finally {
    busy.value = false
  }
}

function startRenameAlbum(album: GalleryAlbum) {
  editingAlbumId.value = album.albumId
  editingAlbumName.value = album.name
}

function cancelRenameAlbum() {
  editingAlbumId.value = ''
  editingAlbumName.value = ''
}

async function saveRenameAlbum(album: GalleryAlbum) {
  const name = editingAlbumName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    await galleryApi.renameAlbum(album.albumId, name, album.revision)
    cancelRenameAlbum()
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

function scrollCompare(index: number) {
  const track = compareTrack.value
  if (!track) return
  compareIndex.value = index
  track.scrollTo({ left: index * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

function onCompareScroll() {
  const track = compareTrack.value
  if (!track || !track.clientWidth) return
  compareIndex.value = Math.min(1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)))
}

function updateSplitFromPointer(event: PointerEvent) {
  const stage = splitStage.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  if (!rect.width) return
  splitPercent.value = Math.min(100, Math.max(0, Math.round(((event.clientX - rect.left) / rect.width) * 100)))
}

function startSplitDrag(event: PointerEvent) {
  if (event.button !== 0) return
  splitDragging = true
  const target = event.currentTarget as HTMLElement | null
  target?.setPointerCapture(event.pointerId)
  updateSplitFromPointer(event)
}

function moveSplitDrag(event: PointerEvent) {
  if (splitDragging) updateSplitFromPointer(event)
}

function stopSplitDrag(event: PointerEvent) {
  if (!splitDragging) return
  splitDragging = false
  const target = event.currentTarget as HTMLElement | null
  target?.releasePointerCapture(event.pointerId)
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

    <section v-else-if="compareOpen && detail?.source" key="gallery-compare" data-gallery-compare class="min-h-0 flex-1">
      <header class="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-line/70 bg-paper px-3 pt-safe safe-top-base-2 lg:px-6 lg:pt-0">
        <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="退出对比" @click="closeCompare">
          <ChevronLeft class="size-5" aria-hidden="true" />
        </Button>
        <h1 class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">图片对比</h1>
        <div class="flex items-center gap-1 rounded-full bg-side p-1">
          <Button
            type="button"
            size="sm"
            class="rounded-full"
            :variant="compareMode === 'swipe' ? 'secondary' : 'ghost'"
            :aria-pressed="compareMode === 'swipe'"
            @click="compareMode = 'swipe'"
          >
            <ArrowLeftRight class="size-3.5" aria-hidden="true" />滑动
          </Button>
          <Button
            type="button"
            size="sm"
            class="rounded-full"
            :variant="compareMode === 'split' ? 'secondary' : 'ghost'"
            :aria-pressed="compareMode === 'split'"
            @click="compareMode = 'split'"
          >
            <Layers class="size-3.5" aria-hidden="true" />分割线
          </Button>
        </div>
      </header>

      <div class="mx-auto w-full max-w-6xl px-4 py-4 lg:px-8 lg:py-8">
        <div v-if="compareMode === 'swipe'">
          <div
            ref="compareTrack"
            class="scroll-sth flex snap-x snap-mandatory overflow-x-auto rounded-2xl bg-side"
            @scroll="onCompareScroll"
          >
            <figure class="relative w-full shrink-0 snap-center p-3 lg:p-5">
              <img
                :src="detail.source.contentHref"
                :alt="detail.source.name || '来源图'"
                class="mx-auto max-h-[68dvh] max-w-full rounded-xl object-contain"
              />
              <figcaption class="mt-3 text-center text-meta text-ink-3">
                来源图 · {{ fullTime(detail.source) }}
              </figcaption>
            </figure>
            <figure class="relative w-full shrink-0 snap-center p-3 lg:p-5">
              <img
                :src="detail.item.contentHref"
                :alt="detail.item.name || '当前图'"
                class="mx-auto max-h-[68dvh] max-w-full rounded-xl object-contain"
              />
              <figcaption class="mt-3 text-center text-meta text-ink-3">
                当前图 · {{ fullTime(detail.item) }}
              </figcaption>
            </figure>
          </div>
          <div class="mt-4 flex justify-center gap-2">
            <Button type="button" :variant="compareIndex === 0 ? 'secondary' : 'outline'" size="sm" @click="scrollCompare(0)">
              来源图
            </Button>
            <Button type="button" :variant="compareIndex === 1 ? 'secondary' : 'outline'" size="sm" @click="scrollCompare(1)">
              当前图
            </Button>
          </div>
        </div>

        <div v-else>
          <div
            ref="splitStage"
            class="relative mx-auto max-w-4xl touch-pan-y overflow-hidden rounded-2xl bg-side select-none"
            @pointerdown="startSplitDrag"
            @pointermove="moveSplitDrag"
            @pointerup="stopSplitDrag"
            @pointercancel="stopSplitDrag"
          >
            <img
              :src="detail.item.contentHref"
              :alt="detail.item.name || '当前图'"
              class="block max-h-[70dvh] w-full object-contain"
            />
            <div
              class="absolute inset-0 overflow-hidden"
              :style="{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }"
            >
              <img
                :src="detail.source.contentHref"
                :alt="detail.source.name || '来源图'"
                class="block h-full w-full object-contain"
              />
            </div>
            <div
              class="pointer-events-none absolute inset-y-0 w-px bg-paper shadow-[0_0_0_1px_var(--ink)]"
              :style="{ left: `${splitPercent}%` }"
            />
          </div>
          <div class="mx-auto mt-5 max-w-4xl">
            <input
              v-model.number="splitPercent"
              type="range"
              min="0"
              max="100"
              aria-label="分割线位置"
              class="w-full accent-primary"
            />
            <div class="mt-1 flex justify-between text-meta text-ink-3">
              <span>来源图 · {{ fullTime(detail.source) }}</span>
              <span>当前图 · {{ fullTime(detail.item) }}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section v-else :key="'gallery-detail-' + detailKey" data-gallery-detail class="flex min-h-full flex-col">
      <header class="sticky top-0 z-30 flex min-h-14 items-center gap-1 border-b border-line/70 bg-paper px-2 pt-safe safe-top-base-2 lg:px-6 lg:pt-0">
        <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="返回上一级" @click="closeDetail">
          <ChevronLeft class="size-5" aria-hidden="true" />
        </Button>
        <div class="min-w-0 flex-1">
          <p class="truncate text-ui font-semibold text-ink">{{ detail ? imageTitle(detail.item) : '图片详情' }}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="下载原图" :disabled="busy || !detail" @click="downloadCurrent">
          <Download class="size-4" aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="分享去元数据图片" :disabled="busy || !detail" @click="shareCurrent">
          <Share2 class="size-4" aria-hidden="true" />
        </Button>
        <Button
          v-if="detail"
          type="button"
          variant="ghost"
          size="icon"
          class="size-10 rounded-full"
          :aria-label="detail.item.favorite ? '取消收藏' : '收藏'"
          :disabled="busy"
          @click="toggleFavoriteCurrent"
        >
          <component :is="detail.item.favorite ? HeartSolid : Heart" class="size-4" :class="detail.item.favorite ? 'text-brand' : ''" aria-hidden="true" />
        </Button>
        <DropdownMenu v-if="detail">
          <DropdownMenuTrigger as-child>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="更多图片操作">
              <MoreHorizontal class="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="openAlbumPicker('detail')">
              <FolderPlus class="size-4" aria-hidden="true" />加入相册
            </DropdownMenuItem>
            <DropdownMenuItem v-if="scope === 'album' && currentAlbum" class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="removeCurrentFromFilterAlbum">
              <X class="size-4" aria-hidden="true" />移出「{{ currentAlbum.name }}」
            </DropdownMenuItem>
            <DropdownMenuItem v-if="detail.versions.length > 1" class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="selectIdea">
              <Images class="size-4" aria-hidden="true" />管理同一构思
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem v-if="detail.item.deletedAt" class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="restoreCurrent">
              <RotateCcw class="size-4" aria-hidden="true" />从回收站恢复
            </DropdownMenuItem>
            <DropdownMenuItem v-else class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="askTrashCurrent">
              <Trash2 class="size-4" aria-hidden="true" />移入回收站
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div v-if="detailLoading && !detail" class="flex min-h-72 flex-col items-center justify-center gap-3 text-ui text-ink-3" role="status">
        <RefreshCw class="size-5 animate-spin" aria-hidden="true" />
        正在读取图片…
      </div>

      <div v-else-if="detail" class="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pt-4 lg:px-8 lg:py-8">
        <div class="grid gap-6 max-lg:mb-auto lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div class="min-w-0">
            <div class="relative flex max-h-[72dvh] min-h-48 items-center justify-center overflow-hidden rounded-2xl bg-side">
              <img
                :src="detail.item.contentHref"
                :alt="detail.item.name || '图库图片'"
                data-gallery-hero
                class="max-h-[72dvh] max-w-full object-contain transition-opacity duration-100"
                :class="sharedImageVisible ? '' : 'opacity-0'"
              />
              <Badge v-if="detail.item.deletedAt" variant="destructive" class="absolute top-3 left-3">回收站</Badge>
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3">
              <span class="inline-flex items-center gap-1"><Clock class="size-3.5" aria-hidden="true" />{{ fullTime(detail.item) }}</span>
              <Badge variant="outline">{{ detail.item.origin === 'generated' ? 'AI 生成' : '导入图片' }}</Badge>
              <span v-if="detail.item.favorite" class="text-brand">已收藏</span>
            </div>

            <div v-if="detail.source" class="mt-5 rounded-2xl bg-side/70 p-4">
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-cap font-medium text-ink-3">来源图</p>
                  <p class="truncate text-ui font-medium text-ink">{{ imageTitle(detail.source) }}</p>
                </div>
                <Button type="button" variant="outline" size="sm" @click="openCompare">
                  <ArrowLeftRight class="size-3.5" aria-hidden="true" />对比
                </Button>
              </div>
              <button
                type="button"
                class="mt-3 flex w-full items-center gap-3 rounded-xl bg-paper p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                @click="openImage(detail.source.key)"
              >
                <img :src="detail.source.contentHref" :alt="detail.source.name || '来源图'" class="size-16 shrink-0 rounded-lg object-cover" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-ui text-ink">{{ imageTitle(detail.source) }}</span>
                  <span class="mt-1 block text-meta text-ink-3">{{ fullTime(detail.source) }}</span>
                </span>
                <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
            </div>

            <div v-if="detail.derived.length" class="mt-6">
              <div class="mb-2 flex items-baseline justify-between gap-3">
                <h2 class="text-ui font-semibold text-ink">直接衍生</h2>
                <span class="text-meta text-ink-3">{{ detail.derived.length }} 张</span>
              </div>
              <div class="scroll-sth flex gap-3 overflow-x-auto pb-2">
                <button
                  v-for="child in detail.derived"
                  :key="child.key"
                  type="button"
                  class="w-28 shrink-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  @click="openImage(child.key)"
                >
                  <img :src="child.contentHref" :alt="child.name || '衍生图片'" class="h-28 w-28 rounded-xl bg-side object-cover" />
                  <span class="mt-1 block truncate text-meta text-ink-3">{{ clockText(child, detail.derived) }}</span>
                </button>
              </div>
            </div>

            <div v-if="detail.versions.length > 1" class="mt-6">
              <div class="mb-2 flex items-baseline justify-between gap-3">
                <h2 class="text-ui font-semibold text-ink">全部版本</h2>
                <span class="text-meta text-ink-3">{{ detail.versions.length }} 张</span>
              </div>
              <div class="scroll-sth flex gap-3 overflow-x-auto pb-2">
                <button
                  v-for="version in detail.versions"
                  :key="version.key"
                  type="button"
                  class="w-28 shrink-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  :aria-current="version.key === detail.item.key ? 'true' : undefined"
                  @click="openImage(version.key)"
                >
                  <span class="relative block">
                    <img :src="version.contentHref" :alt="version.name || '版本图片'" class="h-28 w-28 rounded-xl bg-side object-cover" />
                    <span v-if="version.key === detail.item.key" class="absolute inset-0 rounded-xl ring-2 ring-primary ring-offset-2 ring-offset-paper" />
                  </span>
                  <span class="mt-1 block truncate text-meta text-ink-3">{{ clockText(version, detail.versions) }}</span>
                </button>
              </div>
            </div>
          </div>

          <aside class="space-y-5">
            <div v-if="detail.usages.length" class="rounded-2xl bg-side/70 p-4">
              <h2 class="text-ui font-semibold text-ink">作品用途</h2>
              <ul class="mt-2 space-y-2">
                <li v-for="usage in detail.usages" :key="`${usage.projectId}:${usage.kind}`" class="flex items-center justify-between gap-3 text-ui text-ink-2">
                  <span class="min-w-0 truncate">{{ usage.title }}</span>
                  <Badge variant="outline">{{ usage.kind === 'illustration' ? '插图' : '参考' }}</Badge>
                </li>
              </ul>
            </div>

            <div>
              <h2 class="text-ui font-semibold text-ink">相册</h2>
              <div class="mt-2 flex flex-wrap gap-2">
                <Button
                  v-for="album in detail.albums"
                  :key="album.albumId"
                  type="button"
                  variant="secondary"
                  size="sm"
                  class="rounded-full"
                  @click="removeCurrentFromAlbum(album)"
                >
                  {{ album.name }}<X class="size-3" aria-hidden="true" />
                </Button>
                <Button type="button" variant="outline" size="sm" class="rounded-full" @click="openAlbumPicker('detail')">
                  <FolderPlus class="size-3.5" aria-hidden="true" />加入相册
                </Button>
              </div>
              <p v-if="!detail.albums.length" class="mt-2 text-meta text-ink-3">还没有加入相册。</p>
            </div>

            <div class="overflow-hidden rounded-2xl bg-side/70">
              <button
                type="button"
                class="flex min-h-12 w-full items-center gap-2 px-4 text-left text-ui font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                :aria-expanded="infoOpen"
                @click="infoOpen = !infoOpen"
              >
                <Info class="size-4 text-ink-2" aria-hidden="true" />
                <span class="flex-1">详细信息</span>
                <ChevronRight class="size-4 text-ink-3 transition-transform" :class="infoOpen ? 'rotate-90' : ''" aria-hidden="true" />
              </button>
              <div v-if="infoOpen" class="space-y-3 border-t border-line/70 p-4">
                <div v-if="detail.item.prompt">
                  <p class="text-cap font-medium text-ink-3">实际提示词</p>
                  <p class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ detail.item.prompt }}</p>
                  <SaveInspiration :prompt="detail.item.prompt" :image-key="detail.item.key"
                    :image-href="detail.item.contentHref" :source-text="detail.item.sourceText" />
                </div>
                <div v-if="detail.item.sourceText">
                  <p class="text-cap font-medium text-ink-3">来源文字</p>
                  <p class="mt-1 whitespace-pre-wrap break-words text-ui text-ink-2">{{ detail.item.sourceText }}</p>
                </div>
                <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-ui">
                  <dt class="text-ink-3">图片格式</dt><dd>{{ detail.item.contentType.split('/').at(-1)?.toUpperCase() }}</dd>
                  <template v-if="detail.item.method">
                    <dt class="text-ink-3">生图方式</dt><dd>{{ methodLabels[detail.item.method] || detail.item.method }}</dd>
                  </template>
                  <template v-if="detail.item.service">
                    <dt class="text-ink-3">生图通道</dt><dd>{{ detail.item.service === 'comfyui' ? 'ComfyUI' : '模型路由' }}</dd>
                  </template>
                  <template v-for="(value, name) in detail.item.parameters" :key="name">
                    <dt class="break-words text-ink-3">{{ name }}</dt><dd class="break-words">{{ value }}</dd>
                  </template>
                </dl>
              </div>
            </div>

            <Button type="button" class="hidden w-full lg:flex" @click="composeFrom(detail.item.key)">
              <img :src="detail.item.contentHref" alt="" class="size-7 rounded-lg object-cover" />
              继续创作
              <ImageIcon class="size-4" aria-hidden="true" />
            </Button>
          </aside>
        </div>
        <div class="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-line bg-paper px-4 py-3 lg:hidden">
          <Button type="button" class="w-full" @click="composeFrom(detail.item.key)">
            <img :src="detail.item.contentHref" alt="" class="size-7 rounded-lg object-cover" />
            继续创作
            <ImageIcon class="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
    </Transition>

    <Dialog v-model:open="ideasOpen">
      <DialogContent
        :show-close-button="false"
        class="mobile-sheet flex max-h-[82dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-md md:rounded-2xl md:border md:border-line"
        @touchstart.passive="ideasSheetDrag.onTouchStart"
        @touchmove="ideasSheetDrag.onTouchMove"
        @touchend="ideasSheetDrag.onTouchEnd()"
        @touchcancel="ideasSheetDrag.onTouchCancel"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">最近构思</DialogTitle>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭最近构思" @click="ideasOpen = false">
              <X class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <DialogDescription v-if="!ideas.length" class="px-4 py-6 text-center text-ui text-ink-3">写下第一条感想后，可以在这里继续对话。</DialogDescription>
        <DialogDescription v-else class="sr-only">选择一条历史构思继续对话。</DialogDescription>
        <div v-if="ideas.length" class="scroll-sth min-h-0 overflow-y-auto overscroll-contain p-4">
          <div class="ios-group ios-list [--ios-divider-inset:1rem]">
            <button
              v-for="idea in ideas"
              :key="idea.branchId"
              type="button"
              class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition active:bg-chip hover:bg-sel-side"
              @click="ideasOpen = false; navigate('/gallery?compose=&branch=' + encodeURIComponent(idea.branchId))"
            >
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ idea.title }}</span>
              <span class="shrink-0 text-meta tabular-nums text-ink-3">{{ new Date(idea.updatedAt).toLocaleDateString() }}</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog v-model:open="albumDialogOpen">
      <DialogContent
        :show-close-button="false"
        class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-lg md:rounded-2xl md:border md:border-line"
        @touchstart.passive="albumSheetDrag.onTouchStart"
        @touchmove="albumSheetDrag.onTouchMove"
        @touchend="albumSheetDrag.onTouchEnd()"
        @touchcancel="albumSheetDrag.onTouchCancel"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">相册</DialogTitle>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭相册" @click="albumDialogOpen = false">
              <X class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div class="scroll-sth min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4">
          <DialogDescription class="px-1 text-meta text-ink-3">一张图片可以加入多个相册；移出相册不会删除图片。</DialogDescription>
          <form class="flex gap-2" @submit.prevent="createNewAlbum">
            <Input v-model="newAlbumName" maxlength="80" placeholder="新相册名称" aria-label="新相册名称" class="rounded-full bg-chip border-0 px-4" />
            <Button type="submit" class="shrink-0 rounded-full px-4" :disabled="busy || !newAlbumName.trim()">
              <Plus class="size-4" aria-hidden="true" />新建
            </Button>
          </form>
          <div v-if="albums.length" class="ios-group ios-list [--ios-divider-inset:2.75rem]">
            <div v-for="album in albums" :key="album.albumId" class="flex min-h-12 items-center gap-1 px-2 py-1">
              <template v-if="editingAlbumId === album.albumId">
                <Input
                  v-model="editingAlbumName"
                  maxlength="80"
                  class="flex-1 border-0 bg-chip rounded-lg"
                  :aria-label="`重命名 ${album.name}`"
                  @keydown.enter.prevent="saveRenameAlbum(album)"
                  @keydown.escape.prevent="cancelRenameAlbum"
                />
                <Button type="button" variant="ghost" size="icon" class="rounded-full" aria-label="保存相册名称" :disabled="busy" @click="saveRenameAlbum(album)">
                  <Check class="size-4" aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" size="icon" class="rounded-full" aria-label="取消重命名" @click="cancelRenameAlbum">
                  <X class="size-4" aria-hidden="true" />
                </Button>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 text-left transition active:bg-chip"
                  @click="selectAlbum(album.albumId)"
                >
                  <Folder class="size-4.5 shrink-0 text-ink-3" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ album.name }}</span>
                  <span class="rounded-full bg-chip px-2 py-0.5 text-cap tabular-nums text-ink-3">{{ album.itemCount }}</span>
                </button>
                <Button type="button" variant="ghost" size="icon" class="rounded-full text-ink-2" :aria-label="`重命名 ${album.name}`" @click="startRenameAlbum(album)">
                  <Pencil class="size-4" aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" size="icon" class="rounded-full text-ink-2" :aria-label="`删除 ${album.name}`" @click="askDeleteAlbum(album)">
                  <Trash2 class="size-4" aria-hidden="true" />
                </Button>
              </template>
            </div>
          </div>
          <p v-else class="ios-group px-4 py-5 text-center text-ui text-ink-3">还没有相册，先创建一个。</p>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog v-model:open="albumPickerOpen">
      <DialogContent
        :show-close-button="false"
        class="mobile-sheet flex max-h-[82dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-md md:rounded-2xl md:border md:border-line"
        @touchstart.passive="albumPickerSheetDrag.onTouchStart"
        @touchmove="albumPickerSheetDrag.onTouchMove"
        @touchend="albumPickerSheetDrag.onTouchEnd()"
        @touchcancel="albumPickerSheetDrag.onTouchCancel"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
            <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">加入相册</DialogTitle>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭加入相册" @click="albumPickerOpen = false">
              <X class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div class="scroll-sth min-h-0 space-y-3 overflow-y-auto overscroll-contain p-4">
          <DialogDescription class="px-1 text-meta text-ink-3">选择要加入的相册，可一次选择多个。</DialogDescription>
          <div class="ios-group ios-list [--ios-divider-inset:2.75rem]">
            <button
              v-for="album in albums"
              :key="album.albumId"
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition active:bg-chip"
              :class="albumPickerSelected.includes(album.albumId) && 'bg-accent-brand-soft/45'"
              :aria-pressed="albumPickerSelected.includes(album.albumId)"
              @click="toggleAlbumPick(album.albumId)"
            >
              <Folder class="size-4.5 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ album.name }}</span>
              <span class="rounded-full bg-chip px-2 py-0.5 text-cap tabular-nums text-ink-3">{{ album.itemCount }}</span>
              <span
                v-if="albumPickerSelected.includes(album.albumId)"
                class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                aria-hidden="true"
              >
                <Check class="size-3.5 stroke-[2.5]" />
              </span>
              <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div class="flex shrink-0 gap-2 border-t border-line px-4 py-3">
          <Button type="button" variant="outline" class="h-11 flex-1 rounded-full" @click="albumPickerOpen = false">取消</Button>
          <Button type="button" class="h-11 flex-1 rounded-full" :disabled="busy || !albumPickerSelected.length" @click="applyAlbumPicker">加入</Button>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog :open="Boolean(trashTarget)" @update:open="value => { if (!value) trashTarget = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>移入回收站？</AlertDialogTitle>
          <AlertDialogDescription>
            将移动 {{ trashTarget?.items.length ?? 0 }} 张图片。图片可从回收站恢复，已有作品仍能读取引用版本。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div v-if="trashUsages.length" class="rounded-xl bg-side p-3">
          <p class="text-cap font-medium text-ink-3">作品引用</p>
          <ul class="mt-1 space-y-1 text-ui text-ink-2">
            <li v-for="usage in trashUsages" :key="`${usage.projectId}:${usage.kind}`">
              {{ usage.title }} · {{ usage.kind === 'illustration' ? '插图' : '参考' }}
            </li>
          </ul>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction class="bg-destructive text-destructive-foreground hover:bg-destructive/90" @click="confirmTrash">
            移入回收站
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog :open="Boolean(albumDeleteTarget)" @update:open="value => { if (!value) albumDeleteTarget = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除相册？</AlertDialogTitle>
          <AlertDialogDescription>
            将删除相册「{{ albumDeleteTarget?.name }}」及其成员关系，不会删除相册中的图片。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction class="bg-destructive text-destructive-foreground hover:bg-destructive/90" @click="confirmDeleteAlbum">
            删除相册
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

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
