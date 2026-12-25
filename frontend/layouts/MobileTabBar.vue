<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  BookOpenActiveIcon as BookOpenSolid,
  BookOpenIcon,
  DocumentTextActiveIcon as DocumentTextSolid,
  DocumentTextIcon,
  HomeActiveIcon as HomeSolid,
  HomeIcon,
  PhotoActiveIcon as PhotoSolid,
  PhotoIcon,
} from '@/components/icons/solar'
import type { PrimaryTab } from '../router'
import { haptic } from '../lib/haptics'

const props = defineProps<{ active?: PrimaryTab }>()
const emit = defineEmits<{ select: [tab: PrimaryTab] }>()

function onTabSelect(tab: PrimaryTab) {
  haptic('light')
  emit('select', tab)
}

const tabs = [
  { id: 'today', label: '今天', icon: HomeIcon, activeIcon: HomeSolid },
  { id: 'records', label: '记录', icon: DocumentTextIcon, activeIcon: DocumentTextSolid },
  { id: 'projects', label: '作品', icon: BookOpenIcon, activeIcon: BookOpenSolid },
  { id: 'gallery', label: '图库', icon: PhotoIcon, activeIcon: PhotoSolid },
] as const

const capsuleRef = ref<HTMLElement>()
const btnRefs = new Map<string, HTMLElement>()
const indicatorReady = ref(false)
const indicatorStyle = ref<{ transform: string; width: string; height: string }>({
  transform: 'translate3d(0, 0, 0)',
  width: '0px',
  height: '0px',
})

function setBtnRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) btnRefs.set(id, el)
  else btnRefs.delete(id)
}

function measure() {
  const activeEl = props.active ? btnRefs.get(props.active) : undefined
  if (!activeEl || !capsuleRef.value || activeEl.offsetWidth === 0) {
    indicatorReady.value = false
    return
  }
  indicatorStyle.value = {
    transform: `translate3d(${activeEl.offsetLeft}px, ${activeEl.offsetTop}px, 0)`,
    width: `${activeEl.offsetWidth}px`,
    height: `${activeEl.offsetHeight}px`,
  }
  indicatorReady.value = true
}

let ro: ResizeObserver | undefined
onMounted(() => {
  void nextTick(measure)
  if (typeof ResizeObserver !== 'undefined' && capsuleRef.value) {
    ro = new ResizeObserver(() => measure())
    ro.observe(capsuleRef.value)
  }
})
onBeforeUnmount(() => ro?.disconnect())
watch(() => props.active, () => {
  void nextTick(measure)
})
</script>

<template>
  <nav class="mobile-tabbar" aria-label="主导航" data-mobile-tabbar>
    <div ref="capsuleRef" class="mobile-tabbar__capsule">
      <span
        v-if="indicatorReady"
        class="mobile-tabbar__indicator"
        :style="indicatorStyle"
        aria-hidden="true"
      />
      <button
        v-for="tab in tabs"
        :key="tab.id"
        :ref="el => setBtnRef(tab.id, el)"
        type="button"
        class="mobile-tabbar__item"
        :class="tab.id === active && !indicatorReady && 'mobile-tabbar__item--fallback'"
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
  background: transparent;
  border: 0;
  padding: 6px 14px calc(10px + env(safe-area-inset-bottom, 0px));
}
.mobile-tabbar__capsule {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  contain: layout style;
  padding: 4px;
  border-radius: 999px;
  background-color: var(--tabbar-glass);
  backdrop-filter: blur(24px) saturate(185%);
  -webkit-backdrop-filter: blur(24px) saturate(185%);
  border: 1px solid var(--tabbar-border);
  box-shadow: var(--tabbar-shadow);
}
.mobile-tabbar__indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 999px;
  background: var(--tabbar-active-bg);
  box-shadow: var(--tabbar-active-shadow);
  pointer-events: none;
  transition: transform 240ms var(--ease-spring), width 240ms var(--ease-spring), height 240ms var(--ease-spring);
}
.mobile-tabbar__item {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 48px;
  padding: 4px 6px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--text-tab);
  font-weight: 450;
  line-height: 1.2;
  letter-spacing: 0.01em;
  cursor: pointer;
  touch-action: manipulation;
  transition: color 160ms ease;
}
.mobile-tabbar__item:active .mobile-tabbar__icon {
  transform: scale(0.88);
}
.mobile-tabbar__item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.mobile-tabbar__item[aria-current] {
  color: var(--accent-brand);
  font-weight: 600;
}
.mobile-tabbar__item--fallback {
  background: var(--tabbar-active-bg);
  box-shadow: var(--tabbar-active-shadow);
}
.mobile-tabbar__icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  transition: transform 160ms var(--ease-spring);
}
@media (prefers-reduced-motion: reduce) {
  .mobile-tabbar__indicator,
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
    padding: 4px 12px calc(6px + env(safe-area-inset-bottom, 0px));
  }
  .mobile-tabbar__capsule {
    padding: 3px;
  }
  .mobile-tabbar__item {
    min-height: 44px;
    padding: 3px 6px;
  }
}
</style>
