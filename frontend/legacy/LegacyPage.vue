<script setup lang="ts">
import { computed } from 'vue'
import LegacyDetail from './LegacyDetail.vue'
import LegacyList from './LegacyList.vue'
import TaskList from '../tasks/TaskList.vue'

const props = defineProps<{ kind: 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition' | 'research', id?: string, revision?: number, sceneId?: string, projectId?: string, q?: string }>()
const showDetail = computed(() => !!props.id && props.kind !== 'research')
</script>

<template>
  <TaskList v-if="kind === 'research'" preset-kind="research" />
  <LegacyList v-else-if="!showDetail" :kind="kind" :scene-id="props.sceneId" :project-id="props.projectId" :q="props.q" />
  <LegacyDetail v-else :kind="kind" :id="props.id!" :revision="props.revision" :scene-id="props.sceneId" :project-id="props.projectId" :q="props.q" />
</template>
