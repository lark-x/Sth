<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AtelierDisclosure, AtelierSelect } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { describe, invoke } from '../api/invoke'
import { all } from '../api/paginate'
import { RELATION_LABEL, type Relation } from '../entities/types'
import type { ProjectInventory } from '../api/provenance-types'
import type { Scene } from '../../src/story/contracts'

type Kind = 'character' | 'entity'
type Node = { id: string, kind: Kind, name: string }
const props = defineProps<{ projectId: string, nodes: Node[], selected?: string }>()
const emit = defineEmits<{ select: [kind: Kind, id: string] }>()
const open = ref(false)
const selected = ref('')
const nodeOptions = computed(() =>
  props.nodes.map(n => ({ value: n.id, label: `${n.name} · ${n.kind === 'character' ? '人物' : '设定'}` })),
)
const loading = ref(false)
const error = ref('')
const scenes = ref<{ title: string, ids: string[] }[]>([])
const relations = ref<Relation[]>([])
let seq = 0
const center = computed(() => props.nodes.find(n => n.id === selected.value))
const edges = computed(() => {
  const id = selected.value
  const result = []
  for (const node of props.nodes) {
    if (node.id === id) continue
    const shared = scenes.value.filter(s => s.ids.includes(id) && s.ids.includes(node.id))
    const labels = relations.value.flatMap(r => {
      if (r.fromEntityId === id && r.toEntityId === node.id) return [RELATION_LABEL[r.relation] + ' →']
      if (r.toEntityId === id && r.fromEntityId === node.id) return ['← ' + RELATION_LABEL[r.relation]]
      return []
    })
    if (shared.length || labels.length) result.push({ node, shared, labels })
  }
  return result
})
watch(open, async visible => {
  const ticket = ++seq
  if (!visible) return
  const projectId = props.projectId
  selected.value = props.nodes.find(n => n.id === props.selected)?.id ?? props.nodes[0]?.id ?? ''
  loading.value = true; error.value = ''; scenes.value = []; relations.value = []
  try {
    const inventory = await invoke<ProjectInventory>('project.inventory', { projectId })
    const queue = inventory.chapters.flatMap(c => c.scenes.map(s => async () => {
      const scene = await invoke<Scene>('scene.read', { sceneId: s.sceneId })
      if (ticket === seq && scene.placement?.projectId === projectId) scenes.value.push({
        title: c.title + ' · ' + scene.title,
        ids: [...scene.characters.map(x => x.characterId), ...(scene.entities ?? []).map(x => x.entityId)],
      })
    }))
    for (const entity of props.nodes.filter(n => n.kind === 'entity')) queue.push(async () => {
      const rows = await all<Relation>('entity.relation.list', { entityId: entity.id, direction: 'outgoing' })
      if (ticket === seq) relations.value.push(...rows)
    })
    async function worker() {
      while (ticket === seq && queue.length) {
        try { await queue.shift()!() }
        catch (e) { if (ticket === seq) error.value = '部分关系未能读取。' + describe(e) }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  } catch (e) { if (ticket === seq) error.value = describe(e) }
  finally { if (ticket === seq) loading.value = false }
})
</script>
<template>
  <Dialog v-model:open="open">
    <DialogTrigger as-child><Button size="sm" variant="outline" :disabled="!nodes.length">关系图</Button></DialogTrigger>
    <DialogContent class="max-h-[88dvh] overflow-y-auto bg-paper sm:max-w-2xl">
      <DialogTitle>人物与地点关系图</DialogTitle>
      <DialogDescription>选择中心人物或设定。箭头表示已保存的关系，同场仅表示出现在同一幕。</DialogDescription>
      <AtelierSelect v-model="selected" :options="nodeOptions" aria-label="关系图中心" />
      <p v-if="loading" role="status" class="text-ui">正在整理关系…</p>
      <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>
      <div v-if="center && edges.length" class="grid min-w-0 grid-cols-[30%_1fr] items-center">
        <div class="break-words rounded-md bg-ink p-3 text-center text-ui text-paper">{{ center.name }}</div>
        <ul class="ml-3 min-w-0 border-l border-input">
          <li v-for="{node,shared,labels} in edges" :key="node.id" class="relative py-2 pl-4 before:absolute before:top-1/2 before:left-0 before:w-4 before:border-t before:border-input">
            <div class="rounded-md border border-line p-3">
              <Button size="sm" variant="link" class="h-auto max-w-full whitespace-normal px-0 break-words" @click="open = false; emit('select', node.kind, node.id)">{{ node.name }}</Button>
              <p v-if="labels.length" class="text-ui">{{ labels.join(' · ') }}</p>
              <AtelierDisclosure v-if="shared.length" :title="`同场 ${shared.length} 幕`" summary-class="min-h-8 py-1 text-meta font-medium text-ink-2">
                <p v-for="(s,i) in shared" :key="i" class="text-meta text-ink-2">{{ s.title }}</p>
              </AtelierDisclosure>
            </div>
          </li>
        </ul>
      </div>
      <p v-else-if="!loading && !error" class="text-ui text-ink-2">当前名单中还没有与此项关联的设定或同场记录。</p>
    </DialogContent>
  </Dialog>
</template>
