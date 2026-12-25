<script setup lang="ts">
import { Button } from '@/components/ui/button'
import TextDiffView from '../components/TextDiffView.vue'
import { STUDIO_SHELL } from '../layouts/studio-state'
import type { diffTexts } from '../lib/text-diff'
import { bodyDirty, type StoryBuffer, type StoryScene } from './story-store'

defineProps<{
  uid: string
  scene: StoryScene
  buffer: StoryBuffer
  comparison: StoryBuffer
  comparisonKey: string
  compareDiff: ReturnType<typeof diffTexts>
  compareDiffSummary: string
  highlightDiff: boolean
  locked: boolean
  versionLabel: (s: StoryScene, b: StoryBuffer) => string
  isAdopted: (s: StoryScene, b: StoryBuffer) => boolean
}>()

const emit = defineEmits<{
  'update:comparisonKey': [key: string]
  'update:highlightDiff': [value: boolean]
  adopt: [entry: StoryBuffer]
}>()

function adoptDisabled(scene: StoryScene, entry: StoryBuffer, locked: boolean) {
  return !entry.server || bodyDirty(entry) || entry.write.saving || entry.write.conflict || entry.write.uncertain || locked || false
}
</script>

<template>
  <div :id="`${uid}-compare`" tabindex="-1" class="space-y-4 outline-none">
    <div class="flex flex-wrap items-center gap-2" role="group" aria-label="选择对照版本">
      <span class="text-ui text-ink-2">对照</span>
      <Button
        v-for="entry in scene.buffers.filter(b => b.key !== scene.selected)"
        :key="entry.key"
        variant="outline"
        size="sm"
        class="rounded-lg"
        :aria-pressed="comparisonKey === entry.key"
        @click="emit('update:comparisonKey', entry.key)"
      >
        {{ versionLabel(scene, entry) }}
      </Button>
      <span class="ml-auto text-meta text-ink-2" data-diff-summary>{{ compareDiffSummary }}</span>
      <Button type="button" variant="outline" size="sm" class="rounded-lg" :aria-pressed="highlightDiff" @click="emit('update:highlightDiff', !highlightDiff)">
        {{ highlightDiff ? '高亮差异' : '纯净对比' }}
      </Button>
    </div>

    <!-- 手机端：单列合并行内差异视图，避开小屏双栏挤压 -->
    <div v-if="!STUDIO_SHELL.desktop" data-unified-diff class="space-y-3">
      <p class="text-meta text-ink-3">
        删除线 = {{ versionLabel(scene, buffer) }} · 高亮 = {{ versionLabel(scene, comparison) }}
      </p>
      <div
        tabindex="0"
        aria-label="合并差异对比，只读"
        class="min-h-64 rounded-[20px] bg-paper p-4.5 text-body leading-[1.9] shadow-[var(--grouped-shadow)] focus-visible:outline-2 focus-visible:outline-ring"
      >
        <TextDiffView
          :paragraphs="compareDiff.unifiedParagraphs"
          :highlight="highlightDiff"
          empty-text="尚未填写正文"
        />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <Button
          v-for="entry in [buffer, comparison]"
          :key="entry.key"
          variant="outline"
          size="sm"
          class="min-h-11 rounded-xl text-meta font-medium"
          :disabled="adoptDisabled(scene, entry, locked) || isAdopted(scene, entry)"
          @click="emit('adopt', entry)"
        >
          {{ isAdopted(scene, entry) && !bodyDirty(entry) ? `已采用${versionLabel(scene, entry)}` : `采用${versionLabel(scene, entry)}` }}
        </Button>
      </div>
    </div>

    <!-- 桌面端：保持双栏并排对照 -->
    <div v-else class="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
      <article v-for="(entry, index) in [buffer, comparison]" :key="entry.key" class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-row font-semibold">{{ versionLabel(scene, entry) }}</h3>
          <Button
            variant="outline"
            size="sm"
            class="rounded-lg"
            :disabled="!entry.server || bodyDirty(entry) || entry.write.saving || entry.write.conflict || entry.write.uncertain || locked || isAdopted(scene, entry)"
            @click="emit('adopt', entry)"
          >
            {{ isAdopted(scene, entry) && !bodyDirty(entry) ? '已采用此版' : '采用此版' }}
          </Button>
        </div>
        <p class="text-meta text-ink-2">{{ bodyDirty(entry) ? '含未保存改动 · 只读对比' : `修订 ${entry.server?.revision ?? '尚未保存'} · 只读对比` }}</p>
        <div tabindex="0" :aria-label="`${versionLabel(scene, entry)}正文，只读`" class="min-h-64 rounded-xl border border-line bg-side/40 p-4 text-body focus-visible:outline-2 focus-visible:outline-ring">
          <TextDiffView
            :paragraphs="index === 0 ? compareDiff.leftParagraphs : compareDiff.rightParagraphs"
            :highlight="highlightDiff"
            empty-text="尚未填写正文"
          />
        </div>
      </article>
    </div>
  </div>
</template>
