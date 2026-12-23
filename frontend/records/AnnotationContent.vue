<script setup lang="ts">
import { ArrowTopRightOnSquareIcon as ExternalLink } from '@heroicons/vue/24/outline'
import { computed } from 'vue'
import { annotationSource, type Annotation } from './annotation-store'
const props = defineProps<{ item: Annotation['original']; editedQuote?: boolean }>()
const source = computed(() => annotationSource(props.item))
</script>

<template>
  <div class="min-w-0 space-y-2 break-words">
    <blockquote v-if="item.quote" class="border-l-2 border-accent-brand pl-3 text-head leading-relaxed whitespace-pre-wrap text-ink">
      {{ item.quote }}
      <span v-if="editedQuote" class="ml-1 text-meta text-ink-3">引文已编辑</span>
    </blockquote>
    <p class="text-cmp leading-relaxed whitespace-pre-wrap text-ink-2">{{ item.note }}</p>
    <a v-if="item.url" :href="item.url" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 max-w-full items-center gap-1 rounded-md text-ui leading-relaxed text-accent-brand hover:underline focus-visible:outline-2 focus-visible:outline-ring md:min-h-7">
      <span class="min-w-0 break-words">{{ source }}</span><ExternalLink aria-hidden="true" class="size-3 shrink-0" />
    </a>
    <p v-else-if="source" class="text-meta text-ink-2">{{ source }}</p>
  </div>
</template>
