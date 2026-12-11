<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Menu, Plus, Search } from '@lucide/vue'
import { assetContentHref } from '../api/assets'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { CREATION, openCreation } from '../library/creation'
import { LIBRARY, loadLibrary, projectTitle } from '../library/library'
import AiConnectDialog from '../workbench/AiConnectDialog.vue'
import AssetInspectorDrawer from './AssetInspectorDrawer.vue'
import ExportModal from './ExportModal.vue'
import ProvenanceBadge from './ProvenanceBadge.vue'
import QuickCreateModal from './QuickCreateModal.vue'
import VaultSidebar from './VaultSidebar.vue'
import VaultOverviewView from './VaultOverviewView.vue'
import VaultGalleryView from './VaultGalleryView.vue'
import VaultCardsView from './VaultCardsView.vue'
import VaultStoryView from './VaultStoryView.vue'
import VaultCanonView from './VaultCanonView.vue'
import VaultInventoryView from './VaultInventoryView.vue'
import { VAULT, closeInspector, loadVault, loadVaultConnections, openInspector, runVaultSearch } from './store'
import type { ResourceKind, VaultFilterSource, VaultInspectorTarget, VaultSection } from './types'

type CreateKind = 'character' | 'entity' | 'scene' | 'asset' | 'fact'
const props = defineProps<{ projectId?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const uid = useId()
const mobileNavOpen = ref(false), connectOpen = ref(false), exportOpen = ref(false), quickCreateOpen = ref(false)
const quickCreateKind = ref<CreateKind>('character')
const search = ref<InstanceType<typeof Input>>()
const menuButton = ref<InstanceType<typeof Button>>()
const canvas = ref<HTMLElement>()
const ready = ref(false)
let disposed = false
let desktop: MediaQueryList | undefined
const sectionTitles: Record<VaultSection, string> = { overview: '总览与动态', inbox: '待我过目', inventory: '作品清单', gallery: '视觉画廊', characters: '人物', entities: '地点与设定', story: '章节与正文', canon: '拍板与事实' }
const kindLabels: Record<ResourceKind, string> = { project: '作品', character: '人物', entity: '地点与设定', chapter: '章节', scene: '场景', draft: '正文', decision: '拍板', question: '待决问题', fact: '事实', asset: '素材', source: '参考资料', diary: '日记' }
const filters: { value: VaultFilterSource; label: string }[] = [
  { value: 'all', label: '全部' }, { value: 'unseen_ai', label: 'AI 新写' }, { value: 'human_draft', label: '我改过' }, { value: 'co_authored', label: '共同修订' }, { value: 'discuss', label: '待讨论' },
]
const activeProjectTitle = computed(() => projectTitle(VAULT.activeProjectId) || VAULT.snapshot.profile?.title || '')
const searching = computed(() => !!VAULT.searchQuery.trim())
const noProjects = computed(() => !VAULT.activeProjectId && LIBRARY.state === 'ready' && !LIBRARY.projects.length)
const title = computed(() => searching.value ? '搜索结果' : sectionTitles[VAULT.activeSection])

function handleSelectProject(id: string) {
  mobileNavOpen.value = false
  navigate(`/?projectId=${encodeURIComponent(id)}`)
}
function handleNavigate(path: string) { mobileNavOpen.value = false; navigate(path) }
function setSection(section: VaultSection) {
  VAULT.activeSection = section
  if (VAULT.searchQuery) void runVaultSearch('')
}
function openQuickCreate(kind?: CreateKind) {
  if (!VAULT.activeProjectId) { if (noProjects.value) openCreation('project'); return }
  quickCreateKind.value = kind ?? ({ gallery: 'asset', entities: 'entity', story: 'scene', canon: 'fact' } as Partial<Record<VaultSection, CreateKind>>)[VAULT.activeSection] ?? 'character'
  quickCreateOpen.value = true
}
function handleCreated(target: VaultInspectorTarget) {
  VAULT.sourceFilter = 'all'
  setSection(target.kind === 'character' ? 'characters' : target.kind === 'entity' ? 'entities' : target.kind === 'scene' ? 'story' : target.kind === 'fact' ? 'canon' : 'gallery')
}
async function handleExportJump(section: VaultSection, id?: string) {
  setSection(section)
  VAULT.sourceFilter = 'all'
  const snapshot = VAULT.snapshot
  const target: VaultInspectorTarget | undefined = section === 'overview' ? { kind: 'project', id: VAULT.activeProjectId }
    : section === 'characters' && id ? { kind: 'character', id }
    : section === 'entities' && id ? { kind: 'entity', id }
    : section === 'gallery' && id && snapshot.assets.some(item => item.assetId === id) ? { kind: 'asset', id }
    : section === 'story' && id ? (() => {
      const scene = snapshot.scenes.find(item => item.sceneId === id || item.drafts.some(draft => draft.draftId === id))
      return scene ? { kind: 'scene' as const, id: scene.sceneId } : undefined
    })() : undefined
  if (target) await openInspector(target)
  else { await nextTick(); canvas.value?.focus({ preventScroll: true }) }
}
function focusSearch() { (search.value?.$el as HTMLInputElement | undefined)?.focus() }
function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || CREATION.open || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
  const target = event.target as HTMLElement
  if (event.key === 'Escape' && searching.value && !VAULT.inspectorTarget) { event.preventDefault(); void runVaultSearch(''); return }
  if (target.closest('input, textarea, select, [contenteditable="true"]') || VAULT.inspectorTarget) return
  if ((event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
    event.preventDefault(); focusSearch()
  }
}
function closeNavFocus(event: Event) {
  event.preventDefault()
  if (!connectOpen.value && !exportOpen.value && !CREATION.open) (menuButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
}
function syncViewport() { if (desktop?.matches) mobileNavOpen.value = false }
async function initialize() {
  ready.value = false
  try { await loadLibrary() } catch { /* The retry stays alongside the library error. */ }
  if (disposed) return
  const id = props.projectId || (LIBRARY.projects.some(item => item.projectId === VAULT.activeProjectId) ? VAULT.activeProjectId : '') || LIBRARY.projects[0]?.projectId || ''
  ready.value = true
  await loadVault(id)
}
watch(() => props.projectId, id => {
  if (ready.value) void loadVault(id || (LIBRARY.projects.some(item => item.projectId === VAULT.activeProjectId) ? VAULT.activeProjectId : '') || LIBRARY.projects[0]?.projectId || '')
})
watch(() => LIBRARY.projects.map(item => item.projectId), (ids, previous) => {
  if (!ready.value) return
  const added = ids.find(id => !previous.includes(id))
  // CreateDialog owns its destination on close; do not push the same history entry twice.
  if (added && !(CREATION.open && CREATION.kind === 'project')) handleSelectProject(added)
})
// Source changes already rerun the debounced search in the shared vault store.
watch(() => [VAULT.activeSection, VAULT.activeProjectId], () => canvas.value?.scrollTo({ top: 0 }))
onMounted(() => {
  void loadVaultConnections()
  void initialize()
  desktop = window.matchMedia('(min-width: 64rem)'); desktop.addEventListener('change', syncViewport)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  disposed = true
  desktop?.removeEventListener('change', syncViewport)
  window.removeEventListener('keydown', onKey)
  closeInspector(); void runVaultSearch('')
})
</script>

<template>
  <div class="flex h-dvh w-full overflow-hidden bg-paper text-ink" data-vault-page>
    <div class="hidden h-full shrink-0 border-r border-line md:flex md:w-56 lg:w-60">
      <VaultSidebar :active-project-title="activeProjectTitle" @select-project="handleSelectProject" @create-project="openCreation('project')" @open-connect="connectOpen = true" @open-export="exportOpen = true" @navigate-legacy="handleNavigate" />
    </div>
    <Dialog v-model:open="mobileNavOpen">
      <DialogContent :id="`${uid}-navigation`" :show-close-button="false" class="inset-y-0 left-0 flex h-dvh w-72 max-w-[calc(100%-3rem)] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 border-r border-line bg-side p-0 shadow-none sm:max-w-72 md:hidden" data-vault-mobile-nav @close-auto-focus="closeNavFocus">
        <DialogTitle class="sr-only">资产馆导航</DialogTitle>
        <DialogDescription class="sr-only">选择作品与资产分类</DialogDescription>
        <VaultSidebar mobile-open :active-project-title="activeProjectTitle" @select-project="handleSelectProject" @create-project="openCreation('project')" @open-connect="connectOpen = true" @open-export="exportOpen = true" @navigate-legacy="handleNavigate" @close-mobile="mobileNavOpen = false" />
      </DialogContent>
    </Dialog>
    <div class="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-paper">
      <header role="banner" aria-label="资产馆顶栏" class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 pt-safe safe-top-base-3 sm:px-6 lg:px-8">
        <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div class="flex min-w-0 items-center gap-2">
            <Button ref="menuButton" variant="ghost" size="sm" class="min-h-11 md:hidden" aria-label="打开导航菜单" :aria-expanded="mobileNavOpen" :aria-controls="`${uid}-navigation`" @click="mobileNavOpen = true"><Menu aria-hidden="true" />菜单</Button>
            <h1 class="text-head font-semibold tracking-tight text-ink">{{ title }}</h1>
          </div>
          <div v-if="!(VAULT.activeSection === 'inventory' && !searching)" role="group" aria-label="按修改来源筛选" class="flex flex-wrap gap-1">
            <Button v-for="filter in filters" :key="filter.value" variant="ghost" size="sm" class="min-h-11 rounded-md px-3 text-meta font-normal md:min-h-8" :class="VAULT.sourceFilter === filter.value ? 'bg-sel-paper text-ink' : 'text-ink-2'" :aria-pressed="VAULT.sourceFilter === filter.value" @click="VAULT.sourceFilter = filter.value">{{ filter.label }}</Button>
          </div>
        </div>
        <div class="flex min-w-0 flex-1 items-center justify-end gap-2 md:flex-none">
          <div class="relative min-w-0 flex-1 md:w-52 md:flex-none">
            <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <Input ref="search" type="search" data-vault-search aria-label="搜索全部资产" placeholder="搜索角色、画面、正文或设定… (/)" class="min-h-11 w-full pl-9 md:min-h-8" :model-value="VAULT.searchQuery" @update:model-value="runVaultSearch(String($event))" />
          </div>
          <Button variant="default" size="sm" class="min-h-11 text-ui md:min-h-8" :disabled="!VAULT.activeProjectId && !noProjects" @click="noProjects ? openCreation('project') : openQuickCreate()"><Plus aria-hidden="true" />{{ noProjects ? '新建作品' : '新增' }}</Button>
        </div>
      </header>
      <main ref="canvas" :tabindex="-1" aria-label="资产展区" class="min-h-0 flex-1 overflow-y-auto px-4 py-6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 lg:px-8">
        <div class="mx-auto max-w-6xl space-y-6">
          <div v-if="LIBRARY.state === 'error'" role="alert" class="space-y-2 text-ui text-brand"><p>作品列表暂未加载，请重新读取。</p><Button variant="ghost" @click="initialize">重新读取作品</Button></div>
          <div v-if="VAULT.error" role="alert" class="space-y-2 text-ui text-brand"><p>{{ VAULT.error }}</p><Button variant="ghost" @click="loadVault(VAULT.activeProjectId)">重新加载</Button></div>
          <section v-if="noProjects" class="mx-auto max-w-xl space-y-5 py-16 text-center">
            <h2 class="text-title font-semibold tracking-tight text-ink">把你的世界、角色与画面安放在这里</h2>
            <p class="text-ui leading-relaxed text-ink-2">在 Harness（Claude / Codex / Antigravity）里自由讨论与生成，回到这里一览全局、查找资产、做微调并标出待讨论之处。</p>
            <div class="flex flex-wrap justify-center gap-3"><Button @click="openCreation('project')">新建第一个作品</Button><Button variant="outline" @click="connectOpen = true">配对 Harness</Button></div>
          </section>
          <section v-else-if="searching" data-vault-search-results class="space-y-4" :aria-busy="VAULT.searching">
            <div class="flex flex-wrap items-center justify-between gap-2"><p role="status" class="text-ui text-ink-2">{{ VAULT.searching ? '正在查找资产…' : `找到 ${VAULT.searchTotal} 项相关资产` }}</p><Button variant="ghost" size="sm" class="min-h-11 text-ui" @click="runVaultSearch(''); focusSearch()">清除搜索</Button></div>
            <p v-if="VAULT.searchError" role="alert" class="text-ui text-brand">{{ VAULT.searchError }}</p>
            <p v-else-if="!VAULT.searching && !VAULT.searchResults.length" class="py-12 text-center text-ui text-ink-2">没有找到相关资产，试试其他关键词或修改来源。</p>
            <ul role="list" class="divide-y divide-line">
              <li v-for="item in VAULT.searchResults" :key="`${item.resourceKind}:${item.resourceId}`">
                <Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start gap-4 whitespace-normal px-2 py-4 text-left sm:h-auto coarse:h-auto" @click="openInspector({ kind: item.resourceKind, id: item.resourceId })">
                  <img v-if="item.thumbnailAssetId" :src="assetContentHref(item.thumbnailAssetId)" alt="" class="size-14 shrink-0 rounded-md bg-side object-cover" loading="lazy" />
                  <span class="min-w-0 flex-1 space-y-2"><span class="flex flex-wrap items-center gap-2"><span class="rounded-full bg-side px-2 py-1 text-cap font-normal text-ink-2">{{ kindLabels[item.resourceKind] }}</span><span class="break-words text-ui font-medium text-ink">{{ item.title }}</span></span><span class="line-clamp-2 break-words text-meta font-normal leading-relaxed text-ink-2">{{ item.excerpt }}</span><ProvenanceBadge :state="item.provenance" compact /></span>
                </Button>
              </li>
            </ul>
          </section>
          <p v-else-if="!ready" role="status" class="py-16 text-ui text-ink-2">正在整理作品…</p>
          <VaultOverviewView v-else-if="VAULT.activeSection === 'overview' || VAULT.activeSection === 'inbox'" :mode="VAULT.activeSection" @open-create="openQuickCreate" @jump-section="setSection" />
          <VaultInventoryView v-else-if="VAULT.activeSection === 'inventory'" />
          <VaultGalleryView v-else-if="VAULT.activeSection === 'gallery'" />
          <VaultCardsView v-else-if="VAULT.activeSection === 'characters' || VAULT.activeSection === 'entities'" :kind="VAULT.activeSection" @open-create="openQuickCreate" />
          <VaultStoryView v-else-if="VAULT.activeSection === 'story'" @open-create="openQuickCreate" />
          <VaultCanonView v-else-if="VAULT.activeSection === 'canon'" @open-create="openQuickCreate" />
        </div>
      </main>
    </div>
    <AssetInspectorDrawer />
    <QuickCreateModal v-model:open="quickCreateOpen" :project-id="VAULT.activeProjectId" :initial-kind="quickCreateKind" @created="handleCreated" />
    <ExportModal v-model:open="exportOpen" :project-id="VAULT.activeProjectId" :project-title="activeProjectTitle" @jump-section="handleExportJump" />
    <AiConnectDialog v-model:open="connectOpen" :active-project-title="activeProjectTitle" @status-change="loadVaultConnections" />
  </div>
</template>
