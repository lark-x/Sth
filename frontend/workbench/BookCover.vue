<script setup lang="ts">
import { computed, ref } from 'vue'
import { assetContentHref } from '../api/assets'
import { coverFor } from './reading'
const props = defineProps<{ id: string, title: string }>()
const cover = computed(() => coverFor(props.id))
const unavailable = ref('')
</script>
<template>
  <span aria-hidden="true" class="relative block aspect-[3/4] shrink-0 overflow-hidden rounded-sm bg-ink text-paper shadow-paper">
    <img v-if="cover && cover !== unavailable" class="size-full object-cover" :src="assetContentHref(cover)" loading="lazy" alt="" @error="unavailable = cover || ''" />
    <svg v-else viewBox="0 0 90 120" class="size-full" fill="currentColor">
      <path d="M9 0v120M14 13h64" stroke="currentColor" opacity=".45" />
      <circle cx="59" cy="65" r="13" class="fill-sun"/>
      <path opacity=".4" d="M0 86 25 60 55 89 90 45V120H0Z" />
      <path opacity=".8" d="M0 90 39 74 63 89 90 68V120H0Z" />
      <text x="16" y="34" class="text-ui">{{ Array.from(title).slice(0, 4).join('') }}</text>
    </svg>
  </span>
</template>
