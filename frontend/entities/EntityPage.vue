<script setup lang="ts">
import { computed, watch } from 'vue'
import EntityList from './EntityList.vue'
import EntityDetail from './EntityDetail.vue'
import { ENTITIES } from './store'
import type { EntityKind } from './types'
const props = defineProps<{ path: string, id?: string, revision?: number, projectId?: string, kind?: EntityKind, q?: string, invalid?: boolean }>()
const unknown = computed(() => props.invalid || props.path.split('/').filter(Boolean).length > 2 || (props.revision !== undefined && (!props.id || props.id === 'new')))
watch(() => props.id, id => { if (id && id !== 'new') ENTITIES.selectedId = id }, { immediate: true })
</script>
<template>
  <section v-if="unknown" data-col="editor" class="h-full bg-paper px-5 py-8"><p class="text-ui text-ink-2">这个页面不存在。</p><a href="/entities" class="mt-2 block text-ui text-ink underline">回到实体列表</a></section>
  <EntityList v-else-if="!id" :project-id="projectId" :kind="kind" :q="q" />
  <EntityDetail v-else :key="`${id}:${revision ?? 'current'}`" :entity-id="id === 'new' ? undefined : id" :is-new="id === 'new'" :revision="revision" :project-id="projectId" :kind="kind" :q="q" />
</template>
