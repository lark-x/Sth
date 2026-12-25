<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeftIcon, XMarkIcon } from '@/components/icons/solar'
import { Button } from '../components/ui/button'
import { useRouter } from '../navigation/context'

const props = defineProps<{ fallback: string; kind?: 'back' | 'close'; label?: string; bare?: boolean }>()
const { back } = useRouter()
const ariaLabel = computed(() => props.label ?? (props.kind === 'close' ? '关闭' : '返回'))
</script>

<template>
  <Button type="button" variant="ghost" size="icon" :aria-label="ariaLabel"
    class="-ml-2 size-11 shrink-0 rounded-full bg-transparent text-ink shadow-none transition-[transform,background-color] duration-150 hover:bg-chip/60 active:scale-[0.92] active:bg-chip sm:size-11"
    @click="back(fallback)">
    <XMarkIcon v-if="kind === 'close'" class="size-5.5" aria-hidden="true" />
    <ChevronLeftIcon v-else class="size-6" aria-hidden="true" />
  </Button>
</template>
