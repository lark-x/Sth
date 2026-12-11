<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { BookOpen, ChevronDown, ExternalLink, FileText, RefreshCw, Scale, Users } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { loadInventory, openInspector, VAULT } from './store'
import type {
  InventoryGap, InventorySceneStatus, ProjectInventory,
} from './types'

type FilterMode = 'all' | 'gaps' | 'owned' | 'withInherited'
const filterMode = ref<FilterMode>('all')
const collapsed = ref(new Set<string>())
const navigate = inject<(path: string) => void>('navigate', path => {
  history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate'))
})

const inventory = computed(() => VAULT.inventory)
const counts = computed(() => inventory.value?.counts)

const statusLabel: Record<InventorySceneStatus, string> = {
  adopted: '已定稿', adopted_newer_draft: '定稿后有新改', unadopted: '未定稿', empty: '空场景',
}
const ownershipLabel = { owned: '本作品', inherited: '父作品继承', referenced: '引用共享' } as const

const filteredScenes = computed(() => {
  const inv = inventory.value
  if (!inv) return []
  if (filterMode.value === 'gaps') {
    const gapIds = new Set(inv.gaps.filter(gap => gap.kind === 'scene').map(gap => gap.id))
    return inv.chapters.map(chapter => ({
      ...chapter,
      scenes: chapter.scenes.filter(scene => gapIds.has(scene.sceneId)),
    })).filter(chapter => chapter.scenes.length)
  }
  if (filterMode.value === 'withInherited') {
    const linked = inv.characters.some(item => item.ownership !== 'owned') || inv.entities.some(item => item.ownership !== 'owned')
    return linked ? inv.chapters : []
  }
  return inv.chapters
})

const filteredCharacters = computed(() => {
  const inv = inventory.value
  if (!inv) return []
  if (filterMode.value === 'owned') return inv.characters.filter(item => item.ownership === 'owned')
  if (filterMode.value === 'gaps') return []
  if (filterMode.value === 'withInherited') return inv.characters.filter(item => item.ownership !== 'owned')
  return inv.characters
})
const filteredEntities = computed(() => {
  const inv = inventory.value
  if (!inv) return []
  if (filterMode.value === 'owned') return inv.entities.filter(item => item.ownership === 'owned')
  if (filterMode.value === 'gaps') return []
  if (filterMode.value === 'withInherited') return inv.entities.filter(item => item.ownership !== 'owned')
  return inv.entities
})

const summaryCards = computed(() => {
  const c = counts.value
  if (!c) return []
  return [
    { label: '已定稿场景', value: `${c.adoptedScenes}/${c.scenes}`, detail: c.adoptedWithNewerDraft ? [`${c.adoptedWithNewerDraft} 有新改`] : [] },
    { label: '缺漏与待处理', value: String((inventory.value?.gaps.length ?? 0)), detail: [`${c.unadoptedScenes} 未定稿`, `${c.emptyScenes} 空场景`] },
    { label: '人物与设定', value: String(c.charactersOwned + c.charactersInherited + c.charactersReferenced + c.entitiesOwned + c.entitiesInherited + c.entitiesReferenced), detail: [`人物 ${c.charactersOwned + c.charactersInherited + c.charactersReferenced}`, `设定 ${c.entitiesOwned + c.entitiesInherited + c.entitiesReferenced}`] },
    { label: '资料与分支', value: String(c.sources + c.judgments + c.diaries + c.branches), detail: [`资料 ${c.sources}`, `判断 ${c.judgments}`, `日记 ${c.diaries}`, `IF ${c.branches}`] },
  ]
})

watch(() => VAULT.activeProjectId, projectId => {
  if (projectId) void loadInventory(projectId)
}, { immediate: true })

function toggleSection(key: string) {
  const next = new Set(collapsed.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsed.value = next
}
function isOpen(key: string) { return !collapsed.value.has(key) }

function openGap(gap: InventoryGap) {
  if (gap.kind === 'scene') void openInspector({ kind: 'scene', id: gap.id })
  else navigate(gap.href)
}
function openCharacter(id: string) { void openInspector({ kind: 'character', id }) }
function openEntity(id: string) { void openInspector({ kind: 'entity', id }) }
function openScene(id: string) { void openInspector({ kind: 'scene', id }) }
function openAsset(id: string) { void openInspector({ kind: 'asset', id }) }

const filters: { value: FilterMode; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'gaps', label: '仅看缺漏与待定稿' },
  { value: 'owned', label: '仅本作品' },
  { value: 'withInherited', label: '含继承与引用' },
]
</script>

<template>
  <section aria-label="作品内容清单" class="@container min-w-0" data-inventory-view>
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div class="flex flex-wrap gap-1" role="group" aria-label="清单筛选">
        <Button v-for="filter in filters" :key="filter.value" variant="ghost" size="sm"
          class="min-h-11 rounded-md px-3 text-meta font-normal md:min-h-8"
          :class="filterMode === filter.value ? 'bg-sel-paper text-ink' : 'text-ink-2'"
          :aria-pressed="filterMode === filter.value" @click="filterMode = filter.value">{{ filter.label }}</Button>
      </div>
      <Button variant="ghost" size="sm" class="min-h-11 text-ui md:min-h-8" :disabled="VAULT.inventoryLoading"
        @click="VAULT.activeProjectId && loadInventory(VAULT.activeProjectId)">
        <RefreshCw aria-hidden="true" class="size-4" />重新盘点
      </Button>
    </div>

    <p v-if="VAULT.inventoryError" role="alert" class="text-ui text-brand">{{ VAULT.inventoryError }}</p>
    <p v-else-if="VAULT.inventoryLoading && !inventory" role="status" class="text-ui text-ink-2">正在盘点作品内容…</p>

    <div v-else-if="inventory" class="mt-4 space-y-6">
      <!-- 顶部 4 格统计摘要 -->
      <div class="grid grid-cols-2 gap-3 @2xl:grid-cols-4" role="list" aria-label="作品统计摘要">
        <div v-for="card in summaryCards" :key="card.label" role="listitem"
          class="rounded-lg border border-line bg-paper px-4 py-3">
          <p class="text-cap text-ink-3">{{ card.label }}</p>
          <p class="mt-1 text-head font-semibold tabular-nums text-ink">{{ card.value }}</p>
          <p v-if="card.detail.length" class="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-meta text-ink-2">
            <span v-for="part in card.detail" :key="part" class="whitespace-nowrap">{{ part }}</span>
          </p>
        </div>
      </div>

      <!-- 缺漏与待处理 -->
      <section v-if="inventory.gaps.length && filterMode !== 'owned' && filterMode !== 'withInherited'" class="space-y-2" aria-label="缺漏与待处理">
        <h3 class="text-cap font-semibold tracking-wide text-ink-3">缺漏与待处理（{{ inventory.gaps.length }}）</h3>
        <ul role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
          <li v-for="gap in inventory.gaps" :key="`${gap.kind}:${gap.id}`">
            <Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start gap-3 whitespace-normal px-4 py-3 text-left sm:h-auto coarse:h-auto" @click="openGap(gap)">
              <span class="min-w-0 flex-1">
                <span class="block break-words text-ui font-medium text-ink">{{ gap.title }}</span>
                <span class="block text-meta text-ink-2">{{ gap.detail }}</span>
              </span>
              <span class="shrink-0 rounded-full px-2 py-0.5 text-cap"
                :class="gap.code === 'scene_empty' ? 'bg-chip text-ink-3'
                  : gap.code === 'scene_unadopted' ? 'bg-prov-human-soft text-prov-human'
                  : gap.code === 'scene_newer_draft' ? 'bg-prov-discuss-soft text-prov-discuss'
                  : 'bg-chip text-ink-2'">
                {{ gap.code === 'scene_empty' ? '空场景' : gap.code === 'scene_unadopted' ? '未定稿' : gap.code === 'scene_newer_draft' ? '有新改' : gap.code === 'open_question' ? '开放问题' : '待确认提案' }}
              </span>
            </Button>
          </li>
        </ul>
      </section>

      <!-- 章节与场景定稿进度 -->
      <section class="space-y-2" aria-label="章节与场景定稿进度">
        <button type="button" class="flex min-h-11 w-full items-center justify-between rounded-md px-1 text-left transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :aria-expanded="isOpen('chapters')" @click="toggleSection('chapters')">
          <h3 class="text-cap font-semibold tracking-wide text-ink-3">章节与场景定稿进度（{{ counts?.scenes ?? 0 }} 幕）</h3>
          <ChevronDown aria-hidden="true" class="size-4 text-ink-3 transition-transform" :class="isOpen('chapters') ? '' : '-rotate-90'" />
        </button>
        <div v-if="isOpen('chapters')" class="space-y-3">
          <div v-for="chapter in filteredScenes" :key="chapter.chapterId" class="rounded-lg border border-line bg-paper">
            <div class="border-b border-line px-4 py-2.5">
              <span class="text-ui font-medium text-ink">{{ chapter.title }}</span>
              <span class="ml-2 text-meta text-ink-3">{{ chapter.scenes.length }} 幕</span>
            </div>
            <ul role="list" class="divide-y divide-line">
              <li v-for="scene in chapter.scenes" :key="scene.sceneId">
                <Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start gap-3 whitespace-normal px-4 py-3 text-left sm:h-auto coarse:h-auto" @click="openScene(scene.sceneId)">
                  <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ scene.title }}</span>
                  <span class="flex shrink-0 flex-wrap items-center gap-1.5">
                    <span v-if="scene.status !== 'unadopted' && scene.candidateCount > 1" class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-2">{{ scene.candidateCount }} 候选</span>
                    <span class="rounded-full px-2 py-0.5 text-cap"
                      :class="scene.status === 'adopted' ? 'bg-prov-ai-soft text-prov-ai'
                        : scene.status === 'adopted_newer_draft' ? 'bg-prov-discuss-soft text-prov-discuss'
                        : scene.status === 'unadopted' ? 'bg-prov-human-soft text-prov-human'
                        : 'bg-chip text-ink-3'">
                      {{ statusLabel[scene.status] }}<template v-if="scene.status === 'unadopted' && scene.candidateCount > 0"> · {{ scene.candidateCount }} 候选</template>
                    </span>
                  </span>
                </Button>
              </li>
            </ul>
          </div>
          <p v-if="!filteredScenes.length" class="px-1 text-ui text-ink-2">当前筛选下没有场景。</p>
        </div>
      </section>

      <!-- 人物与设定实体 -->
      <section class="space-y-2" aria-label="人物与设定实体">
        <button type="button" class="flex min-h-11 w-full items-center justify-between rounded-md px-1 text-left transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :aria-expanded="isOpen('cast')" @click="toggleSection('cast')">
          <h3 class="text-cap font-semibold tracking-wide text-ink-3">
            人物与设定实体（人物 {{ filteredCharacters.length }} · 实体 {{ filteredEntities.length }}）
          </h3>
          <ChevronDown aria-hidden="true" class="size-4 text-ink-3 transition-transform" :class="isOpen('cast') ? '' : '-rotate-90'" />
        </button>
        <div v-if="isOpen('cast')" class="grid gap-3 sm:grid-cols-2">
          <div v-if="filteredCharacters.length" class="space-y-2">
            <p class="px-1 text-meta font-medium text-ink-2"><Users aria-hidden="true" class="inline size-3.5" /> 人物</p>
            <ul role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
              <li v-for="item in filteredCharacters" :key="item.characterId">
                <Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start gap-3 whitespace-normal px-4 py-3 text-left sm:h-auto coarse:h-auto" @click="openCharacter(item.characterId)">
                  <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ item.name }}</span>
                  <span class="shrink-0 rounded-full px-2 py-0.5 text-cap"
                    :class="item.ownership === 'owned' ? 'bg-prov-ai-soft text-prov-ai' : item.ownership === 'inherited' ? 'bg-chip text-ink-2' : 'bg-prov-human-soft text-prov-human'">
                    {{ ownershipLabel[item.ownership] }}
                  </span>
                </Button>
              </li>
            </ul>
          </div>
          <div v-if="filteredEntities.length" class="space-y-2">
            <p class="px-1 text-meta font-medium text-ink-2">设定实体</p>
            <ul role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
              <li v-for="item in filteredEntities" :key="item.entityId">
                <Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start gap-3 whitespace-normal px-4 py-3 text-left sm:h-auto coarse:h-auto" @click="openEntity(item.entityId)">
                  <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ item.name }}</span>
                  <span class="shrink-0 rounded-full px-2 py-0.5 text-cap"
                    :class="item.ownership === 'owned' ? 'bg-prov-ai-soft text-prov-ai' : item.ownership === 'inherited' ? 'bg-chip text-ink-2' : 'bg-prov-human-soft text-prov-human'">
                    {{ ownershipLabel[item.ownership] }}
                  </span>
                </Button>
              </li>
            </ul>
          </div>
          <p v-if="!filteredCharacters.length && !filteredEntities.length" class="px-1 text-ui text-ink-2 sm:col-span-2">当前筛选下没有人物或实体。</p>
        </div>
      </section>

      <!-- 参考资料与研究判断 -->
      <section v-if="(inventory.sources.length || inventory.judgments.length) && ['all', 'owned'].includes(filterMode)" class="space-y-2" aria-label="参考资料与研究判断">
        <button type="button" class="flex min-h-11 w-full items-center justify-between rounded-md px-1 text-left transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :aria-expanded="isOpen('sources')" @click="toggleSection('sources')">
          <h3 class="text-cap font-semibold tracking-wide text-ink-3">参考资料与研究判断（资料 {{ inventory.sources.length }} · 判断 {{ inventory.judgments.length }}）</h3>
          <ChevronDown aria-hidden="true" class="size-4 text-ink-3 transition-transform" :class="isOpen('sources') ? '' : '-rotate-90'" />
        </button>
        <div v-if="isOpen('sources')" class="grid gap-3 sm:grid-cols-2">
          <ul v-if="inventory.sources.length" role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
            <li v-for="item in inventory.sources" :key="item.sourceId">
              <a :href="item.href" class="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sel-paper" @click.prevent="navigate(item.href)">
                <FileText aria-hidden="true" class="size-4 shrink-0 text-ink-3" />
                <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ item.title }}</span>
                <ExternalLink aria-hidden="true" class="size-3.5 shrink-0 text-ink-3" />
              </a>
            </li>
          </ul>
          <ul v-if="inventory.judgments.length" role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
            <li v-for="item in inventory.judgments" :key="item.judgmentId">
              <a :href="item.href" class="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sel-paper" @click.prevent="navigate(item.href)">
                <Scale aria-hidden="true" class="size-4 shrink-0 text-ink-3" />
                <span class="min-w-0 flex-1 break-words text-ui text-ink">{{ item.title }}</span>
                <ExternalLink aria-hidden="true" class="size-3.5 shrink-0 text-ink-3" />
              </a>
            </li>
          </ul>
        </div>
      </section>

      <!-- 作品日记与 IF 分支 -->
      <section v-if="(inventory.diaries.length || inventory.branches.length) && ['all', 'owned'].includes(filterMode)" class="space-y-2" aria-label="作品日记与 IF 分支">
        <button type="button" class="flex min-h-11 w-full items-center justify-between rounded-md px-1 text-left transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :aria-expanded="isOpen('diaries')" @click="toggleSection('diaries')">
          <h3 class="text-cap font-semibold tracking-wide text-ink-3">作品日记与 IF 分支（日记 {{ inventory.diaries.length }} · 分支 {{ inventory.branches.length }}）</h3>
          <ChevronDown aria-hidden="true" class="size-4 text-ink-3 transition-transform" :class="isOpen('diaries') ? '' : '-rotate-90'" />
        </button>
        <div v-if="isOpen('diaries')" class="grid gap-3 sm:grid-cols-2">
          <ul v-if="inventory.diaries.length" role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
            <li v-for="item in inventory.diaries" :key="item.noteId">
              <a :href="item.href" class="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sel-paper" @click.prevent="navigate(item.href)">
                <BookOpen aria-hidden="true" class="size-4 shrink-0 text-ink-3" />
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-ui text-ink">{{ item.title }}</span>
                  <span v-if="item.diaryDate" class="block text-meta text-ink-3">{{ item.diaryDate }}</span>
                </span>
                <ExternalLink aria-hidden="true" class="size-3.5 shrink-0 text-ink-3" />
              </a>
            </li>
          </ul>
          <ul v-if="inventory.branches.length" role="list" class="divide-y divide-line rounded-lg border border-line bg-paper">
            <li v-for="item in inventory.branches" :key="item.branchId">
              <a :href="item.href" class="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sel-paper" @click.prevent="navigate(item.href)">
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-ui text-ink">{{ item.name }}</span>
                  <span class="block text-meta text-ink-2">{{ item.divergence }}</span>
                </span>
                <ExternalLink aria-hidden="true" class="size-3.5 shrink-0 text-ink-3" />
              </a>
            </li>
          </ul>
        </div>
      </section>

      <!-- 本作品引用的素材 -->
      <section class="space-y-2" aria-label="本作品引用的素材">
        <button type="button" class="flex min-h-11 w-full items-center justify-between rounded-md px-1 text-left transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45" :aria-expanded="isOpen('assets')" @click="toggleSection('assets')">
          <h3 class="text-cap font-semibold tracking-wide text-ink-3">
            本作品引用的素材（{{ counts?.projectAssets ?? 0 }}）
            <span class="ml-2 font-normal text-ink-3">工作区公共素材池 {{ counts?.workspaceAssets ?? 0 }} 项</span>
          </h3>
          <ChevronDown aria-hidden="true" class="size-4 text-ink-3 transition-transform" :class="isOpen('assets') ? '' : '-rotate-90'" />
        </button>
        <ul v-if="isOpen('assets') && inventory.assets.length" role="list" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <li v-for="asset in inventory.assets" :key="asset.assetId" class="min-w-0">
            <Button variant="ghost" class="h-auto w-full min-w-0 flex-col items-start gap-2 whitespace-normal rounded-lg border border-line bg-paper p-3 text-left sm:h-auto coarse:h-auto" @click="openAsset(asset.assetId)">
              <img v-if="asset.kind === 'image'" :src="asset.href" :alt="asset.name ?? '素材'" class="aspect-[4/3] w-full rounded-md bg-side object-cover" loading="lazy" />
              <span class="min-w-0 w-full">
                <span class="block truncate text-ui font-medium text-ink">{{ asset.name ?? '未命名素材' }}</span>
                <span class="block text-meta text-ink-3">{{ asset.owners.map(owner => owner.label).join('、') }}</span>
              </span>
            </Button>
          </li>
        </ul>
        <p v-else-if="isOpen('assets')" class="px-1 text-ui text-ink-2">本作品还没有引用素材。</p>
      </section>
    </div>
  </section>
</template>
