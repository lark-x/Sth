<script setup lang="ts">
import AtelierListRow from '../components/atelier/AtelierListRow.vue'
import { AtelierDisclosure } from '../components/atelier'
// 移动端作品概览 Hub：承接书架到六大模块间的统一入口，替代顶栏下拉切换器。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '../components/ui/button'
import {
  ChevronRightIcon,
  GlobeAltIcon as Globe,
  WifiIcon as Wifi,
} from '@/components/icons'
import { getProjectInventory } from '../api/query-cache'
import type { ProjectInventory } from '../api/provenance-types'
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
import { resumeHref, resumeSceneId } from './reading'
import { visits, visitHref } from '../layouts/visits'
import { PROJECT_SECTIONS } from './sections'

const props = defineProps<{ projectId: string }>()
const { navigate, routePath, requestExternalLeave } = useRouter()

const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const profile = computed(() => PROJECTS.profiles[props.projectId])
const summary = computed(() => profile.value?.summary?.trim() ?? '')
const decisionCount = computed(() => pendingDecisionCount(props.projectId))
const inventory = ref<ProjectInventory | null>(null)
const lastScene = computed(() => visits.value.find(item =>
  item.kind === 'scene' && item.projectId === props.projectId &&
  (!inventory.value || inventory.value.chapters.some(chapter => chapter.scenes.some(scene => scene.sceneId === item.id))),
))
const resumeTarget = computed(() => {
  if (lastScene.value) return visitHref(lastScene.value)
  const sceneId = resumeSceneId(props.projectId)
  if (inventory.value && !inventory.value.chapters.some(chapter => chapter.scenes.some(scene => scene.sceneId === sceneId))) return ''
  return resumeHref(props.projectId)
})
const chapterPreview = computed(() => {
  const chapters = inventory.value?.chapters
  if (!chapters) return
  const sceneId = lastScene.value?.id || resumeSceneId(props.projectId)
  const chapter = chapters.find(item => item.scenes.some(scene => scene.sceneId === sceneId))
    ?? chapters.find(item => item.scenes.length)
  if (!chapter) return
  const current = chapter.scenes.findIndex(scene => scene.sceneId === sceneId)
  const start = Math.max(0, Math.min(current - 1, chapter.scenes.length - 3))
  return { title: chapter.title, scenes: chapter.scenes.slice(start, start + 3), sceneId }
})

const sceneStatus = {
  adopted: '已定稿',
  adopted_newer_draft: '有新稿',
  unadopted: '待定稿',
  empty: '未写',
}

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
  if (counts.scenes) parts.push(counts.adoptedScenes ? `${counts.adoptedScenes}/${counts.scenes} 幕已定稿` : `${counts.scenes} 幕`)
  if (counts.charactersOwned) parts.push(`${counts.charactersOwned} 位人物`)
  return parts.join(' · ')
})

function sectionMeta(id: WorkbenchStep): { text: string; accent?: boolean } {
  const counts = inventory.value?.counts
  if (id === 'canon') {
    if (decisionCount.value > 0) return { text: `待拍板 ${decisionCount.value > 99 ? '99+' : decisionCount.value}`, accent: true }
    return { text: counts?.confirmedDecisions ? `${counts.confirmedDecisions} 条决定` : '确认故事中的关键事实' }
  }
  if (id === 'cast') {
    const parts = []
    if (counts?.charactersOwned) parts.push(`${counts.charactersOwned} 位人物`)
    if (counts?.entitiesOwned) parts.push(`${counts.entitiesOwned} 项设定`)
    return { text: parts.join(' · ') || '添加人物、地点和物品' }
  }
  if (id === 'world') return { text: '查看画风与母图' }
  if (id === 'gallery') return { text: counts?.projectAssets ? `${counts.projectAssets} 项` : '图片与音频' }
  return { text: 'Markdown / HTML' }
}

const primarySections = computed(() =>
  (['canon', 'cast'] as const).map(id => PROJECT_SECTIONS.find(s => s.id === id)!),
)
const secondarySections = computed(() =>
  (['world', 'gallery', 'export'] as const).map(id => PROJECT_SECTIONS.find(s => s.id === id)!),
)
function openModule(step: WorkbenchStep) {
  navigate(workbenchHref(props.projectId, step), { transition: 'push' })
}

function handleContinue() {
  const sceneId = chapterPreview.value?.scenes[0]?.sceneId
  navigate(resumeTarget.value || workbenchHref(props.projectId, 'story', { sceneId }), { transition: 'push' })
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
      <h1 class="mobile-title">作品概览</h1>
      <div class="flex shrink-0 items-center gap-1">
        <ActivityDialog :project-id="props.projectId" />
      </div>
    </header>

    <main class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-[calc(1.75rem+env(safe-area-inset-bottom,0px))]">
      <div class="mx-auto w-full max-w-xl space-y-[var(--section-gap)]">
        <section data-project-writing-focus class="space-y-4">
          <div class="flex items-center gap-4">
            <Button
              v-if="project"
              type="button"
              variant="ghost"
              size="icon"
              class="!h-auto !w-20 shrink-0 rounded-lg p-0 shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              :aria-label="'更换封面：' + project.title"
              @click="STUDIO_SHELL.openCoverDialog()"
            >
              <BookCover :id="project.projectId" :title="project.title" class="w-full rounded-md shadow-book" />
            </Button>
            <div class="min-w-0 flex-1">
              <h2 class="line-clamp-3 text-title font-semibold leading-snug text-balance text-ink [overflow-wrap:anywhere]">{{ project?.title }}</h2>
              <p v-if="summary" class="mobile-excerpt mt-1.5 line-clamp-3 text-ink-2">{{ summary }}</p>
              <p v-if="progressLine" class="mt-2 text-meta text-pretty tabular-nums text-ink-3">{{ progressLine }}</p>
            </div>
          </div>
          <Button variant="default" :data-hub-step="chapterPreview ? undefined : 'story'" class="min-h-13 w-full justify-between text-row font-semibold has-[>svg]:px-4" @click="handleContinue">
            <span class="shrink-0">{{ resumeTarget ? '继续写作' : chapterPreview ? '打开正文' : '进入章节与正文' }}</span>
            <span v-if="lastScene?.title" class="ml-2 min-w-0 flex-1 truncate text-right text-ui font-normal">{{ lastScene.title }}</span>
            <ChevronRightIcon class="size-5" aria-hidden="true" />
          </Button>
        </section>

        <button
          v-if="decisionCount > 0"
          type="button"
          data-hub-pending-decisions
          :aria-label="'待处理：' + decisionCount + ' 项待拍板，打开拍板与事实'"
          class="flex min-h-13 w-full items-center gap-3 rounded-xl border border-line bg-paper px-3.5 py-2.5 text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          @click="openModule('canon')"
        >
          <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-brand-soft text-accent-brand">
            <component :is="primarySections.find(section => section.id === 'canon')?.icon" class="size-5" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-row font-semibold text-ink">待处理</span>
            <span class="block truncate text-meta text-ink-2">{{ decisionCount > 99 ? '99+' : decisionCount }} 项待拍板</span>
          </span>
          <ChevronRightIcon class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
        </button>

        <section v-if="chapterPreview" aria-labelledby="chapter-preview-title">
          <div class="mb-1 flex items-center justify-between gap-3">
            <h3 id="chapter-preview-title" class="line-clamp-2 min-w-0 text-head font-semibold text-balance [overflow-wrap:anywhere]">{{ chapterPreview.title }}</h3>
            <Button data-hub-step="story" variant="ghost" class="-mr-2 min-h-11 px-2 text-ui text-accent-brand" @click="openModule('story')">全部章节</Button>
          </div>
          <ul class="ios-group ios-list">
            <li v-for="scene in chapterPreview.scenes" :key="scene.sceneId">
              <Button variant="ghost" class="h-auto min-h-[var(--row-min-h)] w-full justify-start gap-2 rounded-none py-[var(--row-py)] text-row focus-visible:ring-inset sm:h-auto coarse:h-auto has-[>svg]:px-4"
                :aria-label="'打开场景：' + scene.title"
                @click="navigate(workbenchHref(props.projectId, 'story', { sceneId: scene.sceneId }), { transition: 'push' })">
                <span class="line-clamp-2 min-w-0 flex-1 text-left text-balance whitespace-normal [overflow-wrap:anywhere]" :class="scene.sceneId === chapterPreview.sceneId ? 'text-accent-brand' : 'text-ink'">{{ scene.title }}</span>
                <span class="shrink-0 text-meta font-normal text-ink-3">{{ sceneStatus[scene.status] }}</span>
                <ChevronRightIcon class="size-4 text-ink-3" aria-hidden="true" />
              </Button>
            </li>
          </ul>
        </section>

        <section data-project-task-navigation aria-labelledby="hub-primary-heading" class="space-y-2.5">
          <h3 id="hub-primary-heading" class="text-head font-semibold text-ink">创作与审阅</h3>
          <div class="ios-group ios-list [--ios-divider-inset:3rem]">
            <AtelierListRow
              v-for="section in primarySections"
              :key="section.id"
              link-component="button"
              :link-props="{ type: 'button', 'data-hub-step': section.id }"
              :title="section.label"
              :chevron="true"
              @click="openModule(section.id)"
            >
              <template #media>
                <component :is="section.icon" class="size-5 shrink-0" :class="sectionMeta(section.id).accent ? 'text-accent-brand' : 'text-ink-2'" aria-hidden="true" />
              </template>
              <template #subtitle>
                <span class="mt-0.5 block text-meta leading-relaxed tabular-nums" :class="sectionMeta(section.id).accent ? 'text-accent-brand' : 'text-ink-3'">{{ sectionMeta(section.id).text }}</span>
              </template>
            </AtelierListRow>
          </div>
        </section>

        <AtelierDisclosure title="作品工具" summary-class="ios-group !min-h-13 px-4 !text-row font-medium text-ink">
          <template #summary-extra>
            <span class="truncate text-meta font-normal text-ink-3" aria-hidden="true">画风、素材、导出</span>
          </template>
          <div class="ios-group ios-list [--ios-divider-inset:3rem]">
            <AtelierListRow
              v-for="section in secondarySections"
              :key="section.id"
              link-component="button"
              :link-props="{ type: 'button', 'data-hub-step': section.id }"
              :title="section.label"
              @click="openModule(section.id)"
            >
              <template #media>
                <component :is="section.icon" class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              </template>
              <template #after>
                <span class="shrink-0 text-cap tabular-nums text-ink-3 max-[359px]:hidden">{{ sectionMeta(section.id).text }}</span>
              </template>
            </AtelierListRow>
            <AtelierListRow
              v-if="originSwitch"
              link-component="button"
              :link-props="{ type: 'button', 'data-origin-switch-mobile': '', 'data-origin-target': originSwitchUrl }"
              :title="originSwitch.label"
              @click="handleOriginSwitch"
            >
              <template #media>
                <component :is="originSwitch.kind === 'lan' ? Wifi : Globe" class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              </template>
            </AtelierListRow>
          </div>
        </AtelierDisclosure>
      </div>
    </main>
  </div>
</template>
