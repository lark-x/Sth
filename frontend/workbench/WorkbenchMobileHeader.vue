<script setup lang="ts">
// 作品内部移动端顶栏：放在各层页面内部随页面滑动，保持项目切换、更换封面、活动与入口切换能力。
import { computed } from 'vue'
import {
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  GlobeAltIcon as Globe,
  PhotoIcon as ImageIcon,
  WifiIcon as Wifi,
} from '@/components/icons/solar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { useRouter } from '../navigation/context'
import { pendingDecisionCount } from '../projects/decisions'
import { workbenchHref, type WorkbenchStep } from '../router'
import { ORIGINS, buildSwitchUrl, resolveSwitchTarget, switchToOrigin } from '../settings/origins'
import { STUDIO_SHELL } from '../layouts/studio-state'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import ActivityDialog from './ActivityDialog.vue'
import BookCover from './BookCover.vue'
import { PROJECT_SECTIONS as projectSections } from './sections'

const props = defineProps<{
  projectId: string
  step: WorkbenchStep
}>()

const { navigate, routePath, requestExternalLeave } = useRouter()

const activeProject = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const currentSection = computed(() => projectSections.find(item => item.id === props.step))
const decisionCount = computed(() => pendingDecisionCount(props.projectId))
const originSwitch = computed(() => (ORIGINS.loaded ? resolveSwitchTarget(ORIGINS) : null))
const originSwitchUrl = computed(() => {
  void routePath.value
  return originSwitch.value ? buildSwitchUrl(originSwitch.value.origin, location) : ''
})

function handleOriginSwitch() {
  if (!originSwitch.value) return
  switchToOrigin(originSwitch.value.kind, requestExternalLeave)
}
</script>

<template>
  <header class="mobile-header flex-none bg-paper" aria-label="工作台顶栏">
    <MobileBackButton fallback="/books" kind="back" label="返回" />
    <DropdownMenu :modal="false">
      <DropdownMenuTrigger as-child>
        <button type="button" class="mobile-project-trigger" aria-label="切换作品模块">
          <BookCover v-if="activeProject" :id="activeProject.projectId" :title="activeProject.title" compact class="mobile-project-cover" />
          <span class="mobile-project-name">{{ activeProject?.title ?? '当前作品' }}</span>
          <span class="mobile-project-step">{{ currentSection?.short ?? '作品' }}</span>
          <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" class="max-h-[70dvh] w-64 overflow-y-auto rounded-2xl bg-paper p-1.5" data-mobile-project-steps>
        <DropdownMenuItem
          v-for="section in projectSections"
          :key="section.id"
          class="min-h-11 gap-3 rounded-xl px-3 text-row"
          :class="section.id === props.step && 'bg-chip'"
          @select="navigate(workbenchHref(props.projectId, section.id), { transition: 'lateral', replace: true })"
        >
          <component :is="section.icon" class="size-4" aria-hidden="true" />
          {{ section.label }}
          <span v-if="section.id === 'canon' && decisionCount" class="text-accent-brand">{{ decisionCount > 99 ? '99+' : decisionCount }}</span>
          <Check v-if="props.step === section.id" class="ml-auto size-4" aria-hidden="true" />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem class="min-h-11 gap-3 rounded-xl px-3 text-row" @select="STUDIO_SHELL.openCoverDialog()">
          <ImageIcon class="size-4 text-ink-3" aria-hidden="true" />
          更换封面
        </DropdownMenuItem>
        <DropdownMenuItem
          v-if="originSwitch"
          class="min-h-11 gap-3 rounded-xl px-3 text-row"
          data-origin-switch-mobile
          :data-origin-target="originSwitchUrl"
          @select="handleOriginSwitch"
        >
          <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4 text-ink-3" aria-hidden="true" />
          {{ originSwitch.label }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <div class="flex shrink-0 items-center gap-1">
      <ActivityDialog :project-id="props.projectId" />
    </div>
  </header>
</template>

<style scoped>
.mobile-project-trigger {
  display: flex;
  flex: 1;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--ink);
}
.mobile-project-trigger:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.mobile-project-cover {
  width: 24px;
  border-radius: 4px;
}
.mobile-project-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-head);
  font-weight: 600;
  color: var(--ink);
}
.mobile-project-step {
  flex-shrink: 0;
  font-size: var(--text-meta);
  color: var(--ink-3);
}
</style>
