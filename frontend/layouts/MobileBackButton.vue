<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeftIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { Button } from '../components/ui/button'
import { useRouter } from '../navigation/context'

const props = defineProps<{ fallback: string; kind?: 'back' | 'close'; label?: string; bare?: boolean }>()
const { back } = useRouter()
const ariaLabel = computed(() => props.label ?? (props.kind === 'close' ? '关闭' : '返回'))
</script>

<template>
  <Button type="button" variant="ghost" size="icon" :aria-label="ariaLabel"
    class="size-11 shrink-0 rounded-full sm:size-11"
    :class="bare ? '-ml-2 bg-transparent text-ink shadow-none hover:bg-chip/60 active:bg-chip' : 'bg-paper shadow-(--mobile-tool-shadow)'"
    @click="back(fallback)">
    <XMarkIcon v-if="kind === 'close'" class="size-5.5" aria-hidden="true" />
    <ChevronLeftIcon v-else class="size-6" aria-hidden="true" />
  </Button>
</template>
