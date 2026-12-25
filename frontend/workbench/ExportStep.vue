<script setup lang="ts">
import ReadableExport from '../export/ReadableExport.vue'
import ProjectInventoryPanel from './ProjectInventoryPanel.vue'
import { usePackCommand } from '../export/pack-command'
import { computed, useId, watch } from 'vue'
import { ArrowRightIcon as ArrowRight, CheckIcon as Check, MinusCircleIcon as Circle, DocumentDuplicateIcon as Copy } from '@/components/icons/solar'
import { AtelierDisclosure, AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { formatPackDiagnostic } from '../lib/humanize'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { PROJECTS, checkPack } from '../settings/projects'
import type { Diagnostic } from '../settings/project-types'

type Step = 'world' | 'cast' | 'story' | 'canon' | 'export'
type Target = { resourceKind?: string, resourceId?: string }
const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ goStep: [step: Step, target?: Target] }>()
const uid = useId()
const result = computed(() => PROJECTS.checks[props.projectId])
const checking = computed(() => !!PROJECTS.checking[props.projectId])
const checkError = computed(() => PROJECTS.checkError[props.projectId])
const hasLocalChanges = computed(() => !!PROJECTS.drafts[props.projectId]
  || ['saving', 'uncertain', 'conflict'].includes(PROJECTS.save[props.projectId] ?? ''))
const { commandMode, copied, command, copyCommand } = usePackCommand(() => props.projectId)
const counts = {
  chapters: '章节', adoptedScenes: '已定稿场景', characters: '角色', entities: '设定实体',
  confirmedDecisions: '已确认决定', facts: '故事事实', assets: '素材',
} as const

watch(() => props.projectId, id => {
  if (id) void checkPack(id)
}, { immediate: true, flush: 'sync' })

function diagnosticStep(diagnostic: Diagnostic): Step {
  if (diagnostic.code === 'unresolved_open_questions') return 'canon'
  if (diagnostic.code.startsWith('character_missing_') || diagnostic.code === 'missing_entity_slug') return 'cast'
  if (diagnostic.code === 'scene_missing_adopted_draft') return 'story'
  if (['missing_style_bible', 'missing_project_slug', 'invalid_master_asset_kind'].includes(diagnostic.code)) return 'world'
  switch (diagnostic.resourceKind) {
    case 'character': case 'entity': return 'cast'
    case 'chapter': case 'scene': case 'draft': case 'branch': case 'event': case 'narrative': return 'story'
    case 'decision': case 'fact': case 'judgment': case 'openQuestion': return 'canon'
    default: return 'world'
  }
}
const diagnosticGroups = computed(() => (['errors', 'warnings'] as const).map(kind => ({
  kind,
  label: kind === 'errors' ? '需要修复' : '建议补充',
  items: (result.value?.validation[kind] ?? []).map(diagnostic => ({
    diagnostic, ...formatPackDiagnostic(diagnostic, { projectId: props.projectId }),
  })),
})))
function repair(diagnostic: Diagnostic) {
  emit('goStep', diagnosticStep(diagnostic), { resourceKind: diagnostic.resourceKind, resourceId: diagnostic.resourceId })
}
const readiness = computed(() => {
  const pack = result.value
  const diagnostics = pack ? [...pack.validation.errors, ...pack.validation.warnings] : []
  const missing = (code: string) => diagnostics.some(diagnostic => diagnostic.code === code)
  return [
    { key: 'world', label: '设定视觉圣经', step: 'world' as const, complete: pack ? !missing('missing_style_bible') && !missing('invalid_master_asset_kind') : undefined },
    { key: 'characters', label: '核心角色与视觉参考', step: 'cast' as const, target: { resourceKind: 'character' }, complete: pack ? pack.counts.characters > 0 && !diagnostics.some(diagnostic => diagnostic.code.startsWith('character_missing_')) && !missing('missing_asset') : undefined },
    { key: 'entities', label: '地点与设定实体', step: 'cast' as const, target: { resourceKind: 'entity' }, complete: pack ? pack.counts.entities > 0 && !missing('missing_entity_slug') : undefined },
    { key: 'story', label: '章节与已定稿场景', step: 'story' as const, complete: pack ? pack.counts.chapters > 0 && pack.counts.adoptedScenes > 0 && !missing('scene_missing_adopted_draft') : undefined },
    { key: 'export', label: '导出体检零错误', step: 'export' as const, complete: pack ? pack.validation.errors.length === 0 : undefined },
  ]
})
function readinessLabel(complete: boolean | undefined) {
  if (complete === undefined) return checking.value ? '检查中' : checkError.value ? '未能检查' : '待检查'
  return complete ? '已完成' : '待补充'
}
</script>

<template>
  <div class="min-w-0 space-y-8" data-export-step>
    <ReadableExport :project-id="projectId" />

    <template v-if="!STUDIO_SHELL.desktop">
      <section class="space-y-3 rounded-2xl bg-side/65 p-4" :aria-busy="checking">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0 space-y-0.5">
            <h2 class="text-row font-semibold text-ink">发布就绪摘要</h2>
            <p class="text-meta text-ink-2">
              <template v-if="checking">正在检查作品、稿件和素材…</template>
              <template v-else-if="checkError">{{ checkError }}</template>
              <template v-else-if="result && !result.validation.errors.length && !result.validation.warnings.length">体检全部通过，已达到导出标准。</template>
              <template v-else-if="result">{{ result.validation.errors.length }} 项需修复 · {{ result.validation.warnings.length }} 项建议补充</template>
              <template v-else>待检查</template>
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" class="min-h-10 shrink-0 rounded-full px-3.5 text-meta" :disabled="checking || !projectId" @click="checkPack(projectId)">
            {{ checking ? '检查中…' : '重新体检' }}
          </Button>
        </div>
        <p class="text-meta text-ink-3">完整体检清单与命令行故事包建议在电脑端操作。</p>
      </section>

      <AtelierDisclosure title="电脑端导出与体检工具" class="border-t border-line pt-4" summary-class="text-ui font-semibold text-ink">
        <div class="space-y-6 pt-3">
          <ProjectInventoryPanel :project-id="projectId" @go-step="(step, target) => emit('goStep', step as Step, target)" />
          <ul role="list" aria-label="发布就绪清单" class="overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
            <li v-for="item in readiness" :key="item.key">
              <Button type="button" variant="ghost" class="h-auto min-h-12 w-full justify-start gap-3 whitespace-normal rounded-none px-4 py-3 text-left text-ui" @click="emit('goStep', item.step, item.target)">
                <Check v-if="item.complete" class="size-4 text-accent-brand" aria-hidden="true" />
                <Circle v-else class="size-4 text-ink-3" aria-hidden="true" />
                <span class="min-w-0 flex-1 break-words">{{ item.label }}</span>
                <span class="shrink-0 text-meta text-ink-2">{{ readinessLabel(item.complete) }}</span>
                <ArrowRight class="size-4 text-ink-3" aria-hidden="true" />
              </Button>
            </li>
          </ul>
          <template v-for="group in diagnosticGroups" :key="group.kind">
            <section v-if="group.items.length" class="space-y-2" :data-diagnostics="group.kind">
              <h4 class="text-ui font-semibold" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ group.label }}</h4>
              <ul role="list" class="overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
                <li v-for="(item, index) in group.items" :key="`${item.diagnostic.code}:${item.diagnostic.resourceId ?? ''}:${index}`" class="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div class="min-w-0 flex-1 basis-48 space-y-1">
                    <h5 class="break-words text-ui font-medium" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ item.title }}</h5>
                    <p class="whitespace-pre-wrap break-words text-meta leading-relaxed text-ink-2">{{ item.detail }}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" class="min-h-10 rounded-full text-meta" :aria-label="`去补充：${item.title}`" @click="repair(item.diagnostic)">去补充<ArrowRight class="size-3.5" aria-hidden="true" /></Button>
                </li>
              </ul>
            </section>
          </template>
          <div data-machine-export class="space-y-3 border-t border-line pt-4">
            <h3 class="text-ui font-semibold text-ink">机器故事包与 CLI 导出</h3>
            <code v-if="result" :data-content-sha="result.contentSha256" class="block select-all break-all rounded-lg bg-side px-3 py-2 font-mono text-meta text-ink-2">{{ result.contentSha256 }}</code>
            <code v-if="command" class="block select-all whitespace-pre-wrap break-all rounded-xl bg-side p-3 font-mono text-meta leading-6 text-ink-2" data-export-command>{{ command }}</code>
            <Button type="button" variant="outline" size="sm" class="min-h-10 rounded-lg text-ui" :disabled="!command" @click="copyCommand">
              <Copy class="size-4" aria-hidden="true" /><span>复制命令</span>
            </Button>
          </div>
        </div>
      </AtelierDisclosure>
    </template>

    <template v-else>
    <ProjectInventoryPanel :project-id="projectId" @go-step="(step, target) => emit('goStep', step as Step, target)" />

    <section class="space-y-5" :aria-labelledby="`${uid}-heading`" :aria-busy="checking">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div class="space-y-1">
          <h2 :id="`${uid}-heading`" class="text-head font-semibold text-ink">发布就绪与体检</h2>
          <p class="text-ui text-ink-2">按已保存的故事与素材检查；点击任一项即可跳转到对应模块补全。</p>
        </div>
        <Button type="button" variant="default" size="sm" class="min-h-11 rounded-full px-4 text-ui sm:min-h-8" :disabled="checking || !projectId" @click="checkPack(projectId)">{{ checking ? '正在体检…' : '重新体检' }}</Button>
      </header>
      <p v-if="checking" role="status" class="text-ui text-ink-2">正在检查作品、稿件和素材…</p>
      <p v-else-if="checkError" role="alert" class="text-ui text-brand">{{ checkError }} 可点击「重新体检」再试。</p>
      <p v-else-if="!projectId" role="alert" class="text-ui text-brand">尚未选择作品。</p>

      <div v-if="hasLocalChanges" class="space-y-2 rounded-xl border border-line bg-side/50 p-3.5">
        <p class="text-meta text-brand">世界与画风还有未保存或待确认的改动；本次体检只包含已保存内容。</p>
        <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="emit('goStep', 'world')">返回保存修改</Button>
      </div>

      <ul role="list" aria-label="发布就绪清单" class="overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
        <li v-for="item in readiness" :key="item.key">
          <Button type="button" variant="ghost" class="h-auto min-h-12 w-full justify-start gap-3 whitespace-normal rounded-none px-4 py-3 text-left text-ui" @click="emit('goStep', item.step, item.target)">
            <Check v-if="item.complete" class="size-4 text-accent-brand" aria-hidden="true" />
            <Circle v-else class="size-4 text-ink-3" aria-hidden="true" />
            <span class="min-w-0 flex-1 break-words">{{ item.label }}</span>
            <span class="shrink-0 text-meta text-ink-2">{{ readinessLabel(item.complete) }}</span>
            <ArrowRight class="size-4 text-ink-3" aria-hidden="true" />
          </Button>
        </li>
      </ul>

      <dl class="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-line pt-4 sm:grid-cols-4" aria-label="故事包内容统计" data-pack-result>
        <div v-for="(label, key) in counts" :key="key" :data-pack-count="key" class="min-w-0 space-y-1">
          <dt class="text-meta text-ink-2">{{ label }}</dt>
          <dd class="text-head font-medium tabular-nums text-ink">{{ result ? result.counts[key] : '—' }}<span v-if="!result" class="sr-only">尚无体检结果</span></dd>
        </div>
      </dl>

      <section class="min-w-0 space-y-4 border-t border-line pt-5" :aria-labelledby="`${uid}-diagnostics`" :aria-busy="checking">
        <h3 :id="`${uid}-diagnostics`" class="text-ui font-semibold text-ink">体检诊断与一键修复</h3>
        <p v-if="checking" class="text-ui text-ink-2">正在核对诊断项…</p>
        <p v-else-if="!result" class="text-ui text-ink-2">{{ checkError ? '本次体检未完成，重新体检后显示诊断。' : '体检完成后，这里会列出需要补充的内容。' }}</p>
        <template v-else>
          <div v-if="!result.validation.errors.length && !result.validation.warnings.length" role="status" class="atelier-inset flex items-start gap-3 rounded-xl p-4 text-ui leading-relaxed text-ink-2">
            <Check class="mt-0.5 size-5 shrink-0 text-accent-brand" aria-hidden="true" />
            <p>体检全部通过，已达到导出标准。</p>
          </div>
          <p v-else role="status" class="text-ui text-ink-2">{{ result.validation.errors.length }} 项需要修复，{{ result.validation.warnings.length }} 项建议补充。点击「去补充」即可定位到对应步骤。</p>
          <template v-for="group in diagnosticGroups" :key="group.kind">
            <section v-if="group.items.length" class="space-y-2.5" :data-diagnostics="group.kind">
              <h4 class="text-ui font-semibold" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ group.label }}</h4>
              <ul role="list" class="overflow-hidden rounded-2xl bg-side/60 ios-list [--ios-divider-inset:1rem]">
                <li v-for="(item, index) in group.items" :key="`${item.diagnostic.code}:${item.diagnostic.resourceId ?? ''}:${index}`" class="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                  <div class="min-w-0 flex-1 basis-48 space-y-1">
                    <h5 class="break-words text-ui font-medium" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ item.title }}</h5>
                    <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ item.detail }}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" :aria-label="`去补充：${item.title}`" @click="repair(item.diagnostic)">去补充<ArrowRight class="size-4" aria-hidden="true" /></Button>
                </li>
              </ul>
            </section>
          </template>
        </template>
      </section>
    </section>

    <AtelierDisclosure
      data-machine-export
      title="机器故事包与 CLI 导出"
      class="border-t border-line pt-6"
      summary-class="text-ui font-semibold text-ink"
    >
      <template #summary-extra>
        <code v-if="result" class="shrink-0 rounded-md bg-side px-2 py-0.5 font-mono text-cap font-normal text-ink-3" :data-content-sha="result.contentSha256">SHA {{ result.contentSha256.slice(0, 10) }}…</code>
      </template>
      <section class="min-w-0 space-y-4 border-t border-line pt-4" :aria-labelledby="`${uid}-export`">
        <h3 :id="`${uid}-export`" class="text-ui font-semibold text-ink">离线导出故事包</h3>
        <div class="min-w-0 space-y-2">
          <h4 class="text-meta font-medium text-ink-2">导出包校验指纹</h4>
          <template v-if="result">
            <code class="block select-all break-all rounded-lg bg-side px-3 py-2 font-mono text-meta text-ink-2">{{ result.contentSha256 }}</code>
          </template>
          <p v-else class="text-meta text-ink-2">{{ checking ? '体检完成后显示校验指纹。' : '重新体检后生成校验指纹。' }}</p>
        </div>
        <AtelierSegmented
          v-model="commandMode"
          aria-label="导出运行方式"
          size="xs"
          :options="[
            { value: 'docker', label: 'Docker 容器（9321）' },
            { value: 'local', label: '本机源码目录' },
          ] as const"
        />
        <p class="text-ui leading-relaxed text-ink-2">{{ commandMode === 'docker'
          ? '在运行工作区的电脑上进入 Compose 目录。先执行第一行，成功生成故事包后，再执行第二行复制到本机 story-pack 文件夹。'
          : '在运行此工作区的电脑上进入 Sth 源码目录，执行以下命令，故事包将保存在 story-pack 文件夹中。' }}</p>
        <p v-if="result?.validation.errors.length" class="text-meta text-brand">体检仍有错误，请先修复再运行导出命令。</p>
        <code v-if="command" class="block select-all whitespace-pre-wrap break-all rounded-xl bg-side p-4 font-mono text-meta leading-7 text-ink-2" data-export-command>{{ command }}</code>
        <p v-else class="text-ui text-ink-2">当前作品编号无法安全用于终端命令，请重新选择作品。</p>
        <div class="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg text-ui sm:min-h-8" :disabled="!command" @click="copyCommand">
            <Transition name="icon-pop" mode="out-in">
              <Check v-if="copied" key="copied" class="size-4 text-accent-brand" aria-hidden="true" />
              <Copy v-else key="copy" class="size-4" aria-hidden="true" />
            </Transition>
            <span>复制命令</span>
          </Button>
          <p role="status" class="text-meta text-ink-2">{{ copied }}</p>
        </div>
      </section>
    </AtelierDisclosure>
    </template>
  </div>
</template>
