<script setup lang="ts">
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'

const props = defineProps<{ path: string; projectId?: string }>()
</script>

<template>
  <ConnectionsPage v-if="props.path === '/settings/connections'" />
  <SettingsHome v-else />
</template>
