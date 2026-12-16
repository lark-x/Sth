<script setup lang="ts">
// 补充笔记列表与实体空间/势力关系编辑区块。
import { computed } from 'vue'
import { Plus } from '@lucide/vue'
import { AtelierCheckbox, AtelierSelect } from '../components/atelier'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Textarea } from '../components/ui/textarea'
import { KIND_LABEL, RELATION_LABEL, type Entity, type RelationKind } from '../entities/types'
import type { CardMediaModel } from '../projects/card-mapper'
import type { CastEditor } from './cast-store'

const props = defineProps<{
  uid: string
  editor: CastEditor
  cardModel: CardMediaModel
  dirty: boolean
  entityChoices: Entity[]
  nameOf: (id: string) => string
}>()

const relationKind = defineModel<RelationKind>('relationKind', { default: 'located_in' })
const relationTarget = defineModel<string>('relationTarget', { default: '' })

const emit = defineEmits<{
  addNote: []
  removeNote: [index: number]
  toggleWip: [note: CardMediaModel['notes'][number], checked: boolean]
  changeRelation: [action: 'add' | 'remove', toEntityId?: string, relation?: RelationKind]
  reloadRelations: [editor: CastEditor]
}>()

const relationKindOptions = computed(() =>
  Object.entries(RELATION_LABEL).map(([value, label]) => ({ value, label })),
)
const relationTargetOptions = computed(() => [
  { value: '', label: '选择目标实体' },
  ...props.entityChoices.map(item => ({
    value: item.entityId,
    label: `${item.name} · ${KIND_LABEL[item.kind]}${!item.projectId ? ' · 跨作品' : ''}`,
  })),
])
</script>

<template>
  <section class="atelier-surface-group space-y-5 p-4 sm:p-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-head font-semibold tracking-tight text-ink">补充笔记与关系</h3>
      <Button :id="`${uid}-add-note`" type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="emit('addNote')">
        <Plus class="size-4" aria-hidden="true" />记一条笔记
      </Button>
    </div>
    <p v-if="!cardModel.notes.length" class="text-ui text-ink-2">记录性格、经历、关联线索，或暂时不采用的想法。</p>
    <div v-for="(note, index) in cardModel.notes" :key="note.key" class="atelier-inset space-y-3 rounded-2xl p-4 transition focus-within:bg-paper focus-within:ring-2 focus-within:ring-ring/25">
      <div class="space-y-1">
        <label :for="`${uid}-note-${note.key}-title`" class="text-meta font-medium text-ink-2">标题</label>
        <Input :id="`${uid}-note-${note.key}-title`" v-model="note.label" :name="`note-title-${index}`" maxlength="300" placeholder="这条笔记讲什么？" class="h-11 rounded-lg bg-paper text-body sm:h-9 sm:text-ui coarse:h-11" />
      </div>
      <div class="space-y-1">
        <label :for="`${uid}-note-${note.key}-text`" class="text-meta font-medium text-ink-2">内容</label>
        <Textarea :id="`${uid}-note-${note.key}-text`" v-model="note.text" :name="`note-text-${index}`" rows="4" maxlength="100000" class="rounded-xl bg-paper text-body sm:text-ui" />
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <AtelierCheckbox
          :id="`${uid}-note-${note.key}-wip`"
          :model-value="note.isWip"
          label="标为废案（不导出）"
          @update:model-value="emit('toggleWip', note, $event)"
        />
        <Badge v-if="note.extraBlocks.length" variant="outline" class="rounded-full text-meta">含 {{ note.extraBlocks.length }} 项关联内容</Badge>
        <Button type="button" variant="ghost" class="min-h-11 min-w-11 rounded-full text-ui sm:min-h-8 sm:min-w-0" :aria-label="`移除笔记 ${note.label || index + 1}`" @click="emit('removeNote', index)">移除</Button>
      </div>
    </div>

    <div v-if="editor.kind === 'entity' && editor.id" class="space-y-4 border-t border-line pt-5">
      <h4 class="text-ui font-semibold text-ink">空间与势力关系</h4>
      <p class="text-meta text-ink-2">关系单独保存。{{ dirty ? '请先保存上方修改，再调整关系。' : '从其他设定指向这里的关系，可到对应设定中修改。' }}</p>
      <p v-if="editor.relationLoading" role="status" class="text-ui text-ink-2">正在读取关系…</p>
      <ul v-else-if="editor.relations.length" class="space-y-2">
        <li v-for="relation in editor.relations" :key="relation.relationId" class="atelier-inset flex min-w-0 items-start gap-2 rounded-2xl px-3.5 py-2">
          <div class="min-w-0 flex-1 break-words py-1.5 text-ui text-ink-2">
            <p>{{ nameOf(relation.fromEntityId) }} · {{ RELATION_LABEL[relation.relation] }} · {{ nameOf(relation.toEntityId) }}</p>
            <p v-if="relation.note" class="mt-1 text-meta">{{ relation.note }}</p>
          </div>
          <Button
            v-if="relation.fromEntityId === editor.id"
            type="button"
            variant="ghost"
            class="min-h-11 min-w-11 rounded-full text-ui sm:min-h-8 sm:min-w-0"
            :disabled="dirty || editor.write.uncertain || editor.relationPending"
            :aria-label="`移除${RELATION_LABEL[relation.relation]}${nameOf(relation.toEntityId)}的关系`"
            @click="emit('changeRelation', 'remove', relation.toEntityId, relation.relation)"
          >
            移除
          </Button>
        </li>
      </ul>
      <p v-else class="text-ui text-ink-2">还没有关系。</p>
      <div class="flex flex-wrap items-end gap-3">
        <div class="min-w-0 flex-1 space-y-1.5">
          <label :for="`${uid}-relation-kind`" class="text-ui text-ink-2">关系类型</label>
          <AtelierSelect
            :id="`${uid}-relation-kind`"
            :model-value="relationKind"
            :options="relationKindOptions"
            aria-label="关系类型"
            :disabled="dirty || editor.write.uncertain || editor.relationPending"
            @update:model-value="relationKind = $event as RelationKind"
          />
        </div>
        <div class="min-w-0 flex-1 basis-40 space-y-1.5">
          <label :for="`${uid}-relation-target`" class="text-ui text-ink-2">目标实体</label>
          <AtelierSelect
            :id="`${uid}-relation-target`"
            v-model="relationTarget"
            :options="relationTargetOptions"
            placeholder="选择目标实体"
            aria-label="目标实体"
            :disabled="dirty || editor.write.uncertain || editor.relationPending"
          />
        </div>
        <Button type="button" variant="outline" class="min-h-11 rounded-lg text-ui sm:min-h-8" :disabled="dirty || editor.write.uncertain || editor.relationPending || !relationTarget" @click="emit('changeRelation', 'add')">
          添加关系
        </Button>
      </div>
      <p v-if="editor.relationError" role="alert" class="text-ui text-brand">{{ editor.relationError }}</p>
      <Button v-if="editor.relationPending" type="button" variant="outline" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="emit('changeRelation', 'add')">核对上次关系操作</Button>
      <Button v-else-if="editor.relationError" type="button" variant="ghost" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="emit('reloadRelations', editor)">重新读取关系</Button>
    </div>
    <p v-else-if="editor.kind === 'entity'" class="text-meta text-ink-2">保存这项设定后，可添加空间与势力关系。</p>
  </section>
</template>
