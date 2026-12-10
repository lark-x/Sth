<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronDown, Music2, Upload } from '@lucide/vue'
import { ASSET_ACCEPT, uploadAssetFile } from '../api/assets'
import type { AssetKind } from '../api/assets'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { buildGalleryItems, buildProjectAssetIds, matchesSourceFilter, openInspector, refreshVaultSection, VAULT } from './store'

type MediaFilter = 'all' | 'image' | 'audio' | 'master'
const filters: { key: MediaFilter; label: string }[] = [
  { key: 'all', label: '全部媒体' }, { key: 'image', label: '视觉图片' },
  { key: 'audio', label: '音频参考' }, { key: 'master', label: '世界母图' },
]
const mediaFilter = ref<MediaFilter>('all')
const items = computed(() => buildGalleryItems().filter(item => matchesSourceFilter(item.provenance, VAULT.sourceFilter)
  && (mediaFilter.value === 'all' || (mediaFilter.value === 'master' ? item.isMaster : item.kind === mediaFilter.value))))
const projectAssetIds = computed(() => buildProjectAssetIds())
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
    <input ref="fileInput" type="file" multiple :accept="accept" class="hidden" tabindex="-1" aria-label="选择图片或音频" :disabled="!canUpload" @change="selectFiles" />
    <p role="status" class="break-words text-ui text-ink-2" :class="uploadMessage ? '' : 'sr-only'">{{ uploadMessage }}</p>
    <ul v-if="uploadErrors.length" role="alert" class="space-y-1 text-ui text-brand"><li v-for="(message, index) in uploadErrors" :key="index" class="break-words">{{ message }}</li></ul>
    <p v-if="!items.length" class="text-ui leading-relaxed text-ink-2">{{ VAULT.loading ? '正在整理素材…' : VAULT.error ? '部分素材暂未加载，请刷新后再查看。' : !VAULT.activeProjectId ? '先选择作品，再整理图片与声音参考。' : mediaFilter !== 'all' || VAULT.sourceFilter !== 'all' ? '当前筛选下还没有素材，可以切换分类或上传新的参考。' : '把世界的画面与声音留在这里。人物参考、世界母图和音频会一起陈列。' }}</p>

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
