<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDownIcon as ChevronDown, ArrowUpTrayIcon as Upload } from '@heroicons/vue/24/outline'
import { Button } from './ui/button'
import { describe } from '../api/invoke'
import { ASSET_ACCEPT, assetContentHref, listAssets, readAsset, uploadAssetFile, type AssetKind, type AssetMetadata } from '../api/assets'

const props = withDefaults(defineProps<{
  mode?: 'single' | 'picker'
  kind: AssetKind
  modelValue?: string
  excludeIds?: string[]
  label?: string
  compact?: boolean
}>(), { mode: 'single', modelValue: '', excludeIds: () => [], compact: false })
// Single fields use v-model; list consumers use @select="asset => add(asset.assetId)".
const emit = defineEmits<{ 'update:modelValue': [assetId: string], select: [asset: AssetMetadata] }>()
const uid = useId()
const fileInput = ref<HTMLInputElement>()
const fileButton = ref<InstanceType<typeof Button>>()
const libraryButton = ref<InstanceType<typeof Button>>()
const busy = ref(false)
const uploadError = ref('')
const libraryError = ref('')
const previewError = ref('')
const libraryOpen = ref(false)
const libraryLoading = ref(false)
const previewLoading = ref(false)
const assets = ref<AssetMetadata[]>([])
const preview = ref<AssetMetadata>()
const lastPicked = ref<AssetMetadata>()
const dragDepth = ref(0)
const visibleCount = ref(30)
const status = ref('')
let disposed = false
let librarySequence = 0
let previewSequence = 0
let ownerSequence = 0
const kindLabel = computed(() => props.kind === 'image' ? '图片' : '音频')
const title = computed(() => props.label || kindLabel.value)
const selectedId = computed(() => props.mode === 'single' ? props.modelValue : lastPicked.value?.assetId ?? '')
const available = computed(() => assets.value.filter(asset => asset.kind === props.kind && !props.excludeIds.includes(asset.assetId)))
const selectedName = computed(() => preview.value?.name || (previewLoading.value ? '正在读取文件名…' : `已选${kindLabel.value}`))
const formatHint = computed(() => props.kind === 'image' ? 'PNG、JPEG、GIF、WebP' : 'WAV、MP3、OGG、FLAC')

function focusButton(button: typeof fileButton) {
  const element = button.value?.$el
  if (element instanceof HTMLElement) element.focus({ preventScroll: true })
}

async function loadLibrary() {
  const sequence = ++librarySequence
  const kind = props.kind
  libraryLoading.value = true
  libraryError.value = ''
  try {
    const items = await listAssets(kind)
    if (disposed || sequence !== librarySequence) return
    assets.value = items
  } catch (error) {
    if (!disposed && sequence === librarySequence) libraryError.value = `素材库读取失败：${describe(error)}`
  } finally {
    if (!disposed && sequence === librarySequence) libraryLoading.value = false
  }
}

function toggleLibrary() {
  libraryOpen.value = !libraryOpen.value
  if (libraryOpen.value) {
    visibleCount.value = 30
    void loadLibrary()
  }
}

function select(asset: AssetMetadata) {
  if (asset.kind !== props.kind || props.excludeIds.includes(asset.assetId)) {
    uploadError.value = '这份素材已在列表中，请选择其他文件。'
    return
  }
  preview.value = asset
  previewError.value = ''
  uploadError.value = ''
  lastPicked.value = asset
  status.value = `已${props.mode === 'picker' ? '添加' : '选择'}${asset.name || kindLabel.value}`
  // Restore focus before collapsing a list whose selected button is about to disappear.
  if (libraryOpen.value) focusButton(libraryButton)
  libraryOpen.value = false
  emit('update:modelValue', asset.assetId)
  emit('select', asset)
}

async function upload(file: File) {
  if (busy.value) return
  const owner = ownerSequence
  const kind = props.kind
  busy.value = true
  uploadError.value = ''
  status.value = ''
  try {
    const asset = await uploadAssetFile(file, kind)
    if (disposed || owner !== ownerSequence) return
    assets.value = [asset, ...assets.value.filter(item => item.assetId !== asset.assetId)]
    select(asset)
  } catch (error) {
    if (!disposed && owner === ownerSequence) uploadError.value = error instanceof Error ? error.message : '上传失败，请稍后重试。'
  } finally {
    if (!disposed) busy.value = false
  }
}

function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // Selecting the same file again must still fire change after a failure.
  if (file) void upload(file)
}

function dragEnter(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) dragDepth.value++
}

function dragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = busy.value ? 'none' : 'copy'
}

function drop(event: DragEvent) {
  dragDepth.value = 0
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  if (busy.value) return
  if (files.length !== 1) { uploadError.value = '请一次拖入一个文件。'; return }
  void upload(files[0]!)
}

function remove() {
  ownerSequence++
  preview.value = undefined
  uploadError.value = ''
  previewError.value = ''
  status.value = `已移除${kindLabel.value}引用，文件仍保留在素材库中。`
  focusButton(fileButton)
  emit('update:modelValue', '')
}

watch(() => [props.kind, props.mode, props.modelValue], () => { ownerSequence++ }, { flush: 'sync' })
watch(() => props.kind, () => {
  assets.value = []
  lastPicked.value = undefined
  uploadError.value = ''
  status.value = ''
  librarySequence++
  libraryLoading.value = false
  if (libraryOpen.value) void loadLibrary()
})
watch([selectedId, () => props.kind], async ([id]) => {
  const sequence = ++previewSequence
  previewError.value = ''
  previewLoading.value = false
  if (!id) { preview.value = undefined; return }
  const known = assets.value.find(item => item.assetId === id) ?? (lastPicked.value?.assetId === id ? lastPicked.value : undefined)
  preview.value = known
  if (known?.kind === props.kind) return
  previewLoading.value = true
  try {
    const asset = await readAsset(id)
    if (disposed || sequence !== previewSequence) return
    if (asset.kind !== props.kind) { previewError.value = `这份素材不是${kindLabel.value}，请更换。`; return }
    preview.value = asset
  } catch (error) {
    if (!disposed && sequence === previewSequence) previewError.value = `无法读取已选素材：${describe(error)}`
  } finally {
    if (!disposed && sequence === previewSequence) previewLoading.value = false
  }
}, { immediate: true })
onBeforeUnmount(() => { disposed = true; ownerSequence++; librarySequence++; previewSequence++ })
</script>

<template>
  <fieldset
    class="min-w-0 space-y-3"
    :class="[
      compact ? 'bg-transparent p-0' : 'rounded-md bg-paper p-3',
      { 'rounded-xl ring-2 ring-ring/45': dragDepth > 0 },
    ]"
    :aria-busy="busy" :aria-describedby="`${uid}-hint`" @dragenter="dragEnter" @dragover="dragOver"
    @dragleave="dragDepth = Math.max(0, dragDepth - 1)" @drop="drop">
    <legend :class="compact ? 'sr-only' : 'px-1 text-ui text-ink-2'">{{ title }}</legend>
    <input :id="`${uid}-file`" ref="fileInput" type="file" class="hidden" :accept="ASSET_ACCEPT[kind]"
      :disabled="busy" :aria-label="`上传${kindLabel}`" @change="chooseFile" />
    <div class="flex flex-wrap items-center gap-2">
      <Button ref="fileButton" type="button" variant="outline" class="h-11 text-ui sm:h-8 coarse:h-11" :disabled="busy"
        :aria-label="`上传${kindLabel}`" :aria-describedby="`${uid}-hint`" @click="fileInput?.click()">
        <Upload class="size-3.5" aria-hidden="true" />{{ busy ? '正在上传…' : `上传${kindLabel}` }}
      </Button>
      <Button ref="libraryButton" type="button" variant="ghost" class="h-11 text-ui text-ink-2 sm:h-8 coarse:h-11" :disabled="busy"
        :aria-expanded="libraryOpen" :aria-controls="`${uid}-library`" @click="toggleLibrary">
        从素材库选择<ChevronDown class="size-3.5" aria-hidden="true" />
      </Button>
    </div>
    <p v-if="compact && dragDepth > 0" class="rounded-lg bg-accent-brand-soft px-3 py-1.5 text-meta font-medium text-accent-brand">松开以上传{{ kindLabel }}</p>
    <p :id="`${uid}-hint`" :class="compact ? 'sr-only' : 'text-meta text-ink-2'">{{ formatHint }}，最大 8 MiB。也可将文件拖到这里。</p>
    <div v-if="selectedId && !(compact && mode === 'picker')" class="min-w-0 space-y-2">
      <img v-if="kind === 'image' && !previewError" :key="selectedId" :src="assetContentHref(selectedId)" :alt="selectedName"
        class="max-h-40 max-w-full rounded object-contain" @error="previewError = '图片暂时无法预览，请检查连接或更换图片。'" />
      <audio v-else-if="kind === 'audio' && !previewError" :key="`audio-${selectedId}`" controls preload="none"
        :src="assetContentHref(selectedId)" :aria-label="`试听${selectedName}`" class="w-full min-w-0 max-w-full"
        @error="previewError = '音频暂时无法播放，请检查连接或更换音频。'" />
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ selectedName }}</span>
        <Button v-if="mode === 'single'" type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11"
          :disabled="busy" :aria-label="`移除${kindLabel}引用`" @click="remove">移除</Button>
      </div>
      <p v-if="previewError" role="alert" class="text-ui text-brand">{{ previewError }}</p>
    </div>
    <div :id="`${uid}-library`" v-if="libraryOpen" class="space-y-2" :aria-busy="libraryLoading">
      <p v-if="libraryLoading" role="status" class="text-ui text-ink-2">正在读取素材库…</p>
      <div v-else-if="libraryError" class="space-y-1">
        <p role="alert" class="text-ui text-brand">{{ libraryError }}</p>
        <Button type="button" variant="ghost" class="h-11 text-ui sm:h-9 coarse:h-11" @click="loadLibrary">重新读取</Button>
      </div>
      <p v-else-if="!available.length" class="text-ui text-ink-2">{{ excludeIds.length ? '没有其他可选素材，可以上传一个新文件。' : `素材库还没有${kindLabel}，上传后就能在这里复用。` }}</p>
      <ul v-else role="list" class="max-h-64 space-y-1 overflow-y-auto p-1" :aria-label="`${kindLabel}素材库`">
        <li v-for="asset in available.slice(0, visibleCount)" :key="asset.assetId">
          <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-start whitespace-normal py-2 text-left text-ui"
            :disabled="busy" :aria-label="`选择${asset.name || `未命名${kindLabel}`}`" :aria-pressed="selectedId === asset.assetId" @click="select(asset)">
            <img v-if="kind === 'image'" :src="assetContentHref(asset.assetId)" alt="" loading="lazy" class="size-11 shrink-0 rounded object-contain" />
            <span class="min-w-0 break-words">{{ asset.name || `未命名${kindLabel}` }}</span>
            <span v-if="selectedId === asset.assetId" class="ml-auto shrink-0 text-meta text-ink-2">已选</span>
          </Button>
        </li>
      </ul>
      <Button v-if="!libraryLoading && !libraryError && available.length > visibleCount" type="button" variant="ghost"
        class="h-11 text-ui sm:h-9 coarse:h-11" @click="visibleCount += 30">显示更多（剩余 {{ available.length - visibleCount }} 个）</Button>
    </div>
    <p v-if="uploadError" role="alert" class="text-ui text-brand">{{ uploadError }}</p>
    <p role="status" class="text-meta text-ink-2">{{ status }}</p>
  </fieldset>
</template>
