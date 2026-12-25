<script setup lang="ts">
// 移动端作品概览 Hub：承接书架到六大模块间的统一入口，替代顶栏下拉切换器。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  ChevronRightIcon,
  GlobeAltIcon as Globe,
  PhotoIcon as ImageIcon,
  WifiIcon as Wifi,
} from '@/components/icons/solar'
import { getProjectInventory } from '../api/query-cache'
import type { ProjectInventory } from '../api/provenance-types'
import { Button } from '@/components/ui/button'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { LIBRARY } from '../library/library'
import { useRouter } from '../navigation/context'
import { pendingDecisionCount } from '../projects/decisions'
import { workbenchHref, type WorkbenchStep } from '../router'
import { ORIGINS, buildSwitchUrl, resolveSwitchTarget, switchToOrigin } from '../settings/origins'
import { PROJECTS, loadProfile } from '../settings/projects'
import ActivityDialog from './ActivityDialog.vue'
import BookCover from './BookCover.vue'
import { resumeHref } from './reading'
import { PROJECT_SECTIONS } from './sections'

const props = defineProps<{ projectId: string }>()
const { navigate, routePath, requestExternalLeave } = useRouter()

const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const profile = computed(() => PROJECTS.profiles[props.projectId])
const summary = computed(() => profile.value?.summary?.trim() ?? '')
const decisionCount = computed(() => pendingDecisionCount(props.projectId))
const inventory = ref<ProjectInventory | null>(null)
const resumeTarget = computed(() => resumeHref(props.projectId))

const originSwitch = computed(() => (ORIGINS.loaded ? resolveSwitchTarget(ORIGINS) : null))
const originSwitchUrl = computed(() => {
  void routePath.value
  return originSwitch.value ? buildSwitchUrl(originSwitch.value.origin, location) : ''
})

let ticket = 0
let disposed = false

async function loadHubData(id: string) {
  const mine = ++ticket
  if (!PROJECTS.profiles[id] && PROJECTS.state[id] !== 'loading') void loadProfile(id)
  try {
    const res = await getProjectInventory(id)
    if (!disposed && mine === ticket && props.projectId === id) inventory.value = res
  } catch {
    /* Hub stays navigable even when inventory counts are unavailable. */
  }
}

watch(
  () => props.projectId,
  id => {
    inventory.value = null
    if (id) void loadHubData(id)
  },
  { immediate: true, flush: 'sync' },
)

onBeforeUnmount(() => {
  disposed = true
  ticket++
})

const progressLine = computed(() => {
  const counts = inventory.value?.counts
  if (!counts) return ''
  const parts: string[] = []
  if (counts.chapters) parts.push(`${counts.chapters} 章`)
  if (counts.scenes) parts.push(`${counts.adoptedScenes}/${counts.scenes} 幕已定稿`)
  if (counts.charactersOwned) parts.push(`${counts.charactersOwned} 位人物`)
  return parts.join(' · ')
})

function sectionMeta(id: WorkbenchStep): { text: string; accent?: boolean } {
  const counts = inventory.value?.counts
  if (id === 'story') {
    return { text: counts ? `${counts.chapters} 章 · ${counts.scenes} 幕` : '章节目录' }
  }
  if (id === 'canon') {
    if (decisionCount.value > 0) return { text: `待拍板 ${decisionCount.value > 99 ? '99+' : decisionCount.value}`, accent: true }
    return { text: counts ? `${counts.confirmedDecisions} 条决定` : '决定与事实' }
  }
  if (id === 'cast') {
    return { text: counts ? `${counts.charactersOwned} 人 · ${counts.entitiesOwned} 设` : '人物与设定' }
  }
  if (id === 'world') return { text: '查看画风与母图' }
  if (id === 'gallery') return { text: counts ? `${counts.projectAssets} 项` : '图片与音频' }
  return { text: 'Markdown / HTML' }
}

const primarySections = computed(() =>
  (['story', 'canon', 'cast'] as const).map(id => PROJECT_SECTIONS.find(s => s.id === id)!),
)
const secondarySections = computed(() =>
  (['world', 'gallery', 'export'] as const).map(id => PROJECT_SECTIONS.find(s => s.id === id)!),
)

function openModule(step: WorkbenchStep) {
  navigate(workbenchHref(props.projectId, step), { transition: 'push' })
}

function handleContinue() {
  navigate(resumeTarget.value || workbenchHref(props.projectId, 'story'), { transition: 'push' })
}

function handleOriginSwitch() {
  if (!originSwitch.value) return
  switchToOrigin(originSwitch.value.kind, requestExternalLeave)
}
</script>

<template>
  <div data-project-hub class="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas text-ink">
    <header class="mobile-header flex-none bg-canvas" aria-label="作品概览顶栏">
      <MobileBackButton fallback="/books" label="作品" />
      <h1 class="mobile-title">{{ project?.title ?? '作品' }}</h1>
      <div class="flex shrink-0 items-center gap-1">
        <ActivityDialog :project-id="props.projectId" />
      </div>
    </header>

    <main class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-[calc(1.75rem+env(safe-area-inset-bottom,0px))]">
      <div class="mx-auto w-full max-w-xl space-y-6">
        <section class="ios-group rounded-[24px] p-4.5">
          <div class="flex items-start gap-4">
            <BookCover
              v-if="project"
              :id="project.projectId"
              :title="project.title"
              class="w-18 shrink-0 rounded-lg shadow-book"
            />
            <div class="min-w-0 flex-1 space-y-1.5">
              <h2 class="break-words text-head font-semibold tracking-tight text-ink">{{ project?.title ?? '当前作品' }}</h2>
              <p v-if="summary" class="line-clamp-2 text-meta leading-relaxed text-ink-2">{{ summary }}</p>
              <p v-if="progressLine" class="text-meta tabular-nums text-ink-3">{{ progressLine }}</p>
              <p v-else class="text-meta text-ink-3">选择下方模块开始阅读或创作</p>
            </div>
          </div>
          <Button type="button" variant="accent" class="mt-4 h-11 w-full rounded-[14px] text-row font-semibold" @click="handleContinue">
            {{ resumeTarget ? '继续写作' : '进入章节与正文' }}
          </Button>
        </section>

        <section data-project-hub-modules aria-labelledby="hub-primary-heading" class="space-y-2">
          <h3 id="hub-primary-heading" class="mobile-section px-1">创作与审阅</h3>
          <div class="ios-group ios-list overflow-hidden rounded-[20px] [--ios-divider-inset:3.75rem]">
            <button
              v-for="section in primarySections"
              :key="section.id"
              type="button"
              :data-hub-step="section.id"
              class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              @click="openModule(section.id)"
            >
              <span
                class="flex size-8 shrink-0 items-center justify-center rounded-[10px]"
                :class="section.id === 'canon' && decisionCount > 0 ? 'bg-accent-brand-soft text-accent-brand' : 'bg-canvas text-ink-2'"
                aria-hidden="true"
              >
                <component :is="section.icon" class="size-4.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ section.label }}</span>
              <span
                class="shrink-0 rounded-full px-2 py-0.5 text-cap font-medium tabular-nums"
                :class="sectionMeta(section.id).accent ? 'bg-accent-brand-soft text-accent-brand' : 'text-ink-3'"
              >
                {{ sectionMeta(section.id).text }}
              </span>
              <ChevronRightIcon class="size-4 shrink-0 text-ink-3/70" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section aria-labelledby="hub-secondary-heading" class="space-y-2">
          <h3 id="hub-secondary-heading" class="mobile-section px-1">设定与输出</h3>
          <div class="ios-group ios-list overflow-hidden rounded-[20px] [--ios-divider-inset:3.75rem]">
            <button
              v-for="section in secondarySections"
              :key="section.id"
              type="button"
              :data-hub-step="section.id"
              class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              @click="openModule(section.id)"
            >
              <span class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-canvas text-ink-2" aria-hidden="true">
                <component :is="section.icon" class="size-4.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ section.label }}</span>
              <span class="shrink-0 text-meta tabular-nums text-ink-3">{{ sectionMeta(section.id).text }}</span>
              <ChevronRightIcon class="size-4 shrink-0 text-ink-3/70" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section aria-label="作品工具" class="space-y-2">
          <div class="ios-group ios-list overflow-hidden rounded-[20px] [--ios-divider-inset:3.75rem]">
            <button
              type="button"
              class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              @click="STUDIO_SHELL.openCoverDialog()"
            >
              <span class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-canvas text-ink-2" aria-hidden="true">
                <ImageIcon class="size-4.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">更换封面</span>
              <ChevronRightIcon class="size-4 shrink-0 text-ink-3/70" aria-hidden="true" />
            </button>
            <button
              v-if="originSwitch"
              type="button"
              data-origin-switch-mobile
              :data-origin-target="originSwitchUrl"
              class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              @click="handleOriginSwitch"
            >
              <span class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-canvas text-ink-2" aria-hidden="true">
                <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-4.5" />
              </span>
              <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">{{ originSwitch.label }}</span>
              <ChevronRightIcon class="size-4 shrink-0 text-ink-3/70" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>
