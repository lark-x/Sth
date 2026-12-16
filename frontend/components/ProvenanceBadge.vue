<script setup lang="ts">
import { computed } from 'vue'
import { Badge } from '../components/ui/badge'
import { formatRelativeTime } from '../lib/time'
import type { ProvenanceState } from '../api/provenance-types'

const props = withDefaults(defineProps<{
  state: ProvenanceState | null | undefined
  compact?: boolean
  hideLegacy?: boolean
}>(), { compact: true, hideLegacy: false })

const pill = computed(() => {
  const state = props.state
  if (state?.reviewStatus === 'discuss') return { text: '待讨论', tone: 'discuss' as const }
  if (state?.reviewStatus === 'unseen_ai') {
    const created = state.createdAt === state.lastEditedAt || state.lastRevision === 1
    return { text: `${state.lastEditedByLabel || 'AI 助手'} ${created ? '新增' : '修改'}`, tone: 'ai' as const }
  }
  if (state?.coAuthored) return { text: '共同修订', tone: 'human' as const }
  if (state?.lastEditedByKind === 'human') return { text: state.lastRevision === 1 ? '我创建' : '我改过', tone: 'human' as const }
  if (state?.lastEditedByKind === 'harness') return { text: `${state.lastEditedByLabel || 'AI 助手'} · 已阅`, tone: 'muted' as const }
  return { text: '历史留存', tone: 'muted' as const, legacy: true }
})
const tones = {
  discuss: 'bg-prov-discuss-soft text-prov-discuss',
  ai: 'bg-prov-ai-soft text-prov-ai',
  human: 'bg-prov-human-soft text-prov-human',
  muted: 'bg-prov-muted-soft text-prov-muted',
}
const dots = { discuss: 'bg-prov-discuss', ai: 'bg-prov-ai', human: 'bg-prov-human', muted: 'bg-prov-muted' }
const relativeTime = computed(() => formatRelativeTime(props.state?.lastEditedAt))
</script>

<template>
  <span v-if="!(hideLegacy && pill.legacy)" class="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-meta text-prov-muted">
    <Badge variant="outline" class="min-w-0 max-w-full shrink gap-1.5 rounded-md border-line px-2 py-0.5 text-left text-meta font-normal whitespace-normal" :class="tones[pill.tone]">
      <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full" :class="dots[pill.tone]" />
      <span class="min-w-0 break-words">{{ pill.text }}</span>
    </Badge>
    <template v-if="!compact && state">
      <time v-if="relativeTime" :datetime="state.lastEditedAt" class="text-meta">{{ relativeTime }}</time>
      <span v-if="state.lastRevision !== undefined" class="border-l border-line pl-2 text-cap">第 {{ state.lastRevision }} 版</span>
    </template>
  </span>
</template>
