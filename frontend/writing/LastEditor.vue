<script setup lang="ts">
// 编辑归属（PRODUCT.md）：每份内容标明最后编辑者（「我」或某个助手）和时间。
import { onUnmounted, ref, watch } from 'vue'
import { invoke } from '../api/invoke'
import { formatRelativeTime } from '../lib/time'
import type { ProvenanceEvent, ProvenanceState, ResourceKind } from '../api/provenance-types'

const props = defineProps<{ kind: ResourceKind; id: string; revision: number; compact?: boolean }>()
type Editor = Pick<ProvenanceState, 'lastEditedByKind' | 'lastEditedByLabel' | 'lastEditedAt' | 'coAuthored'>
const state = ref<Editor>()
let ticket = 0
let disposed = false

async function load() {
  const mine = ++ticket
  try {
    const query = { resourceKind: props.kind, resourceId: props.id }
    for (let offset = 0; ; offset += 50) {
      const { states, events } = await invoke<{ states: ProvenanceState[]; events: ProvenanceEvent[] }>('provenance.activity.list', { ...query, limit: 50, offset })
      if (disposed || mine !== ticket) return
      const latest = states[0]
      if (!offset && (props.kind !== 'draft' || latest?.lastRevision === props.revision)) {
        state.value = latest
        return
      }
      const edit = events.find(e => e.revision === props.revision && (e.operationId === 'draft.create' || e.operationId === 'draft.revise'))
      if (edit) {
        state.value = { lastEditedByKind: edit.actorKind, lastEditedByLabel: edit.actorLabel, lastEditedAt: edit.createdAt, coAuthored: false }
        return
      }
      if (events.length < 50) return
    }
  } catch {
    // 归属读不到时不打扰正文：不显示这一行。
    if (!disposed && mine === ticket) state.value = undefined
  }
}
watch(() => [props.kind, props.id, props.revision], () => { state.value = undefined; void load() }, { immediate: true })
onUnmounted(() => { disposed = true })

const editor = (s: Editor) => s.lastEditedByKind === 'human' ? '我' : (s.lastEditedByLabel || 'AI 助手')
</script>

<template>
  <p v-if="state" data-last-editor class="text-meta text-ink-3" :class="{ '-mt-6 mb-8': !compact }">{{ `最后编辑：${editor(state)} · ${formatRelativeTime(state.lastEditedAt)}${state.coAuthored ? ' · 我和助手都改过' : ''}` }}</p>
</template>
