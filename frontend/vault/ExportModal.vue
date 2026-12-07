<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ArrowRight, Check, Copy, RefreshCw } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog'
import { formatPackDiagnostic } from '../lib/humanize'
import { checkPack, PROJECTS } from '../settings/projects'
import type { Diagnostic } from '../settings/project-types'
import type { VaultSection } from './types'

const props = defineProps<{ open: boolean; projectId: string; projectTitle?: string }>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  jumpSection: [section: VaultSection, resourceId?: string]
}>()
const uid = useId()
const result = computed(() => PROJECTS.checks[props.projectId])
const checking = computed(() => !!PROJECTS.checking[props.projectId])
const checkError = computed(() => PROJECTS.checkError[props.projectId])
const commandMode = ref<'docker' | 'local'>('docker')
const copied = ref('')
let copySequence = 0
let jumping = false
const counts = {
  chapters: '章节', adoptedScenes: '已定稿场景', characters: '角色', entities: '地点与设定',
  confirmedDecisions: '已确认设定', facts: '世界事实', assets: '素材',
} as const

watch(() => [props.open, props.projectId] as const, ([open, projectId]) => {
  copied.value = ''; copySequence++
  if (open) { jumping = false; if (projectId) void checkPack(projectId) }
}, { immediate: true })
watch(commandMode, () => { copied.value = ''; copySequence++ }, { flush: 'sync' })
onBeforeUnmount(() => { copySequence++ })

function diagnosticSection(diagnostic: Diagnostic): VaultSection {
  if (diagnostic.code === 'unresolved_open_questions') return 'canon'
  if (diagnostic.code.startsWith('character_missing_')) return 'characters'
  if (diagnostic.code === 'missing_entity_slug') return 'entities'
  if (diagnostic.code === 'scene_missing_adopted_draft') return 'story'
  if (['missing_asset', 'invalid_master_asset_kind'].includes(diagnostic.code)) return 'gallery'
  if (['missing_style_bible', 'missing_project_slug'].includes(diagnostic.code)) return 'overview'
  switch (diagnostic.resourceKind) {
    case 'character': return 'characters'
    case 'entity': return 'entities'
    case 'chapter': case 'scene': case 'draft': case 'branch': case 'event': case 'narrative': return 'story'
    case 'decision': case 'fact': case 'judgment': case 'openQuestion': case 'question': return 'canon'
    case 'asset': return 'gallery'
    default: return 'overview'
  }
}
const diagnosticGroups = computed(() => (['errors', 'warnings'] as const).map(kind => ({
  kind, label: kind === 'errors' ? '需要修复' : '建议补充',
  items: (result.value?.validation[kind] ?? []).map(diagnostic => {
    const formatted = formatPackDiagnostic(diagnostic, { projectId: props.projectId })
    // Unknown diagnostics can contain server paths and identifiers; keep those out of author copy.
    return { diagnostic, ...formatted, detail: formatted.title === '导出检查发现问题'
      ? '相关内容暂未通过检查，请补充后重新体检。' : formatted.detail }
  }),
})))
function repair(diagnostic: Diagnostic) {
  jumping = true
  emit('update:open', false)
  emit('jumpSection', diagnosticSection(diagnostic), diagnostic.resourceId)
}
function closeAutoFocus(event: Event) { if (jumping) event.preventDefault() }
const command = computed(() => {
  // Match ExportStep's shell-safe project validation exactly.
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
    if (sequence === copySequence) copied.value = '剪贴板不可用，请选中命令手动复制。'
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-w-2xl max-h-[85vh] overflow-y-auto overscroll-contain bg-paper border-line sm:max-w-2xl" :show-close-button="false" data-vault-export-modal @close-auto-focus="closeAutoFocus">
      <DialogHeader class="min-w-0 text-left">
        <DialogTitle class="break-words text-head text-ink">检查与导出</DialogTitle>
        <DialogDescription class="break-words text-ui text-ink-2">{{ projectTitle || '当前作品' }} · 检查已保存的故事与素材，准备导出。</DialogDescription>
      </DialogHeader>

      <section class="min-w-0 space-y-4" :aria-labelledby="`${uid}-counts`" :aria-busy="checking">
        <h3 :id="`${uid}-counts`" class="text-ui font-semibold text-ink">发布就绪统计</h3>
        <p v-if="checking" role="status" class="text-ui text-ink-2">正在检查作品、稿件和素材…</p>
        <p v-else-if="checkError" role="alert" class="text-ui text-brand">体检未完成，请检查工作区连接后重新体检。</p>
        <p v-else-if="!projectId" class="text-ui text-ink-2">选择作品后即可体检。</p>
        <dl class="grid grid-cols-2 gap-x-5 gap-y-4 rounded-lg border border-line bg-side p-4 sm:grid-cols-4" data-pack-result>
          <div v-for="(label, key) in counts" :key="key" :data-pack-count="key" class="min-w-0 space-y-1">
            <dt class="text-meta text-ink-2">{{ label }}</dt>
            <dd class="text-head font-medium tabular-nums text-ink">{{ result ? result.counts[key] : '—' }}</dd>
          </div>
        </dl>
      </section>

      <section class="min-w-0 space-y-4 border-t border-line pt-5" :aria-labelledby="`${uid}-diagnostics`" :aria-busy="checking">
        <h3 :id="`${uid}-diagnostics`" class="text-ui font-semibold text-ink">体检诊断</h3>
        <p v-if="!result" class="text-ui text-ink-2">体检完成后，这里会列出需要补充的内容。</p>
        <template v-else>
          <div v-if="!result.validation.errors.length && !result.validation.warnings.length" role="status" class="flex items-start gap-2 rounded-lg border border-line bg-side p-4 text-ui text-ink">
            <Check class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>体检全部通过，已达到导出标准</p>
          </div>
          <template v-for="group in diagnosticGroups" :key="group.kind">
            <div v-if="group.items.length" class="space-y-3" :data-diagnostics="group.kind">
              <h4 class="flex items-center gap-2 text-ui font-medium" :class="group.kind === 'errors' ? 'text-brand' : 'text-ink'">
                {{ group.label }}<Badge variant="outline" class="border-line text-meta text-ink-2">{{ group.items.length }}</Badge>
              </h4>
              <ul role="list" class="divide-y divide-line">
                <li v-for="(item, index) in group.items" :key="index" class="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div class="min-w-0 flex-1 basis-48 space-y-1">
                    <h5 class="text-ui font-medium text-ink">{{ item.title }}</h5>
                    <p class="break-words text-ui leading-relaxed text-ink-2">{{ item.detail }}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" class="min-h-11 text-ui" :aria-label="`去补充：${item.title}`" @click="repair(item.diagnostic)">去补充<ArrowRight class="size-4" aria-hidden="true" /></Button>
                </li>
              </ul>
            </div>
          </template>
        </template>
      </section>

      <section class="min-w-0 space-y-4 border-t border-line pt-5" :aria-labelledby="`${uid}-command`">
        <h3 :id="`${uid}-command`" class="text-ui font-semibold text-ink">导出命令</h3>
        <div class="flex flex-wrap gap-2" role="group" aria-label="导出运行方式">
          <Button type="button" :variant="commandMode === 'docker' ? 'default' : 'outline'" size="sm" class="min-h-11 text-ui" :aria-pressed="commandMode === 'docker'" @click="commandMode = 'docker'">Docker 容器（9321）</Button>
          <Button type="button" :variant="commandMode === 'local' ? 'default' : 'outline'" size="sm" class="min-h-11 text-ui" :aria-pressed="commandMode === 'local'" @click="commandMode = 'local'">本机源码目录</Button>
        </div>
        <p class="text-ui leading-relaxed text-ink-2">{{ commandMode === 'docker' ? '在工作区的 Compose 目录中执行第一行，成功后执行第二行，将故事包复制到本机。' : '在运行工作区的 Sth 源码目录中执行，故事包会保存在 story-pack 文件夹。' }}</p>
        <p v-if="result?.validation.errors.length" class="text-meta text-brand">请先修复体检错误，再执行导出。</p>
        <code v-if="command" class="block select-all whitespace-pre-wrap break-all rounded-lg border border-line bg-side p-4 font-mono text-meta leading-relaxed text-ink" data-export-command>{{ command }}</code>
        <p v-else class="text-ui text-ink-2">请重新选择作品后生成导出命令。</p>
        <div class="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" class="min-h-11 text-ui" :disabled="!command" @click="copyCommand"><Copy class="size-4" aria-hidden="true" />复制命令</Button>
          <Button type="button" variant="ghost" size="sm" class="min-h-11 text-ui" :disabled="checking || !projectId" @click="checkPack(projectId)"><RefreshCw class="size-4" :class="{ 'animate-spin motion-reduce:animate-none': checking }" aria-hidden="true" />{{ checking ? '正在体检…' : '重新体检' }}</Button>
          <p role="status" class="text-meta text-ink-2">{{ copied }}</p>
        </div>
      </section>
      <div class="flex justify-end border-t border-line pt-4">
        <Button type="button" variant="ghost" class="min-h-11 text-ui" @click="emit('update:open', false)">关闭</Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
