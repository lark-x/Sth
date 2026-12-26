<script setup lang="ts">
import { computed, ref } from 'vue'
import { assetContentHref } from '../api/assets'
import { coverFor } from './reading'

const props = defineProps<{ id: string; title: string; compact?: boolean }>()
const cover = computed(() => coverFor(props.id))
const unavailable = ref('')
const initial = computed(() => Array.from(props.title.trim())[0] ?? '')
const clothVariant = computed(() => {
  let hash = 0
  for (let i = 0; i < props.id.length; i++) hash = (hash * 31 + props.id.charCodeAt(i)) >>> 0
  return `book-cloth-${hash % 6}`
})
</script>

<template>
  <span aria-hidden="true" class="atelier-book relative block aspect-[3/4] shrink-0 overflow-hidden" :class="[clothVariant, compact ? 'rounded-md' : 'rounded-lg']">
    <img v-if="cover && cover !== unavailable" class="size-full object-cover" :src="assetContentHref(cover)" loading="lazy" alt="" @error="unavailable = cover || ''" />
    <span v-else class="atelier-book-cloth">
      <span v-if="compact" class="atelier-book-initial">{{ initial }}</span>
      <span v-else class="atelier-book-title">{{ title }}</span>
    </span>
    <span class="atelier-book-spine pointer-events-none absolute inset-y-0 left-0 w-[9%]" />
  </span>
</template>
