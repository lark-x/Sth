<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import {
  ArrowsRightLeftIcon as ArrowLeftRight,
  ChevronLeftIcon as ChevronLeft,
  Square3Stack3DIcon as Layers,
} from '@heroicons/vue/24/outline'
import { Button } from '../components/ui/button'
import type { GalleryDetail, GalleryItem } from './gallery-api'

const props = defineProps<{
  detail: GalleryDetail & { source: GalleryItem }
  fullTime: (item: GalleryItem) => string
}>()

const emit = defineEmits<{ close: [] }>()

const compareMode = ref<'swipe' | 'split'>('swipe')
const compareIndex = ref(1)
const compareTrack = ref<HTMLElement>()
const splitStage = ref<HTMLElement>()
const splitPercent = ref(50)
let splitDragging = false

onMounted(async () => {
  await nextTick()
  // Set the initial comparison pane without a second, surprising entrance slide.
  if (compareTrack.value) compareTrack.value.scrollLeft = compareTrack.value.clientWidth
})

function scrollCompare(index: number) {
  const track = compareTrack.value
  if (!track) return
  compareIndex.value = index
  track.scrollTo({
    left: index * track.clientWidth,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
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
</script>

<template>
  <section data-gallery-compare class="min-h-0 flex-1">
    <header class="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-line/70 bg-paper px-3 pt-safe safe-top-base-2 lg:px-6 lg:pt-0">
      <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full" aria-label="退出对比" @click="emit('close')">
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
              :src="props.detail.source.contentHref"
              :alt="props.detail.source.name || '来源图'"
              class="mx-auto max-h-[68dvh] max-w-full rounded-xl object-contain"
            />
            <figcaption class="mt-3 text-center text-meta text-ink-3">
              来源图 · {{ props.fullTime(props.detail.source) }}
            </figcaption>
          </figure>
          <figure class="relative w-full shrink-0 snap-center p-3 lg:p-5">
            <img
              :src="props.detail.item.contentHref"
              :alt="props.detail.item.name || '当前图'"
              class="mx-auto max-h-[68dvh] max-w-full rounded-xl object-contain"
            />
            <figcaption class="mt-3 text-center text-meta text-ink-3">
              当前图 · {{ props.fullTime(props.detail.item) }}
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
            :src="props.detail.item.contentHref"
            :alt="props.detail.item.name || '当前图'"
            class="block max-h-[70dvh] w-full object-contain"
          />
          <div
            class="absolute inset-0 overflow-hidden"
            :style="{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }"
          >
            <img
              :src="props.detail.source.contentHref"
              :alt="props.detail.source.name || '来源图'"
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
            <span>来源图 · {{ props.fullTime(props.detail.source) }}</span>
            <span>当前图 · {{ props.fullTime(props.detail.item) }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
