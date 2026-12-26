<script setup lang="ts">
// 作品页「素材画廊」标签（PRODUCT.md）：按作品隔离状态，承接素材检索、归属筛选、上传、大图预览、设封面与审阅。
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ChevronDownIcon as ChevronDown, ArrowsPointingOutIcon as Maximize2, MagnifyingGlassIcon as Search, PhotoIcon, MusicalNoteIcon as Music2, ArrowUpTrayIcon as Upload } from '@/components/icons'
import { AtelierActionSheet, AtelierSegmented, type ActionSheetItem } from '@/components/atelier'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { ASSET_ACCEPT, assetContentHref, uploadAssetFile, type AssetKind, type AssetMetadata } from '../api/assets'
import { callOperation, describe } from '../api/invoke'
import { getProjectInventory, getWorkspaceAssets } from '../api/query-cache'
import type { InventoryAssetOwner, ProjectInventory, ProvenanceEvent, ProvenanceState, ReviewStatus } from '../api/provenance-types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import ProvenanceBadge from '../components/ProvenanceBadge.vue'
import { formatRelativeTime } from '../lib/time'
import { useRouter } from '../navigation/context'
import { workbenchHref } from '../router'
import { chooseCover } from './reading'

type MediaFilter = 'all' | 'image' | 'audio' | 'master'
type SourceFilter = 'all' | 'unseen_ai' | 'human_draft' | 'co_authored' | 'discuss'
interface GalleryItem {
  assetId: string
  kind: 'image' | 'audio'
  name: string
  contentType: string
  byteLength?: number
  href: string
  ownerLabel: string
  ownerKind: 'world' | 'character' | 'entity' | 'library'
  ownerId?: string
  owners: InventoryAssetOwner[]
  isMaster: boolean
  provenance: ProvenanceState | null
}

const props = defineProps<{ projectId: string }>()
const { navigate } = useRouter()

const mediaFilters: { key: MediaFilter; label: string }[] = [
  { key: 'all', label: '全部媒体' },
  { key: 'image', label: '视觉图片' },
  { key: 'audio', label: '音频参考' },
  { key: 'master', label: '世界母图' },
]
const sourceFilters: { value: SourceFilter; label: string }[] = [
  { value: 'all', label: '全部来源' },
  { value: 'unseen_ai', label: 'AI 新写' },
  { value: 'human_draft', label: '我改过' },
  { value: 'co_authored', label: '共同修订' },
  { value: 'discuss', label: '待讨论' },
]

const state = reactive({
  loading: false,
  error: '',
  inventory: null as ProjectInventory | null,
  assets: [] as AssetMetadata[],
  provenanceById: {} as Record<string, ProvenanceState>,
  events: [] as ProvenanceEvent[],
})

const mediaFilter = ref<MediaFilter>('all')
const sourceFilter = ref<SourceFilter>('all')
const search = ref('')
const scopeOptions = [
  { value: 'all', label: '所有归属' },
  { value: 'project', label: '本作品' },
  { value: 'pool', label: '公共池' },
  { value: 'character', label: '人物参考' },
  { value: 'entity', label: '地点与物品' },
] as const

const scope = ref('all')
const sourceSheetOpen = ref(false)
const sourceSheetItems = computed<ActionSheetItem[]>(() =>
  sourceFilters.map(filter => ({ id: filter.value, label: filter.label, active: sourceFilter.value === filter.value })),
)
const hasFilters = computed(() => scope.value !== 'all' || !!search.value.trim() || mediaFilter.value !== 'all' || sourceFilter.value !== 'all')

function clearFilters() {
  search.value = ''
  scope.value = 'all'
  mediaFilter.value = 'all'
  sourceFilter.value = 'all'
}

const scopeSheetOpen = ref(false)
const mediaSheetOpen = ref(false)
const scopeSheetItems = computed<ActionSheetItem[]>(() =>
  scopeOptions.map(opt => ({ id: opt.value, label: opt.label, active: scope.value === opt.value })),
)
const mediaSheetItems = computed<ActionSheetItem[]>(() =>
  mediaFilters.map(filter => ({ id: filter.key, label: filter.label, active: mediaFilter.value === filter.key })),
)
const activeAssetId = ref('')
const reviewNote = ref('')
const reviewBusy = ref(false)
const reviewError = ref('')
const reviewMessage = ref('')

const fileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const uploadMessage = ref('')
const uploadErrors = ref<string[]>([])
const dragDepth = ref(0)
const failedImages = ref(new Set<string>())
const failedAudio = ref(new Set<string>())
const accept = `${ASSET_ACCEPT.image},${ASSET_ACCEPT.audio}`

let loadTicket = 0
let disposed = false

async function loadGallery(projectId: string) {
  const ticket = ++loadTicket
  state.loading = true
  state.error = ''
  try {
    const [inventory, assets, activity] = await Promise.all([
      getProjectInventory(projectId),
      getWorkspaceAssets(),
      callOperation('provenance.activity.list', { projectId, limit: 100 }),
    ])
    if (disposed || ticket !== loadTicket || props.projectId !== projectId) return
    state.inventory = inventory
    state.assets = assets
    const provMap: Record<string, ProvenanceState> = {}
    for (const s of activity.states) {
      if (s.resourceKind === 'asset') provMap[s.resourceId] = s
    }
    state.provenanceById = provMap
    state.events = activity.events.filter(e => e.resourceKind === 'asset')
  } catch (error) {
    if (disposed || ticket !== loadTicket || props.projectId !== projectId) return
    state.error = describe(error)
  } finally {
    if (!disposed && ticket === loadTicket && props.projectId === projectId) state.loading = false
  }
}

watch(
  () => props.projectId,
  id => {
    loadTicket++
    state.inventory = null
    state.assets = []
    state.provenanceById = {}
    state.events = []
    state.error = ''
    activeAssetId.value = ''
    scope.value = 'all'
    search.value = ''
    mediaFilter.value = 'all'
    sourceFilter.value = 'all'
    dragDepth.value = 0
    uploadMessage.value = ''
    uploadErrors.value = []
    failedImages.value.clear()
    failedAudio.value.clear()
    if (id) void loadGallery(id)
  },
  { immediate: true, flush: 'sync' },
)

onBeforeUnmount(() => {
  disposed = true
  loadTicket++
})

function matchesSource(prov: ProvenanceState | null, filter: SourceFilter): boolean {
  if (filter === 'all') return true
  if (!prov) return false
  return filter === 'co_authored' ? prov.coAuthored : prov.reviewStatus === filter
}

const projectAssetIds = computed(() => new Set((state.inventory?.assets ?? []).map(a => a.assetId)))

const allItems = computed<GalleryItem[]>(() => {
  const byId = new Map<string, GalleryItem>()
  const metaMap = new Map(state.assets.map(a => [a.assetId, a]))
  for (const inv of state.inventory?.assets ?? []) {
    const meta = metaMap.get(inv.assetId)
    const isMaster = inv.owners.some(o => o.kind === 'world')
    const primaryOwner = inv.owners.find(o => o.kind === 'world') ?? inv.owners[0]
    const ownerKind: GalleryItem['ownerKind'] =
      primaryOwner?.kind === 'world'
        ? 'world'
        : primaryOwner?.kind === 'character'
          ? 'character'
          : primaryOwner?.kind === 'entity'
            ? 'entity'
            : 'library'
    byId.set(inv.assetId, {
      assetId: inv.assetId,
      kind: inv.kind === 'audio' ? 'audio' : 'image',
      name: inv.name || meta?.name || (inv.kind === 'audio' ? '声音参考' : '参考图'),
      contentType: inv.contentType || meta?.contentType || '',
      byteLength: meta?.byteLength,
      href: inv.href || assetContentHref(inv.assetId),
      ownerLabel: isMaster ? '主视觉母图' : primaryOwner?.label || '本作品',
      ownerKind,
      ownerId: primaryOwner?.id,
      owners: inv.owners,
      isMaster,
      provenance: state.provenanceById[inv.assetId] ?? null,
    })
  }
  for (const asset of state.assets) {
    if (byId.has(asset.assetId)) continue
    byId.set(asset.assetId, {
      assetId: asset.assetId,
      kind: asset.kind,
      name: asset.name || (asset.kind === 'image' ? '参考图' : '声音参考'),
      contentType: asset.contentType,
      byteLength: asset.byteLength,
      href: asset.href || assetContentHref(asset.assetId),
      ownerLabel: '素材库',
      ownerKind: 'library',
      owners: [],
      isMaster: false,
      provenance: state.provenanceById[asset.assetId] ?? null,
    })
  }
  return [...byId.values()]
})

const items = computed(() => {
  const needle = search.value.trim().toLocaleLowerCase()
  return allItems.value.filter(item => {
    if (!matchesSource(item.provenance, sourceFilter.value)) return false
    if (scope.value === 'project' && !projectAssetIds.value.has(item.assetId)) return false
    if (scope.value === 'pool' && projectAssetIds.value.has(item.assetId)) return false
    if ((scope.value === 'character' || scope.value === 'entity') && item.ownerKind !== scope.value) return false
    if (needle && ![item.name, item.ownerLabel].some(v => v.toLocaleLowerCase().includes(needle))) return false
    if (mediaFilter.value === 'master') return item.isMaster
    if (mediaFilter.value !== 'all' && item.kind !== mediaFilter.value) return false
    return true
  })
})

const images = computed(() => items.value.filter(item => item.kind === 'image'))
const activeItem = computed(() => allItems.value.find(item => item.assetId === activeAssetId.value))
const lightboxOpen = computed({
  get: () => !!activeItem.value,
  set: open => { if (!open) activeAssetId.value = '' },
})
const activeEvents = computed(() => state.events.filter(e => e.resourceId === activeAssetId.value))

const projectItemCount = computed(() => state.inventory?.counts.projectAssets ?? projectAssetIds.value.size)
const poolItemCount = computed(() => state.inventory?.counts.workspaceAssets ?? Math.max(0, allItems.value.length - projectItemCount.value))
const canUpload = computed(() => !!props.projectId && !uploading.value)

function openLightbox(assetId: string) {
  activeAssetId.value = assetId
  reviewNote.value = state.provenanceById[assetId]?.reviewNote ?? ''
  reviewError.value = ''
  reviewMessage.value = ''
}

function slide(offset: number) {
  const list = images.value
  if (!list.length) return
  const index = list.findIndex(item => item.assetId === activeAssetId.value)
  const nextId = list[(index + offset + list.length) % list.length]?.assetId ?? ''
  if (nextId) openLightbox(nextId)
}

function makeCover(assetId: string) {
  if (!props.projectId || !assetId) return
  chooseCover(props.projectId, assetId)
  uploadMessage.value = '已设为本浏览器的作品封面。'
  activeAssetId.value = ''
}

async function submitReview(status: ReviewStatus) {
  const asset = activeItem.value
  if (!asset || reviewBusy.value) return
  const projectId = props.projectId
  reviewBusy.value = true
  reviewError.value = ''
  reviewMessage.value = ''
  try {
    const updated = await callOperation(
      'provenance.review.set',
      {
        projectId,
        resourceKind: 'asset',
        resourceId: asset.assetId,
        status,
        note: reviewNote.value.trim(),
      },
      { write: true },
    )
    if (disposed || props.projectId !== projectId) return
    state.provenanceById[asset.assetId] = updated
    reviewMessage.value = status === 'discuss' ? '已标记为待讨论。' : '已标记为已阅。'
  } catch (error) {
    if (!disposed && props.projectId === projectId) reviewError.value = describe(error)
  } finally {
    if (!disposed && props.projectId === projectId) reviewBusy.value = false
  }
}

function fileKind(file: File): AssetKind | undefined {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('audio/')) return 'audio'
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (extension && ASSET_ACCEPT.image.split(',').includes(`.${extension}`)) return 'image'
  if (extension && ASSET_ACCEPT.audio.split(',').includes(`.${extension}`)) return 'audio'
  return undefined
}

async function uploadFiles(files: File[]) {
  if (!canUpload.value || !files.length) return
  const projectId = props.projectId
  const ticket = loadTicket
  const active = () => !disposed && loadTicket === ticket && props.projectId === projectId
  uploading.value = true
  uploadErrors.value = []
  uploadMessage.value = ''
  let uploaded = 0
  try {
    for (const [index, file] of files.entries()) {
      if (!active()) break
      uploadMessage.value = `正在上传 ${index + 1} / ${files.length}：${file.name}`
      const kind = fileKind(file)
      if (!kind) {
        uploadErrors.value.push(`${file.name}：请选择 PNG、JPEG、GIF、WebP 图片或 WAV、MP3、OGG、FLAC 音频。`)
        continue
      }
      try {
        await uploadAssetFile(file, kind)
        uploaded++
      } catch (error) {
        if (active()) uploadErrors.value.push(`${file.name}：${error instanceof Error ? error.message : '上传暂未完成，请稍后重试。'}`)
      }
    }
    if (active()) await loadGallery(projectId)
    if (active()) {
      uploadMessage.value = uploaded
        ? `已上传 ${uploaded} 个文件。${sourceFilter.value !== 'all' || mediaFilter.value === 'master' ? '如未显示，可切换到「全部来源」和「全部媒体」。' : ''}`
        : ''
    }
  } finally {
    uploading.value = false
  }
}

function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  void uploadFiles(files)
}

function dragEnter(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files') && canUpload.value) dragDepth.value++
}
function dragOver(event: DragEvent) {
  if (event.dataTransfer) event.dataTransfer.dropEffect = canUpload.value ? 'copy' : 'none'
}
function dropFiles(event: DragEvent) {
  dragDepth.value = 0
  void uploadFiles(Array.from(event.dataTransfer?.files ?? []))
}
function openOwner(owner: InventoryAssetOwner) {
  if (!owner.id || (owner.kind !== 'character' && owner.kind !== 'entity')) return
  activeAssetId.value = ''
  navigate(workbenchHref(props.projectId, 'cast', { resourceKind: owner.kind, resourceId: owner.id }))
}
</script>

<template>
  <section
    data-gallery-step
    aria-labelledby="gallery-step-title"
    class="relative min-w-0 space-y-3 md:space-y-5"
    @dragenter.prevent="dragEnter"
    @dragover.prevent="dragOver"
    @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)"
    @drop.prevent="dropFiles"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3 max-md:w-full max-md:justify-end">
        <h2 id="gallery-step-title" class="page-title text-ink max-md:sr-only">素材画廊</h2>
        <p v-if="allItems.length" class="mr-auto text-row font-semibold tabular-nums md:hidden">{{ items.length }} 项素材</p>
        <Button
          type="button"
          variant="default"
          size="sm"
          class="min-h-11 rounded-lg px-4 text-ui sm:min-h-8"
          :disabled="!canUpload"
          :aria-busy="uploading"
          @click="fileInput?.click()"
        >
          <Upload class="size-3.5" aria-hidden="true" />{{ uploading ? '正在上传…' : '上传素材' }}
        </Button>
      </div>
      <AtelierSegmented
        v-if="STUDIO_SHELL.desktop && (allItems.length || hasFilters)"
        v-model="sourceFilter"
        :options="sourceFilters"
        aria-label="按修改来源筛选"
        size="xs"
      />
    </div>

    <div v-if="dragDepth > 0" class="rounded-2xl border-2 border-dashed border-accent-brand bg-accent-brand-soft px-5 py-6 text-center text-ui font-medium text-accent-brand">
      松开即可上传图片或音频到工作区
    </div>

    <div v-if="state.error" role="alert" class="flex flex-wrap items-center gap-2">
      <p class="text-ui text-brand">{{ state.error }}</p>
      <Button type="button" variant="ghost" class="min-h-11 rounded-full sm:min-h-9" @click="loadGallery(projectId)">重新读取</Button>
    </div>

    <div v-if="allItems.length || hasFilters" class="grid grid-cols-3 items-center gap-2 md:flex md:flex-wrap">
      <label class="relative col-span-full min-w-0 md:flex-1 md:basis-52">
        <Search class="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <Input v-model="search" type="search" class="min-h-11 rounded-xl pl-10 text-field md:min-h-9 md:rounded-lg md:text-ui" placeholder="搜索素材名、人物或地点" aria-label="搜索画廊" />
      </label>
      <Button v-if="!STUDIO_SHELL.desktop" type="button" variant="outline" size="sm"
        class="min-h-11 min-w-0 justify-between gap-1 rounded-xl text-ui font-normal has-[>svg]:px-2"
        :class="sourceFilter !== 'all' && 'bg-accent-brand-soft text-accent-brand'"
        aria-label="按修改来源筛选" aria-haspopup="dialog" :aria-expanded="sourceSheetOpen" @click="sourceSheetOpen = true">
        <span class="truncate">{{ sourceFilter === 'all' ? '来源' : sourceFilters.find(filter => filter.value === sourceFilter)?.label }}</span>
        <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
      </Button>
      <DropdownMenu v-if="STUDIO_SHELL.desktop" :modal="false">
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="outline" size="sm" class="min-h-9 justify-between gap-2 rounded-lg bg-paper px-3 text-ui font-normal text-ink" aria-label="素材归属">
            <span>{{ scopeOptions.find(opt => opt.value === scope)?.label ?? '所有归属' }}</span>
            <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="bg-paper">
          <DropdownMenuRadioGroup v-model="scope" aria-label="素材归属">
            <DropdownMenuRadioItem v-for="opt in scopeOptions" :key="opt.value" :value="opt.value" class="min-h-9 text-ui">{{ opt.label }}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-else type="button" variant="outline" size="sm" class="min-h-11 min-w-0 justify-between gap-1 rounded-xl text-ui font-normal has-[>svg]:px-2"
        :class="scope !== 'all' && 'bg-accent-brand-soft text-accent-brand'" aria-label="素材归属" aria-haspopup="dialog" :aria-expanded="scopeSheetOpen" @click="scopeSheetOpen = true">
        <span class="truncate">{{ scope === 'all' ? '归属' : scopeOptions.find(opt => opt.value === scope)?.label }}</span>
        <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
      </Button>
      <DropdownMenu v-if="STUDIO_SHELL.desktop" :modal="false">
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="outline" size="sm" class="min-h-9 justify-between gap-2 rounded-lg bg-paper px-3 text-ui font-normal text-ink" aria-label="筛选媒体类型">
            <span>{{ mediaFilters.find(filter => filter.key === mediaFilter)?.label }} · 本作品 {{ projectItemCount }} / 公共池 {{ poolItemCount }}</span>
            <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="bg-paper">
          <DropdownMenuRadioGroup v-model="mediaFilter">
            <DropdownMenuRadioItem v-for="filter in mediaFilters" :key="filter.key" :value="filter.key" class="min-h-9 text-ui">{{ filter.label }}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-else type="button" variant="outline" size="sm" class="min-h-11 min-w-0 justify-between gap-1 rounded-xl text-ui font-normal has-[>svg]:px-2"
        :class="mediaFilter !== 'all' && 'bg-accent-brand-soft text-accent-brand'" aria-label="筛选媒体类型" aria-haspopup="dialog" :aria-expanded="mediaSheetOpen" @click="mediaSheetOpen = true">
        <span class="truncate">{{ mediaFilter === 'all' ? '媒体' : mediaFilters.find(filter => filter.key === mediaFilter)?.label }}</span>
        <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
      </Button>
      <span class="hidden text-meta tabular-nums text-ink-3 md:inline">{{ items.length }} 项</span>
    </div>

    <!-- 统一 Lightbox 大图预览与素材审阅弹窗 -->
    <Dialog v-model:open="lightboxOpen">
      <DialogContent class="max-h-[94dvh] overflow-y-auto bg-paper sm:max-w-4xl" @keydown.left.prevent="slide(-1)" @keydown.right.prevent="slide(1)">
        <template v-if="activeItem">
          <DialogTitle class="break-words pr-8">{{ activeItem.name }}</DialogTitle>
          <DialogDescription>
            {{ activeItem.ownerLabel }}
            <template v-if="activeItem.kind === 'image' && images.length"> · {{ Math.max(1, images.findIndex(i => i.assetId === activeAssetId) + 1) }} / {{ images.length }}</template>
            <template v-if="activeItem.contentType"> · {{ activeItem.contentType }}</template>
          </DialogDescription>
          <img v-if="activeItem.kind === 'image'" :src="activeItem.href" :alt="activeItem.name" data-pinch-zoom class="max-h-[54dvh] w-full rounded-xl bg-side object-contain" />
          <audio v-else controls preload="metadata" :src="activeItem.href" class="w-full" />
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <Button v-if="activeItem.kind === 'image' && images.length > 1" variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="slide(-1)">上一张</Button>
              <Button v-if="activeItem.kind === 'image' && images.length > 1" variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="slide(1)">下一张</Button>
              <Button v-if="activeItem.kind === 'image'" variant="default" size="sm" class="min-h-11 rounded-full px-4 sm:min-h-8" @click="makeCover(activeItem.assetId)">设为封面</Button>
            </div>
            <ProvenanceBadge :state="activeItem.provenance" :compact="false" />
          </div>
          <div v-if="activeItem.owners.length" class="flex flex-wrap items-center gap-2 text-ui text-ink-2">
            <span>关联：</span>
            <template v-for="(owner, i) in activeItem.owners" :key="i">
              <Button v-if="owner.id && (owner.kind === 'character' || owner.kind === 'entity')" variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="openOwner(owner)">{{ owner.label }}</Button>
              <span v-else>{{ owner.label }}</span>
            </template>
          </div>
          <section class="space-y-2 border-t border-line pt-4">
            <label for="gallery-review-note" class="block text-meta font-medium text-ink-2">审阅与备注</label>
            <Textarea id="gallery-review-note" v-model="reviewNote" rows="2" class="rounded-lg text-base sm:text-ui" placeholder="可选审阅意见，退回讨论时留给助手查看" />
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" :disabled="reviewBusy" @click="submitReview('discuss')">标记待讨论</Button>
              <Button type="button" size="sm" class="min-h-11 rounded-full px-4 sm:min-h-8" :disabled="reviewBusy" @click="submitReview('reviewed')">标记已阅</Button>
            </div>
            <p v-if="reviewError" role="alert" class="text-ui text-brand">{{ reviewError }}</p>
            <p v-else-if="reviewMessage" role="status" class="text-ui text-ink-2">{{ reviewMessage }}</p>
          </section>
          <ul v-if="activeEvents.length" class="divide-y divide-line border-t border-line pt-2 text-meta text-ink-2">
            <li v-for="ev in activeEvents" :key="ev.eventId" class="py-2">
              <p class="text-ink">{{ ev.summary }}</p>
              <p>{{ ev.actorLabel }} · {{ formatRelativeTime(ev.createdAt) }}</p>
            </li>
          </ul>
        </template>
      </DialogContent>
    </Dialog>

    <input ref="fileInput" type="file" multiple :accept="accept" class="hidden" tabindex="-1" aria-label="选择图片或音频" :disabled="!canUpload" @change="selectFiles" />
    <p role="status" class="break-words text-ui text-ink-2" :class="uploadMessage ? '' : 'sr-only'">{{ uploadMessage }}</p>
    <ul v-if="uploadErrors.length" role="alert" class="space-y-1 text-ui text-brand">
      <li v-for="(message, index) in uploadErrors" :key="index" class="break-words">{{ message }}</li>
    </ul>

    <div v-if="!items.length" class="workspace-empty">
      <PhotoIcon aria-hidden="true" />
      <p class="text-head font-semibold text-ink">
        {{ state.loading ? '正在整理素材…' : state.error ? '部分素材暂未加载' : hasFilters ? '没有符合条件的素材' : '还没有图片或音频' }}
      </p>
      <Button v-if="!state.loading && hasFilters" variant="outline" class="min-h-11 rounded-xl" @click="clearFilters">清除筛选</Button>
      <p v-else-if="!state.loading && !state.error" class="text-ui text-ink-2">参考图和音频每个文件最大 8 MiB。</p>
    </div>

    <ul v-else role="list" class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="item in items" :key="item.assetId" class="group min-w-0 overflow-hidden rounded-xl border border-line bg-paper transition duration-200 hover:border-ink/20 hover:shadow-sm motion-reduce:transition-none">
        <Button
          v-if="item.kind === 'image'"
          type="button"
          variant="ghost"
          class="block h-auto w-full min-w-0 overflow-hidden rounded-none p-0 text-left whitespace-normal hover:bg-transparent focus-visible:ring-inset sm:h-auto coarse:h-auto"
          :aria-label="`查看素材：${item.name}`"
          @click="openLightbox(item.assetId)"
        >
          <span class="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-side">
            <img v-if="!failedImages.has(item.assetId)" :src="item.href" :alt="item.name" width="800" height="600" loading="lazy" decoding="async" class="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:group-hover:scale-100" @error="failedImages.add(item.assetId)" />
            <span v-else class="px-5 text-center text-meta font-normal text-ink-2">图片暂未加载，点开查看素材详情</span>
            <span aria-hidden="true" class="atelier-pill pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-cap font-medium text-ink opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <Maximize2 class="size-3" />查看
            </span>
          </span>
          <span class="block space-y-2 p-4">
            <span class="flex min-w-0 items-baseline justify-between gap-2">
              <span class="min-w-0 truncate text-ui font-medium text-ink">{{ item.name }}</span>
              <span class="max-w-28 shrink-0 truncate text-meta font-normal text-ink-2">{{ item.ownerLabel }}</span>
            </span>
            <ProvenanceBadge :state="item.provenance" compact hide-legacy />
          </span>
        </Button>
        <template v-else>
          <Button
            type="button"
            variant="ghost"
            class="flex h-auto w-full min-w-0 flex-col items-start gap-5 rounded-none p-4 text-left whitespace-normal focus-visible:ring-inset sm:h-auto coarse:h-auto"
            :aria-label="`查看素材：${item.name}`"
            @click="openLightbox(item.assetId)"
          >
            <Music2 class="size-6 text-ink-3" aria-hidden="true" />
            <span class="block w-full min-w-0 space-y-2">
              <span class="flex min-w-0 items-baseline justify-between gap-2">
                <span class="min-w-0 truncate text-ui font-medium text-ink">{{ item.name }}</span>
                <span class="max-w-28 shrink-0 truncate text-meta font-normal text-ink-2">{{ item.ownerLabel }}</span>
              </span>
              <ProvenanceBadge :state="item.provenance" compact hide-legacy />
            </span>
          </Button>
          <div class="px-4 pb-4">
            <audio controls preload="metadata" :src="item.href" :aria-label="`播放音频：${item.name}`" class="w-full min-w-0" @error="failedAudio.add(item.assetId)">浏览器暂不支持音频播放。</audio>
            <p v-if="failedAudio.has(item.assetId)" class="mt-2 text-meta text-ink-2">音频暂时无法播放，可点开素材查看详情。</p>
          </div>
        </template>
      </li>
    </ul>

    <AtelierActionSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="sourceSheetOpen"
      title="修改来源"
      :items="sourceSheetItems"
      @select="sourceFilter = $event as SourceFilter"
    />
    <AtelierActionSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="scopeSheetOpen"
      title="素材归属"
      :items="scopeSheetItems"
      @select="scope = $event"
    />
    <AtelierActionSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="mediaSheetOpen"
      title="媒体类型"
      :items="mediaSheetItems"
      @select="mediaFilter = $event as MediaFilter"
    />
  </section>
</template>
