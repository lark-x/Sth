<script setup lang="ts">
import { computed, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { isAndroidHost } from './origins'
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'
import TextModelsPage from './TextModelsPage.vue'
import ArtSettingsPage from './ArtSettingsPage.vue'

const LabPage = lazyView(() => import('../lab/LabPage.vue'))
const { replace, navDirection } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const mobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const showLab = computed(() => desktop.value && !mobileBrowser && !isAndroidHost())
const props = defineProps<{ path: string; projectId?: string }>()
watch([() => props.path, showLab], ([path, allowed]) => {
  if (path === '/settings/lab' && !allowed) replace('/settings')
}, { immediate: true })

const transitionName = computed(() => {
  if (desktop.value) return 'view-crossfade'
  return navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
</script>

<template>
  <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <Transition :name="transitionName">
      <ConnectionsPage v-if="props.path === '/settings/connections'" key="connections" />
      <TextModelsPage v-else-if="props.path === '/settings/models'" key="models" />
      <ArtSettingsPage v-else-if="props.path === '/settings/art'" key="art" />
      <div v-else-if="props.path === '/settings/lab' && showLab" key="lab" data-lab-host class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <LabPage />
      </div>
      <SettingsHome v-else key="home" :show-lab="showLab" />
    </Transition>
  </div>
</template>
