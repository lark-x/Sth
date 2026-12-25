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
const indicatorStyle = ref<{ transform: string; width: string }>({
  transform: 'translate3d(0, 0, 0)',
  width: '28px',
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
  const barW = 28
  const left = activeEl.offsetLeft + Math.round((activeEl.offsetWidth - barW) / 2)
  indicatorStyle.value = {
    transform: `translate3d(${left}px, 0, 0)`,
    width: `${barW}px`,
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
  background-color: var(--tabbar-glass);
  backdrop-filter: blur(22px) saturate(160%);
  -webkit-backdrop-filter: blur(22px) saturate(160%);
  border: 0;
  border-top: 0.5px solid var(--tabbar-border);
  padding: 0 8px calc(6px + env(safe-area-inset-bottom, 0px));
}
.mobile-tabbar__capsule {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  contain: layout style;
  max-width: 30rem;
  margin-inline: auto;
  padding: 4px 0 0;
  border-radius: 0;
  background: transparent;
  border: 0;
  box-shadow: none;
}
.mobile-tabbar__indicator {
  position: absolute;
  top: 0;
  left: 0;
  height: 2.5px;
  border-radius: 999px;
  background: var(--accent-brand);
  box-shadow: none;
  pointer-events: none;
  transition: transform 260ms var(--ease-spring), width 260ms var(--ease-spring);
}
.mobile-tabbar__item {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 48px;
  padding: 5px 6px 2px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--text-tab);
  font-weight: 500;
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
.mobile-tabbar__item--fallback::before {
  content: '';
  position: absolute;
  top: -4px;
  left: 50%;
  width: 28px;
  height: 2.5px;
  transform: translateX(-50%);
  border-radius: 999px;
  background: var(--accent-brand);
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
    padding: 0 8px calc(3px + env(safe-area-inset-bottom, 0px));
  }
  .mobile-tabbar__item {
    min-height: 44px;
    padding: 3px 6px 2px;
  }
}
</style>
