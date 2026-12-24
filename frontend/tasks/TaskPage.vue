<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import MobilePageHeader from '../layouts/MobilePageHeader.vue'
import MobileStack from '../layouts/MobileStack.vue'
import { useRouter } from '../navigation/context'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'
import type { TaskItem } from './types'

const props = defineProps<{ path: string, kind?: TaskItem['kind'], href?: string }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const { back } = useRouter()
const detail = computed(() => props.kind && props.href ? { kind: props.kind, href: props.href } : null)
const cachedDetail = ref<{ kind: TaskItem['kind'], href: string } | null>(detail.value)
watch(detail, value => {
  if (value) cachedDetail.value = value
})
const renderedDetail = computed(() => detail.value ?? cachedDetail.value)
</script>

<template>
  <template v-if="desktop">
    <TaskList v-if="!detail" :preset-kind="props.kind" />
    <TaskDetail v-else :kind="detail.kind" :href="detail.href" />
  </template>
  <MobileStack
    v-else
    :open="Boolean(detail)"
    bg-class="bg-grouped-bg"
    @back="opts => back('/jobs', opts)"
    @after-leave="cachedDetail = null"
  >
    <template #underlay>
      <MobilePageHeader
        kind="close"
        label="关闭任务"
        :title="props.kind === 'research' ? '外部研究' : '任务'"
        fallback="/"
        standalone
      />
      <TaskList :preset-kind="props.kind" />
    </template>
    <template #top>
      <MobilePageHeader kind="back" label="返回" title="任务详情" fallback="/jobs" standalone />
      <TaskDetail v-if="renderedDetail" :kind="renderedDetail.kind" :href="renderedDetail.href" />
    </template>
  </MobileStack>
</template>
