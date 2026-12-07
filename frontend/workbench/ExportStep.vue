<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ArrowRight, Check, Circle, Copy } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { formatPackDiagnostic } from '../lib/humanize'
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
const commandMode = ref<'docker' | 'local'>('docker')
const copied = ref('')
let copySequence = 0
const counts = {
  chapters: '章节', adoptedScenes: '已定稿场景', characters: '角色', entities: '设定实体',
  confirmedDecisions: '已确认决定', facts: '故事事实', assets: '素材',
} as const

watch(() => props.projectId, id => {
  copied.value = ''
  copySequence++
  if (id) void checkPack(id)
}, { immediate: true, flush: 'sync' })
watch(commandMode, () => { copied.value = ''; copySequence++ }, { flush: 'sync' })
onBeforeUnmount(() => { copySequence++ })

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
const command = computed(() => {
  // Deep-link input must not become executable shell syntax (PowerShell, cmd, or POSIX).
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(props.projectId)) return ''
  const args = `--project "${props.projectId}" --out ${commandMode.value === 'docker' ? '/tmp/story-pack' : '"./story-pack"'} --strict --deterministic`
  return commandMode.value === 'docker'
    ? `docker compose exec -T web node scripts/export-pack.ts ${args}\ndocker compose cp web:/tmp/story-pack ./story-pack`
    : `npm run export:pack -- ${args}`
})
async function copyCommand() {
  const text = command.value, sequence = ++copySequence
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    if (sequence === copySequence) copied.value = '已复制'
  } catch {
    if (sequence === copySequence) copied.value = '剪贴板不可用，请选择上方命令手动复制。'
  }
}
</script>

<template>
  <div class="min-w-0 space-y-6" data-export-step>
    <section class="min-w-0 space-y-5 rounded-lg border border-line bg-paper p-5" :aria-labelledby="`${uid}-heading`" :aria-busy="checking">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <h2 :id="`${uid}-heading`" class="text-head font-semibold text-ink">⑤ 检查与导出</h2>
        <Button type="button" variant="default" class="text-ui" :disabled="checking || !projectId" @click="checkPack(projectId)">{{ checking ? '正在体检…' : '重新体检' }}</Button>
      </header>
      <div class="space-y-2">
        <h3 class="text-ui font-semibold text-ink">发布就绪总览</h3>
        <p class="text-ui leading-relaxed text-ink-2">按已保存的故事与素材检查。点击任一项，继续在当前作品中补全内容。</p>
        <p v-if="checking" role="status" class="text-ui text-ink-2">正在检查作品、稿件和素材…</p>
        <p v-else-if="checkError" role="alert" class="text-ui text-brand">{{ checkError }} 可点击「重新体检」再试。</p>
        <p v-else-if="!projectId" role="alert" class="text-ui text-brand">尚未选择作品。</p>
      </div>
      <div v-if="hasLocalChanges" class="space-y-2">
        <p class="text-meta text-brand">世界与画风还有未保存或待确认的改动；本次体检只包含已保存内容。</p>
        <Button type="button" variant="outline" size="sm" class="text-ui" @click="emit('goStep', 'world')">返回保存修改</Button>
      </div>
      <ul role="list" aria-label="发布就绪清单" class="divide-y divide-line">
        <li v-for="item in readiness" :key="item.key">
          <Button type="button" variant="ghost" class="h-auto min-h-11 w-full justify-start gap-3 whitespace-normal px-2 py-3 text-left text-ui" @click="emit('goStep', item.step, item.target)">
            <Check v-if="item.complete" class="size-4 text-ink-2" aria-hidden="true" />
            <Circle v-else class="size-4 text-ink-2" aria-hidden="true" />
            <span class="min-w-0 flex-1 break-words">{{ item.label }}</span>
            <span class="shrink-0 text-meta text-ink-2">{{ readinessLabel(item.complete) }}</span>
            <ArrowRight class="size-4 text-ink-2" aria-hidden="true" />
          </Button>
        </li>
      </ul>
      <dl class="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-line pt-5 sm:grid-cols-4" aria-label="故事包内容统计" data-pack-result>
        <div v-for="(label, key) in counts" :key="key" :data-pack-count="key" class="min-w-0 space-y-1">
          <dt class="text-meta text-ink-2">{{ label }}</dt>
          <dd class="text-head font-medium tabular-nums text-ink">{{ result ? result.counts[key] : '—' }}<span v-if="!result" class="sr-only">尚无体检结果</span></dd>
        </div>
      </dl>
    </section>

    <section class="min-w-0 space-y-5 rounded-lg border border-line bg-paper p-5" :aria-labelledby="`${uid}-diagnostics`" :aria-busy="checking">
      <h3 :id="`${uid}-diagnostics`" class="text-head font-medium text-ink">体检诊断与一键修复</h3>
      <p v-if="checking" class="text-ui text-ink-2">正在核对诊断项…</p>
      <p v-else-if="!result" class="text-ui text-ink-2">{{ checkError ? '本次体检未完成，重新体检后显示诊断。' : '体检完成后，这里会列出需要补充的内容。' }}</p>
      <template v-else>
        <div v-if="!result.validation.errors.length && !result.validation.warnings.length" role="status" class="flex items-start gap-3 rounded-md bg-side p-4 text-ui leading-relaxed text-ink-2">
          <Check class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>体检全部通过，已达到导出标准。</p>
        </div>
        <p v-else role="status" class="text-ui text-ink-2">{{ result.validation.errors.length }} 项需要修复，{{ result.validation.warnings.length }} 项建议补充。点击「去补充」即可定位到对应步骤。</p>
        <template v-for="group in diagnosticGroups" :key="group.kind">
          <section v-if="group.items.length" class="space-y-3" :data-diagnostics="group.kind">
            <h4 class="text-ui font-semibold" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ group.label }}</h4>
            <ul role="list" class="divide-y divide-line">
              <li v-for="(item, index) in group.items" :key="`${item.diagnostic.code}:${item.diagnostic.resourceId ?? ''}:${index}`" class="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
                <div class="min-w-0 flex-1 basis-48 space-y-1.5">
                  <h5 class="break-words text-ui font-medium" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">{{ item.title }}</h5>
                  <p class="whitespace-pre-wrap break-words text-ui leading-relaxed text-ink-2">{{ item.detail }}</p>
                </div>
                <Button type="button" variant="outline" class="text-ui" :aria-label="`去补充：${item.title}`" @click="repair(item.diagnostic)">去补充<ArrowRight class="size-4" aria-hidden="true" /></Button>
              </li>
            </ul>
          </section>
        </template>
      </template>
    </section>

    <section class="min-w-0 space-y-4 rounded-lg border border-line bg-paper p-5" :aria-labelledby="`${uid}-export`">
      <h3 :id="`${uid}-export`" class="text-head font-medium text-ink">离线导出故事包</h3>
      <div class="min-w-0 space-y-2">
        <h4 class="text-ui font-medium text-ink-2">导出包校验指纹</h4>
        <template v-if="result">
          <code class="block break-all font-mono text-meta text-ink-2" :data-content-sha="result.contentSha256">{{ result.contentSha256.slice(0, 16) }}…{{ result.contentSha256.slice(-8) }}</code>
          <details>
            <summary class="cursor-pointer rounded-sm py-3 text-meta text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45">查看完整校验指纹</summary>
            <code class="mt-2 block select-all break-all font-mono text-meta text-ink-2">{{ result.contentSha256 }}</code>
          </details>
        </template>
        <p v-else class="text-meta text-ink-2">{{ checking ? '体检完成后显示校验指纹。' : '重新体检后生成校验指纹。' }}</p>
      </div>
      <div class="flex flex-wrap gap-2" role="group" aria-label="导出运行方式">
        <Button type="button" :variant="commandMode === 'docker' ? 'default' : 'outline'" class="text-ui" :aria-pressed="commandMode === 'docker'" @click="commandMode = 'docker'">Docker 容器（9321）</Button>
        <Button type="button" :variant="commandMode === 'local' ? 'default' : 'outline'" class="text-ui" :aria-pressed="commandMode === 'local'" @click="commandMode = 'local'">本机源码目录</Button>
      </div>
      <p class="text-ui leading-relaxed text-ink-2">{{ commandMode === 'docker'
        ? '在运行工作区的电脑上进入 Compose 目录。先执行第一行，成功生成故事包后，再执行第二行复制到本机 story-pack 文件夹。'
        : '在运行此工作区的电脑上进入 Sth 源码目录，执行以下命令，故事包将保存在 story-pack 文件夹中。' }}</p>
      <p v-if="result?.validation.errors.length" class="text-meta text-brand">体检仍有错误，请先修复再运行导出命令。</p>
      <code v-if="command" class="block select-all whitespace-pre-wrap break-all rounded-md bg-side p-4 font-mono text-meta leading-7 text-ink-2" data-export-command>{{ command }}</code>
      <p v-else class="text-ui text-ink-2">当前作品编号无法安全用于终端命令，请重新选择作品。</p>
      <div class="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" class="text-ui" :disabled="!command" @click="copyCommand"><Copy class="size-4" aria-hidden="true" />复制命令</Button>
        <p role="status" class="text-meta text-ink-2">{{ copied }}</p>
      </div>
    </section>
  </div>
</template>
