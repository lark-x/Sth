<script setup lang="ts">
import { computed } from 'vue'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'
import type { TaskItem } from './types'

const props = defineProps<{ path: string, kind?: TaskItem['kind'], href?: string }>()
const detail = computed(() => props.kind && props.href ? { kind: props.kind, href: props.href } : null)
</script>

<template>
  <TaskList v-if="!detail" :preset-kind="props.kind" />
  <TaskDetail v-else :kind="detail.kind" :href="detail.href" />
</template>
