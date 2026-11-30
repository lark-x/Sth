<script setup lang="ts">
import { computed } from 'vue'
import GenerationDetail from './GenerationDetail.vue'
import GenerationList from './GenerationList.vue'

const props = defineProps<{ path: string, id?: string, page?: 'detail' | 'prompt' | 'result', resultId?: string }>()
const showDetail = computed(() => props.id || props.page === 'result')
</script>

<template>
  <GenerationList v-if="!showDetail" />
  <GenerationDetail v-else :generation-id="props.id ?? props.resultId!" :page="props.page ?? 'detail'" :result-id="props.resultId" />
</template>
