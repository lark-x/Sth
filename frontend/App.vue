<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { startMobileSync } from './api/mobile-sync'
import { connectAndroid } from './api/android'
import { startLiveEvents, stopLiveEvents } from './api/live-events'
import { startOfflineNotesSync } from './lib/offline-notes'
import LoginScreen from './auth/LoginScreen.vue'
import OfflineCapture from './auth/OfflineCapture.vue'
import { AUTH, expireAuth, initializeAuth } from './auth/store'
import { hydrateOrigins, resetOrigins } from './settings/origins'
import StudioShell from './layouts/StudioShell.vue'
import { CREATION, openCreation, takeCreationTarget } from './library/creation'
import { loadLibrary } from './library/library'
import { clearArtSource } from './navigation/art-source'
import { useAppRouter } from './navigation/controller'
import RouteView from './navigation/RouteView.vue'
import { routeLoaders } from './navigation/prefetch'
import { restorePendingWrites as restoreProfileWrites } from './settings/projects'
import type { MatchedRoute } from './router'
import { hydratePreferences } from './workbench/reading'

const CreateDialog = defineAsyncComponent(routeLoaders.createDialog)
const GlobalSearchDialog = defineAsyncComponent(routeLoaders.searchDialog)

const studioShell = ref<InstanceType<typeof StudioShell>>()
const desktop = useMediaQuery('(min-width: 64rem)')
const activeConnections = ref(0)
const workspaceMounted = ref(false)
const searchOpen = ref(false)
const searchLoaded = ref(false)
const creationLoaded = ref(false)
const immersive = ref(false)
let workspaceStarted = false
let stopMobileSync: (() => void) | undefined
let stopOfflineNotesSync: (() => void) | undefined

const { route, leaveGuard, navDirection, skipNextTransition, navigate, confirmLeave, stayForEdit, mobilePanel } = useAppRouter({
  openSearch: showSearch,
})

const mobileSearchOpen = computed(() => mobilePanel.value === 'search')

function showSearch() {
  if (desktop.value) searchOpen.value = true
  else mobilePanel.value = 'search'
}

function closeSearch() {
  if (mobileSearchOpen.value) mobilePanel.value = undefined
  searchOpen.value = false
}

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

const STANDALONE_MOBILE_ROUTES = new Set<MatchedRoute['name']>(['settings', 'tasks'])

function routeViewKey(r: MatchedRoute) {
  if (r.name === 'projects') return `project-${r.id}`
  if (r.name === 'legacy-resource') return `legacy-${r.kind}-${r.id}`
  return r.name
}

const lastRouteName = ref<MatchedRoute['name']>(route.value.name)
watch(
  () => route.value.name,
  (_next, prev) => { if (prev) lastRouteName.value = prev },
  { flush: 'sync' },
)

const routeTransition = computed(() => {
  if (skipNextTransition.value) return ''
  if (desktop.value) return 'view-crossfade'
  const enteringStandalone = STANDALONE_MOBILE_ROUTES.has(route.value.name) && !STANDALONE_MOBILE_ROUTES.has(lastRouteName.value)
  const leavingStandalone = !STANDALONE_MOBILE_ROUTES.has(route.value.name) && STANDALONE_MOBILE_ROUTES.has(lastRouteName.value)
  if (enteringStandalone) return 'nav-modal-in'
  if (leavingStandalone) return 'nav-modal-out'
  if (navDirection.value === 'push') return 'nav-push'
  if (navDirection.value === 'pop') return 'nav-pop'
  return 'view-crossfade'
})

const activeProjectId = computed(() => (route.value.name === 'projects' ? route.value.id : undefined))
const activeStep = computed(() => (route.value.name === 'projects' ? route.value.step : undefined))

watch([activeProjectId, activeStep, () => route.value.name], ([projectId, step, name]) => {
  if (name !== 'projects' || step !== 'story' || !projectId) immersive.value = false
})

watch(desktop, isDesktop => {
  if (isDesktop && mobilePanel.value) mobilePanel.value = undefined
  if (!isDesktop) searchOpen.value = false
})

watch([searchOpen, mobileSearchOpen], ([open, mobile]) => {
  if (open || mobile) searchLoaded.value = true
}, { immediate: true })

watch(() => CREATION.open, open => {
  if (open) creationLoaded.value = true
}, { immediate: true })

watch(
  () => AUTH.authenticated,
  authenticated => {
    if (!authenticated) {
      stopMobileSync?.()
      stopOfflineNotesSync?.()
      stopLiveEvents()
      resetOrigins()
      clearArtSource()
      immersive.value = false
      workspaceMounted.value = false
      searchOpen.value = false
      return
    }
    workspaceMounted.value = true
    startLiveEvents()
    stopMobileSync = startMobileSync()
    stopOfflineNotesSync?.()
    stopOfflineNotesSync = startOfflineNotesSync()
    void hydratePreferences()
    void hydrateOrigins()
    if (workspaceStarted) return
    workspaceStarted = true
    void loadLibrary().catch(() => {})
    void restoreProfileWrites()
    void import('./panel/panel').then(m => m.restorePendingWrites()).catch(() => {})
  },
  { flush: 'post' },
)

function onAuthRequired() {
  expireAuth()
}

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || !AUTH.authenticated) return
  if (CREATION.open || leaveGuard.value) return
  const target = e.target as HTMLElement | null
  if (target?.closest('[role="menu"], [role="alertdialog"]')) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    if (!searchOpen.value && target?.closest('[role="dialog"]')) return
    e.preventDefault()
    if (searchOpen.value || mobileSearchOpen.value) closeSearch()
    else showSearch()
  }
}

function finishLibraryCreation(event: Event) {
  event.preventDefault()
  const { path, trigger } = takeCreationTarget()
  if (path) {
    navigate(path)
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-workbench] [aria-current="step"], [data-studio-sidebar] [aria-current="step"]')?.focus({ preventScroll: true })
    })
  } else {
    requestAnimationFrame(() => {
      if (trigger?.isConnected && !trigger.closest('[inert]')) trigger.focus({ preventScroll: true })
    })
  }
}

let disconnectAndroid: (() => void) | undefined
onMounted(() => {
  disconnectAndroid = connectAndroid(navigate)
  window.addEventListener('keydown', onKey)
  window.addEventListener('sth:auth-required', onAuthRequired)
  void initializeAuth()
})

onUnmounted(() => {
  stopMobileSync?.()
  stopOfflineNotesSync?.()
  disconnectAndroid?.()
  stopLiveEvents()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('sth:auth-required', onAuthRequired)
})
</script>

<template>
  <TooltipProvider :delay-duration="500">
    <div v-if="workspaceMounted && AUTH.authenticated" class="contents">
      <StudioShell
        ref="studioShell"
        :route="route"
        :searching="mobileSearchOpen"
        :active-project-id="activeProjectId"
        :active-step="activeStep"
        :immersive="immersive"
        @status-change="activeConnections = $event"
      >
        <template #search>
          <GlobalSearchDialog
            v-if="searchLoaded && (!desktop || mobileSearchOpen)"
            v-show="mobileSearchOpen"
            embedded
            :open="mobileSearchOpen"
            @update:open="closeSearch"
          />
        </template>
        <Transition :name="routeTransition" @before-leave="onBeforeLeave" @enter="onEnter">
          <RouteView
            :key="routeViewKey(route)"
            v-model:immersive="immersive"
            :route="route"
            :active-connections="activeConnections"
            @open-ai-connect="studioShell?.openAi()"
            @create-project="openCreation('project')"
          />
        </Transition>
      </StudioShell>

      <CreateDialog v-if="creationLoaded" @close="finishLibraryCreation" />
      <GlobalSearchDialog v-if="searchLoaded && desktop && !mobileSearchOpen" v-model:open="searchOpen" />

      <AlertDialog :open="!!leaveGuard" @update:open="v => { if (!v && leaveGuard) stayForEdit() }">
        <AlertDialogContent class="gap-5 sm:max-w-[440px]">
          <AlertDialogHeader>
            <AlertDialogTitle class="text-base">有还没保存的改动</AlertDialogTitle>
            <AlertDialogDescription class="text-meta leading-relaxed">继续编辑不会丢；丢弃后这次输入就没了。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel @click="stayForEdit">继续编辑</AlertDialogCancel>
            <AlertDialogAction class="bg-brand text-brand-foreground hover:bg-brand/90" @click="confirmLeave">丢弃草稿</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Toaster :position="desktop ? 'bottom-right' : 'top-center'" />
    </div>
    <OfflineCapture v-if="AUTH.offline" />
    <LoginScreen v-else-if="!AUTH.authenticated && AUTH.ready" />
    <div v-else-if="!AUTH.ready" role="status" class="grid min-h-dvh place-items-center bg-canvas text-ui text-ink-2">
      正在连接工作区…
    </div>
  </TooltipProvider>
</template>
