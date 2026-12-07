<script setup lang="ts">
import type { Component } from 'vue'
import { Clock3, FileText, Image, LayoutGrid, ListChecks, Settings, Users } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { FOOT, LIBRARY, sections, type LibIcon } from './library'
import { S, pickLib } from '../writing/store'

const ICONS: Record<LibIcon, Component> = { clock: Clock3, diary: FileText, people: Users, grid: LayoutGrid, img: Image, tasks: ListChecks, gear: Settings }
const rowCls = (id: string) => cn(
  'h-11 w-full justify-start gap-2.5 px-2.5 text-ui font-normal text-ink-2 sm:h-8 coarse:h-11',
  S.lib === id ? (S.focus === 'lib' ? 'bg-sel-side-strong text-ink hover:bg-sel-side-strong' : 'bg-sel-side text-ink hover:bg-sel-side') : 'hover:bg-sel-side/70',
)
const heading = () => LIBRARY.projects.length === 1 ? LIBRARY.projects[0]!.title : 'Sth'
</script>

<template>
  <aside data-col="lib" class="flex h-full flex-col bg-side px-2.5">
    <div class="flex h-[52px] flex-none items-end px-2.5 pb-1">
      <span class="truncate text-head font-bold tracking-tight">{{ heading() }}</span>
    </div>
    <ScrollArea class="min-h-0 flex-1">
      <nav aria-label="资料库" role="tree" class="pt-2">
        <template v-for="(sec, i) in sections" :key="i">
          <div v-if="sec.cap" class="px-2.5 pb-1 pt-5 text-cap font-semibold tracking-wide text-ink-3">{{ sec.cap }}</div>
          <Button
            v-for="x in sec.items" :key="x.id" variant="ghost"
            role="treeitem" data-nav
            :aria-selected="S.lib === x.id"
            :aria-description="x.id === 'g-chars' ? '浏览角色、资料与设定实体' : undefined"
            :data-current="S.lib === x.id"
            :tabindex="S.lib === x.id ? 0 : -1"
            :class="cn(rowCls(x.id), x.chapter && 'pl-[38px]')"
            @click="pickLib(x.id)"
          >
            <component :is="ICONS[x.icon]" v-if="x.icon" class="size-4 text-ink-3" />
            <span class="truncate">{{ x.label }}</span>
            <span v-if="x.n" class="ml-auto text-cap text-ink-3">{{ x.n }}</span>
          </Button>
        </template>
        <p v-if="LIBRARY.state === 'ready' && !LIBRARY.projects.length" class="px-2.5 pt-5 text-meta text-ink-3">还没有作品。</p>
        <p v-else-if="LIBRARY.state === 'error'" class="px-2.5 pt-5 text-meta text-ink-3">作品列表没有读出来。</p>
      </nav>
    </ScrollArea>
    <div class="flex-none border-t border-line/70 py-2">
      <Button
        v-for="x in FOOT" :key="x.id" variant="ghost"
        data-nav :data-current="S.lib === x.id" :tabindex="S.lib === x.id ? 0 : -1" :aria-current="S.lib === x.id ? 'page' : undefined"
        :class="rowCls(x.id)" @click="pickLib(x.id)"
      >
        <component :is="ICONS[x.icon!]" class="size-4 text-ink-3" />{{ x.label }}
      </Button>
    </div>
  </aside>
</template>
