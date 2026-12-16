<script setup lang="ts">
import { computed, ref } from 'vue'
import { assetContentHref } from '../api/assets'
import { coverFor } from './reading'

const props = defineProps<{ id: string; title: string; compact?: boolean }>()
const cover = computed(() => coverFor(props.id))
const unavailable = ref('')
const gradId = computed(() => `cover-${props.id.replace(/[^a-zA-Z0-9_-]/g, '')}-${props.compact ? 's' : 'f'}`)
const clothVariant = computed(() => {
  let hash = 0
  for (let i = 0; i < props.id.length; i++) hash = (hash * 31 + props.id.charCodeAt(i)) >>> 0
  return `book-cloth-${hash % 6}`
})
</script>

<template>
  <span aria-hidden="true" :class="clothVariant" class="atelier-book relative block aspect-[3/4] shrink-0 overflow-hidden rounded-lg bg-ink text-paper">
    <img v-if="cover && cover !== unavailable" class="size-full object-cover" :src="assetContentHref(cover)" loading="lazy" alt="" @error="unavailable = cover || ''" />
    <svg v-else viewBox="0 0 120 160" class="size-full block">
      <defs>
        <linearGradient :id="`${gradId}-sky`" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" class="cover-stop-a" />
          <stop offset="56%" class="cover-stop-b" />
          <stop offset="100%" class="cover-stop-c" />
        </linearGradient>
        <radialGradient :id="`${gradId}-glow`" cx="68%" cy="42%" r="44%">
          <stop offset="0%" class="cover-stop-glow" stop-opacity="0.92" />
          <stop offset="52%" class="cover-stop-glow" stop-opacity="0.24" />
          <stop offset="100%" class="cover-stop-glow" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="120" height="160" :fill="`url(#${gradId}-sky)`" />
      <circle cx="82" cy="66" r="44" :fill="`url(#${gradId}-glow)`" />
      <path d="M0 108 Q36 94 72 104 T120 98 L120 160 L0 160 Z" class="cover-fill-c" opacity="0.72" />
      <path d="M0 122 Q48 114 120 124 L120 160 L0 160 Z" class="cover-fill-c" />
      <rect x="78" y="60" width="7" height="40" rx="1.5" class="cover-fill-c" />
      <circle cx="81.5" cy="62" r="2.8" class="cover-fill-glow" />
      <text v-if="!compact" x="14" y="28" class="cover-fill-ink text-ui font-semibold">{{ Array.from(title).slice(0, 4).join('') }}</text>
    </svg>
    <span class="atelier-book-spine pointer-events-none absolute inset-y-0 left-0 w-2" />
  </span>
</template>
