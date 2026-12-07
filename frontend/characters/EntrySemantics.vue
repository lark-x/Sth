<script setup lang="ts">
import type { CharacterEntry } from './types'

const props = defineProps<{ entry: Pick<CharacterEntry, 'role' | 'exportPolicy'>, editing?: boolean }>()
const emit = defineEmits<{ change: [value: Pick<CharacterEntry, 'role' | 'exportPolicy'>] }>()
const roles: Record<NonNullable<CharacterEntry['role']>, string> = {
  note: '普通笔记', appearance_spec: '外貌约束', visual_ref: '视觉母图', voice_ref: '声音参考',
  dialogue_hook: '对话线索', behavior_routine: '日常作息', canon_rule: '世界法则', wip: '废案（默认不导出）',
}
function change(field: 'role' | 'exportPolicy', event: Event) {
  const next = { role: props.entry.role, exportPolicy: props.entry.exportPolicy }
  const value = (event.target as HTMLSelectElement).value
  if (field === 'role') next.role = value ? value as CharacterEntry['role'] : undefined
  else next.exportPolicy = value ? value as CharacterEntry['exportPolicy'] : undefined
  emit('change', next)
}
</script>

<template>
  <div v-if="editing" class="my-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
    <label class="block text-meta text-ink-2">语义角色
      <select aria-label="语义角色" :value="entry.role ?? ''" class="mt-1 h-11 w-full rounded-md border border-input bg-paper px-3 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11" @change="change('role', $event)">
        <option value="">普通笔记（未设置）</option>
        <option v-for="(label, role) in roles" :key="role" :value="role">{{ label }}</option>
      </select>
    </label>
    <label class="block text-meta text-ink-2">导出策略
      <select aria-label="导出策略" :value="entry.exportPolicy ?? ''" class="mt-1 h-11 w-full rounded-md border border-input bg-paper px-3 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11" @change="change('exportPolicy', $event)">
        <option value="">按语义角色决定</option><option value="include">包含在导出包</option><option value="exclude">不导出</option>
      </select>
    </label>
  </div>
  <p v-else-if="entry.role || entry.exportPolicy" class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-cap text-ink-3" data-entry-semantics>
    <span v-if="entry.role">{{ roles[entry.role] }}</span>
    <span v-if="entry.exportPolicy">{{ entry.exportPolicy === 'include' ? '包含在导出包' : '不导出' }}</span>
  </p>
</template>
