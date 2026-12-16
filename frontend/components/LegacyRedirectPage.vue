<script setup lang="ts">
// 历史单资源 URL 兼容层：若可归属作品且非历史修订，自动跳到作品页对应标签；否则呈献清晰只读归档页或受控 404。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError, callOperation, describe } from '../api/invoke'
import DocumentExport from '../export/DocumentExport.vue'
import { Button } from '@/components/ui/button'
import { useRouter } from '../navigation/context'
import { workbenchHref, type LegacyResourceKind, type WorkbenchStep } from '../router'
import type { DocumentTarget } from '../export/store'

const props = defineProps<{ kind: LegacyResourceKind; id: string; revision?: number }>()
const { navigate, replace: replaceRoute } = useRouter()

const kindLabel: Record<LegacyResourceKind, string> = {
  chapter: '章节',
  scene: '场景',
  draft: '候选稿',
  character: '人物',
  entity: '地点与设定',
  source: '参考资料',
  judgment: '判断',
  event: '事件',
  narrative: '讲述',
  branch: '故事分支',
  media: '生成图片',
  composition: '画面构图',
  template: '写作模板',
  requirement: '写作要求',
  plan: '生成方案',
}

interface ArchiveView {
  title: string
  revision?: number
  subtitle?: string
  body?: string
  imageHref?: string
  projectIds?: string[]
  exportTarget?: DocumentTarget
  entries?: { label: string; text: string }[]
}

const state = ref<'loading' | 'ready' | 'missing' | 'error'>('loading')
const errorText = ref('')
const archive = ref<ArchiveView | null>(null)
let ticket = 0
let disposed = false

function toArchiveEntries(entries: Array<{ label: string; blocks: Array<{ type: string; text?: string }> }>) {
  return entries
    .map(entry => ({
      label: entry.label || '条目',
      text: entry.blocks
        .filter(b => b.type === 'text' && b.text)
        .map(b => b.text!)
        .join('\n'),
    }))
    .filter(item => item.text)
}

const RESOLVABLE_KINDS = new Set<LegacyResourceKind>([
  'chapter', 'scene', 'draft', 'character', 'entity', 'judgment', 'media', 'composition',
])

async function resolveTarget() {
  const mine = ++ticket
  archive.value = null
  errorText.value = ''

  if (props.revision === -1) {
    state.value = 'missing'
    errorText.value = '地址里的修订号无效。'
    return
  }

  state.value = 'loading'
  const rev = props.revision
  const jump = (projectId: string, step: WorkbenchStep, target?: { resourceKind?: string; resourceId?: string }) => {
    if (disposed || mine !== ticket) return
    replaceRoute(workbenchHref(projectId, step, target))
  }

  try {
    if (rev === undefined && RESOLVABLE_KINDS.has(props.kind)) {
      try {
        const fast = await callOperation('navigation.resolve', { path: `${location.pathname}${location.search}` })
        if (disposed || mine !== ticket) return
        if (fast.resolved && fast.targetUrl) {
          replaceRoute(fast.targetUrl)
          return
        }
      } catch {
        /* Fall back to resource-specific read handlers if fast resolve is unavailable. */
      }
    }
    switch (props.kind) {
      case 'chapter': {
        const res = await callOperation('chapter.read', { chapterId: props.id })
        if (res.projectId) { jump(res.projectId, 'story', { resourceKind: 'chapter', resourceId: res.chapterId }); return }
        archive.value = { title: res.title, revision: res.revision, subtitle: `共 ${res.sceneCount} 幕` }
        break
      }
      case 'scene': {
        const res = await callOperation('scene.read', { sceneId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        if (res.placement?.projectId && rev === undefined) {
          jump(res.placement.projectId, 'story', { resourceKind: 'scene', resourceId: res.sceneId })
          return
        }
        archive.value = {
          title: res.title,
          subtitle: [res.time, res.place].filter(Boolean).join(' · ') || '未归属作品的场景',
          body: res.adopted?.body || '尚未采用正文。',
          exportTarget: res.adopted
            ? { target: 'document', kind: 'draft', id: res.adopted.draftId, revision: res.adopted.revision }
            : undefined,
        }
        break
      }
      case 'draft': {
        const res = await callOperation('draft.read', { draftId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        if (rev === undefined) {
          try {
            const scene = await callOperation('scene.read', { sceneId: res.sceneId })
            if (scene.placement?.projectId) {
              jump(scene.placement.projectId, 'story', { resourceKind: 'draft', resourceId: res.draftId })
              return
            }
          } catch { /* Fall back to standalone archive view if parent scene cannot be read. */ }
        }
        archive.value = {
          title: res.title,
          revision: res.revision,
          body: res.body,
          exportTarget: { target: 'document', kind: 'draft', id: res.draftId, revision: res.revision },
        }
        break
      }
      case 'character': {
        const res = await callOperation('character.read', { characterId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        if (res.projectId && rev === undefined) {
          jump(res.projectId, 'cast', { resourceKind: 'character', resourceId: res.characterId })
          return
        }
        archive.value = {
          title: res.name,
          revision: res.revision,
          subtitle: res.description || '跨作品或历史人物档案',
          body: res.persona,
          entries: toArchiveEntries(res.entries),
        }
        break
      }
      case 'entity': {
        const res = await callOperation('entity.read', { entityId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        if (res.projectId && rev === undefined) {
          jump(res.projectId, 'cast', { resourceKind: 'entity', resourceId: res.entityId })
          return
        }
        archive.value = {
          title: res.name,
          revision: res.revision,
          subtitle: res.kind,
          body: res.summary,
          entries: toArchiveEntries(res.entries),
        }
        break
      }
      case 'source': {
        const res = await callOperation('source.read', { sourceId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = {
          title: res.title,
          revision: res.revision,
          subtitle: res.origin ? `${res.kind} · ${res.origin}` : res.kind,
          body: res.body,
          projectIds: res.projectIds,
          exportTarget: { target: 'document', kind: 'source', id: res.sourceId, revision: res.revision },
        }
        break
      }
      case 'judgment': {
        const res = await callOperation('judgment.read', { judgmentId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        if (res.projectId && rev === undefined) {
          jump(res.projectId, 'canon', { resourceKind: 'judgment', resourceId: res.judgmentId })
          return
        }
        archive.value = {
          title: res.title,
          revision: res.revision,
          subtitle: res.scope,
          body: res.statement,
          exportTarget: { target: 'document', kind: 'judgment', id: res.judgmentId, revision: res.revision },
        }
        break
      }
      case 'event': {
        const res = await callOperation('event.read', { eventId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = { title: res.title, revision: res.revision, body: res.summary }
        break
      }
      case 'narrative': {
        const res = await callOperation('narrative.read', { narrativeId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = { title: res.title, revision: res.revision, subtitle: `场景 ${res.sceneId}` }
        break
      }
      case 'branch': {
        const res = await callOperation('branch.read', { branchId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = { title: res.name, revision: res.revision, body: res.divergence }
        break
      }
      case 'media': {
        const res = await callOperation('media.read', { mediaId: props.id })
        if (res.projectId) { jump(res.projectId, 'gallery'); return }
        archive.value = { title: res.title, imageHref: res.contentHref }
        break
      }
      case 'composition': {
        const res = await callOperation('composition.read', { compositionId: props.id })
        if (res.projectId) { jump(res.projectId, 'story', { resourceKind: 'scene', resourceId: res.scene.sceneId }); return }
        archive.value = { title: `${res.scene.title} · 构图`, subtitle: `${res.candidates.length} 个候选` }
        break
      }
      case 'template': {
        const res = await callOperation('templates.get', { templateId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = { title: res.title, revision: res.revision, subtitle: res.kind }
        break
      }
      case 'requirement': {
        const res = await callOperation('writing.requirements.get', { requirementId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = {
          title: res.title,
          revision: res.revision,
          subtitle: [res.viewpoint, res.tone].filter(Boolean).join(' · '),
          body: res.constraints?.join('\n'),
        }
        break
      }
      case 'plan': {
        const res = await callOperation('generation.plans.get', { planId: props.id, ...(rev !== undefined ? { revision: rev } : {}) })
        archive.value = { title: res.title, revision: res.revision, subtitle: `${res.provider} · ${res.model}` }
        break
      }
    }
    if (disposed || mine !== ticket) return
    state.value = 'ready'
  } catch (error) {
    if (disposed || mine !== ticket) return
    if (error instanceof ApiError && error.kind === 'missing') {
      state.value = 'missing'
      errorText.value = `找不到这个${kindLabel[props.kind]}或指定修订。`
    } else {
      state.value = 'error'
      errorText.value = describe(error)
    }
  }
}

watch(() => [props.kind, props.id, props.revision], () => { void resolveTarget() }, { immediate: true })
onBeforeUnmount(() => {
  disposed = true
  ticket++
})

const titleHeading = computed(() => archive.value?.title || kindLabel[props.kind])
</script>

<template>
  <main data-legacy-archive class="min-h-0 flex-1 overflow-y-auto bg-paper text-ink">
    <div class="mx-auto max-w-[44em] space-y-6 px-5 py-8 sm:px-10">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
        <div class="space-y-1">
          <span class="rounded-full bg-chip px-2.5 py-0.5 text-meta text-ink-2">{{ kindLabel[props.kind] }}</span>
          <h1 class="text-head font-semibold text-ink sm:text-title">{{ titleHeading }}</h1>
          <p v-if="archive?.revision !== undefined || archive?.subtitle" class="text-meta text-ink-3">
            <span v-if="archive?.revision !== undefined">修订 {{ archive.revision }}</span>
            <span v-if="archive?.revision !== undefined && archive?.subtitle"> · </span>
            <span v-if="archive?.subtitle">{{ archive.subtitle }}</span>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <DocumentExport v-if="archive?.exportTarget" :target="archive.exportTarget" />
          <Button type="button" variant="outline" class="min-h-11 sm:min-h-9" @click="navigate('/')">返回首页</Button>
        </div>
      </div>

      <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>

      <div v-else-if="state === 'missing'" class="space-y-4 rounded-lg border border-line bg-paper p-5">
        <h2 class="text-head font-semibold text-ink">内容不存在或已移除</h2>
        <p class="text-ui text-ink-2">{{ errorText }}</p>
      </div>

      <div v-else-if="state === 'error'" role="alert" class="space-y-3 rounded-lg border border-line p-5">
        <p class="text-ui text-brand">{{ errorText }}</p>
        <Button type="button" variant="outline" @click="resolveTarget()">重试</Button>
      </div>

      <template v-else-if="archive">
        <img v-if="archive.imageHref" :src="archive.imageHref" :alt="archive.title" class="max-h-96 rounded-md bg-side object-contain" />
        <p v-if="archive.body" class="whitespace-pre-wrap break-words text-body leading-[1.9] text-ink">{{ archive.body }}</p>
        <div v-if="archive.entries?.length" class="space-y-4 border-t border-line pt-4">
          <section v-for="(entry, i) in archive.entries" :key="i" class="space-y-1 rounded-md border border-line bg-side/40 p-4">
            <h2 class="text-ui font-semibold text-ink">{{ entry.label }}</h2>
            <p class="whitespace-pre-wrap break-words text-ui text-ink-2">{{ entry.text }}</p>
          </section>
        </div>
        <div v-if="archive.projectIds?.length" class="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <span class="text-meta text-ink-3">关联作品：</span>
          <Button v-for="pid in archive.projectIds" :key="pid" type="button" variant="outline" size="sm" @click="navigate(workbenchHref(pid, 'world'))">
            打开作品 {{ pid }}
          </Button>
        </div>
      </template>
    </div>
  </main>
</template>
