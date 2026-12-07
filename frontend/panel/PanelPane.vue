<script setup lang="ts">
import type { Component } from 'vue'
import { computed, inject, nextTick, watch } from 'vue'
import { toast } from 'vue-sonner'
import type { Scene as SceneContext } from '../../src/story/contracts'
import type { Prompt } from '../api/types'
import { describe } from '../api/invoke'
import { ArrowLeft, ArrowUpRight, FileStack, Image, Info, Lightbulb, Sparkles, SquareTerminal, User } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { KIND_LABEL, entityHref } from '../entities/types'
import SceneContextEditor from '../writing/SceneContextEditor.vue'
import { CHAPTERS, DOCS, SCENES, loadSceneDetail, putScene } from '../writing/docs'
import { countOf, paragraphs } from '../writing/text'
import { S, VIEWS, doc, escape, isAdoptedDoc, jumpScene, openSource, sceneOf, setView } from '../writing/store'
import { BAD, P, STATUS, loadCompositions, loadEvidence, loadJudgments, loadPlans, loadPrompt, selectComposition, submitDraft, submitImage } from './panel'

const ICON: Record<string, Component> = { ov: Info, ev: FileStack, jd: Lightbulb, ch: User, im: Image, bt: Sparkles, pr: SquareTerminal }
const VIEW_DESCRIPTION: Record<string, string> = {
  ov: '查看本稿的保存、修订与采用情况。',
  ev: '核对这一幕固定使用的资料摘录。',
  jd: '查看适用于这部作品的判断与出处。',
  ch: '编辑本幕设定，核对角色与地点等关联。',
  im: '选择本幕构图，提交插图任务。',
  bt: '按方案生成新对照稿，保留当前稿件。',
  pr: '查看生成这份稿件时实际发出的提示词。',
}
const viewName = computed(() => S.view === 'ch' ? '角色与设定' : VIEWS.find(v => v[0] === S.view)?.[1])
const navigate = inject<(path: string) => void>('navigate')!
const scene = computed(() => sceneOf(S.row))
const isCand = computed(() => doc.value?.kind === 'cand')
// scene.read 已返回实体关联；读写页的精简 Scene 类型尚未包含这一字段。
const pinnedEntities = computed(() => (scene.value?.detail as SceneContext | undefined)?.entities ?? [])
const ENTITY_ROLE: Record<NonNullable<NonNullable<SceneContext['entities']>[number]['role']>, string> = {
  location: '地点', featured: '重要出场', prop: '道具', faction: '势力', concept: '概念',
}

async function onSceneUpdated(updated: SceneContext) {
  // 保存期间可能已经切幕：只刷新事件所属的场景，标题与列表分组也随共享缓存更新。
  if (!SCENES[updated.sceneId] || SCENES[updated.sceneId]!.revision <= updated.revision) putScene(updated)
  try { await loadSceneDetail(updated.sceneId) }
  catch (error) { toast.error('设定已保存，但本幕刷新失败', { description: describe(error) }) }
}

watch(() => S.hot, async j => {
  if (!j) return
  await nextTick()
  document.getElementById(`jd-${j}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  setTimeout(() => { if (S.hot === j) S.hot = null }, 1800)
})

// 只在用到某个视图时才读后端
watch(() => [S.view, S.row, scene.value?.revision, S.panel] as const, () => {
  const s = scene.value
  if (!S.panel) return
  if (S.view === 'jd') void loadJudgments(s?.projectId)
  if (!s) return
  // 对照稿属于这一幕，空场景（还没有稿件）也要能列出方案、提交生成
  if (S.view === 'bt') { void loadEvidence(s.sceneId, s.revision); loadPlans() }
  if (S.view === 'ch' && (!s.detail || s.detail.revision !== s.revision)) void loadSceneDetail(s.sceneId).catch(() => {})
  if (!isCand.value) return
  if (S.view === 'ev' && (!s.detail || s.detail.revision !== s.revision)) void loadSceneDetail(s.sceneId).catch(() => {})
  // 提示词：写这份稿件时依据的那个修订下的生成记录
  if (S.view === 'pr') void loadEvidence(s.sceneId, doc.value?.sceneRevision ?? s.revision)
  if (S.view === 'im' && s.projectId) void loadCompositions(s.projectId, s.sceneId)
}, { immediate: true })

const evidenceAt = (rev?: number) => { const s = scene.value; return s ? P.evidence[`${s.sceneId}@${rev ?? s.revision}`] : undefined }
// 委托执行会从准备记录派生一条新记录，两条都指向这一幕。已被委托的准备记录不再单列，只显示执行的那条
function executed(e: ReturnType<typeof evidenceAt>) {
  const all = e?.value?.map(x => x.generation) ?? []
  const delegated = new Set(all.map(g => g.sourceGenerationId).filter(Boolean))
  return all.filter(g => !delegated.has(g.generationId))
}
const generations = computed(() => executed(evidenceAt()))
const evidence = computed(() => evidenceAt(doc.value?.sceneRevision))
const promptFor = computed(() => { const gs = executed(evidence.value); return gs.find(g => g.status === 'succeeded') ?? gs[0] })
watch(() => [S.view, promptFor.value?.generationId], () => { if (S.view === 'pr' && promptFor.value) void loadPrompt(promptFor.value.generationId) }, { immediate: true })
const prompt = computed(() => promptFor.value ? P.prompt[promptFor.value.generationId] : undefined)

const savedAt = (t?: number) => t ? new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '—'
const overview = computed(() => {
  const d = doc.value
  if (!d) return []
  const rows: [string, string][] = [['字数', `${countOf(d.body)}`], ['段落', `${paragraphs(d.body).length}`], ['修订', `${d.rev || '—'}`], ['本次保存', savedAt(d.savedAt)]]
  if (d.kind === 'cand' && scene.value) {
    const a = scene.value.adopted
    const name = a ? Object.values(DOCS).find(x => x.id === a.draftId)?.name ?? '另一份稿件' : ''
    rows.push(['本幕采用', !a ? '尚未采用' : isAdoptedDoc(S.row!) ? `这一稿 · 修订 ${a.revision}` : `${name} · 修订 ${a.revision}`])
  }
  if (d.kind === 'diary' && d.diaryDate) rows.push(['日期', d.diaryDate])
  return rows
})
const chapterScenes = computed(() => scene.value?.chapterId ? CHAPTERS[scene.value.chapterId]?.sceneIds ?? [] : [])
const candCount = (s: string) => SCENES[s]!.rows.filter(k => DOCS[k]?.kind === 'cand').length
const compositions = computed(() => scene.value ? P.compositions[scene.value.sceneId] : undefined)
const plans = computed(() => P.plans?.value ?? [])
const submitted = computed(() => scene.value ? P.submitted[scene.value.sceneId] ?? [] : [])
const promptText = (parts: Prompt['messages'][number]['parts']) => parts.map(p => p.type === 'text' ? p.text : `［${p.type === 'image' ? '图片' : '音频'}］`).join('\n')

const cap = 'pb-2 pt-6 text-cap font-semibold tracking-wide text-ink-3 first:pt-1'
const link = 'h-11 -ml-2 px-2 text-meta font-normal text-ink-2 sm:h-7 coarse:h-11'
const hint = 'pt-3 text-meta text-ink-3'
</script>

<template>
  <aside data-col="panel" class="flex h-full flex-col bg-side">
    <!-- 纵向键盘语义：↑↓ 切换视图，←→ 留给栏间移动 -->
    <Tabs v-model="S.view" orientation="vertical" class="flex min-h-0 flex-1 flex-col gap-0">
      <div class="flex h-[52px] flex-none items-center px-3">
        <Button variant="ghost" size="icon-sm" aria-label="返回正文" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="escape()"><ArrowLeft class="size-4" /></Button>
        <TabsList aria-label="本稿面板" class="h-11 w-full justify-between gap-0 bg-transparent p-0 sm:h-8 coarse:h-11">
          <Tooltip v-for="[k, l] in VIEWS" :key="k">
            <TooltipTrigger as-child>
              <TabsTrigger
                :value="k" :aria-label="l" data-nav :data-current="S.view === k"
                class="size-11 flex-none rounded-md p-0 text-ink-3 shadow-none hover:text-ink data-[state=active]:bg-sel-side-strong data-[state=active]:text-ink data-[state=active]:shadow-none sm:size-8 sm:px-2 coarse:size-11 coarse:px-0"
                @click="S.focus = 'panel'"
              ><component :is="ICON[k]" class="size-4" /></TabsTrigger>
            </TooltipTrigger>
            <TooltipContent>{{ l }}</TooltipContent>
          </Tooltip>
        </TabsList>
      </div>
      <ScrollArea class="min-h-0 flex-1">
        <div class="px-5 pb-10">
          <h2 class="pb-1 pt-3 text-head font-bold">{{ viewName }}</h2>
          <p class="text-meta leading-relaxed text-ink-3">{{ VIEW_DESCRIPTION[S.view] }}</p>
          <p v-if="!doc || (doc.kind === 'empty' && !['ov', 'ch', 'bt'].includes(S.view))" :class="hint">选中一份稿件后，这里显示与它相关的内容。</p>

          <template v-else>
            <TabsContent value="ov" class="mt-0">
              <div :class="cap">本稿</div>
              <dl class="text-ui">
                <div v-for="[k, v] in overview" :key="k" class="flex justify-between py-1.5"><dt class="text-ink-3">{{ k }}</dt><dd class="text-ink">{{ v }}</dd></div>
              </dl>
              <Button v-if="scene" variant="ghost" size="sm" :class="cn(link, 'mt-2 h-auto min-h-11 whitespace-normal text-left sm:min-h-7')" @click="setView('ch')">编辑本幕角色与地点<ArrowUpRight class="size-3" aria-hidden="true" /></Button>
              <template v-if="chapterScenes.length">
                <div :class="cap">本章</div>
                <Button
                  v-for="s in chapterScenes" :key="s" variant="ghost"
                  :class="cn('-mx-2 h-11 w-[calc(100%+1rem)] justify-start px-2 text-ui font-normal text-ink-2 hover:bg-sel-side sm:h-8', s === scene?.sceneId && 'font-semibold text-ink')"
                  @click="jumpScene(s)"
                >
                  <span class="truncate">{{ SCENES[s]!.title }}</span>
                  <span class="ml-auto text-meta text-ink-3">{{ SCENES[s]!.adopted ? '已采用' : '' }} {{ candCount(s) }} 稿</span>
                </Button>
              </template>
            </TabsContent>

            <TabsContent value="ev" class="mt-0">
              <p v-if="!isCand" :class="hint">素材与日记本身没有依据记录。</p>
              <p v-else-if="!scene?.detail" role="status" :class="hint">正在读取…</p>
              <template v-else>
                <p v-if="!scene.detail.sources.length" :class="hint">这一幕还没有固定资料。</p>
                <template v-for="e in scene.detail.sources" :key="`${e.sourceId}@${e.revision}:${e.excerpt}`">
                  <div :class="cap">资料 · 修订 {{ e.revision }}</div>
                  <p class="text-ui leading-relaxed text-ink-2">{{ e.excerpt }}</p>
                  <Button variant="ghost" size="sm" :class="link" @click="openSource(e.sourceId)">打开<ArrowUpRight class="size-3" /></Button>
                </template>
              </template>
            </TabsContent>

            <TabsContent value="jd" class="mt-0">
              <p v-if="doc.kind === 'diary'" :class="hint">日记暂不关联判断。</p>
              <p v-else-if="P.judgments[scene?.projectId ?? '-']?.state !== 'ready'" role="status" :class="hint">{{ P.judgments[scene?.projectId ?? '-']?.state === 'error' ? '判断没有读出来。' : '正在读取…' }}</p>
              <template v-else>
                <p v-if="!P.judgments[scene?.projectId ?? '-']!.value!.length" :class="hint">还没有判断。</p>
                <div
                  v-for="x in P.judgments[scene?.projectId ?? '-']!.value" :id="`jd-${x.judgmentId}`" :key="x.judgmentId"
                  :class="cn('-mx-3 mt-4 rounded-md px-3 py-3 transition-colors duration-500', S.hot === x.judgmentId && 'bg-sel-side-strong')"
                >
                  <div class="flex items-center justify-between text-meta text-ink-3"><span>修订 {{ x.revision }}</span><span>{{ x.scope }}</span></div>
                  <h4 class="mt-1.5 text-ui font-semibold leading-relaxed">{{ x.title }}</h4>
                  <p class="mt-1 text-ui leading-relaxed text-ink-2">{{ x.statement }}</p>
                  <ul class="mt-2 space-y-0.5 text-meta text-ink-2">
                    <li v-for="(e, i) in x.evidence" :key="i" class="truncate"><span class="inline-block w-8 text-ink-3">{{ e.stance === 'support' ? '支持' : '相反' }}</span>{{ e.pin.excerpt }}</li>
                  </ul>
                </div>
              </template>
            </TabsContent>

            <TabsContent value="ch" class="mt-0">
              <p v-if="!scene" :class="hint">素材与日记不关联本幕设定。</p>
              <p v-else-if="!scene?.detail" role="status" :class="hint">正在读取…</p>
              <template v-else>
                <h3 :class="cn(cap, 'first:pt-5')">固定角色</h3>
                <p v-if="!scene.detail.characters.length" :class="hint">这一幕还没有固定角色。</p>
                <template v-for="c in scene.detail.characters" :key="c.characterId">
                  <div class="flex items-baseline justify-between pt-5"><h4 class="text-ui font-semibold">{{ c.name }}</h4><span class="text-meta text-ink-3">修订 {{ c.revision }}</span></div>
                  <p v-if="c.persona" class="mt-1 line-clamp-4 text-ui leading-relaxed text-ink-2">{{ c.persona }}</p>
                </template>
                <h3 :class="cap">固定地点与实体</h3>
                <p v-if="!pinnedEntities.length" :class="hint">这一幕还没有固定地点或其他实体。</p>
                <ul v-else class="space-y-3">
                  <li v-for="entity in pinnedEntities" :key="entity.entityId">
                    <Button variant="ghost" size="sm" as="a" :href="entityHref(entity.entityId)" :class="cn(link, 'h-auto min-h-11 max-w-full whitespace-normal text-left sm:min-h-7')" @click.prevent="navigate(entityHref(entity.entityId))">
                      <span class="min-w-0 break-words text-ui font-semibold">{{ entity.name }}</span><ArrowUpRight class="size-3" aria-hidden="true" />
                    </Button>
                    <p class="text-meta text-ink-3">{{ KIND_LABEL[entity.kind] }} · {{ entity.role ? `用途：${ENTITY_ROLE[entity.role]}` : '未指定用途' }} · 修订 {{ entity.revision }}</p>
                  </li>
                </ul>
              </template>
              <SceneContextEditor v-if="scene" :scene-id="scene.sceneId" :project-id="scene.projectId" @updated="onSceneUpdated" />
            </TabsContent>

            <TabsContent value="im" class="mt-0">
              <p v-if="!isCand" :class="hint">插图挂在场景上。</p>
              <p v-else-if="!scene?.projectId" :class="hint">这一幕还没放进作品的章节，暂时不能出图。</p>
              <p v-else-if="compositions?.state !== 'ready'" role="status" :class="hint">{{ compositions?.state === 'error' ? '构图没有读出来。' : '正在读取…' }}</p>
              <template v-else>
                <p class="pt-1 text-meta text-ink-3">这一幕的构图候选。选中一项后按它出图。</p>
                <p v-if="!compositions.value!.length" :class="hint">还没有构图候选。可以让助手先为这一幕准备几种构图。</p>
                <template v-for="c in compositions.value" :key="c.compositionId">
                  <div :class="cap">场景修订 {{ c.scene.revision }}</div>
                  <div role="radiogroup" aria-label="构图候选" class="space-y-1">
                    <Button
                      v-for="x in c.candidates" :key="x.candidateId" variant="ghost" role="radio" :aria-checked="c.selectedCandidateId === x.candidateId"
                      :class="cn('-mx-2 h-auto w-[calc(100%+1rem)] flex-col items-start gap-0.5 whitespace-normal px-2 py-2 text-left font-normal hover:bg-sel-side', c.selectedCandidateId === x.candidateId && 'bg-sel-side-strong hover:bg-sel-side-strong')"
                      @click="selectComposition(scene!.sceneId, c, x.candidateId)"
                    >
                      <span class="text-ui font-semibold text-ink">{{ x.title }}</span>
                      <span class="line-clamp-2 text-meta text-ink-2">{{ x.prompt }}</span>
                    </Button>
                  </div>
                  <Button variant="outline" size="sm" class="mt-3 w-full bg-paper" :disabled="!c.selectedCandidateId || P.busy" @click="submitImage(scene!.sceneId, c)">按选中构图出图</Button>
                </template>
                <template v-if="submitted.length">
                  <div :class="cap">本次提交</div>
                  <ul class="text-ui">
                    <li v-for="t in submitted" :key="t.id" class="flex items-center justify-between gap-3 py-1.5">
                      <span class="truncate">{{ t.title }}</span>
                      <span :class="cn('flex-none text-meta', BAD.has(t.status) ? 'text-brand' : 'text-ink-3')">{{ STATUS[t.status] ?? t.status }}</span>
                    </li>
                  </ul>
                </template>
              </template>
            </TabsContent>

            <TabsContent value="bt" class="mt-0">
              <p v-if="!scene" :class="hint">素材与日记不能生成对照稿。</p>
              <template v-else>
                <div :class="cap">委托方案</div>
                <p v-if="P.plans?.state === 'loading'" role="status" class="text-meta text-ink-3">正在读取…</p>
                <p v-else-if="!plans.length" class="text-meta text-ink-3">还没有命名方案。在设置里添加一个写作方案后，就能从这里委托。</p>
                <div v-for="p in plans" :key="p.planId" class="flex items-center justify-between py-1">
                  <span class="truncate text-ui text-ink">{{ p.title }}</span>
                  <Button variant="ghost" size="sm" class="-mr-2 h-11 gap-1.5 px-2 text-ui font-normal text-ink-2 sm:h-7" :disabled="P.busy" @click="submitDraft(scene!.sceneId, p)"><Sparkles class="size-3.5" />生成</Button>
                </div>
                <template v-if="generations.length">
                  <div :class="cap">本幕任务</div>
                  <ul class="text-ui">
                    <li v-for="g in generations" :key="g.generationId" class="flex items-center justify-between gap-3 py-1.5">
                      <span class="truncate">{{ g.title }}</span>
                      <span :class="cn('flex-none text-meta', BAD.has(g.status) ? 'text-brand' : 'text-ink-3')">{{ STATUS[g.status] ?? g.status }}</span>
                    </li>
                  </ul>
                </template>
              </template>
            </TabsContent>

            <TabsContent value="pr" class="mt-0">
              <p v-if="!isCand" :class="hint">只有生成的稿件有提示词记录。</p>
              <p v-else-if="evidence?.state !== 'ready'" role="status" :class="hint">{{ evidence?.state === 'error' ? '生成记录没有读出来。' : '正在读取…' }}</p>
              <p v-else-if="!promptFor" :class="hint">这一幕还没有生成记录。</p>
              <p v-else-if="prompt?.state !== 'ready'" role="status" :class="hint">{{ prompt?.state === 'error' ? '提示词没有读出来。' : '正在读取…' }}</p>
              <template v-else-if="prompt.value">
                <p class="pt-1 text-meta text-ink-3">「{{ promptFor.title }}」实际发出的内容。</p>
                <template v-for="(m, i) in prompt.value.messages" :key="i">
                  <div :class="cap">{{ m.role === 'system' ? '系统' : '作者' }}</div>
                  <p class="line-clamp-[12] whitespace-pre-wrap text-ui leading-relaxed text-ink-2">{{ promptText(m.parts) }}</p>
                </template>
                <template v-if="prompt.value.parameters.plan">
                  <div :class="cap">模型</div>
                  <p class="text-ui text-ink-2">{{ prompt.value.parameters.plan.title }} · 请求 {{ prompt.value.parameters.requestOptions?.model ?? prompt.value.parameters.plan.model }}</p>
                </template>
              </template>
            </TabsContent>
          </template>
        </div>
      </ScrollArea>
    </Tabs>
  </aside>
</template>
