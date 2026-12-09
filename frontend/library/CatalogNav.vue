<script setup lang="ts">
import { inject } from 'vue'
import { Button } from '@/components/ui/button'
import { CATALOG_LINKS } from './library'

const props = defineProps<{ current: string, projectId?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const href = (path: string) => `${path}${props.projectId ? `?projectId=${encodeURIComponent(props.projectId)}` : ''}`
</script>

<template>
  <nav aria-label="角色、资料与实体" class="flex flex-none gap-1 px-5 py-2">
    <Button v-for="item in CATALOG_LINKS" :key="item.path" variant="ghost" size="sm" as="a"
      :href="href(item.path)" :aria-current="current === item.path ? 'page' : undefined"
      :class="current === item.path ? 'bg-sel-paper text-ink' : 'text-ink-2'"
      @click.prevent="navigate(href(item.path))">{{ item.label }}</Button>
  </nav>
</template>
