<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { useRouter } from '../navigation/context'

defineProps<{ fallback: string }>()
const { back } = useRouter()
</script>

<template>
  <Button type="button" variant="ghost" size="icon" aria-label="返回"
    class="size-11 shrink-0 rounded-full bg-paper shadow-(--mobile-tool-shadow) sm:size-11"
    @click="back(fallback)">
    <ChevronLeft class="size-6" aria-hidden="true" />
  </Button>
</template>
