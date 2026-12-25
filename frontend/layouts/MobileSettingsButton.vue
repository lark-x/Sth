<script setup lang="ts">
import { Cog6ToothIcon } from '@/components/icons/solar'
import { Button } from '../components/ui/button'
import { useRouter } from '../navigation/context'
import { STUDIO_SHELL } from './studio-state'

const { navigate } = useRouter()
</script>

<template>
  <Button
    type="button"
    variant="ghost"
    size="icon"
    aria-label="设置"
    title="设置"
    class="relative size-11 shrink-0 rounded-full sm:size-11"
    @click="navigate('/settings', { transition: 'push' })"
  >
    <Cog6ToothIcon class="size-5" aria-hidden="true" />
    <span
      v-if="STUDIO_SHELL.activeConnections > 0"
      aria-hidden="true"
      class="pointer-events-none absolute top-2.5 right-2.5 size-2 rounded-full bg-prov-ai ring-2 ring-canvas"
    />
  </Button>
</template>
