<script setup lang="ts">
import { computed, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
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

const isSubpage = computed(() => props.path !== '/settings')
const transitionName = computed(() => {
  if (skipNextTransition.value) return ''
  return desktop.value ? 'view-crossfade' : navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
</script>

<template>
  <div v-if="desktop" class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <Transition :name="transitionName">
      <ConnectionsPage v-if="props.path === '/settings/connections'" key="connections" />
      <AiModelsPage v-else-if="props.path === '/settings/models' || props.path === '/settings/art'" key="models" />
      <div v-else-if="props.path === '/settings/lab' && showLab" key="lab" data-lab-host class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <LabPage />
      </div>
      <SettingsHome v-else key="home" :show-lab="showLab" />
    </Transition>
  </div>
  <div v-else class="mobile-stack-host relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <div
      class="mobile-stack-list flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg"
      :data-stack-inactive="isSubpage || undefined"
      :inert="isSubpage || undefined"
      :aria-hidden="isSubpage || undefined"
    >
      <SettingsHome :show-lab="showLab" />
    </div>
    <div
      class="mobile-stack-detail flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg"
      :data-stack-inactive="!isSubpage || undefined"
      :inert="!isSubpage || undefined"
      :aria-hidden="!isSubpage || undefined"
    >
      <ConnectionsPage v-if="props.path === '/settings/connections'" />
      <AiModelsPage v-else-if="props.path === '/settings/models' || props.path === '/settings/art'" />
    </div>
  </div>
</template>
