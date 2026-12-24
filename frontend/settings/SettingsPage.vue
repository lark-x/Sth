<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import MobilePageHeader from '../layouts/MobilePageHeader.vue'
import MobileStack from '../layouts/MobileStack.vue'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { isAndroidHost } from './origins'
import SettingsHome from './SettingsHome.vue'
import ConnectionsPage from './ConnectionsPage.vue'
import AiModelsPage from './AiModelsPage.vue'

const LabPage = lazyView(() => import('../lab/LabPage.vue'))
const { back, replace, navDirection, skipNextTransition } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const mobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const showLab = computed(() => desktop.value && !mobileBrowser && !isAndroidHost())
const props = defineProps<{ path: string; projectId?: string }>()
watch([() => props.path, showLab], ([path, allowed]) => {
  if (path === '/settings/lab' && !allowed) replace('/settings')
}, { immediate: true })

const subpage = computed<'connections' | 'models' | ''>(() => {
  if (props.path === '/settings/connections') return 'connections'
  if (props.path === '/settings/models' || props.path === '/settings/art') return 'models'
  return ''
})
const cachedSubpage = ref<'connections' | 'models' | ''>(subpage.value)
watch(subpage, value => {
  if (value) cachedSubpage.value = value
})
const renderedSubpage = computed(() => subpage.value || cachedSubpage.value)
const isSubpage = computed(() => Boolean(subpage.value))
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
  <MobileStack
    v-else
    :open="isSubpage"
    bg-class="bg-grouped-bg"
    @back="opts => back('/settings', opts)"
    @after-leave="cachedSubpage = ''"
  >
    <template #underlay>
      <MobilePageHeader kind="close" label="关闭设置" title="设置" fallback="/" standalone />
      <SettingsHome :show-lab="showLab" />
    </template>
    <template #top>
      <MobilePageHeader
        kind="back"
        label="返回"
        :title="renderedSubpage === 'connections' ? '连接' : 'AI 模型'"
        fallback="/settings"
        standalone
      />
      <ConnectionsPage v-if="renderedSubpage === 'connections'" />
      <AiModelsPage v-else-if="renderedSubpage === 'models'" />
    </template>
  </MobileStack>
</template>
