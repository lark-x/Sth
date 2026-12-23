<script setup lang="ts">
// 平滑 CSS grid-template-rows 手风琴：彻底取代浏览器原生 <details>，零 CSP 违规并支持表单 invalid 自动展开。
import { ref, watch } from 'vue'
import { ChevronRightIcon as ChevronRight } from '@heroicons/vue/24/outline'

const props = withDefaults(defineProps<{
  open?: boolean
  defaultOpen?: boolean
  title?: string
  summaryClass?: string
}>(), {
  open: undefined,
  defaultOpen: false,
  title: '',
  summaryClass: '',
})

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const internalOpen = ref(props.open ?? props.defaultOpen)
watch(() => props.open, value => {
  if (value !== undefined) internalOpen.value = value
})

function setOpen(next: boolean) {
  internalOpen.value = next
  emit('update:open', next)
}

function toggle() {
  setOpen(!internalOpen.value)
}

function revealInvalid() {
  if (!internalOpen.value) setOpen(true)
}
</script>

<template>
  <div class="min-w-0" @invalid.capture="revealInvalid">
    <button
      type="button"
      class="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-ui font-medium text-ink outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-ring/35 sm:min-h-8"
      :class="summaryClass"
      :aria-expanded="internalOpen"
      @click="toggle"
    >
      <span class="flex min-w-0 flex-1 items-center gap-2">
        <ChevronRight
          class="size-3.5 shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out-expo)] motion-reduce:transition-none"
          :class="internalOpen ? 'rotate-90 text-ink-2' : ''"
          aria-hidden="true"
        />
        <slot name="summary">
          <span class="truncate">{{ title }}</span>
        </slot>
      </span>
      <slot name="summary-extra" />
    </button>
    <div class="atelier-disclosure-grid" :data-open="internalOpen ? 'true' : 'false'" :inert="!internalOpen">
      <div class="atelier-disclosure-inner">
        <div class="pt-2">
          <slot />
        </div>
      </div>
    </div>
  </div>
</template>
