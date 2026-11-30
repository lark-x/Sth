<script setup lang="ts">
import { computed, watch } from 'vue'
import SourceDetail from './SourceDetail.vue'
import SourceList from './SourceList.vue'
import { SOURCES } from './store'
import type { SourceKind } from './types'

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
const isNew = computed(() => props.path === '/sources/new')
const unknown = computed(() => {
  if (isNew.value || props.path === '/sources') return false
  if (props.invalid) return true
  const segs = props.path.split('/').filter(Boolean)
  if (segs.length > 2) return true
  return !segment.value
})
watch(() => props.id, id => {
  if (id && id !== 'new') SOURCES.selectedId = id
}, { immediate: true })
</script>

<template>
  <SourceList v-if="path === '/sources'" :project-id="projectId" :kind="kind" :q="q" />
  <SourceDetail
    v-else-if="isNew"
    is-new
    :project-id="projectId"
  />
  <div v-else-if="unknown" data-col="editor" class="flex h-full flex-col bg-paper px-5 py-8">
    <p class="text-ui text-ink-2">这个页面不存在。</p>
    <a href="/sources" class="mt-2 text-ui text-ink underline">回到资料列表</a>
  </div>
  <SourceDetail
    v-else-if="segment"
    :source-id="segment"
    :revision="revision ?? undefined"
    :project-id="projectId"
    :kind="kind"
    :q="q"
  />
</template>
