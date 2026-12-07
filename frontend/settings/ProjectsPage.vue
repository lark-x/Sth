<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ProjectOverviewPage from '../projects/ProjectOverviewPage.vue'

type ProjectTab = 'overview' | 'bible' | 'facts' | 'export'
const props = defineProps<{ projectId?: string, tab?: ProjectTab }>()
const queryTab = ref<ProjectTab>('overview')
function readQueryTab() {
  const value = new URLSearchParams(location.search).get('tab')
  queryTab.value = value === 'bible' || value === 'facts' || value === 'export' ? value : 'overview'
}
const initialTab = computed(() => props.tab ?? queryTab.value)
watch(() => props.projectId, readQueryTab, { immediate: true })
window.addEventListener('popstate', readQueryTab)
window.addEventListener('sth:navigate', readQueryTab)
onBeforeUnmount(() => {
  window.removeEventListener('popstate', readQueryTab)
  window.removeEventListener('sth:navigate', readQueryTab)
})
</script>

<template>
  <ProjectOverviewPage :project-id="projectId" :initial-tab="initialTab" from-settings />
</template>
