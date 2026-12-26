<script setup lang="ts">
import { computed, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import MobilePageHeader from '../layouts/MobilePageHeader.vue'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { isAndroidHost } from './origins'
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'
import AiModelsPage from './AiModelsPage.vue'

const LabPage = lazyView(() => import('../lab/LabPage.vue'))
const { replace, navDirection, skipNextTransition } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const mobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const showLab = computed(() => desktop.value && !mobileBrowser && !isAndroidHost())
const props = defineProps<{ path: string; projectId?: string }>()
watch([() => props.path, showLab], ([path, allowed]) => {
  if (path === '/settings/lab' && !allowed) replace('/settings')
}, { immediate: true })

const subpage = computed<'connections' | 'models' | ''>(() => {
  if (props.path === '/settings/connections') return 'connections'
  if (props.path === '/settings/models' || props.path === '/settings/art') return 'models'
  return ''
})
const transitionName = computed(() => {
  if (skipNextTransition.value) return ''
  return desktop.value ? 'view-crossfade' : navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
function onBeforeLeave(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
}
function onEnter(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = false
    el.removeAttribute('aria-hidden')
  }
}
</script>

<template>
  <div v-if="desktop" class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <Transition :name="transitionName" @before-leave="onBeforeLeave" @enter="onEnter">
      <ConnectionsPage v-if="props.path === '/settings/connections'" key="connections" />
      <AiModelsPage v-else-if="props.path === '/settings/models' || props.path === '/settings/art'" key="models" />
      <div v-else-if="props.path === '/settings/lab' && showLab" key="lab" data-lab-host class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <LabPage />
      </div>
      <SettingsHome v-else key="home" :show-lab="showLab" />
    </Transition>
  </div>
  <div v-else class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <Transition :name="transitionName" @before-leave="onBeforeLeave" @enter="onEnter">
      <div v-if="!subpage" key="settings-home" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
        <MobilePageHeader kind="close" label="关闭设置" title="设置" fallback="/" standalone />
        <SettingsHome :show-lab="showLab" />
      </div>
      <div v-else :key="'settings-' + subpage" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
        <MobilePageHeader
          kind="back"
          label="返回"
          :title="subpage === 'connections' ? '连接' : 'AI 模型'"
          fallback="/settings"
          standalone
        />
        <ConnectionsPage v-if="subpage === 'connections'" />
        <AiModelsPage v-else />
      </div>
    </Transition>
  </div>
</template>
