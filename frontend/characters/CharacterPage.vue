<script setup lang="ts">
import { computed, watch } from 'vue'
import CharacterDetail from './CharacterDetail.vue'
import CharacterList from './CharacterList.vue'
import { CHARACTERS } from './store'
import type { SourceKind } from '../sources/types'

const props = defineProps<{
  path: string
  id?: string
  revision?: number
  projectId?: string
  kind?: SourceKind
  q?: string
  invalid?: boolean
}>()

const segment = computed(() => props.id)
const isNew = computed(() => props.path === '/characters/new')
const unknown = computed(() => {
  if (isNew.value || props.path === '/characters') return false
  if (props.invalid) return true
  // 三段地址不是角色页的有效形状，按不存在处理
  const segs = props.path.split('/').filter(Boolean)
  if (segs.length > 2) return true
  return !segment.value
})
watch(() => props.id, id => {
  if (id && id !== 'new') CHARACTERS.selectedId = id
}, { immediate: true })
</script>

<template>
  <CharacterList v-if="path === '/characters'" :project-id="projectId" />
  <CharacterDetail
    v-else-if="isNew"
    is-new
    :project-id="projectId"
  />
  <div v-else-if="unknown" data-col="editor" class="flex h-full flex-col bg-paper px-5 py-8">
    <p class="text-ui text-ink-2">这个页面不存在。</p>
    <a href="/characters" class="mt-2 text-ui text-ink underline">回到角色列表</a>
  </div>
  <CharacterDetail
    v-else-if="segment"
    :character-id="segment"
    :revision="revision ?? undefined"
    :project-id="projectId"
  />
</template>
