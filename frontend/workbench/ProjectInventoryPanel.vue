<script setup lang="ts">
// 作品内容盘点面板（吸收自 VaultInventoryView）：按作品读取全量盘点、缺漏清单与归属统计。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen, ChevronDown, FileText, RefreshCw, Scale, Users } from '@lucide/vue'
import { describe } from '../api/invoke'
import { getProjectInventory } from '../api/query-cache'
import type { InventoryGap, InventorySceneStatus, ProjectInventory } from '../api/provenance-types'
import { Button } from '@/components/ui/button'
import { useRouter } from '../navigation/context'
import type { WorkbenchStep } from '../router'

type FilterMode = 'all' | 'gaps' | 'owned' | 'withInherited'
type Target = { resourceKind?: string; resourceId?: string }

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ goStep: [step: WorkbenchStep, target?: Target] }>()
const { navigate } = useRouter()

const filterMode = ref<FilterMode>('all')
const collapsed = ref(new Set<string>())
const loading = ref(false)
const error = ref('')
const inventory = ref<ProjectInventory | null>(null)

let ticket = 0
let disposed = false

async function load(projectId: string, force = false) {
  const mine = ++ticket
  loading.value = true
  error.value = ''
  try {
    const data = await getProjectInventory(projectId, force)
    if (disposed || mine !== ticket || props.projectId !== projectId) return
    inventory.value = data
  } catch (err) {
    if (disposed || mine !== ticket || props.projectId !== projectId) return
    error.value = describe(err)
  } finally {
    if (!disposed && mine === ticket && props.projectId === projectId) loading.value = false
  }
}

watch(
  () => props.projectId,
  id => {
    ticket++
    inventory.value = null
    error.value = ''
    if (id) void load(id)
  },
  { immediate: true, flush: 'sync' },
)

onBeforeUnmount(() => {
  disposed = true
  ticket++
})

const counts = computed(() => inventory.value?.counts)
const statusLabel: Record<InventorySceneStatus, string> = {
  adopted: '已定稿',
  adopted_newer_draft: '定稿后有新改',
  unadopted: '未定稿',
  empty: '空场景',
}
const ownershipLabel = { owned: '本作品', inherited: '父作品继承', referenced: '引用共享' } as const

const filteredScenes = computed(() => {
  const inv = inventory.value
  if (!inv) return []
  if (filterMode.value === 'gaps') {
    const gapIds = new Set(inv.gaps.filter(gap => gap.kind === 'scene').map(gap => gap.id))
    return inv.chapters
      .map(chapter => ({ ...chapter, scenes: chapter.scenes.filter(scene => gapIds.has(scene.sceneId)) }))
      .filter(chapter => chapter.scenes.length)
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
    { label: '缺漏与待处理', value: String(inventory.value?.gaps.length ?? 0), detail: [`${c.unadoptedScenes} 未定稿`, `${c.emptyScenes} 空场景`] },
    {
      label: '人物与设定',
      value: String(c.charactersOwned + c.charactersInherited + c.charactersReferenced + c.entitiesOwned + c.entitiesInherited + c.entitiesReferenced),
      detail: [`人物 ${c.charactersOwned + c.charactersInherited + c.charactersReferenced}`, `设定 ${c.entitiesOwned + c.entitiesInherited + c.entitiesReferenced}`],
    },
    { label: '资料与分支', value: String(c.sources + c.judgments + c.diaries + c.branches), detail: [`资料 ${c.sources}`, `判断 ${c.judgments}`, `记录 ${c.diaries}`, `IF ${c.branches}`] },
  ]
})

function toggleSection(key: string) {
  const next = new Set(collapsed.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsed.value = next
}
const isOpen = (key: string) => !collapsed.value.has(key)

function openGap(gap: InventoryGap) {
  if (gap.kind === 'scene') emit('goStep', 'story', { resourceKind: 'scene', resourceId: gap.id })
  else emit('goStep', 'canon', { resourceKind: gap.kind, resourceId: gap.id })
}

const filters: { value: FilterMode; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'gaps', label: '仅看缺漏与待定稿' },
  { value: 'owned', label: '仅本作品' },
  { value: 'withInherited', label: '含继承与引用' },
]
</script>

<template>
  <section aria-label="作品内容清单" class="@container min-w-0 space-y-4 rounded-lg border border-line bg-paper p-5" data-inventory-view>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="space-y-1">
        <h3 class="text-head font-medium text-ink">作品内容盘点</h3>
        <p class="text-meta text-ink-2">一屏核对已定稿进度、继承人物设定、关联记录与待处理缺漏。</p>
      </div>
      <Button variant="outline" size="sm" class="min-h-11 text-ui md:min-h-9" :disabled="loading" @click="load(projectId, true)">
        <RefreshCw aria-hidden="true" class="size-4" />重新盘点
      </Button>
    </div>

    <div class="flex flex-wrap gap-1" role="group" aria-label="清单筛选">
      <Button
        v-for="filter in filters"
        :key="filter.value"
        variant="ghost"
        size="sm"
        class="min-h-11 rounded-md px-3 text-meta font-normal md:min-h-8"
        :class="filterMode === filter.value ? 'bg-sel-paper text-ink' : 'text-ink-2'"
        :aria-pressed="filterMode === filter.value"
        @click="filterMode = filter.value"
      >
        {{ filter.label }}
      </Button>
    </div>

    <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>
    <p v-else-if="loading && !inventory" role="status" class="text-ui text-ink-2">正在盘点作品内容…</p>

    <div v-else-if="inventory" class="space-y-6">
      <div class="grid grid-cols-2 gap-3 @2xl:grid-cols-4" role="list" aria-label="作品统计摘要">
        <div v-for="card in summaryCards" :key="card.label" role="listitem" class="min-w-0 rounded-lg border border-line bg-side/40 p-4">
          <p class="text-meta text-ink-2">{{ card.label }}</p>
          <p class="mt-1 text-head font-semibold tabular-nums text-ink">{{ card.value }}</p>
          <p v-if="card.detail.length" class="mt-1.5 flex flex-wrap gap-x-2 text-meta text-ink-3">
            <span v-for="line in card.detail" :key="line">{{ line }}</span>
          </p>
        </div>
      </div>

      <section v-if="inventory.gaps.length" aria-label="待处理缺漏" class="space-y-2">
        <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-between px-1 py-2 text-left" :aria-expanded="isOpen('gaps')" @click="toggleSection('gaps')">
          <span class="flex items-center gap-2 text-ui font-semibold text-ink"><Scale class="size-4 text-ink-3" aria-hidden="true" />待处理缺漏（{{ inventory.gaps.length }}）</span>
          <ChevronDown class="size-4 text-ink-3 transition-transform" :class="isOpen('gaps') ? '' : '-rotate-90'" aria-hidden="true" />
        </Button>
        <ul v-if="isOpen('gaps')" role="list" class="divide-y divide-line border-y border-line">
          <li v-for="gap in inventory.gaps" :key="`${gap.kind}:${gap.id}`" class="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div class="min-w-0 flex-1">
              <p class="break-words text-ui text-ink">{{ gap.title }}</p>
              <p class="text-meta text-ink-3">{{ gap.detail }}</p>
            </div>
            <Button type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-8" @click="openGap(gap)">去处理</Button>
          </li>
        </ul>
      </section>

      <section v-if="filteredScenes.length" aria-label="章节场景状态" class="space-y-2">
        <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-between px-1 py-2 text-left" :aria-expanded="isOpen('chapters')" @click="toggleSection('chapters')">
          <span class="flex items-center gap-2 text-ui font-semibold text-ink"><BookOpen class="size-4 text-ink-3" aria-hidden="true" />章节与场景</span>
          <ChevronDown class="size-4 text-ink-3 transition-transform" :class="isOpen('chapters') ? '' : '-rotate-90'" aria-hidden="true" />
        </Button>
        <div v-if="isOpen('chapters')" class="space-y-3">
          <div v-for="chapter in filteredScenes" :key="chapter.chapterId" class="space-y-1.5 rounded-md border border-line bg-side/30 p-3">
            <h4 class="text-ui font-medium text-ink">{{ chapter.title }}</h4>
            <ul role="list" class="divide-y divide-line">
              <li v-for="scene in chapter.scenes" :key="scene.sceneId" class="flex flex-wrap items-center justify-between gap-2 py-2">
                <Button type="button" variant="ghost" class="h-auto min-h-11 justify-start px-1 py-1 text-left text-ui text-ink sm:min-h-8" @click="emit('goStep', 'story', { resourceKind: 'scene', resourceId: scene.sceneId })">
                  {{ scene.title }}
                </Button>
                <span class="rounded-full bg-chip px-2.5 py-0.5 text-meta text-ink-2">{{ statusLabel[scene.status] }}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section v-if="filteredCharacters.length || filteredEntities.length" aria-label="人物与设定归属" class="space-y-2">
        <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-between px-1 py-2 text-left" :aria-expanded="isOpen('cast')" @click="toggleSection('cast')">
          <span class="flex items-center gap-2 text-ui font-semibold text-ink"><Users class="size-4 text-ink-3" aria-hidden="true" />人物与设定（{{ filteredCharacters.length + filteredEntities.length }}）</span>
          <ChevronDown class="size-4 text-ink-3 transition-transform" :class="isOpen('cast') ? '' : '-rotate-90'" aria-hidden="true" />
        </Button>
        <ul v-if="isOpen('cast')" role="list" class="divide-y divide-line border-y border-line">
          <li v-for="c in filteredCharacters" :key="`char:${c.characterId}`" class="flex flex-wrap items-center justify-between gap-2 py-2">
            <Button type="button" variant="ghost" class="h-auto min-h-11 justify-start px-1 py-1 text-left text-ui text-ink sm:min-h-8" @click="emit('goStep', 'cast', { resourceKind: 'character', resourceId: c.characterId })">{{ c.name }}</Button>
            <span class="rounded-full bg-chip px-2.5 py-0.5 text-meta text-ink-2">人物 · {{ ownershipLabel[c.ownership] }}</span>
          </li>
          <li v-for="e in filteredEntities" :key="`ent:${e.entityId}`" class="flex flex-wrap items-center justify-between gap-2 py-2">
            <Button type="button" variant="ghost" class="h-auto min-h-11 justify-start px-1 py-1 text-left text-ui text-ink sm:min-h-8" @click="emit('goStep', 'cast', { resourceKind: 'entity', resourceId: e.entityId })">{{ e.name }}</Button>
            <span class="rounded-full bg-chip px-2.5 py-0.5 text-meta text-ink-2">设定 · {{ ownershipLabel[e.ownership] }}</span>
          </li>
        </ul>
      </section>

      <section v-if="inventory.diaries.length || inventory.sources.length" aria-label="关联记录与资料" class="space-y-2">
        <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-between px-1 py-2 text-left" :aria-expanded="isOpen('refs')" @click="toggleSection('refs')">
          <span class="flex items-center gap-2 text-ui font-semibold text-ink"><FileText class="size-4 text-ink-3" aria-hidden="true" />已编入记录与资料（{{ inventory.diaries.length + inventory.sources.length }}）</span>
          <ChevronDown class="size-4 text-ink-3 transition-transform" :class="isOpen('refs') ? '' : '-rotate-90'" aria-hidden="true" />
        </Button>
        <ul v-if="isOpen('refs')" role="list" class="divide-y divide-line border-y border-line">
          <li v-for="d in inventory.diaries" :key="`diary:${d.noteId}`" class="flex flex-wrap items-center justify-between gap-2 py-2">
            <a :href="d.href" class="min-h-11 inline-flex items-center text-ui text-ink hover:underline sm:min-h-8" @click.prevent="navigate(d.href)">{{ d.title }}</a>
            <span class="text-meta text-ink-3">记录{{ d.diaryDate ? ` · ${d.diaryDate}` : '' }}</span>
          </li>
          <li v-for="s in inventory.sources" :key="`source:${s.sourceId}`" class="flex flex-wrap items-center justify-between gap-2 py-2">
            <a :href="s.href" class="min-h-11 inline-flex items-center text-ui text-ink hover:underline sm:min-h-8" @click.prevent="navigate(s.href)">{{ s.title }}</a>
            <span class="text-meta text-ink-3">参考资料</span>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>
