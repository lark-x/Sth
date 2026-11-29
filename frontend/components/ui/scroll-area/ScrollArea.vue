<script setup lang="ts">
// Sth 改动：不用 Reka ScrollArea。它会在运行时插入 <style> 元素，被服务端 CSP（style-src 'self'）拦下，
// 每次挂载都在控制台报一条违规。这里换成原生滚动容器，滚动条样式由 theme.css 的 .scroll-sth 统一给出。
import type { HTMLAttributes } from "vue"
import { cn } from "cn"

const props = defineProps<{ class?: HTMLAttributes["class"] }>()
</script>

<template>
  <div data-slot="scroll-area" :class="cn('scroll-sth relative overflow-y-auto overflow-x-hidden', props.class)">
    <slot />
  </div>
</template>
