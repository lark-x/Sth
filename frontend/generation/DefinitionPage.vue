<script setup lang="ts">
import { computed } from 'vue'
import DefinitionDetail from './DefinitionDetail.vue'
import DefinitionList from './DefinitionList.vue'

const props = defineProps<{ kind: 'template' | 'requirement' | 'plan', path: string, id?: string, revision?: number }>()
const isNew = computed(() => props.path.endsWith('/new'))
</script>

<template>
  <DefinitionList v-if="isNew === false && !props.id" :kind="kind" />
  <DefinitionDetail v-else :kind="kind" :id="props.id" :revision="props.revision" :is-new="isNew" />
</template>
