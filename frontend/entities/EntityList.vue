<script setup lang="ts">
import { inject, ref, watch } from 'vue'
import { ArrowLeft, ChevronDown, Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { LIBRARY } from '../library/library'
import CatalogNav from '../library/CatalogNav.vue'
import { S } from '../writing/store'
import { ENTITIES, loadEntities } from './store'
import { KIND_LABEL, entityHref, type EntityKind } from './types'

const props = defineProps<{ projectId?: string, kind?: EntityKind, q?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const back = inject<() => void>('domainEscape')!
const filtersOpen = ref(!!(props.projectId || props.kind || props.q))
watch(() => [props.projectId, props.kind, props.q], () => { void loadEntities(props) }, { immediate: true })
function filter(field: 'projectId' | 'kind' | 'q', event: Event) {
  navigate(entityHref(undefined, { projectId: props.projectId, kind: props.kind, q: props.q, [field]: (event.target as HTMLInputElement).value }))
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 text-ink-2 md:hidden" @click="back"><ArrowLeft class="size-4" /></Button>
      <h1 class="min-w-0 flex-1 truncate text-head font-bold">设定实体</h1>
      <span data-count class="text-ui text-ink-3">{{ ENTITIES.list.length }}</span>
      <Button variant="ghost" size="sm" as="a" :href="entityHref('new', { projectId, kind })" @click.prevent="navigate(entityHref('new', { projectId, kind }))"><Plus class="size-4" />新建实体</Button>
    </header>
    <CatalogNav current="/entities" :project-id="projectId" />
    <div class="flex-none px-5 py-2">
      <Button variant="ghost" class="w-full justify-between text-ink-2" :aria-expanded="filtersOpen" aria-controls="entity-filters" @click="filtersOpen = !filtersOpen">筛选与搜索<ChevronDown class="size-4" /></Button>
      <search v-if="filtersOpen" id="entity-filters" class="grid gap-2 py-2 sm:grid-cols-3">
        <label class="text-meta text-ink-2">类型
          <select aria-label="类型" :value="kind ?? ''" class="mt-1 h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:h-9 sm:text-ui coarse:h-11" @change="filter('kind', $event)"><option value="">全部</option><option v-for="(label, value) in KIND_LABEL" :key="value" :value="value">{{ label }}</option></select>
        </label>
        <label class="min-w-0 text-meta text-ink-2">作品
          <select aria-label="作品" :value="projectId ?? ''" class="mt-1 h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:h-9 sm:text-ui coarse:h-11" @change="filter('projectId', $event)"><option value="">全部作品</option><option v-for="p in LIBRARY.projects" :key="p.projectId" :value="p.projectId">{{ p.title }}</option></select>
        </label>
        <label class="text-meta text-ink-2">搜索名称<Input :model-value="q" class="mt-1 h-11 sm:h-9 coarse:h-11" @change="filter('q', $event)" /></label>
      </search>
    </div>
    <ScrollArea class="min-h-0 flex-1">
      <p v-if="ENTITIES.state === 'loading'" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="ENTITIES.state === 'error'" class="px-5 py-4"><p role="alert" class="text-ui text-brand">{{ ENTITIES.error }}</p><Button variant="ghost" @click="loadEntities(props)">重试</Button></div>
      <p v-else-if="!ENTITIES.list.length" class="px-5 py-4 text-ui text-ink-3">{{ kind || projectId || q ? '没有符合筛选的实体。' : '还没有设定实体。' }}</p>
      <div v-else role="listbox" aria-label="设定实体" class="pb-8">
        <a v-for="e in ENTITIES.list" :key="e.entityId" :href="entityHref(e.entityId, props)" role="option" data-nav
          :aria-selected="ENTITIES.selectedId === e.entityId" :data-current="ENTITIES.selectedId === e.entityId" :tabindex="ENTITIES.selectedId === e.entityId ? 0 : -1"
          :class="cn('mx-2 block min-h-11 rounded-md px-3.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/45', ENTITIES.selectedId === e.entityId ? S.focus === 'editor' ? 'bg-sel-paper-strong' : 'bg-sel-paper' : 'hover:bg-sel-paper/60')"
          @click.prevent="ENTITIES.selectedId = e.entityId; navigate(entityHref(e.entityId, props))">
          <h3 class="truncate text-row font-semibold">{{ e.name }}</h3><p v-if="e.summary" class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ e.summary }}</p>
          <span class="mt-1.5 inline-block text-cap text-ink-3">{{ KIND_LABEL[e.kind] }}</span>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
