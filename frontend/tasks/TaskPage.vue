<script setup lang="ts">
import { computed } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import MobilePageHeader from '../layouts/MobilePageHeader.vue'
import { useRouter } from '../navigation/context'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'
import type { TaskItem } from './types'

const props = defineProps<{ path: string, kind?: TaskItem['kind'], href?: string }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const { navDirection, skipNextTransition, routePath } = useRouter()
const detail = computed(() => props.kind && props.href ? { kind: props.kind, href: props.href } : null)
const fromSettings = computed(() => {
  void routePath.value
  return typeof history.state?.sthFrom === 'string' && history.state.sthFrom.startsWith('/settings')
})
const transitionName = computed(() => {
  if (skipNextTransition.value) return ''
  return navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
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
  <template v-if="desktop">
    <TaskList v-if="!detail" :preset-kind="props.kind" />
    <TaskDetail v-else :kind="detail.kind" :href="detail.href" />
  </template>
  <div v-else class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
    <Transition :name="transitionName" @before-leave="onBeforeLeave" @enter="onEnter">
      <div v-if="!detail" key="tasks-list" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
        <MobilePageHeader
          :kind="fromSettings ? 'back' : 'close'"
          :label="fromSettings ? '返回' : '关闭任务'"
          :title="props.kind === 'research' ? '外部研究' : '任务'"
          :fallback="fromSettings ? '/settings' : '/'"
          standalone
        />
        <TaskList :preset-kind="props.kind" />
      </div>
      <div v-else :key="detail.href" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg">
        <MobilePageHeader kind="back" label="返回" title="任务详情" fallback="/jobs" standalone />
        <TaskDetail :kind="detail.kind" :href="detail.href" />
      </div>
    </Transition>
  </div>
</template>
