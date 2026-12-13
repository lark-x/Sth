<script setup lang="ts">
// 本幕设定抽屉：承接人物与地点绑定、AI 生成依据与委托、字数与修订统计。
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import SceneContextEditor from '../writing/SceneContextEditor.vue'
import { countOf, paragraphs } from '../writing/text'
import { P, STATUS, loadEvidence, loadPlans, loadPrompt } from '../panel/panel'
import SceneRecordsPanel from './SceneRecordsPanel.vue'
import type { StoryBuffer, StoryScene } from './story-store'

const props = defineProps<{
  uid: string
  projectId: string
  scene: StoryScene
  buffer?: StoryBuffer
  adopted: boolean
  adoptedLabel: string
  evidenceRevision?: number
  delegating: boolean
  locked: boolean
}>()

const emit = defineEmits<{
  close: []
  refreshScene: [updated?: NonNullable<StoryScene['scene']>]
  delegate: []
}>()

const tab = defineModel<string>('tab', { default: 'context' })
const selectedPlan = defineModel<string>('selectedPlan', { default: '' })

const evidence = computed(() =>
  props.evidenceRevision ? P.evidence[`${props.scene.sceneId}@${props.evidenceRevision}`] : undefined,
)
</script>

<template>
  <div v-if="scene.scene" class="contents">
    <button
      type="button"
      aria-label="关闭本幕设定"
      class="fixed inset-0 z-30 bg-ink/25 backdrop-blur-xs md:hidden"
      @click="emit('close')"
    />
    <aside
      :id="`${uid}-drawer`"
      class="scroll-sth atelier-sheet fixed inset-x-0 bottom-0 z-40 max-h-[82dvh] w-full min-w-0 overflow-y-auto rounded-t-3xl border-t border-line p-5 pb-safe md:static md:z-auto md:my-3 md:mr-5 md:h-[calc(100%-1.5rem)] md:max-h-none md:w-84 md:shrink-0 md:rounded-3xl md:border md:bg-paper md:shadow-paper md:backdrop-blur-none"
      aria-label="本幕设定"
    >
      <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-input md:hidden" aria-hidden="true" />
      <header class="mb-4 flex items-center justify-between gap-2">
        <h2 class="text-row font-semibold text-ink">本幕设定</h2>
        <Button variant="ghost" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="emit('close')">返回正文</Button>
      </header>
      <Tabs v-model="tab" class="min-w-0" orientation="horizontal">
        <TabsList class="atelier-seg grid h-auto w-full grid-cols-3 gap-0.5" aria-label="本幕设定分类">
          <TabsTrigger :id="`${uid}-context-tab`" value="context" class="min-h-11 whitespace-normal rounded-lg px-1 text-meta sm:min-h-8">人物与地点</TabsTrigger>
          <TabsTrigger value="ai" class="min-h-11 whitespace-normal rounded-lg px-1 text-meta sm:min-h-8">AI 与依据</TabsTrigger>
          <TabsTrigger value="stats" class="min-h-11 whitespace-normal rounded-lg px-1 text-meta sm:min-h-8">字数与修订</TabsTrigger>
        </TabsList>

      <TabsContent value="context" class="min-w-0 space-y-4">
        <SceneContextEditor :scene-id="scene.sceneId" :project-id="projectId" :scene-revision="scene.scene.revision" @updated="emit('refreshScene', $event)" />
        <section class="space-y-3 border-t border-line pt-4">
          <h3 class="text-row font-semibold">当前固定的设定</h3>
          <ul class="space-y-2 text-ui">
            <li v-for="character in scene.scene.characters" :key="character.characterId" class="break-words">
              {{ character.name }}<span class="ml-2 text-meta text-ink-2">角色 · 修订 {{ character.revision }}</span>
            </li>
            <li v-for="entity in scene.scene.entities ?? []" :key="entity.entityId" class="break-words">
              {{ entity.name }}<span class="ml-2 text-meta text-ink-2">{{ entity.kind === 'location' ? '地点' : '实体' }} · 修订 {{ entity.revision }}</span>
            </li>
          </ul>
          <p v-if="!scene.scene.characters.length && !scene.scene.entities?.length" class="text-ui text-ink-2">还没有固定人物或地点。</p>
        </section>
        <SceneRecordsPanel :scene="scene.scene" :locked="locked" @updated="emit('refreshScene', $event)" />
      </TabsContent>

      <TabsContent value="ai" class="min-w-0 space-y-6 pt-3">
        <section class="space-y-3">
          <h3 class="text-row font-semibold">当前本幕引用</h3>
          <p v-if="!scene.scene.sources.length" class="text-ui text-ink-2">本幕尚未固定资料摘录。</p>
          <blockquote v-for="(source, index) in scene.scene.sources" :key="`${source.sourceId}-${source.revision}-${index}`" class="space-y-2 border-b border-line pb-3">
            <p class="whitespace-pre-wrap break-words text-ui">{{ source.excerpt }}</p>
            <a :href="source.href" target="_blank" rel="noopener noreferrer" class="text-meta text-ink-2 underline underline-offset-4">资料 {{ index + 1 }} · 修订 {{ source.revision }}（新标签页）</a>
          </blockquote>
        </section>

        <section class="space-y-3">
          <h3 class="text-row font-semibold">本版的 AI 记录</h3>
          <p class="text-meta text-ink-2">依据场景修订 {{ evidenceRevision }}。当前设定的后续修改不会改写这份记录。</p>
          <p v-if="evidence?.state === 'loading'" role="status" class="text-ui text-ink-2">正在读取生成依据…</p>
          <div v-else-if="evidence?.state === 'error'" class="space-y-2">
            <p role="alert" class="text-ui text-brand">生成依据未能读取。</p>
            <Button variant="outline" size="sm" @click="loadEvidence(scene.sceneId, evidenceRevision!, true)">重新读取依据</Button>
          </div>
          <p v-else-if="!evidence?.value?.length" class="text-ui text-ink-2">这份正文还没有关联的生成记录。</p>
          <div v-for="record in evidence?.value ?? []" :key="record.generation.generationId" class="min-w-0 space-y-2 border-b border-line pb-4">
            <a :href="record.generation.href" target="_blank" rel="noopener noreferrer" class="break-words text-ui underline underline-offset-4">{{ record.generation.title }}</a>
            <p class="text-meta text-ink-2">{{ STATUS[record.generation.status] ?? record.generation.status }}</p>
            <Button variant="outline" size="sm" @click="loadPrompt(record.generation.generationId)">查看保存的提示词</Button>
            <p v-if="P.prompt[record.generation.generationId]?.state === 'loading'" role="status" class="text-meta text-ink-2">读取中…</p>
            <p v-if="P.prompt[record.generation.generationId]?.state === 'error'" role="alert" class="text-meta text-brand">提示词未能读取，请重试。</p>
            <div v-if="P.prompt[record.generation.generationId]?.value" class="space-y-3">
              <p class="text-meta text-ink-2">{{ P.prompt[record.generation.generationId]?.value?.parameters.plan?.title || '保存的生成提示词' }}</p>
              <div v-for="(message, index) in P.prompt[record.generation.generationId]?.value?.messages ?? []" :key="index" class="space-y-1">
                <p class="text-meta text-ink-2">{{ message.role === 'system' ? '写作规则' : '写作要求' }}</p>
                <template v-for="(part, partIndex) in message.parts" :key="partIndex">
                  <p v-if="part.type === 'text'" class="whitespace-pre-wrap break-words text-ui">{{ part.text }}</p>
                  <a v-else :href="part.asset.href" target="_blank" rel="noopener noreferrer" class="text-ui underline underline-offset-4">查看{{ part.type === 'image' ? '参考图' : '参考音频' }}</a>
                </template>
              </div>
            </div>
            <p v-else-if="P.prompt[record.generation.generationId]?.state === 'ready'" class="text-meta text-ink-2">这次生成没有保存可查看的提示词。</p>
          </div>
        </section>

        <section class="space-y-3">
          <h3 class="text-row font-semibold">委托 AI 写对照稿</h3>
          <p class="text-ui text-ink-2">选择已保存的生成方案，新稿完成后可刷新版本查看。</p>
          <p v-if="P.plans?.state === 'loading'" role="status" class="text-meta text-ink-2">正在读取方案…</p>
          <Button v-else-if="P.plans?.state === 'error'" variant="outline" @click="loadPlans">重新读取生成方案</Button>
          <p v-else-if="!P.plans?.value?.length" class="text-ui text-ink-2">尚无可用生成方案。</p>
          <template v-else>
            <div class="flex flex-wrap gap-2" role="group" aria-label="生成方案">
              <Button
                v-for="plan in P.plans.value"
                :key="plan.planId"
                variant="outline"
                class="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left"
                :class="{ 'bg-sel-paper-strong': selectedPlan === plan.planId }"
                :aria-pressed="selectedPlan === plan.planId"
                :disabled="delegating || P.busy"
                @click="selectedPlan = plan.planId"
              >
                {{ plan.title }}
              </Button>
            </div>
            <Button variant="outline" :disabled="!selectedPlan || P.busy || delegating || locked" @click="emit('delegate')">
              {{ delegating || P.busy ? '正在提交…' : '委托生成对照稿' }}
            </Button>
          </template>
        </section>
      </TabsContent>

      <TabsContent value="stats" class="space-y-4 pt-3">
        <h3 class="text-row font-semibold">当前正文</h3>
        <dl class="space-y-3 text-ui">
          <div class="flex justify-between gap-3"><dt class="text-ink-2">字数</dt><dd class="tabular-nums">{{ countOf(buffer?.body ?? '') }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-ink-2">段落数</dt><dd class="tabular-nums">{{ paragraphs(buffer?.body ?? '').length }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-ink-2">正文修订</dt><dd>{{ buffer?.server ? `修订 ${buffer.server.revision}` : '尚未保存' }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-ink-2">场景修订</dt><dd>修订 {{ scene.scene.revision }}</dd></div>
          <div class="space-y-1"><dt class="text-ink-2">当前定稿</dt><dd class="break-words">{{ adoptedLabel }}</dd></div>
          <div class="space-y-1"><dt class="text-ink-2">本版状态</dt><dd>{{ adopted ? '当前修订已定稿' : '当前修订尚未采用' }}</dd></div>
        </dl>
      </TabsContent>
    </Tabs>
    </aside>
  </div>
</template>
