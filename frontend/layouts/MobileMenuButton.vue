<script setup lang="ts">
import { Button } from '../components/ui/button'
import { useMobilePanel } from '../navigation/context'
const navigationOpen = useMobilePanel('history')
</script>

<template>
  <Button type="button" variant="ghost" size="icon" aria-label="打开导航" aria-haspopup="dialog"
    :aria-expanded="navigationOpen" class="size-11 shrink-0 rounded-full bg-paper shadow-(--mobile-tool-shadow) sm:size-11"
    @click="navigationOpen = true">
    <svg class="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
      <path d="M3.75 8.5h16.5M3.75 15.5h11" />
    </svg>
  </Button>
</template>
