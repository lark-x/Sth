<script setup lang="ts">
import { IconBooks, IconGallery, IconRecords, IconToday } from '../components/icons/CoreIcons'
import type { PrimaryTab } from '../router'

defineProps<{ active?: PrimaryTab; keyboard?: boolean }>()
const emit = defineEmits<{ select: [tab: PrimaryTab] }>()

const tabs = [
  { id: 'today', label: '今天', icon: IconToday },
  { id: 'records', label: '记录', icon: IconRecords },
  { id: 'projects', label: '作品', icon: IconBooks },
  { id: 'gallery', label: '图库', icon: IconGallery },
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
        <component :is="tab.icon" class="mobile-tabbar__icon" :active="tab.id === active" />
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
  background-color: var(--glass-strong);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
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
  padding: 5px 8px 5px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--text-tab);
  font-weight: 450;
  line-height: 1.2;
  letter-spacing: 0.01em;
  cursor: pointer;
  touch-action: manipulation;
  transition: color 150ms ease;
}
.mobile-tabbar__item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -3px;
  border-radius: 12px;
}
.mobile-tabbar__item[aria-current] {
  color: var(--ink);
  font-weight: 560;
}
.mobile-tabbar__pill {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 28px;
  background: transparent;
  transition: transform 140ms var(--ease-spring);
}
.mobile-tabbar__item:active .mobile-tabbar__pill {
  transform: scale(0.92);
}
.mobile-tabbar__icon {
  width: 23px;
  height: 23px;
}
@media (prefers-reduced-motion: reduce) {
  .mobile-tabbar__pill {
    transition: none;
  }
  .mobile-tabbar__item:active .mobile-tabbar__pill {
    transform: none;
  }
}
@media (max-height: 500px) {
  .mobile-tabbar__item { min-height: 50px; padding-block: 3px; }
  .mobile-tabbar__pill { height: 24px; }
}
</style>
