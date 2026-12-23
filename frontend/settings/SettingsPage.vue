<script setup lang="ts">
import { computed, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { isAndroidHost } from './origins'
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'

const LabPage = lazyView(() => import('../lab/LabPage.vue'))
const { replace } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const mobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const showLab = computed(() => desktop.value && !mobileBrowser && !isAndroidHost())
const props = defineProps<{ path: string; projectId?: string }>()
watch([() => props.path, showLab], ([path, allowed]) => {
  if (path === '/settings/lab' && !allowed) replace('/settings')
}, { immediate: true })
</script>

<template>
  <ConnectionsPage v-if="props.path === '/settings/connections'" />
  <div v-else-if="props.path === '/settings/lab' && showLab" data-lab-host class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <LabPage />
  </div>
  <SettingsHome v-else :show-lab="showLab" />
</template>
