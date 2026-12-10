<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, Plus } from '@lucide/vue'
import { assetContentHref } from '../api/assets'
import { Button } from '../components/ui/button'
import { projectTitle } from '../library/library'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { buildGalleryItems, buildProjectAssetIds, formatRelativeTime, getProvenance, matchesSourceFilter, openInspector, provenanceKey, setReviewStatus, VAULT } from './store'
import type { ProvenanceState, ResourceKind, VaultSection } from './types'

defineProps<{ mode: 'overview' | 'inbox' }>()
const emit = defineEmits<{
  openCreate: [kind?: 'character' | 'entity' | 'scene' | 'asset' | 'fact']
  jumpSection: [section: VaultSection]
}>()

const kindLabels: Record<ResourceKind, string> = { project: '作品', character: '人物', entity: '地点与设定', chapter: '章节', scene: '场景', draft: '正文', decision: '拍板', question: '待决问题', fact: '事实', asset: '素材', source: '参考资料', diary: '日记' }
const title = computed(() => VAULT.snapshot.profile?.title || projectTitle(VAULT.activeProjectId) || '未命名作品')
const bible = computed(() => VAULT.snapshot.profile?.resolvedStyleBible ?? VAULT.snapshot.profile?.styleBible)
const cover = computed(() => bible.value?.masterAssetIds?.[0])
const failedImages = ref(new Set<string>())
const tags = computed(() => [...new Set([bible.value?.aesthetic, ...(bible.value?.paletteKeywords ?? [])].map(value => value?.trim()).filter((value): value is string => !!value))].slice(0, 4))
const gallery = computed(() => buildGalleryItems())
const metrics = computed(() => [
  { label: '待我过目', count: VAULT.counts.unseenAi + VAULT.counts.discuss, section: 'inbox' },
  { label: '作品清单', count: VAULT.inventory ? `${VAULT.inventory.counts.adoptedScenes}/${VAULT.inventory.counts.scenes}` : VAULT.snapshot.scenes.length, section: 'inventory' },
  { label: '本作品素材', count: VAULT.inventory?.counts.projectAssets ?? buildProjectAssetIds().size, section: 'gallery' },
  { label: '人物与设定', count: VAULT.snapshot.characters.length + VAULT.snapshot.entities.length, section: 'characters' },
  { label: '章节正文', count: VAULT.snapshot.scenes.length, section: 'story' },
] satisfies { label: string; count: number | string; section: VaultSection }[])
const recent = computed(() => VAULT.recentStates.filter(state => matchesSourceFilter(state, VAULT.sourceFilter)).slice(0, 10))
// The recent feed is capped; the review inbox must also include older pending items.
const states = computed(() => Object.values(VAULT.provenanceByKey)
  .filter(state => (!state.projectId || state.projectId === VAULT.activeProjectId) && matchesSourceFilter(state, VAULT.sourceFilter))
  .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt)))
const groups = computed(() => [
  { key: 'unseen_ai', title: 'Harness 新写入 · 待我过目', items: states.value.filter(state => state.reviewStatus === 'unseen_ai') },
  { key: 'discuss', title: '待与 Harness 讨论', items: states.value.filter(state => state.reviewStatus === 'discuss') },
  { key: 'human_draft', title: '我最近新增或修改', items: states.value.filter(state => state.reviewStatus === 'human_draft').slice(0, 10) },
].filter(group => group.items.length))
const pendingInFilter = computed(() => states.value.some(state => state.reviewStatus === 'unseen_ai' || state.reviewStatus === 'discuss'))
const isEmptyProject = computed(() => {
  const snapshot = VAULT.snapshot
  return !snapshot.profile?.summary.trim() && !tags.value.length && !cover.value
    && !snapshot.characters.length && !snapshot.entities.length && !snapshot.chapters.length && !snapshot.scenes.length
    && !snapshot.pendingDecisions.length && !snapshot.confirmedDecisions.length && !snapshot.facts.length
    && !snapshot.openQuestions.length && !snapshot.resolvedQuestions.length
    && !gallery.value.some(item => item.ownerKind !== 'library' || item.provenance?.projectId === VAULT.activeProjectId)
    && !VAULT.recentStates.some(state => state.resourceKind !== 'project')
})
const thumbnails = computed(() => {
  const result = new Map<string, string>()
  for (const item of gallery.value) {
    if (item.kind !== 'image') continue
    result.set(provenanceKey('asset', item.assetId), item.assetId)
    if (item.ownerId && (item.ownerKind === 'character' || item.ownerKind === 'entity')) {
      const key = provenanceKey(item.ownerKind, item.ownerId)
      if (!result.has(key)) result.set(key, item.assetId)
    }
  }
  // Shared references may be deduplicated in the gallery; each owner still has a thumbnail.
  for (const owner of [...VAULT.snapshot.characters, ...VAULT.snapshot.entities]) {
    const id = 'characterId' in owner ? owner.characterId : owner.entityId
    const kind = 'characterId' in owner ? 'character' : 'entity'
    const image = owner.entries.flatMap(entry => entry.blocks).find(block => block.type === 'image' && block.assetId)
    if (image?.assetId) result.set(provenanceKey(kind, id), image.assetId)
  }
  return result
})
function thumbnail(state: ProvenanceState): string | undefined {
  const id = thumbnails.value.get(provenanceKey(state.resourceKind, state.resourceId))
  return id && !failedImages.value.has(id) ? id : undefined
}
const reviewing = ref(new Set<string>())
const reviewError = ref('')
const reviewMessage = ref('')
const inboxHeading = ref<HTMLElement | null>(null)
let viewEpoch = 0
watch(() => VAULT.activeProjectId, () => {
  viewEpoch++
  reviewing.value.clear(); failedImages.value.clear()
  reviewError.value = ''; reviewMessage.value = ''
}, { flush: 'sync' })

async function markReviewed(state: ProvenanceState, event: MouseEvent) {
  const key = provenanceKey(state.resourceKind, state.resourceId)
  if (reviewing.value.has(key)) return
  const epoch = viewEpoch
  const trigger = event.currentTarget as HTMLElement
  const row = trigger.closest('li')
  const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>('button')
  const restoreFocus = document.activeElement === trigger
  reviewing.value.add(key); reviewError.value = ''; reviewMessage.value = ''
  try {
    await setReviewStatus(state.resourceKind, state.resourceId, 'reviewed')
    if (epoch !== viewEpoch) return
    reviewMessage.value = `已阅：${state.title || kindLabels[state.resourceKind]}`
    await nextTick()
    if (restoreFocus && !trigger.isConnected && document.activeElement === document.body) {
      if (next?.isConnected) next.focus()
      else inboxHeading.value?.focus()
    }
  } catch {
    if (epoch === viewEpoch) reviewError.value = '暂未确认已阅状态，请重试；你的内容仍保留在列表中。'
  } finally {
    if (epoch === viewEpoch) reviewing.value.delete(key)
  }
}
</script>

<template>
  <div class="min-w-0 space-y-8" :aria-busy="VAULT.loading">
    <p v-if="!VAULT.activeProjectId" class="py-12 text-ui text-ink-2">先在左侧选择作品，查看它的素材与改动。</p>
    <template v-else-if="mode === 'overview'">
      <section class="relative grid items-center gap-6 rounded-xl bg-side/70 p-6 md:grid-cols-12">
        <div class="min-w-0 space-y-3 md:col-span-7">
          <h2 class="break-words text-title font-semibold tracking-tight text-ink">
            <Button type="button" variant="ghost" class="static h-auto justify-start whitespace-normal p-0 text-left text-title font-semibold tracking-tight hover:bg-transparent sm:h-auto coarse:h-auto after:absolute after:inset-0 after:rounded-xl" @click="openInspector({ kind: 'project', id: VAULT.activeProjectId })">{{ title }}</Button>
          </h2>
          <ProvenanceBadge :state="getProvenance('project', VAULT.activeProjectId)" />
          <p class="whitespace-pre-line break-words text-ui leading-relaxed text-ink-2">{{ VAULT.snapshot.profile?.summary || '这个世界的故事，正从这里开始。点开作品详情，留下世界与画风的第一笔。' }}</p>
          <ul v-if="tags.length" role="list" class="flex flex-wrap gap-2">
            <li v-for="tag in tags" :key="tag" class="max-w-full break-words rounded-full bg-paper/80 px-2.5 py-1 text-meta text-ink-2">{{ tag }}</li>
          </ul>
        </div>
        <div class="min-w-0 md:col-span-5">
          <div class="flex aspect-[16/10] items-center justify-center overflow-hidden rounded-lg bg-paper">
            <img v-if="cover && !failedImages.has(cover)" :src="assetContentHref(cover)" :alt="`${title}的主视觉母图`" width="800" height="500" decoding="async" fetchpriority="high" class="h-full w-full object-cover" @error="failedImages.add(cover)" />
            <p v-else class="space-y-2 px-6 text-center text-ui text-ink-2"><span class="block font-medium">主视觉母图</span><span class="block text-meta">{{ cover ? '图片暂未加载，点开详情查看' : '点开作品详情，补上这个世界的第一幅图' }}</span></p>
          </div>
        </div>
      </section>

      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Button v-for="metric in metrics" :key="metric.section" type="button" variant="ghost" class="h-auto min-w-0 flex-col items-start gap-2 whitespace-normal rounded-lg border border-line/70 bg-paper px-3 py-4 text-left hover:bg-sel-paper/70 sm:h-auto coarse:h-auto" @click="emit('jumpSection', metric.section)">
          <span class="text-head font-semibold tabular-nums text-ink">{{ metric.count }}</span>
          <span class="text-ui font-normal text-ink-2">{{ metric.label }}</span>
        </Button>
      </div>

      <section class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <h2 class="text-ui font-semibold text-ink">最新改动足迹</h2>
          <Button type="button" variant="ghost" size="sm" class="text-meta font-normal text-ink-2" @click="emit('jumpSection', 'inbox')">查看全部待过目</Button>
        </div>
        <div v-if="isEmptyProject && !VAULT.loading && !VAULT.error" class="space-y-4 py-8">
          <p class="max-w-prose text-ui leading-relaxed text-ink-2">还没有资产。可以让已配对的 Harness 直接写入，或点击「新增」开始留存第一份设定。</p>
          <Button type="button" variant="outline" class="text-ui" @click="emit('openCreate')"><Plus class="size-4" aria-hidden="true" />新增</Button>
        </div>
        <ul v-else-if="recent.length" role="list" class="divide-y divide-line">
          <li v-for="item in recent" :key="provenanceKey(item.resourceKind, item.resourceId)">
            <Button type="button" variant="ghost" class="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal px-2 py-4 text-left sm:h-auto coarse:h-auto" @click="openInspector({ kind: item.resourceKind, id: item.resourceId })">
              <span class="min-w-0 flex-1 space-y-1.5">
                <span class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="text-meta font-normal text-ink-2">{{ kindLabels[item.resourceKind] }}</span><span class="min-w-0 break-words text-ui font-medium text-ink">{{ item.title || '未命名内容' }}</span></span>
                <span v-if="item.reviewStatus === 'discuss' && item.reviewNote" class="line-clamp-2 break-words text-meta font-normal text-ink-2">{{ item.reviewNote }}</span>
              </span>
              <span class="flex max-w-40 shrink-0 flex-col items-end gap-1.5"><ProvenanceBadge :state="item" compact /><time :datetime="item.lastEditedAt" class="text-meta font-normal text-ink-3">{{ formatRelativeTime(item.lastEditedAt) }}</time></span>
            </Button>
          </li>
        </ul>
        <p v-else class="py-8 text-ui text-ink-2">{{ VAULT.loading ? '正在整理最新改动…' : VAULT.error ? '部分内容暂未加载，请刷新后再查看。' : VAULT.sourceFilter === 'all' ? '这里会留下作品的每一次新改动。' : '当前来源筛选下没有最近改动。' }}</p>
      </section>
    </template>

    <template v-else>
      <h2 ref="inboxHeading" tabindex="-1" class="text-head font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45">待我过目</h2>
      <p v-if="reviewError" role="alert" class="text-ui text-brand">{{ reviewError }}</p>
      <p role="status" class="sr-only">{{ reviewMessage }}</p>
      <p v-if="!pendingInFilter" class="py-4 text-ui leading-relaxed text-ink-2">{{ VAULT.loading ? '正在整理待过目的内容…' : VAULT.error ? '部分记录暂未加载，请刷新后再查看。' : VAULT.counts.unseenAi + VAULT.counts.discuss > 0 ? '当前来源筛选下没有待处理内容，切换到「全部来源」可查看其余待阅。' : '全部都已过目，目前没有待处理的 Harness 新内容。' }}</p>
      <section v-for="group in groups" :key="group.key" class="space-y-3">
        <div class="flex items-baseline gap-3 border-b border-line pb-3"><h3 class="text-ui font-semibold text-ink">{{ group.title }}</h3><span class="text-meta tabular-nums text-ink-3">{{ group.items.length }}</span></div>
        <ul role="list" class="divide-y divide-line">
          <li v-for="item in group.items" :key="provenanceKey(item.resourceKind, item.resourceId)" class="flex min-w-0 items-center gap-2 py-2">
            <Button type="button" variant="ghost" class="h-auto min-w-0 flex-1 items-start justify-start gap-3 whitespace-normal px-2 py-3 text-left sm:h-auto coarse:h-auto" @click="openInspector({ kind: item.resourceKind, id: item.resourceId })">
              <img v-if="thumbnail(item)" :src="assetContentHref(thumbnail(item)!)" alt="" width="56" height="56" loading="lazy" decoding="async" class="size-14 shrink-0 rounded-md bg-side object-cover" @error="failedImages.add(thumbnail(item)!)" />
              <span class="min-w-0 flex-1 space-y-2">
                <span class="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span class="text-meta font-normal text-ink-2">{{ kindLabels[item.resourceKind] }}</span><span class="break-words text-ui font-medium text-ink">{{ item.title || '未命名内容' }}</span></span>
                <span class="block text-meta font-normal text-ink-2">{{ item.lastEditedByLabel || (item.lastEditedByKind === 'human' ? '我' : 'Harness') }} · <time :datetime="item.lastEditedAt">{{ formatRelativeTime(item.lastEditedAt) }}</time></span>
                <ProvenanceBadge :state="item" compact />
                <span v-if="group.key === 'discuss' && item.reviewNote" class="block rounded-md bg-prov-discuss-soft/60 px-3 py-2 text-meta font-normal italic text-ink-2"><span class="line-clamp-2 whitespace-pre-line break-words">“{{ item.reviewNote }}”</span></span>
              </span>
            </Button>
            <Button v-if="group.key === 'unseen_ai'" type="button" variant="ghost" size="sm" class="shrink-0 text-meta font-normal text-ink-2" :disabled="reviewing.has(provenanceKey(item.resourceKind, item.resourceId))" :aria-label="`已阅：${item.title || kindLabels[item.resourceKind]}`" @click.stop="markReviewed(item, $event)">
              <Check class="size-3.5" aria-hidden="true" />{{ reviewing.has(provenanceKey(item.resourceKind, item.resourceId)) ? '确认中…' : '已阅' }}
            </Button>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
