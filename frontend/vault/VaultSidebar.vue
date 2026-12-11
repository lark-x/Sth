<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, Check, ChevronDown, ClipboardList, Compass, Download, Image, Inbox, LayoutGrid, MoreHorizontal, Plus, Scale, Users } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { LIBRARY } from '../library/library'
import { buildProjectAssetIds, runVaultSearch, VAULT } from './store'
import type { VaultSection } from './types'

defineProps<{ activeProjectTitle?: string; mobileOpen?: boolean }>()
const emit = defineEmits<{
  selectProject: [projectId: string]
  createProject: []
  openConnect: []
  openExport: []
  navigateLegacy: [path: string]
  closeMobile: []
}>()

const pendingCount = computed(() => VAULT.counts.unseenAi + VAULT.counts.discuss)
const galleryCount = computed(() => VAULT.inventory?.counts.projectAssets ?? buildProjectAssetIds().size)
const sections = computed(() => [
  { key: 'overview', label: '总览与动态', icon: LayoutGrid },
  { key: 'inbox', label: '待我过目', icon: Inbox, count: pendingCount.value },
  { key: 'inventory', label: '作品清单', icon: ClipboardList },
  { key: 'gallery', label: '视觉画廊', icon: Image, count: galleryCount.value },
  { key: 'characters', label: '人物', icon: Users, count: VAULT.snapshot.characters.length },
  { key: 'entities', label: '地点与设定', icon: Compass, count: VAULT.snapshot.entities.length },
  { key: 'story', label: '章节与正文', icon: BookOpen, count: VAULT.snapshot.scenes.length },
  { key: 'canon', label: '拍板与事实', icon: Scale, count: VAULT.snapshot.pendingDecisions.length + VAULT.snapshot.confirmedDecisions.length + VAULT.snapshot.facts.length },
] satisfies { key: VaultSection; label: string; icon: typeof LayoutGrid; count?: number }[])
const connectionLabel = computed(() => {
  if (VAULT.connectionsLoading && !VAULT.connectionsCount) return '正在查看连接…'
  if (VAULT.connectionsError) return '连接状态待确认'
  if (!VAULT.connectionsCount) return '配对 Harness'
  if (VAULT.connectionsCount === 1) return `已连 ${VAULT.connections[0]?.clientName || 'Harness'}`
  return `已连 ${VAULT.connectionsCount} 个 Harness`
})

function selectProject(projectId: string) {
  emit('selectProject', projectId)
  emit('closeMobile')
}
function selectSection(section: VaultSection) {
  VAULT.activeSection = section
  if (VAULT.searchQuery) void runVaultSearch('')
  emit('closeMobile')
}
function navigateLegacy(path: string) {
  emit('navigateLegacy', path)
  emit('closeMobile')
}
</script>

<template>
  <aside class="flex h-full w-full select-none flex-col bg-side text-ink">
    <div class="space-y-2 px-3 pt-4 pt-safe safe-top-base-4 pb-3">
      <div class="flex min-h-8 items-center gap-2 px-1">
        <span class="text-ui font-semibold tracking-tight text-ink">Sth</span>
        <span class="text-meta text-ink-2">资产馆</span>
        <Button v-if="mobileOpen" type="button" variant="ghost" size="sm" class="ml-auto min-h-11 text-meta text-ink-2" @click="emit('closeMobile')">收起</Button>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="outline" class="min-h-11 w-full justify-between border-line bg-paper text-ui font-medium md:min-h-10" aria-label="切换作品">
            <span class="min-w-0 truncate">{{ activeProjectTitle || '选择作品' }}</span>
            <ChevronDown class="size-4 text-ink-3" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-64 max-w-[calc(100vw-2rem)] bg-paper">
          <DropdownMenuItem v-for="project in LIBRARY.projects" :key="project.projectId" class="min-h-11 gap-2 text-ui sm:min-h-9 coarse:min-h-11" @select="selectProject(project.projectId)">
            <span class="min-w-0 flex-1 break-words">{{ project.title || '未命名作品' }}</span>
            <Check v-if="project.projectId === VAULT.activeProjectId" class="size-4 shrink-0" aria-hidden="true" />
            <span v-if="project.projectId === VAULT.activeProjectId" class="sr-only">当前作品</span>
          </DropdownMenuItem>
          <DropdownMenuItem v-if="!LIBRARY.projects.length" disabled class="text-ui">{{ LIBRARY.state === 'loading' ? '正在读取作品…' : LIBRARY.state === 'error' ? '作品列表暂未加载' : '还没有作品' }}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="emit('createProject'); emit('closeMobile')">
            <Plus class="size-4" aria-hidden="true" />新建作品
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <nav aria-label="资产馆分类" class="scroll-sth min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
      <Button v-for="section in sections" :key="section.key" type="button" variant="ghost"
        class="flex min-h-11 w-full items-center justify-between rounded-md px-2.5 py-2 text-ui transition-colors motion-reduce:transition-none md:min-h-10"
        :class="VAULT.activeSection === section.key ? 'bg-sel-side font-medium text-ink hover:bg-sel-side' : 'font-normal text-ink-2 hover:bg-sel-side/60 hover:text-ink'"
        :aria-current="VAULT.activeSection === section.key ? 'page' : undefined" @click="selectSection(section.key)">
        <span class="flex min-w-0 items-center gap-2.5"><component :is="section.icon" class="size-4 shrink-0" aria-hidden="true" />{{ section.label }}</span>
        <span v-if="section.key === 'inbox' && pendingCount > 0" class="rounded-full px-1.5 text-meta tabular-nums"
          :class="VAULT.counts.unseenAi > 0 ? 'bg-prov-ai-soft text-prov-ai' : 'bg-prov-discuss-soft text-prov-discuss'">{{ pendingCount }}</span>
        <span v-else-if="section.count !== undefined && section.key !== 'inbox'" class="text-meta font-normal tabular-nums text-ink-3">{{ section.count }}</span>
      </Button>
    </nav>

    <div class="shrink-0 space-y-1 border-t border-line px-3 py-3 pb-safe">
      <Button type="button" variant="ghost" class="min-h-11 w-full justify-start rounded-full px-2 text-ui font-normal text-ink-2 md:min-h-10" @click="emit('openConnect'); emit('closeMobile')">
        <span class="size-1.5 shrink-0 rounded-full" :class="VAULT.connectionsCount > 0 && !VAULT.connectionsError ? 'bg-prov-ai' : 'bg-ink-3'" aria-hidden="true" />
        <span class="truncate">{{ connectionLabel }}</span>
      </Button>
      <Button type="button" variant="ghost" class="min-h-11 w-full justify-start px-2 text-ui font-normal text-ink-2 md:min-h-10" :disabled="!VAULT.activeProjectId" @click="emit('openExport'); emit('closeMobile')">
        <Download class="size-4" aria-hidden="true" />导出故事包
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="ghost" class="min-h-11 w-full justify-start px-2 text-ui font-normal text-ink-2 md:min-h-10"><MoreHorizontal class="size-4" aria-hidden="true" />更多工具</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" class="w-52 bg-paper">
          <DropdownMenuItem class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="navigateLegacy('/home')">作品总览</DropdownMenuItem>
          <DropdownMenuItem :disabled="!VAULT.activeProjectId" class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="navigateLegacy(`/projects/${encodeURIComponent(VAULT.activeProjectId)}?step=world`)">分步审阅台</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="navigateLegacy('/diaries')">日记</DropdownMenuItem>
          <DropdownMenuItem class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="navigateLegacy('/sources')">参考资料</DropdownMenuItem>
          <DropdownMenuItem class="min-h-11 text-ui sm:min-h-9 coarse:min-h-11" @select="navigateLegacy('/settings')">工作区设置</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </aside>
</template>
