<script setup lang="ts">
import { computed, watch } from 'vue'
import { ArrowLeft, Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { LIBRARY } from '../library/library'
import { S, escape } from '../writing/store'
import { CHARACTERS, displayName, loadCharacters } from './store'

const props = defineProps<{ projectId?: string }>()

const state = computed(() => CHARACTERS.state)
const list = computed(() => CHARACTERS.list)
const title = computed(() => props.projectId ? `角色 · ${LIBRARY.projects.find(p => p.projectId === props.projectId)?.title ?? '作品'}` : '角色')

watch(() => props.projectId, id => { void loadCharacters(id, true) }, { immediate: true })

function href(c: { characterId: string }) {
  return props.projectId ? `/characters/${c.characterId}?projectId=${encodeURIComponent(props.projectId)}` : `/characters/${c.characterId}`
}
function createHref() {
  return props.projectId ? `/characters/new?projectId=${encodeURIComponent(props.projectId)}` : '/characters/new'
}
function pick(id: string) {
  S.row = id
}
</script>

<template>
  <section data-col="list" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 sm:hidden" @click="escape()"><ArrowLeft class="size-4" /></Button>
      <h2 class="truncate text-head font-bold">{{ title }}</h2>
      <span class="ml-auto flex-none">
        <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" as="a" :href="createHref()"><Plus class="size-4" />新建角色</Button>
      </span>
    </header>
    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>角色列表没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ CHARACTERS.error }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadCharacters(props.projectId, true)">重试</Button>
      </div>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">还没有角色。</p>
      <div v-else role="listbox" :aria-label="title" class="pb-8">
        <a
          v-for="c in list" :key="c.characterId"
          :href="href(c)"
          role="option" data-nav
          :aria-selected="S.row === c.characterId"
          :data-current="S.row === c.characterId"
          :tabindex="S.row === c.characterId ? 0 : -1"
          :class="cn('relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0',
            S.row === c.characterId ? (S.focus === 'list' ? 'bg-sel-paper-strong' : 'bg-sel-paper') : 'hover:bg-sel-paper/60')"
          @click="pick(c.characterId)"
        >
          <h3 class="truncate text-row font-semibold">{{ displayName(c) }}</h3>
          <p v-if="c.persona ?? c.description" class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ c.persona ?? c.description }}</p>
          <span v-if="!c.projectId" class="mt-1.5 inline-block rounded-sm bg-chip px-1.5 text-cap text-ink-2">个人</span>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
