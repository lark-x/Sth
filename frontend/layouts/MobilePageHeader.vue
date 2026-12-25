<script setup lang="ts">
// 内置于各页面层级的移动端顶栏，随页面一同右滑推进或退回，避免顶栏冻结。
import MobileBackButton from './MobileBackButton.vue'

withDefaults(defineProps<{
  title: string
  fallback: string
  kind?: 'back' | 'close'
  label?: string
  standalone?: boolean
}>(), {
  kind: 'back',
  standalone: false,
})
</script>

<template>
  <header
    class="mobile-header flex-none"
    :class="standalone ? 'border-b border-line/70 bg-grouped-bg' : 'bg-canvas'"
    data-mobile-toolbar
    aria-label="工作台顶栏"
  >
    <MobileBackButton :fallback="fallback" :kind="kind" :label="label" :bare="standalone" />
    <h1 class="mobile-title">{{ title }}</h1>
    <div class="flex shrink-0 items-center gap-1">
      <slot name="actions" />
    </div>
  </header>
</template>
