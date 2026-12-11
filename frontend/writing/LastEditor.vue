<script setup lang="ts">
// 编辑归属（PRODUCT.md）：每份内容标明最后编辑者（「我」或某个助手）和时间。
import { onUnmounted, ref, watch } from 'vue'
import { invoke } from '../api/invoke'
import { formatRelativeTime } from '../vault/store'
import type { ProvenanceState, ResourceKind } from '../vault/types'

const props = defineProps<{ kind: ResourceKind; id: string; revision: number }>()
const state = ref<ProvenanceState>()
let ticket = 0
let disposed = false

async function load() {
  const mine = ++ticket
  try {
    const { states } = await invoke<{ states: ProvenanceState[] }>('provenance.activity.list', { resourceKind: props.kind, resourceId: props.id, limit: 1 })
    if (!disposed && mine === ticket) state.value = states[0]
  } catch {
    // 归属读不到时不打扰正文：不显示这一行。
    if (!disposed && mine === ticket) state.value = undefined
  }
}
watch(() => [props.kind, props.id, props.revision], () => { state.value = undefined; void load() }, { immediate: true })
onUnmounted(() => { disposed = true })

const editor = (s: ProvenanceState) => s.lastEditedByKind === 'human' ? '我' : (s.lastEditedByLabel || 'AI 助手')
</script>

<template>
  <p v-if="state" data-last-editor class="-mt-6 mb-8 text-meta text-ink-3">{{ `最后编辑：${editor(state)} · ${formatRelativeTime(state.lastEditedAt)}${state.coAuthored ? ' · 我和助手都改过' : ''}` }}</p>
</template>
