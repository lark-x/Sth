<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, Check, Columns2, Ellipsis, Maximize, PanelRight, Search, Sparkles, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { openCreation } from '../library/creation'
import { LIBRARY } from '../library/library'
import WelcomeGuide from './WelcomeGuide.vue'
import DiaryBacklinks from './DiaryBacklinks.vue'
import LastEditor from './LastEditor.vue'
import { useDocumentExport } from '../export/store'
import { DOCS, isReadonly } from './docs'
import { fromDom, lines, toHtml } from './text'
import { usePlainTextInput } from './plain-text-input'
import { S, askAdopt, beginEdit, canAdopt, canCompare, compareNext, createTodayDiary, doc, escape, exitCompare, isAdopted, isAdoptedDoc, keepMine, listModel, loadConflict, markDirty, sceneOf, setView, switchCompareSide, takeTheirs } from './store'

const prose = ref<HTMLElement | null>(null)
const paper = ref<HTMLElement | null>(null)

const scene = computed(() => sceneOf(S.row))
const title = computed(() => scene.value ? scene.value.title : doc.value?.name)
const readable = computed(() => !!doc.value && !listModel.value.page)
const dirty = computed(() => !!(S.row && (S.dirty[S.row] || S.save[S.row])))
const { busy: exportBusy, download: exportDocument } = useDocumentExport(() => doc.value?.id && doc.value.kind !== 'empty'
  ? { target: 'document', kind: doc.value.kind === 'diary' ? 'diary' : doc.value.kind === 'mat' ? 'source' : 'draft', id: doc.value.id, revision: doc.value.rev }
  : undefined, () => dirty.value)
const saveState = computed(() => S.row ? S.save[S.row] : undefined)
const conflict = computed(() => S.row ? S.conflict[S.row] : undefined)
const panelShown = computed(() => S.tier !== 'lg' ? S.focus === 'panel' : S.panel && !S.focusMode)
function togglePanel() {
  const show = S.tier !== 'lg' ? S.focus !== 'panel' : !S.panel || S.focusMode
  S.panel = show
  S.focusMode = false
  if (S.tier !== 'lg') S.focus = show ? 'panel' : 'editor'
  else if (!show && S.focus === 'panel') S.focus = 'editor'
}

// 正文只在换稿或非编辑状态下写入 DOM；编辑中不回写，否则每次保存都会重置光标
const shown = ref('')
let shownFor: string | null = null
watch(() => [S.row, S.tick, S.editing, doc.value?.body], () => {
  if (S.row !== shownFor || !S.editing) { shown.value = doc.value ? toHtml(doc.value.body) : ''; shownFor = S.row }
}, { immediate: true })

let clickPoint: { x: number, y: number } | null = null
// 按下位置。click 时选区还没被浏览器折叠，不能用 isCollapsed 判断拖选，改看指针位移
let downAt: { x: number, y: number } | null = null
function onPaperDown(e: PointerEvent) { downAt = { x: e.clientX, y: e.clientY } }
function onPaperClick(e: MouseEvent) {
  if (S.editing) { markCur(); return }
  S.focus = 'editor'
  // 拖动超过 4px 是在选文字复制，保留选区、不进入编辑；没有位移的单击（包括点在已有选区里）照常进入编辑
  const dragged = !!downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4
  downAt = null
  if (dragged) return
  if ((e.target as HTMLElement).closest('.prose-sth') && doc.value?.kind !== 'empty' && !(S.row && isReadonly(S.row))) {
    clickPoint = { x: e.clientX, y: e.clientY }
    beginEdit()
  }
}

function onInput() {
  const d = doc.value
  if (!d || !prose.value) return
  d.body = fromDom(prose.value, d.body)
  markDirty(d.key)
  markCur()
}
/**
 * 删除跨越行边界时由这里处理。交给浏览器时，Chromium 会把后一行的计算样式写成带 style 的 span，
 * 被 style-src 'self' 拦下。两种情况：
 * - 光标在行首退格、行尾删除：选中「两行之间的边界 + 后一行全部」，用 insertText 写回后一行的纯文字；
 * - 选区跨行：选区换成「首行起点到末行全部」，写回末行选区之后的文字。
 * 都只用 execCommand，不产生行内样式，也进浏览器自己的撤销栈，Ctrl Z 按步撤回。
 */
const { onBeforeInput, onPaste, blockOf } = usePlainTextInput(prose)
/** 拦截 Chromium 复制：把 \r\n\r\n 改成纯 \n 分隔的纯文本 */
function onCopy(e: ClipboardEvent) {
  const sel = getSelection()
  if (!sel || sel.isCollapsed || !prose.value) return
  e.preventDefault()
  // 用 fromDom 把选区范围内的 DOM 读成纯文本
  const range = sel.getRangeAt(0)
  const frag = range.cloneContents()
  const tmp = document.createElement('div')
  tmp.appendChild(frag)
  // 把 fragment 里的每个 p 当作独立段落
  const paras: string[] = []
  for (const child of Array.from(tmp.childNodes)) {
    if (child.nodeName === 'P') {
      paras.push(blockOf(child as Element))
    } else if (child.nodeName === 'BR') {
      // 顶层 br（通常是选区不完整时出现）忽略
    } else {
      // 文本节点或其他内联节点，合并到上一段或新建一段
      const t = child.textContent ?? ''
      if (paras.length) paras[paras.length - 1] += t
      else paras.push(t)
    }
  }
  e.clipboardData!.setData('text/plain', paras.join('\n'))
}

function markCur() {
  if (!S.editing || !prose.value) return
  const n = getSelection()?.anchorNode
  const p = n ? (n.nodeType === 1 ? n as HTMLElement : n.parentElement)?.closest('p') : null
  prose.value.querySelectorAll('p').forEach(x => x.classList.toggle('cur', x === p))
}

async function begin() {
  await nextTick()
  const pr = prose.value
  if (!pr || !S.editing || (S.row && isReadonly(S.row))) return
  pr.contentEditable = 'true'
  pr.focus()
  let r: Range | null = null
  if (clickPoint) r = document.caretRangeFromPoint?.(clickPoint.x, clickPoint.y) ?? null
  clickPoint = null
  if (!r || !pr.contains(r.startContainer)) {
    r = document.createRange()
    r.selectNodeContents(pr.querySelector('p:last-of-type') ?? pr)
    r.collapse(false)
  }
  const sel = getSelection()!
  sel.removeAllRanges()
  sel.addRange(r)
  markCur()
}
function end() {
  const pr = prose.value
  if (!pr) return
  pr.contentEditable = 'false'
  pr.querySelectorAll('p.cur').forEach(p => p.classList.remove('cur'))
}
watch(() => S.editing, v => { v ? begin() : end() })

defineExpose({
  scrollBy: (y: number) => paper.value?.scrollBy({ top: y }),
  focusPaper: () => paper.value?.focus(),
})

const cmpAll = computed(() => S.multi && S.row ? [S.row, S.multi].map(key => ({ key, d: DOCS[key]! })) : null)
// 手机单栏只显示当前侧（compareSide 决定显示当前稿还是对照稿）；平板/桌面并排两份
const cmp = computed(() => {
  const all = cmpAll.value
  if (!all) return null
  return S.tier === 'xs' ? [all[S.compareSide]!] : all
})
const adoptState = computed(() => !S.row ? '' : isAdopted(S.row) ? 'adopted' : canAdopt(S.row) ? 'can' : '')
// 采用记录指向这份稿件的旧修订时，菜单写明是「采用当前修订」
const adoptLabel = computed(() => S.row && isAdoptedDoc(S.row) ? `采用修订 ${doc.value?.rev}…` : '采用此稿…')
const SAVE_TEXT: Record<string, string> = { saving: '正在保存', uncertain: '保存结果未确认，稍后再试', error: '没有保存', conflict: '与别处的修改冲突' }
const statusText = computed(() => {
  if (saveState.value === 'saving') return '正在保存…'
  if (saveState.value) return SAVE_TEXT[saveState.value]
  if (S.editing) return '编辑中 · 自动保存'
  if (dirty.value || !doc.value?.id) return '尚未保存'
  if (doc.value.readonly) return '历史修订 · 只读'
  return adoptState.value === 'adopted' ? '已采用' : '已保存'
})

// 菜单关闭后的焦点跟着动作走：打开了确认框就交给确认框；否则落到动作之后的逻辑焦点栏
// （查看概览 → 面板页签，比稿 → 列表行，取消 → 正文），不回触发按钮
let adoptAsked = false
function onAdoptSelect() {
  adoptAsked = true
  // 采用前要先保存并重读场景，确认框晚一点才打开；没能打开就把焦点还给正文
  void askAdopt().finally(() => {
    adoptAsked = false
    if (!S.adoptTarget) requestAnimationFrame(() => paper.value?.focus())
  })
}
function onMenuClose(e: Event) {
  e.preventDefault()
  if (S.adoptTarget || adoptAsked) return
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-col="${S.focus}"] [data-nav][data-current="true"]`)
    ;(el ?? paper.value)?.focus()
  })
}
</script>

<template>
  <main data-col="editor" class="flex h-full min-w-0 flex-col bg-paper" @mousedown="S.focus !== 'editor' && !S.multi && (S.focus = 'editor')">
    <!-- 窄栏允许换行，保留图标按钮与采用入口的触控尺寸。 -->
    <div class="flex min-h-[52px] flex-none flex-wrap items-center gap-0.5 px-3 py-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回列表" class="-ml-2 flex-none text-ink-2 md:hidden" @click="escape()"><ArrowLeft class="size-4" /></Button>
      <Tooltip v-if="S.focusMode">
        <TooltipTrigger as-child>
          <Button variant="ghost" size="icon-sm" aria-label="退出专注" class="text-ink-2" @click="S.focusMode = false"><X class="size-4" /></Button>
        </TooltipTrigger>
        <TooltipContent>退出专注 <Kbd>←</Kbd></TooltipContent>
      </Tooltip>
      <span v-if="!cmp && readable && doc && doc.kind !== 'empty'" class="order-last w-full px-1 pb-1 text-meta text-ink-3 sm:order-none sm:w-auto sm:min-w-24 sm:flex-1 sm:pb-0">{{ statusText }}</span>
      <span v-if="!cmp && readable && doc && doc.kind !== 'empty'" class="flex-1 sm:hidden" />
      <span v-else class="flex-1" />
      <template v-if="cmp">
        <Button v-if="S.tier === 'xs'" variant="ghost" size="sm" class="text-ink-2" aria-label="切换到另一份" @click="switchCompareSide()">
          <Columns2 class="size-4" />{{ S.compareSide === 0 ? '看对照稿' : '看当前稿' }}<Kbd>← →</Kbd>
        </Button>
        <Button variant="ghost" size="sm" class="text-ink-2" @click="exitCompare()">退出比稿<Kbd>Esc</Kbd></Button>
      </template>
      <template v-else-if="readable">
        <Tooltip>
          <TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="快速打开" class="text-ink-2" @click="S.palette = true"><Search class="size-4" /></Button>
          </TooltipTrigger>
          <TooltipContent>快速打开 <Kbd>Ctrl K</Kbd></TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="专注" :aria-pressed="S.focusMode" :class="cn('text-ink-2', S.focusMode && 'bg-sel-paper')" @click="S.focusMode = !S.focusMode; S.focus = 'editor'"><Maximize class="size-4" /></Button>
          </TooltipTrigger>
          <TooltipContent>专注：隐藏两侧栏</TooltipContent>
        </Tooltip>
        <Button v-if="doc && doc.kind !== 'empty' && adoptState === 'can'" variant="ghost" size="sm" class="px-2 text-ui text-ink-2 hover:bg-sel-paper" :disabled="!!S.adoptPreparing" @click="onAdoptSelect">采用此稿</Button>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger as-child>
              <DropdownMenuTrigger as-child>
                <Button variant="ghost" size="icon-sm" aria-label="稿件与版本" class="text-ink-2"><Ellipsis class="size-4" /></Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>稿件与版本</TooltipContent>
          </Tooltip>
          <!-- 取消关闭时焦点回正文，不回触发按钮：否则按钮的提示气泡会挂着，吃掉下一次 Esc -->
          <DropdownMenuContent align="end" class="w-56" @close-auto-focus="onMenuClose">
            <DropdownMenuLabel class="text-cap font-normal text-ink-3">{{ title }} · {{ doc?.name }}</DropdownMenuLabel>
            <DropdownMenuItem v-if="adoptState === 'adopted'" disabled><Check />已是本幕采用稿</DropdownMenuItem>
            <DropdownMenuItem v-else :disabled="adoptState !== 'can'" @select="onAdoptSelect"><Check />{{ adoptLabel }}</DropdownMenuItem>
            <DropdownMenuItem :disabled="!canCompare" @select="compareNext()"><Columns2 />与另一份并排比稿</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem :disabled="!doc?.sceneId" @select="setView('bt')"><Sparkles />生成新对照稿</DropdownMenuItem>
            <DropdownMenuItem @select="setView('ov')">查看修订与字数</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 sm:min-h-8" :disabled="exportBusy || !doc?.id" @select="exportDocument">导出 Markdown<span v-if="dirty" class="text-meta text-ink-2">（已保存内容）</span></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </template>
      <Tooltip v-if="!cmp">
        <TooltipTrigger as-child>
          <Button variant="ghost" size="icon-sm" aria-label="本稿面板" :aria-pressed="panelShown" :class="cn('text-ink-2', panelShown && 'bg-sel-paper')" @click="togglePanel"><PanelRight class="size-4" /></Button>
        </TooltipTrigger>
        <TooltipContent>本稿面板 <Kbd>→</Kbd></TooltipContent>
      </Tooltip>
    </div>

    <!-- 比稿 -->
    <!-- 比稿：<64rem 候选占满正文区宽度，不设固定内边距；≥64rem 与列表并排时有 padding。
         手机单栏一次只显示一侧，工具栏给出左右换边；平板/桌面并排两份。 -->
    <div v-if="cmp" class="grid min-h-0 flex-1 overflow-auto" :class="cmp.length === 2 ? 'grid-cols-2' : 'grid-cols-1'">
      <section
        v-for="{ key, d } in cmp" :key="key"
        class="cmp-sth overflow-hidden border-r pb-28 pt-10 last:border-0"
        :class="S.tier === 'lg' ? 'px-12' : 'px-5'"
      >
        <div class="flex h-8 items-center justify-between">
          <span class="text-meta text-ink-3">{{ d.name }} · 修订 {{ d.rev || '—' }}{{ isAdopted(key) ? ' · 采用稿' : '' }}</span>
          <Button v-if="canAdopt(key)" variant="ghost" size="sm" class="text-ink-2" @click="askAdopt(key)">采用这份…</Button>
        </div>
        <h2 class="mb-6 mt-3 text-head font-semibold">{{ sceneOf(key)?.title }}</h2>
        <p v-for="(p, i) in lines(d.body)" :key="i">{{ p }}<br v-if="!p.trim()"></p>
      </section>
    </div>

    <!-- 阅读与编辑 -->
    <article
      v-else ref="paper" data-nav :data-current="true" tabindex="0" aria-label="正文"
      class="min-h-0 flex-1 overflow-auto scroll-smooth px-5 pb-40 pt-10 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/45 sm:px-14" @pointerdown="onPaperDown" @click="onPaperClick"
    >
      <div class="mx-auto max-w-[36em]">
        <WelcomeGuide
          v-if="S.tier !== 'xs' && !readable && S.lib === 'recent' && LIBRARY.state === 'ready' && !LIBRARY.projects.length && listModel.state === 'ready' && !listModel.groups.length"
          :project-count="0" :recent-count="0"
          @create-project="openCreation('project')" @create-diary="createTodayDiary()"
          @keydown.enter.stop @click.stop
        />
        <p v-else-if="!readable" class="pt-24 text-center text-ink-3">从列表选一份稿件，或按 <Kbd>Ctrl K</Kbd> 搜索。</p>
        <template v-else-if="doc">
          <h1 class="mb-9 flex items-center gap-3 text-title font-bold tracking-tight">
            {{ title }}
            <span v-if="dirty" role="status" :aria-label="SAVE_TEXT[saveState ?? ''] ?? '尚未保存'" :title="SAVE_TEXT[saveState ?? ''] ?? '尚未保存'" class="size-2 flex-none rounded-full bg-brand" />
          </h1>
          <LastEditor v-if="doc.id && !doc.readonly && doc.kind !== 'empty'" :kind="doc.kind === 'diary' ? 'diary' : doc.kind === 'mat' ? 'source' : 'draft'" :id="doc.id" :revision="doc.rev" />
          <div v-if="saveState === 'conflict'" role="alert" class="-mt-5 mb-8 border-l-2 border-brand pl-3 text-ui text-ink-2" @click.stop>
            <p>这份稿件在别处改过了<template v-if="conflict">，最新是修订 {{ conflict.rev }}</template>。你的改动还在这里，没有丢。</p>
            <p v-if="S.conflictLoad[doc.key] === 'error'" class="text-meta text-brand">最新版本没有读出来，5 秒后自动再试。</p>
            <div class="mt-1 flex gap-1">
              <Button v-if="S.conflictLoad[doc.key] === 'error'" variant="ghost" size="sm" class="-ml-2.5 text-ink" @click="loadConflict(doc.key)">重新读取</Button>
              <template v-else>
                <Button variant="ghost" size="sm" class="-ml-2.5 text-ink" :disabled="!conflict" @click="keepMine(doc.key)">保留我的改动</Button>
                <Button variant="ghost" size="sm" class="text-ink-2" :disabled="!conflict" @click="takeTheirs(doc.key)">改用最新版本</Button>
              </template>
            </div>
          </div>
          <p v-else-if="saveState === 'uncertain' || saveState === 'error'" role="status" class="-mt-5 mb-8 text-meta text-brand">{{ SAVE_TEXT[saveState] }}</p>
          <div v-if="doc.kind === 'empty'">
            <p class="text-body leading-[1.9] text-ink-3">这一幕还没有稿件。按 <Kbd>↩</Kbd> 开始写，或在本稿面板的对照稿里让助手先写一稿。</p>
            <Button variant="ghost" size="sm" class="-ml-3 mt-3 text-ink-2 hover:bg-sel-paper" @keydown.enter.stop @click.stop="beginEdit()">开始写第一稿</Button>
          </div>
          <div v-else :key="S.row!" ref="prose" class="prose-sth outline-none caret-ink" :data-editing="S.editing" v-html="shown" @beforeinput="onBeforeInput" @input="onInput" @keyup="markCur" @paste="onPaste" @copy="onCopy" />
          <DiaryBacklinks v-if="doc.kind === 'diary' && doc.id" :note-id="doc.id" :revision="doc.rev" />
        </template>
      </div>
    </article>
  </main>
</template>
