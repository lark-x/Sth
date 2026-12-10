<script setup lang="ts">
import { computed, useId } from 'vue'
import { ENTRY_ROLE_DESCRIPTION, ENTRY_ROLE_LABEL } from '../lib/humanize'
import type { CharacterEntry } from './types'

const props = defineProps<{ entry: Pick<CharacterEntry, 'role' | 'exportPolicy'>, editing?: boolean }>()
const emit = defineEmits<{ change: [value: Pick<CharacterEntry, 'role' | 'exportPolicy'>] }>()
const uid = useId()
const roles = ENTRY_ROLE_LABEL
const exportHint = computed(() => props.entry.exportPolicy === 'exclude'
  || (props.entry.role === 'wip' && props.entry.exportPolicy !== 'include')
  ? '此条目不会进入导出的 Story Pack。'
  : '此条目会随作品进入导出的 Story Pack。')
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
    <div class="min-w-0 space-y-1.5">
      <label :for="`${uid}-role`" class="block text-meta text-ink-2">语义角色</label>
      <select :id="`${uid}-role`" aria-label="语义角色" :aria-describedby="`${uid}-role-hint`" :value="entry.role ?? ''" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11" @change="change('role', $event)">
        <option value="">普通笔记（未设置）</option>
        <option v-for="(label, role) in roles" :key="role" :value="role">{{ label }}</option>
      </select>
      <p :id="`${uid}-role-hint`" class="text-meta text-ink-2">{{ ENTRY_ROLE_DESCRIPTION[entry.role ?? 'note'] }}</p>
    </div>
    <div class="min-w-0 space-y-1.5">
      <label :for="`${uid}-export`" class="block text-meta text-ink-2">导出策略</label>
      <select :id="`${uid}-export`" aria-label="导出策略" :aria-describedby="`${uid}-export-hint`" :value="entry.exportPolicy ?? ''" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/45 sm:h-9 coarse:h-11" @change="change('exportPolicy', $event)">
        <option value="">按语义角色决定</option><option value="include">包含在导出包</option><option value="exclude">不导出</option>
      </select>
      <p :id="`${uid}-export-hint`" class="text-meta text-ink-2">{{ exportHint }}</p>
    </div>
  </div>
  <p v-else-if="entry.role || entry.exportPolicy" class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-cap text-ink-3" data-entry-semantics>
    <span v-if="entry.role">{{ roles[entry.role] }}</span>
    <span v-if="entry.exportPolicy">{{ entry.exportPolicy === 'include' ? '包含在导出包' : '不导出' }}</span>
  </p>
</template>
