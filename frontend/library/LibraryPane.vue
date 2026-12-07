<script setup lang="ts">
import type { Component } from 'vue'
import { inject } from 'vue'
import { BookOpen, Boxes, Clock3, FileText, Image, LayoutGrid, ListChecks, Plus, Settings, Users } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { FOOT, LIBRARY, libItem, loadLibrary, sections, type LibIcon } from './library'
import { CREATION, openCreation } from './creation'
import { S, pickLib } from '../writing/store'
const navigate = inject<(path: string) => void>('navigate')!

const ICONS: Record<LibIcon, Component> = { clock: Clock3, diary: FileText, people: Users, grid: LayoutGrid, img: Image, tasks: ListChecks, gear: Settings, book: BookOpen, entity: Boxes }
const rowCls = (id: string) => cn(
  'h-11 w-full justify-start gap-2.5 px-2.5 text-ui font-normal text-ink-2 sm:h-8 coarse:h-11',
  S.lib === id ? (S.focus === 'lib' ? 'bg-sel-side-strong text-ink hover:bg-sel-side-strong' : 'bg-sel-side text-ink hover:bg-sel-side') : 'hover:bg-sel-side/70',
)
function fromMenu(kind: 'project' | 'chapter') {
  const item = libItem(S.lib)
  const projectId = item?.chapter?.projectId ?? item?.projectId ?? new URLSearchParams(location.search).get('projectId') ?? ''
  openCreation(kind, projectId, document.querySelector<HTMLElement>('[data-library-create]'))
}
function closeMenu(event: Event) {
  event.preventDefault()
  if (!CREATION.open) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-col="lib"] [data-current="true"]')?.focus())
}
</script>

<template>
  <aside data-col="lib" class="flex h-full flex-col bg-side px-2.5">
    <div class="flex h-[52px] flex-none items-end gap-1 px-2.5 pb-1">
      <Button as="a" href="/" variant="ghost" class="min-w-0 flex-1 justify-start px-0 text-ui text-ink-2" @click.prevent="navigate('/')">← 返回工作台</Button>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger as-child><DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon-sm" data-library-create aria-label="新建作品或章节" class="shrink-0 text-ink-2" :disabled="CREATION.busy"><Plus class="size-4" /></Button>
          </DropdownMenuTrigger></TooltipTrigger>
          <TooltipContent>新建作品或章节</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" class="bg-paper" @close-auto-focus="closeMenu">
          <DropdownMenuItem class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="fromMenu('project')">新建作品</DropdownMenuItem>
          <DropdownMenuItem v-if="LIBRARY.projects.length" class="min-h-11 sm:min-h-8 coarse:min-h-11" @select="fromMenu('chapter')">新建章节</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <ScrollArea class="min-h-0 flex-1">
      <nav aria-label="资料库" role="tree" class="pt-2">
        <template v-for="(sec, i) in sections" :key="i">
          <div v-if="sec.cap" class="px-2.5 pb-1 pt-5 text-cap font-semibold tracking-wide text-ink-3">{{ sec.cap }}</div>
          <Button
            v-for="x in sec.items" :key="x.id" variant="ghost"
            role="treeitem" data-nav
            :aria-selected="S.lib === x.id"
            :aria-current="S.lib === x.id ? 'page' : undefined"
            :data-current="S.lib === x.id"
            :tabindex="S.lib === x.id ? 0 : -1"
            :class="cn(rowCls(x.id), x.chapter && 'pl-[38px]')"
            @click="pickLib(x.id)"
          >
            <component :is="ICONS[x.icon]" v-if="x.icon" class="size-4 text-ink-3" />
            <span class="truncate">{{ x.label }}</span>
            <span v-if="x.n" class="ml-auto text-cap text-ink-3">{{ x.n }}</span>
          </Button>
          <Button v-if="sec.emptyProjectId" variant="ghost" size="sm" class="h-11 w-full justify-start pl-[38px] text-ui font-normal text-ink-2 sm:h-8 coarse:h-11" :disabled="CREATION.busy" @click="openCreation('chapter', sec.emptyProjectId)">新建第一章</Button>
        </template>
      </nav>
      <div v-if="LIBRARY.state === 'ready' && !LIBRARY.projects.length" class="px-2.5 pt-5">
        <p class="text-meta text-ink-3">还没有作品。</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink-2" :disabled="CREATION.busy" @click="openCreation('project')">新建作品</Button>
      </div>
      <div v-else-if="LIBRARY.state === 'error'" class="px-2.5 pt-5">
        <p class="text-meta text-ink-3">作品列表没有读出来。</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1" @click="loadLibrary().catch(() => {})">重试</Button>
      </div>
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
