<script setup lang="ts">
import { Button } from '@/components/ui/button'
import type { StoryBuffer, StoryScene } from './story-store'

defineProps<{
  uid: string
  scene: StoryScene
  buffer: StoryBuffer
}>()

const emit = defineEmits<{
  resolveTitle: [keepLocal: boolean]
  readLatestTitle: []
  resolveBody: [keepLocal: boolean]
  readLatestBody: []
  retryBody: []
}>()
</script>

<template>
  <div v-if="scene.titleWrite.error || scene.titleWrite.conflict" class="space-y-3 rounded-xl border border-line bg-side p-4">
    <p :id="`${uid}-title-error`" role="alert" class="text-ui text-brand">{{ scene.titleWrite.error || '标题有冲突，你的改动已保留。' }}</p>
    <template v-if="scene.titleWrite.conflict">
      <p v-if="scene.titleWrite.latest" class="break-words text-ui text-ink-2">最新标题：{{ scene.titleWrite.latest.title }}（场景修订 {{ scene.titleWrite.latest.revision }}）</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" :disabled="!scene.titleWrite.latest || scene.titleWrite.readingLatest" @click="emit('resolveTitle', true)">保留我的标题</Button>
        <Button variant="outline" size="sm" :disabled="!scene.titleWrite.latest || scene.titleWrite.readingLatest" @click="emit('resolveTitle', false)">改用最新标题</Button>
        <Button v-if="!scene.titleWrite.latest" variant="ghost" size="sm" :disabled="scene.titleWrite.readingLatest" @click="emit('readLatestTitle')">{{ scene.titleWrite.readingLatest ? '读取中…' : '重新读取最新标题' }}</Button>
      </div>
    </template>
  </div>

  <div v-if="buffer.write.conflict" class="space-y-3 rounded-xl border border-line bg-side p-4">
    <p :id="`${uid}-body-conflict`" role="alert" class="text-ui text-brand">{{ buffer.write.error || '正文有冲突，你的改动仍保留在编辑区。' }}</p>
    <template v-if="buffer.write.latest">
      <p class="text-meta text-ink-2">最新版本 · 修订 {{ buffer.write.latest.revision }}</p>
      <div tabindex="0" aria-label="最新正文，只读" class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-paper p-3 text-body focus-visible:outline-2 focus-visible:outline-ring">{{ buffer.write.latest.body }}</div>
    </template>
    <div class="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" :disabled="!buffer.write.latest || buffer.write.readingLatest" @click="emit('resolveBody', true)">保留我的改动</Button>
      <Button variant="outline" size="sm" :disabled="!buffer.write.latest || buffer.write.readingLatest" @click="emit('resolveBody', false)">改用最新版本</Button>
      <Button v-if="!buffer.write.latest" variant="ghost" size="sm" :disabled="buffer.write.readingLatest" @click="emit('readLatestBody')">{{ buffer.write.readingLatest ? '读取中…' : '重新读取最新版本' }}</Button>
    </div>
  </div>
  <div v-else-if="buffer.write.error" class="space-y-2 rounded-xl border border-line bg-side p-4">
    <p :id="`${uid}-body-error`" role="alert" class="text-ui text-brand">{{ buffer.write.error }}</p>
    <Button variant="outline" size="sm" :disabled="buffer.write.saving" @click="emit('retryBody')">{{ buffer.write.uncertain ? '核对保存结果' : '重试保存' }}</Button>
  </div>
</template>
