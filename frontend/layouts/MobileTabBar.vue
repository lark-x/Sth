<script setup lang="ts">
import {
  BooksActiveIcon,
  BooksIcon,
  TodayActiveIcon,
  TodayIcon,
  NotebookActiveIcon as NotebookSolid,
  NotebookIcon,
  GalleryActiveIcon,
  GalleryIcon,
} from '@/components/icons'
import type { PrimaryTab } from '../router'
import { haptic } from '../lib/haptics'

const props = defineProps<{ active?: PrimaryTab }>()
const emit = defineEmits<{ select: [tab: PrimaryTab] }>()

function onTabSelect(tab: PrimaryTab) {
  haptic('light')
  emit('select', tab)
}

const tabs = [
  { id: 'today', label: '今天', icon: TodayIcon, activeIcon: TodayActiveIcon },
  { id: 'records', label: '记录', icon: NotebookIcon, activeIcon: NotebookSolid },
  { id: 'projects', label: '作品', icon: BooksIcon, activeIcon: BooksActiveIcon },
  { id: 'gallery', label: '图库', icon: GalleryIcon, activeIcon: GalleryActiveIcon },
] as const

</script>

<template>
  <nav class="mobile-tabbar" aria-label="主导航" data-mobile-tabbar>
    <div class="mobile-tabbar__items">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="mobile-tabbar__item"
        :aria-current="tab.id === active ? 'page' : undefined"
        :aria-label="tab.label"
        @click="onTabSelect(tab.id)"
      >
        <component :is="tab.id === active ? tab.activeIcon : tab.icon" class="mobile-tabbar__icon" aria-hidden="true" />
        <span class="mobile-tabbar__label">{{ tab.label }}</span>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.mobile-tabbar {
  position: relative;
  z-index: 30;
  flex: none;
  width: 100%;
  background-color: var(--tabbar-glass);
  backdrop-filter: blur(22px) saturate(160%);
  -webkit-backdrop-filter: blur(22px) saturate(160%);
  border: 0;
  border-top: 0.5px solid var(--tabbar-border);
  padding: 4px 8px calc(5px + env(safe-area-inset-bottom, 0px));
}
.mobile-tabbar__items {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  max-width: 34rem;
  margin-inline: auto;
}
.mobile-tabbar__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 50px;
  padding: 1px 6px 2px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--tab-label-size);
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: 0.01em;
  cursor: pointer;
  touch-action: manipulation;
  transition: color 160ms ease;
}
.mobile-tabbar__item:active {
  opacity: 0.72;
}
.mobile-tabbar__item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.mobile-tabbar__item[aria-current] {
  color: var(--ink);
  font-weight: 600;
}
.mobile-tabbar__icon {
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  transition: transform 160ms ease;
}
.mobile-tabbar__item:active .mobile-tabbar__icon {
  transform: scale(0.92);
}
@media (prefers-reduced-motion: reduce) {
  .mobile-tabbar__item,
  .mobile-tabbar__icon {
    transition: none;
  }
  .mobile-tabbar__item:active .mobile-tabbar__icon {
    transform: none;
  }
}
@media (max-height: 500px) {
  .mobile-tabbar {
    padding: 2px 8px calc(3px + env(safe-area-inset-bottom, 0px));
  }
  .mobile-tabbar__icon { width: 22px; height: 22px; }
  .mobile-tabbar__item {
    gap: 2px;
    min-height: 44px;
    padding: 3px 6px 2px;
  }
}
</style>
