<script setup lang="ts">
// 作品页「素材画廊」标签（PRODUCT.md）：按作品隔离状态，承接素材检索、归属筛选、上传、大图预览、设封面与审阅。
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ChevronDown, Music2, Upload } from '@lucide/vue'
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
const scope = ref('all')
const previewId = ref('')
const inspectedId = ref('')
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
    previewId.value = ''
    inspectedId.value = ''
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
const preview = computed(() => images.value.find(item => item.assetId === previewId.value))
const previewOpen = computed({ get: () => !!preview.value, set: open => { if (!open) previewId.value = '' } })

const inspected = computed(() => allItems.value.find(item => item.assetId === inspectedId.value))
const inspectorOpen = computed({ get: () => !!inspected.value, set: open => { if (!open) inspectedId.value = '' } })
const inspectedEvents = computed(() => state.events.filter(e => e.resourceId === inspectedId.value))

const projectItemCount = computed(() => state.inventory?.counts.projectAssets ?? projectAssetIds.value.size)
const poolItemCount = computed(() => state.inventory?.counts.workspaceAssets ?? Math.max(0, allItems.value.length - projectItemCount.value))
const canUpload = computed(() => !!props.projectId && !uploading.value)

function openInspector(assetId: string) {
  inspectedId.value = assetId
  reviewNote.value = state.provenanceById[assetId]?.reviewNote ?? ''
  reviewError.value = ''
  reviewMessage.value = ''
}

function slide(offset: number) {
  const list = images.value
  if (!list.length) return
  const index = list.findIndex(item => item.assetId === previewId.value)
  previewId.value = list[(index + offset + list.length) % list.length]?.assetId ?? ''
}

function makeCover(assetId: string) {
  if (!props.projectId || !assetId) return
  chooseCover(props.projectId, assetId)
  uploadMessage.value = '已设为本浏览器的作品封面。'
  previewId.value = ''
  inspectedId.value = ''
}

async function submitReview(status: ReviewStatus) {
  const asset = inspected.value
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
  previewId.value = ''
  inspectedId.value = ''
  navigate(workbenchHref(props.projectId, 'cast', { resourceKind: owner.kind, resourceId: owner.id }))
}
</script>

<template>
  <section
    data-gallery-step
    aria-labelledby="gallery-step-title"
    class="min-w-0 space-y-5"
    @dragenter.prevent="dragEnter"
    @dragover.prevent="dragOver"
    @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)"
    @drop.prevent="dropFiles"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="gallery-step-title" class="text-head font-semibold text-ink">素材画廊</h2>
      <div role="group" aria-label="按修改来源筛选" class="atelier-seg flex flex-wrap gap-0.5">
        <Button
          v-for="filter in sourceFilters"
          :key="filter.value"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-lg px-3 text-meta font-medium md:min-h-7"
          :class="sourceFilter === filter.value ? 'bg-paper text-ink shadow-xs' : 'text-ink-2 hover:bg-transparent'"
          :aria-pressed="sourceFilter === filter.value"
          @click="sourceFilter = filter.value"
        >
          {{ filter.label }}
        </Button>
      </div>
    </div>

    <div v-if="state.error" role="alert" class="flex flex-wrap items-center gap-2">
      <p class="text-ui text-brand">{{ state.error }}</p>
      <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="loadGallery(projectId)">重新读取</Button>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Input v-model="search" type="search" class="min-h-11 min-w-0 rounded-xl bg-paper text-base sm:max-w-xs sm:text-ui" placeholder="搜索素材名、人物或地点" aria-label="搜索画廊" />
      <select v-model="scope" class="h-11 rounded-xl border border-line bg-paper px-3 text-base sm:h-10 sm:text-ui" aria-label="素材归属">
        <option value="all">所有归属</option>
        <option value="project">本作品</option>
        <option value="pool">公共池</option>
        <option value="character">人物参考</option>
        <option value="entity">地点与物品</option>
      </select>
      <span class="text-meta text-ink-2">{{ items.length }} 项</span>
    </div>

    <!-- Lightbox 大图预览 -->
    <Dialog v-model:open="previewOpen">
      <DialogContent class="max-h-[95dvh] overflow-auto bg-paper sm:max-w-5xl" @keydown.left.prevent="slide(-1)" @keydown.right.prevent="slide(1)">
        <template v-if="preview">
          <DialogTitle class="break-words pr-8">{{ preview.name }}</DialogTitle>
          <DialogDescription>{{ preview.ownerLabel }} · {{ images.findIndex(i => i.assetId === previewId) + 1 }} / {{ images.length }}</DialogDescription>
          <img :src="preview.href" :alt="preview.name" class="max-h-[62dvh] w-full rounded-md bg-side object-contain" />
          <div class="flex flex-wrap gap-2">
            <Button v-if="images.length > 1" variant="outline" @click="slide(-1)">上一张</Button>
            <Button v-if="images.length > 1" variant="outline" @click="slide(1)">下一张</Button>
            <Button @click="makeCover(preview.assetId)">设为封面</Button>
          </div>
          <div v-if="preview.owners.length" class="flex flex-wrap items-center gap-2 text-ui text-ink-2">
            <span>关联</span>
            <template v-for="(owner, i) in preview.owners" :key="i">
              <Button v-if="owner.id && (owner.kind === 'character' || owner.kind === 'entity')" variant="outline" size="sm" @click="openOwner(owner)">{{ owner.label }}</Button>
              <span v-else>{{ owner.label }}</span>
            </template>
          </div>
        </template>
      </DialogContent>
    </Dialog>

    <!-- 素材详情与审阅弹窗 -->
    <Dialog v-model:open="inspectorOpen">
      <DialogContent class="max-h-[92dvh] overflow-y-auto bg-paper sm:max-w-xl">
        <template v-if="inspected">
          <DialogTitle class="break-words pr-8">{{ inspected.name }}</DialogTitle>
          <DialogDescription>{{ inspected.ownerLabel }} · {{ inspected.contentType || inspected.kind }}</DialogDescription>
          <img v-if="inspected.kind === 'image'" :src="inspected.href" :alt="inspected.name" class="max-h-64 w-full rounded-md bg-side object-contain" />
          <audio v-else controls preload="metadata" :src="inspected.href" class="w-full" />
          <div class="flex flex-wrap items-center justify-between gap-2">
            <ProvenanceBadge :state="inspected.provenance" :compact="false" />
            <Button v-if="inspected.kind === 'image'" variant="outline" size="sm" @click="makeCover(inspected.assetId)">设为封面</Button>
          </div>
          <div v-if="inspected.owners.length" class="flex flex-wrap items-center gap-2 text-ui text-ink-2">
            <span>所属：</span>
            <template v-for="(owner, i) in inspected.owners" :key="i">
              <Button v-if="owner.id && (owner.kind === 'character' || owner.kind === 'entity')" variant="outline" size="sm" @click="openOwner(owner)">{{ owner.label }}</Button>
              <span v-else>{{ owner.label }}</span>
            </template>
          </div>
          <section class="space-y-2 border-t border-line pt-4">
            <label for="gallery-review-note" class="block text-ui font-medium text-ink">审阅与备注</label>
            <Textarea id="gallery-review-note" v-model="reviewNote" rows="2" class="text-base sm:text-ui" placeholder="可选审阅意见，退回讨论时留给助手查看" />
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" class="min-h-11 sm:min-h-9" :disabled="reviewBusy" @click="submitReview('discuss')">标记待讨论</Button>
              <Button type="button" class="min-h-11 sm:min-h-9" :disabled="reviewBusy" @click="submitReview('reviewed')">标记已阅</Button>
            </div>
            <p v-if="reviewError" role="alert" class="text-ui text-brand">{{ reviewError }}</p>
            <p v-else-if="reviewMessage" role="status" class="text-ui text-ink-2">{{ reviewMessage }}</p>
          </section>
          <ul v-if="inspectedEvents.length" class="divide-y divide-line border-t border-line pt-2 text-meta text-ink-2">
            <li v-for="ev in inspectedEvents" :key="ev.eventId" class="py-2">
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
    <p v-if="!items.length" class="text-ui leading-relaxed text-ink-2">
      {{ state.loading ? '正在整理素材…' : state.error ? '部分素材暂未加载，请刷新后再查看。' : scope !== 'all' || search.trim() || mediaFilter !== 'all' || sourceFilter !== 'all' ? '当前筛选下还没有素材，可以切换分类或上传新的参考。' : '把世界的画面与声音留在这里。人物参考、世界母图和音频会一起陈列。' }}
    </p>

    <ul role="list" class="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <li class="space-y-3">
        <Button
          type="button"
          variant="ghost"
          class="flex h-auto min-h-44 w-full flex-col items-center justify-center gap-3 whitespace-normal rounded-xl border border-dashed px-5 py-8 text-center sm:h-auto coarse:h-auto"
          :class="dragDepth > 0 ? 'border-ink-3 bg-sel-paper text-ink' : 'border-line bg-side/30 text-ink-2 hover:border-ink-3/70 hover:bg-side/70'"
          :disabled="!canUpload"
          :aria-busy="uploading"
          @click="fileInput?.click()"
        >
          <Upload class="size-5" aria-hidden="true" />
          <span class="text-ui font-medium">{{ uploading ? '正在上传…' : dragDepth > 0 ? '松开即可上传' : '拖入或上传图片 / 音频' }}</span>
          <span class="text-meta font-normal text-ink-2">可一次选择多个文件 · 每个不超过 8 MiB</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="sm" class="min-h-11 w-full justify-between text-meta font-normal text-ink-2" aria-label="筛选媒体类型">
              {{ mediaFilters.find(filter => filter.key === mediaFilter)?.label }} · 本作品 {{ projectItemCount }} / 公共池 {{ poolItemCount }}
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="bg-paper">
            <DropdownMenuRadioGroup v-model="mediaFilter">
              <DropdownMenuRadioItem v-for="filter in mediaFilters" :key="filter.key" :value="filter.key" class="min-h-11 text-ui">{{ filter.label }}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
      <li v-for="item in items" :key="item.assetId" class="atelier-card group min-w-0 overflow-hidden rounded-2xl transition hover:-translate-y-0.5 motion-reduce:transition-none">
        <Button
          v-if="item.kind === 'image'"
          type="button"
          variant="ghost"
          class="block h-auto w-full min-w-0 overflow-hidden rounded-none p-0 text-left whitespace-normal focus-visible:ring-inset sm:h-auto coarse:h-auto"
          :aria-label="`查看素材：${item.name}`"
          @click="openInspector(item.assetId)"
        >
          <span class="flex aspect-[4/3] items-center justify-center overflow-hidden bg-side">
            <img v-if="!failedImages.has(item.assetId)" :src="item.href" :alt="item.name" width="800" height="600" loading="lazy" decoding="async" class="h-full w-full object-cover" @error="failedImages.add(item.assetId)" />
            <span v-else class="px-5 text-center text-meta font-normal text-ink-2">图片暂未加载，点开查看素材详情</span>
          </span>
          <span class="block space-y-2 p-4">
            <span class="flex min-w-0 items-baseline justify-between gap-2">
              <span class="min-w-0 truncate text-ui font-medium text-ink">{{ item.name }}</span>
              <span class="max-w-28 shrink-0 truncate text-meta font-normal text-ink-2">{{ item.ownerLabel }}</span>
            </span>
            <ProvenanceBadge :state="item.provenance" compact hide-legacy />
          </span>
        </Button>
        <Button v-if="item.kind === 'image'" variant="ghost" class="min-h-11 w-full border-t border-line text-ui" :aria-label="`大图预览：${item.name}`" @click="previewId = item.assetId">大图预览</Button>
        <template v-else>
          <Button
            type="button"
            variant="ghost"
            class="flex h-auto w-full min-w-0 flex-col items-start gap-5 rounded-none p-4 text-left whitespace-normal focus-visible:ring-inset sm:h-auto coarse:h-auto"
            :aria-label="`查看素材：${item.name}`"
            @click="openInspector(item.assetId)"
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
  </section>
</template>
