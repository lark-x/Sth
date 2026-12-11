<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronDown, Music2, Upload } from '@lucide/vue'
import { ASSET_ACCEPT, uploadAssetFile } from '../api/assets'
import type { AssetKind } from '../api/assets'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { chooseCover } from '../workbench/reading'
import { workbenchHref } from '../router'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { buildGalleryItems, buildProjectAssetIds, matchesSourceFilter, openInspector, refreshVaultSection, VAULT } from './store'

type MediaFilter = 'all' | 'image' | 'audio' | 'master'
const filters: { key: MediaFilter; label: string }[] = [
  { key: 'all', label: '全部媒体' }, { key: 'image', label: '视觉图片' },
  { key: 'audio', label: '音频参考' }, { key: 'master', label: '世界母图' },
]
const mediaFilter = ref<MediaFilter>('all')
const navigate = inject<(href: string) => void>('navigate')!
const search = ref('')
const scope = ref('all')
const previewId = ref('')
const previewOpen = computed({ get: () => !!preview.value, set: open => { if (!open) previewId.value = '' } })
const items = computed(() => buildGalleryItems().filter(item => matchesSourceFilter(item.provenance, VAULT.sourceFilter)
  && (scope.value === 'all' || (scope.value === 'project' ? projectAssetIds.value.has(item.assetId)
    : scope.value === 'pool' ? !projectAssetIds.value.has(item.assetId) : scope.value === item.ownerKind))
  && [item.name, item.ownerLabel].some(v => v.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))
  && (mediaFilter.value === 'all' || (mediaFilter.value === 'master' ? item.isMaster : item.kind === mediaFilter.value))))
const projectAssetIds = computed(() => buildProjectAssetIds())
const images = computed(() => items.value.filter(item => item.kind === 'image'))
const preview = computed(() => images.value.find(item => item.assetId === previewId.value))
const owners = computed(() => VAULT.inventory?.assets.find(item => item.assetId === previewId.value)?.owners ?? [])
function slide(offset: number) {
  const list = images.value
  const index = list.findIndex(item => item.assetId === previewId.value)
  previewId.value = list[(index + offset + list.length) % list.length]?.assetId ?? ''
}
function makeCover() {
  if (!VAULT.activeProjectId || !preview.value) return
  chooseCover(VAULT.activeProjectId, preview.value.assetId)
  uploadMessage.value = '已设为本浏览器的作品封面。'
  previewId.value = ''
}
const projectItemCount = computed(() => VAULT.inventory?.counts.projectAssets ?? items.value.filter(item => projectAssetIds.value.has(item.assetId)).length)
const poolItemCount = computed(() => VAULT.inventory?.counts.workspaceAssets ?? items.value.length - projectItemCount.value)
const fileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const uploadMessage = ref('')
const uploadErrors = ref<string[]>([])
const dragDepth = ref(0)
const failedImages = ref(new Set<string>())
const failedAudio = ref(new Set<string>())
const accept = `${ASSET_ACCEPT.image},${ASSET_ACCEPT.audio}`
const canUpload = computed(() => !!VAULT.activeProjectId && !uploading.value)
let viewEpoch = 0
watch(() => VAULT.activeProjectId, () => {
  viewEpoch++
  previewId.value = ''; scope.value = 'all'; search.value = ''
  mediaFilter.value = 'all'; dragDepth.value = 0
  uploadMessage.value = ''; uploadErrors.value = []
  failedImages.value.clear(); failedAudio.value.clear()
}, { flush: 'sync' })
onBeforeUnmount(() => { viewEpoch++ })

function fileKind(file: File): AssetKind | undefined {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('audio/')) return 'audio'
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (extension && ASSET_ACCEPT.image.split(',').includes(`.${extension}`)) return 'image'
  if (extension && ASSET_ACCEPT.audio.split(',').includes(`.${extension}`)) return 'audio'
}
async function uploadFiles(files: File[]) {
  if (!canUpload.value || !files.length) return
  const projectId = VAULT.activeProjectId, epoch = viewEpoch
  const current = () => viewEpoch === epoch && VAULT.activeProjectId === projectId
  uploading.value = true; uploadErrors.value = []; uploadMessage.value = ''
  let uploaded = 0
  try {
    for (const [index, file] of files.entries()) {
      if (!current()) break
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
        if (current()) uploadErrors.value.push(`${file.name}：${error instanceof Error ? error.message : '上传暂未完成，请稍后重试。'}`)
      }
    }
    // This store action refreshes assets AND provenance, including active search/inspector data.
    // Refresh even after an uncertain upload so a completed import can become visible.
    if (current()) await refreshVaultSection(projectId, 'assets')
    if (current()) uploadMessage.value = uploaded ? `已上传 ${uploaded} 个文件。${VAULT.sourceFilter !== 'all' || mediaFilter.value === 'master' ? '如未显示，可切换到「全部来源」和「全部媒体」。' : ''}` : ''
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
</script>

<template>
  <section class="min-w-0 space-y-5" aria-label="视觉与音频素材" @dragenter.prevent="dragEnter" @dragover.prevent="dragOver" @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="dropFiles">
    <div class="flex flex-wrap items-center gap-2">
      <Input v-model="search" type="search" class="min-h-11 min-w-0 bg-paper sm:max-w-xs" placeholder="搜索素材名、人物或地点" aria-label="搜索画廊" />
      <select v-model="scope" class="h-11 rounded-md border border-input bg-paper px-3 text-ui" aria-label="素材归属">
        <option value="all">所有归属</option><option value="project">本作品</option><option value="pool">公共池</option>
        <option value="character">人物参考</option><option value="entity">地点与物品</option>
      </select>
      <span class="text-meta text-ink-2">{{ items.length }} 项</span>
    </div>
    <Dialog v-model:open="previewOpen">
      <DialogContent class="max-h-[95dvh] overflow-auto bg-paper sm:max-w-5xl" @keydown.left.prevent="slide(-1)" @keydown.right.prevent="slide(1)">
        <template v-if="preview">
          <DialogTitle class="break-words pr-8">{{ preview.name }}</DialogTitle>
          <DialogDescription>{{ preview.ownerLabel }} · {{ images.findIndex(i => i.assetId === previewId) + 1 }} / {{ images.length }}</DialogDescription>
          <img :src="preview.href" :alt="preview.name" class="max-h-[62dvh] w-full rounded-md bg-side object-contain" />
          <div class="flex flex-wrap gap-2">
            <Button v-if="images.length > 1" variant="outline" @click="slide(-1)">上一张</Button>
            <Button v-if="images.length > 1" variant="outline" @click="slide(1)">下一张</Button>
            <Button v-if="VAULT.activeProjectId" @click="makeCover">设为封面</Button>
          </div>
          <div v-if="owners.length" class="flex flex-wrap items-center gap-2 text-ui text-ink-2">关联
            <template v-for="(owner, i) in owners" :key="i">
              <Button v-if="owner.id && ['character','entity'].includes(owner.kind) && VAULT.activeProjectId" variant="outline" size="sm"
                @click="navigate(workbenchHref(VAULT.activeProjectId!, 'cast', { resourceKind: owner.kind, resourceId: owner.id }))">{{ owner.label }}</Button>
              <span v-else>{{ owner.label }}</span>
            </template>
          </div>
        </template>
      </DialogContent>
    </Dialog>
    <input ref="fileInput" type="file" multiple :accept="accept" class="hidden" tabindex="-1" aria-label="选择图片或音频" :disabled="!canUpload" @change="selectFiles" />
    <p role="status" class="break-words text-ui text-ink-2" :class="uploadMessage ? '' : 'sr-only'">{{ uploadMessage }}</p>
    <ul v-if="uploadErrors.length" role="alert" class="space-y-1 text-ui text-brand"><li v-for="(message, index) in uploadErrors" :key="index" class="break-words">{{ message }}</li></ul>
    <p v-if="!items.length" class="text-ui leading-relaxed text-ink-2">{{ VAULT.loading ? '正在整理素材…' : VAULT.error ? '部分素材暂未加载，请刷新后再查看。' : !VAULT.activeProjectId ? '先选择作品，再整理图片与声音参考。' : scope !== 'all' || search.trim() || mediaFilter !== 'all' || VAULT.sourceFilter !== 'all' ? '当前筛选下还没有素材，可以切换分类或上传新的参考。' : '把世界的画面与声音留在这里。人物参考、世界母图和音频会一起陈列。' }}</p>

    <ul role="list" class="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <li class="space-y-3">
        <Button type="button" variant="ghost" class="flex h-auto min-h-44 w-full flex-col items-center justify-center gap-3 whitespace-normal rounded-xl border border-dashed px-5 py-8 text-center sm:h-auto coarse:h-auto" :class="dragDepth > 0 ? 'border-ink-3 bg-sel-paper text-ink' : 'border-line bg-side/30 text-ink-2 hover:border-ink-3/70 hover:bg-side/70'" :disabled="!canUpload" :aria-busy="uploading" @click="fileInput?.click()">
          <Upload class="size-5" aria-hidden="true" />
          <span class="text-ui font-medium">{{ uploading ? '正在上传…' : dragDepth > 0 ? '松开即可上传' : '拖入或上传图片 / 音频' }}</span>
          <span class="text-meta font-normal text-ink-2">{{ VAULT.activeProjectId ? '可一次选择多个文件 · 每个不超过 8 MiB' : '请先选择作品' }}</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child><Button variant="ghost" size="sm" class="min-h-11 w-full justify-between text-meta font-normal text-ink-2" aria-label="筛选媒体类型">{{ filters.find(filter => filter.key === mediaFilter)?.label }} · 本作品 {{ projectItemCount }} / 公共池 {{ poolItemCount }}<ChevronDown aria-hidden="true" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="bg-paper">
            <DropdownMenuRadioGroup v-model="mediaFilter"><DropdownMenuRadioItem v-for="filter in filters" :key="filter.key" :value="filter.key" class="min-h-11 text-ui">{{ filter.label }}</DropdownMenuRadioItem></DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
      <li v-for="item in items" :key="item.assetId" class="group min-w-0 overflow-hidden rounded-xl border border-line/80 bg-side/40 transition-colors hover:border-ink-3/70 motion-reduce:transition-none">
        <Button v-if="item.kind === 'image'" type="button" variant="ghost" class="block h-auto w-full min-w-0 overflow-hidden rounded-none p-0 text-left whitespace-normal focus-visible:ring-inset sm:h-auto coarse:h-auto" :aria-label="`查看素材：${item.name}`" @click="openInspector({ kind: 'asset', id: item.assetId })">
          <span class="flex aspect-[4/3] items-center justify-center overflow-hidden bg-side">
            <img v-if="!failedImages.has(item.assetId)" :src="item.href" :alt="item.name" width="800" height="600" loading="lazy" decoding="async" class="h-full w-full object-cover" @error="failedImages.add(item.assetId)" />
            <span v-else class="px-5 text-center text-meta font-normal text-ink-2">图片暂未加载，点开查看素材详情</span>
          </span>
          <span class="block space-y-2 p-4">
            <span class="flex min-w-0 items-baseline justify-between gap-2"><span class="min-w-0 truncate text-ui font-medium text-ink">{{ item.name }}</span><span class="max-w-28 shrink-0 truncate text-meta font-normal text-ink-2">{{ item.ownerLabel }}</span></span>
            <ProvenanceBadge :state="item.provenance" compact hide-legacy />
          </span>
        </Button>
        <Button v-if="item.kind === 'image'" variant="ghost" class="w-full border-t border-line text-ui" :aria-label="`大图预览：${item.name}`" @click="previewId = item.assetId">大图预览</Button>
        <template v-else>
          <Button type="button" variant="ghost" class="flex h-auto w-full min-w-0 flex-col items-start gap-5 rounded-none p-4 text-left whitespace-normal focus-visible:ring-inset sm:h-auto coarse:h-auto" :aria-label="`查看素材：${item.name}`" @click="openInspector({ kind: 'asset', id: item.assetId })">
            <Music2 class="size-6 text-ink-3" aria-hidden="true" />
            <span class="block w-full min-w-0 space-y-2">
              <span class="flex min-w-0 items-baseline justify-between gap-2"><span class="min-w-0 truncate text-ui font-medium text-ink">{{ item.name }}</span><span class="max-w-28 shrink-0 truncate text-meta font-normal text-ink-2">{{ item.ownerLabel }}</span></span>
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
