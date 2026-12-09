<script setup lang="ts">
import WelcomeGuide from './WelcomeGuide.vue'
import { nextTick, watch } from 'vue'
import { ArrowLeft, Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { openCreation } from '../library/creation'
import { LIBRARY, libItem } from '../library/library'
import { DOCS } from './docs'
import { excerptOf } from './text'
import { S, createSceneInChapter, createTodayDiary, escape, isAdoptedDoc, listModel, pickRow, reloadLib, sceneOf } from './store'

const inChapter = () => !!libItem(S.lib)?.chapter
const isDiaryList = () => S.lib === 'diary'

/** 每行最多一个浅色标签 */
function tag(key: string) {
  const d = DOCS[key]!
  if (S.save[key] === 'conflict') return '冲突'
  if (S.dirty[key] || S.save[key]) return '未保存'
  if (isAdoptedDoc(key)) return '采用稿'
  if (d.kind === 'mat') return '素材'
  return ''
}
watch(() => [S.row, S.multi, S.tick], async () => {
  await nextTick()
  document.querySelector('[data-col="list"] [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <section data-col="list" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="escape()"><ArrowLeft class="size-4" /></Button>
      <h2 class="truncate text-head font-bold">{{ listModel.title }}</h2>
      <span class="flex-1" />
      <Button v-if="isDiaryList() && listModel.groups.length" variant="ghost" size="icon-sm" aria-label="写今天的日记" class="flex-none text-ink-2" @click="createTodayDiary()"><Plus class="size-4" /></Button>
      <Button v-else-if="inChapter() && listModel.groups.length" variant="ghost" size="icon-sm" aria-label="在这一章新建一幕" class="flex-none text-ink-2" @click="createSceneInChapter()"><Plus class="size-4" /></Button>
    </header>
    <ScrollArea class="min-h-0 flex-1">
      <div v-if="listModel.page" class="px-5 py-4 text-ui leading-7 text-ink-2">
        <p>「{{ listModel.page }}」这一页正在重建。写作时，本稿相关的内容都在右侧本稿面板里。</p>
      </div>
      <p v-else-if="listModel.state === 'loading' && !listModel.groups.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="listModel.state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>列表没有读出来。</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="reloadLib()">重试</Button>
      </div>
      <WelcomeGuide v-else-if="S.tier === 'xs' && S.lib === 'recent' && LIBRARY.state === 'ready' && !LIBRARY.projects.length && listModel.state === 'ready' && !listModel.groups.length" :project-count="0" :recent-count="0" @create-project="openCreation('project')" @create-diary="createTodayDiary()" @keydown.enter.stop />
      <div v-else-if="!listModel.groups.length" class="px-5 py-4 text-ui text-ink-3">
        <template v-if="isDiaryList()">
          <p>这里还没有内容。</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" data-nav @click="createTodayDiary()">写今天的日记</Button>
        </template>
        <template v-else-if="inChapter()">
          <p>这一章还没有场景。</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" data-nav data-current="true" @keydown.enter.stop @click="createSceneInChapter()">在这一章新建一幕</Button>
        </template>
        <template v-else-if="S.lib === 'recent' && LIBRARY.state === 'ready' && !LIBRARY.projects.length && listModel.state === 'ready'">
          <p>从一部作品或今天的日记开始，写过的内容会出现在这里。</p>
          <div class="mt-2 flex flex-wrap gap-1">
            <Button variant="ghost" size="sm" class="-ml-3 text-ink-2 hover:bg-sel-paper" data-nav data-current="true" @keydown.enter.stop @click="openCreation('project')">新建作品</Button>
            <Button variant="ghost" size="sm" class="text-ink-2 hover:bg-sel-paper" @click="createTodayDiary()">写今天的日记</Button>
          </div>
        </template>
        <p v-else>这里还没有内容。写过日记、或作品有了章和场景之后，最近写过的会出现在这里。</p>
      </div>
      <div v-else role="listbox" :aria-label="listModel.title" aria-multiselectable="true" class="pb-8">
        <div v-for="g in listModel.groups" :key="g.scene ?? g.head" role="group" :aria-label="g.head">
          <div class="px-5 pb-1 pt-5 text-cap font-semibold tracking-wide text-ink-3">{{ g.head }}</div>
          <div
            v-for="id in g.rows" :key="id"
            role="option" data-nav
            :aria-selected="S.row === id || S.multi === id"
            :data-current="S.row === id"
            :tabindex="S.row === id ? 0 : -1"
            :class="cn('relative mx-2 min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors sm:min-h-0 coarse:min-h-11',
              S.row === id || S.multi === id ? (S.focus === 'list' ? 'bg-sel-paper-strong' : 'bg-sel-paper') : 'hover:bg-sel-paper/60',
              'focus-visible:ring-2 focus-visible:ring-ring/45')"
            @click="void pickRow(id, $event.shiftKey)"
          >
            <template v-if="DOCS[id]!.kind === 'empty'">
              <h3 class="flex items-center gap-1.5 text-row text-ink-3"><Plus class="size-3.5" />{{ DOCS[id]!.name }}</h3>
            </template>
            <template v-else>
              <h3 class="truncate text-row font-semibold">
                <span v-if="!g.scene && sceneOf(id)">{{ sceneOf(id)!.title }} · </span>{{ DOCS[id]!.name }}
              </h3>
              <p class="mt-0.5 line-clamp-2 text-ui leading-[1.6] text-ink-2">{{ excerptOf(DOCS[id]!.body) || '（空白）' }}</p>
              <span
                v-if="tag(id)"
                :class="cn('mt-1.5 inline-block rounded-sm px-1.5 text-cap leading-[18px]',
                  tag(id) === '未保存' || tag(id) === '冲突' ? 'bg-brand/10 text-brand' : 'bg-chip text-ink-2')"
              >{{ tag(id) }}</span>
            </template>
          </div>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
