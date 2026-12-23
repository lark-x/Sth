<script setup lang="ts">
import { BookOpen, FileText, House, Images } from '@lucide/vue'
import type { PrimaryTab } from '../router'

defineProps<{ active?: PrimaryTab; keyboard?: boolean }>()
const emit = defineEmits<{ select: [tab: PrimaryTab] }>()

const tabs = [
  { id: 'today', label: '今天', icon: House },
  { id: 'records', label: '记录', icon: FileText },
  { id: 'projects', label: '作品', icon: BookOpen },
  { id: 'gallery', label: '图库', icon: Images },
] as const
</script>

<template>
  <nav class="mobile-tabbar" :class="{ 'mobile-tabbar--keyboard': keyboard }" aria-label="主导航" data-mobile-tabbar>
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      class="mobile-tabbar__item"
      :aria-current="tab.id === active ? 'page' : undefined"
      :aria-label="tab.label"
      @click="emit('select', tab.id)"
    >
      <span class="mobile-tabbar__pill">
        <component :is="tab.icon" class="mobile-tabbar__icon" aria-hidden="true" />
      </span>
      <span class="mobile-tabbar__label">{{ tab.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.mobile-tabbar {
  position: relative;
  z-index: 30;
  flex: none;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  background-color: var(--side);
  border-top: 1px solid var(--line);
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.mobile-tabbar--keyboard {
  padding-bottom: 0;
}
.mobile-tabbar__item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 60px;
  padding: 6px 8px 5px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--text-cap);
  font-weight: 450;
  line-height: 1.25;
  cursor: pointer;
  touch-action: manipulation;
  transition: color 150ms ease, background-color 120ms ease;
}
.mobile-tabbar__item:active { background-color: var(--sel-side); }
.mobile-tabbar__item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -3px;
  border-radius: 12px;
}
.mobile-tabbar__item[aria-current] {
  color: var(--ink);
  font-weight: 600;
}
.mobile-tabbar__pill {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 30px;
  border-radius: 999px;
  background: transparent;
  transition: background-color 180ms var(--ease-out-expo);
}
.mobile-tabbar__item[aria-current] .mobile-tabbar__pill {
  background-color: color-mix(in srgb, var(--ink) 12%, transparent);
}
.mobile-tabbar__icon {
  width: 21px;
  height: 21px;
  stroke-width: 1.75;
}
.mobile-tabbar__item[aria-current] .mobile-tabbar__icon {
  stroke-width: 2.15;
}
@media (max-height: 500px) {
  .mobile-tabbar__item { min-height: 50px; padding-block: 3px; }
  .mobile-tabbar__pill { height: 26px; }
}
</style>
