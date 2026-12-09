<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { Button } from '../components/ui/button'
import ProvenanceBadge from './ProvenanceBadge.vue'
import { VAULT, getProvenance, matchesSourceFilter, openInspector } from './store'

const emit = defineEmits<{ openCreate: [kind: 'scene'] }>()
const uid = useId()
const selectedSceneId = ref('')
const readingTitle = ref<HTMLHeadingElement>()
const chapters = computed(() => VAULT.snapshot.chapters.map(chapter => ({
  ...chapter,
  scenes: chapter.scenes.filter(scene => matchesSourceFilter(getProvenance('scene', scene.sceneId), VAULT.sourceFilter)),
})).filter(chapter => chapter.scenes.length || VAULT.sourceFilter === 'all'))
const visibleScenes = computed(() => chapters.value.flatMap(chapter => chapter.scenes.map(scene => ({ chapter, scene }))))
const active = computed(() => visibleScenes.value.find(item => item.scene.sceneId === selectedSceneId.value) ?? visibleScenes.value[0])
const activeScene = computed(() => active.value?.scene)
const hasScenes = computed(() => VAULT.snapshot.chapters.some(chapter => chapter.scenes.length > 0))
const body = computed(() => activeScene.value?.adopted?.body ?? activeScene.value?.latestDraft?.body ?? '')
const metadata = computed(() => active.value ? [
  active.value.chapter.title,
  [active.value.scene.time, active.value.scene.place].filter(Boolean).join(' / '),
  active.value.scene.adopted ? '已定稿' : '草稿中',
].filter(Boolean).join(' · ') : '')

watch(() => VAULT.activeProjectId, () => { selectedSceneId.value = '' })
watch(visibleScenes, scenes => {
  if (!scenes.some(item => item.scene.sceneId === selectedSceneId.value)) selectedSceneId.value = scenes[0]?.scene.sceneId ?? ''
}, { immediate: true })

async function selectScene(sceneId: string) {
  selectedSceneId.value = sceneId
  await nextTick()
  // Move directly into the reading page, including below a long mobile contents list.
  if (activeScene.value?.sceneId === sceneId) readingTitle.value?.focus()
}
</script>

<template>
  <div class="min-w-0" :aria-busy="VAULT.loading">
    <div v-if="activeScene" class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <nav aria-label="章节与场景目录" class="min-w-0 space-y-5 lg:col-span-4">
        <section v-for="chapter in chapters" :key="chapter.chapterId" class="space-y-2">
          <h3 class="break-words px-3 text-meta font-semibold tracking-wide text-ink-2 uppercase">{{ chapter.title }}</h3>
          <ol v-if="chapter.scenes.length" class="space-y-1">
            <li v-for="scene in chapter.scenes" :key="scene.sceneId">
              <Button
                type="button" variant="ghost" data-vault-scene
                :aria-current="activeScene.sceneId === scene.sceneId ? 'true' : undefined"
                :aria-controls="`${uid}-reading`"
                class="h-auto min-h-11 w-full min-w-0 flex-col items-stretch gap-1.5 rounded-lg px-3 py-2.5 text-left text-ui whitespace-normal transition-colors sm:h-auto coarse:h-auto motion-reduce:transition-none"
                :class="activeScene.sceneId === scene.sceneId ? 'bg-sel-paper font-medium text-ink hover:bg-sel-paper' : 'font-normal text-ink-2 hover:bg-side/70'"
                @click="selectScene(scene.sceneId)"
              >
                <span class="flex min-w-0 items-baseline justify-between gap-2">
                  <span class="min-w-0 break-words">{{ scene.title }}</span>
                  <span class="shrink-0 text-cap font-normal text-ink-3">{{ scene.adopted ? '已定稿' : '草稿' }}</span>
                </span>
                <ProvenanceBadge :state="getProvenance('scene', scene.sceneId)" compact hide-legacy />
              </Button>
            </li>
          </ol>
          <p v-else class="px-3 py-2 text-meta text-ink-3">本章还没有场景</p>
        </section>
      </nav>

      <article :id="`${uid}-reading`" :aria-labelledby="`${uid}-title`" class="min-w-0 lg:col-span-8">
        <div class="max-w-2xl space-y-6 py-2">
          <header class="space-y-3">
            <h2
              :id="`${uid}-title`" ref="readingTitle" tabindex="-1"
              class="scroll-mt-6 rounded-sm break-words text-title font-semibold tracking-tight text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
            >{{ activeScene.title }}</h2>
            <p class="break-words text-meta leading-relaxed text-ink-2">{{ metadata }}</p>
            <ProvenanceBadge :state="getProvenance('scene', activeScene.sceneId)" :compact="false" />
          </header>
          <Button type="button" variant="outline" size="sm" class="text-ui" @click="openInspector({ kind: 'scene', id: activeScene.sceneId })">
            查看详情 / 编辑 / 讨论
          </Button>
          <div class="border-t border-line pt-6">
            <p v-if="body" class="whitespace-pre-wrap break-words text-body leading-relaxed text-ink">{{ body }}</p>
            <p v-else class="text-body leading-relaxed text-ink-2">本幕还没有正文内容，可点击上方按钮开始撰写，或交给 AI 助手生成。</p>
          </div>
        </div>
      </article>
    </div>

    <div v-else class="space-y-3 py-12 text-center">
      <p v-if="VAULT.loading" class="text-ui text-ink-2">正在整理章节与场景…</p>
      <p v-else-if="VAULT.error && !hasScenes" class="text-ui text-ink-2">故事暂未读到，请在上方重新加载。</p>
      <template v-else>
        <h3 class="text-ui font-medium text-ink">{{ hasScenes ? '当前筛选条件下没有内容' : '故事还没有展开' }}</h3>
        <p class="text-meta text-ink-2">{{ hasScenes ? '换个筛选条件，继续读故事。' : '从一个章节、一幕场景开始，故事会在这里逐页展开。' }}</p>
        <Button type="button" variant="outline" class="text-ui" @click="emit('openCreate', 'scene')">
          <Plus aria-hidden="true" />新建章节与场景
        </Button>
      </template>
    </div>
  </div>
</template>
