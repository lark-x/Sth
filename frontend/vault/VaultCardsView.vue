<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { assetContentHref } from '../api/assets'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { KIND_LABEL, type EntityKind } from '../entities/types'
import { entriesToCardModel } from '../projects/card-mapper'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { VAULT, formatRelativeTime, getProvenance, matchesSourceFilter, openInspector } from './store'

const props = defineProps<{ kind: 'characters' | 'entities' }>()
const emit = defineEmits<{ openCreate: [kind: 'character' | 'entity'] }>()
const entityKind = ref<'all' | EntityKind>('all')
const failedImages = ref(new Set<string>())
const categories: EntityKind[] = ['location', 'faction', 'item', 'concept', 'creature']
const categoryOptions = computed(() => [
  { value: 'all' as const, label: '全部' },
  ...categories.map(value => ({ value, label: value === 'concept' ? `规则 / ${KIND_LABEL[value]}` : KIND_LABEL[value] })),
  ...(VAULT.snapshot.entities.some(entity => entity.kind === 'world') ? [{ value: 'world' as const, label: KIND_LABEL.world }] : []),
])

watch(() => VAULT.activeProjectId, () => {
  entityKind.value = 'all'
  failedImages.value = new Set()
})

const characters = computed(() => VAULT.snapshot.characters.flatMap(character => {
  const prov = getProvenance('character', character.characterId)
  if (!matchesSourceFilter(prov, VAULT.sourceFilter)) return []
  const media = entriesToCardModel(character.entries)
  return [{ character, media, prov, initial: Array.from(character.name.trim())[0] || '人', edited: formatRelativeTime(prov?.lastEditedAt) }]
}))
const relationCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const relation of VAULT.snapshot.relations) {
    for (const id of new Set([relation.fromEntityId, relation.toEntityId])) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
})
const entities = computed(() => VAULT.snapshot.entities.flatMap(entity => {
  const prov = getProvenance('entity', entity.entityId)
  if ((entityKind.value !== 'all' && entity.kind !== entityKind.value) || !matchesSourceFilter(prov, VAULT.sourceFilter)) return []
  return [{ entity, media: entriesToCardModel(entity.entries), prov, relations: relationCounts.value.get(entity.entityId) ?? 0 }]
}))
const hasItems = computed(() => props.kind === 'characters' ? characters.value.length > 0 : entities.value.length > 0)
const hasUnfilteredItems = computed(() => VAULT.snapshot[props.kind].length > 0)
const createKind = computed(() => props.kind === 'characters' ? 'character' as const : 'entity' as const)
const emptyTitle = computed(() => hasUnfilteredItems.value ? '当前筛选条件下没有内容' : props.kind === 'characters' ? '还没有人物' : '还没有设定')
const createLabel = computed(() => props.kind === 'characters' ? '新增人物' : '新建设定')
</script>

<template>
  <div class="min-w-0 space-y-6" :aria-busy="VAULT.loading">
    <div v-if="kind === 'entities'" role="group" aria-label="设定类别" class="flex flex-wrap gap-2">
      <Button
        v-for="category in categoryOptions" :key="category.value"
        type="button" variant="ghost" size="sm"
        class="rounded-full text-meta transition-colors motion-reduce:transition-none"
        :class="entityKind === category.value ? 'bg-sel-paper text-ink' : 'text-ink-2'"
        :aria-pressed="entityKind === category.value"
        @click="entityKind = category.value"
      >{{ category.label }}</Button>
    </div>

    <ul v-if="kind === 'characters' && hasItems" role="list" class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="{ character: c, media, prov, initial, edited } in characters" :key="c.characterId" class="min-w-0">
        <Button
          type="button" variant="ghost" data-vault-card="character"
          :aria-label="`查看人物：${c.name}`"
          class="h-auto w-full min-w-0 flex-col items-stretch justify-start gap-0 overflow-hidden rounded-xl border border-line/80 bg-paper p-0 text-left text-ui font-normal whitespace-normal transition-colors hover:border-ink-3/70 hover:bg-paper sm:h-auto coarse:h-auto motion-reduce:transition-none"
          @click="openInspector({ kind: 'character', id: c.characterId })"
        >
          <span class="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-t-xl bg-side/60">
            <img
              v-if="media.visualRefAssetIds[0] && !failedImages.has(media.visualRefAssetIds[0])"
              :src="assetContentHref(media.visualRefAssetIds[0])" :alt="c.name"
              loading="lazy" decoding="async" class="h-full w-full object-cover"
              @error="failedImages.add(media.visualRefAssetIds[0])"
            >
            <span v-else aria-hidden="true" class="text-title font-light text-ink-3/70">{{ initial }}</span>
          </span>
          <span class="block space-y-2 p-4">
            <span class="flex min-w-0 items-center justify-between gap-2">
              <span class="truncate text-ui font-semibold text-ink">{{ c.name }}</span>
              <span v-if="media.visualRefAssetIds.length" class="shrink-0 text-meta text-ink-3">{{ media.visualRefAssetIds.length }} 图</span>
            </span>
            <span class="line-clamp-2 break-words text-meta leading-relaxed text-ink-2">{{ c.persona || media.appearanceSpec || '暂无人物简介' }}</span>
            <span class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <ProvenanceBadge :state="prov" compact />
              <time v-if="edited" :datetime="prov?.lastEditedAt" class="shrink-0 text-meta text-ink-3">{{ edited }}</time>
            </span>
          </span>
        </Button>
      </li>
    </ul>

    <ul v-else-if="kind === 'entities' && hasItems" role="list" class="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="{ entity: e, media, prov, relations } in entities" :key="e.entityId" class="min-w-0">
        <Button
          type="button" variant="ghost" data-vault-card="entity"
          :aria-label="`查看设定：${e.name}`"
          class="h-auto w-full min-w-0 flex-col items-stretch justify-start gap-0 overflow-hidden rounded-xl border border-line/80 bg-paper p-0 text-left text-ui font-normal whitespace-normal transition-colors hover:border-ink-3/70 hover:bg-paper sm:h-auto coarse:h-auto motion-reduce:transition-none"
          @click="openInspector({ kind: 'entity', id: e.entityId })"
        >
          <span v-if="media.visualRefAssetIds[0] && !failedImages.has(media.visualRefAssetIds[0])" class="block aspect-[16/9] w-full overflow-hidden rounded-t-xl bg-side/60">
            <img
              :src="assetContentHref(media.visualRefAssetIds[0])" :alt="e.name"
              loading="lazy" decoding="async" class="h-full w-full object-cover"
              @error="failedImages.add(media.visualRefAssetIds[0])"
            >
          </span>
          <span class="block space-y-2 p-4">
            <span class="flex min-w-0 items-center justify-between gap-2">
              <span class="truncate text-ui font-semibold text-ink">{{ e.name }}</span>
              <Badge variant="secondary" class="text-cap font-normal text-ink-2">{{ KIND_LABEL[e.kind] }}</Badge>
            </span>
            <span class="line-clamp-2 break-words text-meta leading-relaxed text-ink-2">{{ e.summary || media.appearanceSpec || '暂无设定简介' }}</span>
            <span class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <ProvenanceBadge :state="prov" compact />
              <span v-if="relations" class="shrink-0 text-meta text-ink-3">{{ relations }} 条关联</span>
            </span>
          </span>
        </Button>
      </li>
    </ul>

    <div v-else class="space-y-3 py-12 text-center">
      <p v-if="VAULT.loading" class="text-ui text-ink-2">正在整理{{ kind === 'characters' ? '人物' : '设定' }}…</p>
      <p v-else-if="VAULT.error && !hasUnfilteredItems" class="text-ui text-ink-2">内容暂未读到，请在上方重新加载。</p>
      <template v-else>
        <h3 class="text-ui font-medium text-ink">{{ emptyTitle }}</h3>
        <p class="text-meta text-ink-2">{{ hasUnfilteredItems ? '换个筛选条件，或添一份新内容。' : kind === 'characters' ? '为故事添一位人物，让名字和面貌在这里相遇。' : '把地点、势力和物品留在这里，慢慢铺开故事的世界。' }}</p>
        <Button type="button" variant="outline" class="text-ui" @click="emit('openCreate', createKind)">
          <Plus aria-hidden="true" />{{ createLabel }}
        </Button>
      </template>
    </div>
  </div>
</template>
