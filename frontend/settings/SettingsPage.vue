<script setup lang="ts">
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'
import ProjectsPage from './ProjectsPage.vue'

const props = defineProps<{ path: string, projectId?: string }>()
</script>

<template>
  <ConnectionsPage v-if="props.path === '/settings/connections'" />
  <ProjectsPage v-else-if="props.path === '/settings/projects'" :project-id="projectId" />
  <SettingsHome v-else />
</template>
