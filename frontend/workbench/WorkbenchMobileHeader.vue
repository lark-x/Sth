<script setup lang="ts">
// 作品模块移动端顶栏：统一为「< 返回」+ 清晰模块标题 + 活动入口，模块切换统一收归作品概览 Hub。
import { computed } from 'vue'
import { ChevronLeftIcon } from '@/components/icons/solar'
import { Button } from '@/components/ui/button'
import { useRouter } from '../navigation/context'
import { workbenchHref, type WorkbenchStep } from '../router'
import ActivityDialog from './ActivityDialog.vue'
import { PROJECT_SECTIONS as projectSections } from './sections'

const props = defineProps<{
  projectId: string
  step: WorkbenchStep
}>()

const { navigate, back } = useRouter()
const currentSection = computed(() => projectSections.find(item => item.id === props.step))

function backToHub() {
  const hub = workbenchHref(props.projectId, 'hub')
  const from = typeof history.state?.sthFrom === 'string' ? history.state.sthFrom : ''
  if (from && new URL(from, location.origin).searchParams.get('step') === 'hub') {
    back(hub)
    return
  }
  navigate(hub, { transition: 'pop', replace: true })
}
</script>

<template>
  <header class="mobile-header flex-none bg-canvas" aria-label="工作台顶栏">
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="返回"
      class="-ml-2 size-11 shrink-0 rounded-full bg-transparent text-ink shadow-none transition-[transform,background-color] duration-150 hover:bg-chip/60 active:scale-[0.92] active:bg-chip sm:size-11"
      @click="backToHub"
    >
      <ChevronLeftIcon class="size-6" aria-hidden="true" />
    </Button>
    <h1 class="mobile-title">{{ currentSection?.label ?? '作品' }}</h1>
    <div class="flex shrink-0 items-center gap-1">
      <ActivityDialog :project-id="props.projectId" />
    </div>
  </header>
</template>
