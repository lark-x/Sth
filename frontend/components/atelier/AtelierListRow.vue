<script setup lang="ts">
import { ChevronRightIcon } from '@/components/icons'

const emit = defineEmits<{ click: [event: MouseEvent] }>()

withDefaults(defineProps<{
  title: string
  linkComponent?: 'button' | 'a'
  linkProps?: Record<string, unknown>
  chevron?: boolean
  contentClass?: string
  mediaClass?: string
  titleWrapClass?: string
}>(), {
  linkComponent: 'button',
  linkProps: () => ({ type: 'button' }),
  chevron: false,
  contentClass: '',
  mediaClass: '',
  titleWrapClass: 'font-medium',
})
</script>

<template>
  <component
    :is="linkComponent"
    v-bind="linkProps"
    class="flex min-h-[var(--row-min-h)] w-full items-center gap-3 px-4 py-[var(--row-py)] text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
    :class="contentClass"
    @click="emit('click', $event)"
  >
    <span v-if="$slots.media" class="flex shrink-0 items-center" :class="mediaClass"><slot name="media" /></span>
    <span class="min-w-0 flex-1">
      <span class="block break-words text-row text-ink" :class="titleWrapClass">{{ title }}</span>
      <span v-if="$slots.subtitle" class="block min-w-0"><slot name="subtitle" /></span>
      <span v-if="$slots.text" class="block min-w-0"><slot name="text" /></span>
    </span>
    <span v-if="$slots.after" class="flex shrink-0 items-center"><slot name="after" /></span>
    <ChevronRightIcon v-if="chevron" class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
  </component>
</template>
