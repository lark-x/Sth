<script setup lang="ts">
// 新建 / 编辑 / 解散「故事团（线索堆）」弹窗：保持 Apple Atelier 纸面与细框控件风格。
import { computed, ref, watch } from 'vue'
import { ChevronDownIcon as ChevronDown, TrashIcon as Trash2 } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { describe } from '../api/invoke'
import { LIBRARY } from '../library/library'
import { createCluster, deleteCluster, reviseCluster, type ClusterDetail } from './store'

const props = defineProps<{
  open: boolean
  cluster?: ClusterDetail | null
  initialNoteId?: string
  defaultProjectId?: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [cluster: ClusterDetail]
  deleted: [clusterId: string]
}>()

const title = ref('')
const summary = ref('')
const scope = ref('')
const busy = ref(false)
const error = ref('')
const confirmDelete = ref(false)

const editing = computed(() => Boolean(props.cluster))

const scopeLabel = computed(() => {
  if (!scope.value) return '通用脑洞池（不绑作品）'
  return LIBRARY.projects.find(p => p.projectId === scope.value)?.title ?? '指定作品'
})

watch(
  () => [props.open, props.cluster?.clusterId, props.cluster?.revision] as const,
  ([open]) => {
    if (!open) return
    error.value = ''
    confirmDelete.value = false
    if (props.cluster) {
      title.value = props.cluster.title
      summary.value = props.cluster.summary
      scope.value = props.cluster.projectId ?? ''
    } else {
      title.value = ''
      summary.value = ''
      scope.value = props.defaultProjectId ?? ''
    }
  },
  { immediate: true },
)

async function submit() {
  const trimmed = title.value.trim()
  if (!trimmed || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const saved = props.cluster
      ? await reviseCluster({
          clusterId: props.cluster.clusterId,
          expectedRevision: props.cluster.revision,
          title: trimmed,
          summary: summary.value.trim(),
          projectId: scope.value ? scope.value : null,
        })
      : await createCluster({
          title: trimmed,
          summary: summary.value.trim(),
          ...(scope.value ? { projectId: scope.value } : {}),
          ...(props.initialNoteId ? { noteIds: [props.initialNoteId] } : {}),
        })
    emit('saved', saved)
    emit('update:open', false)
  } catch (err) {
    error.value = describe(err)
  } finally {
    busy.value = false
  }
}

async function confirmDissolve() {
  if (!props.cluster || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const targetId = props.cluster.clusterId
    await deleteCluster(targetId, props.cluster.revision)
    emit('deleted', targetId)
    emit('update:open', false)
  } catch (err) {
    error.value = describe(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="busy ? undefined : emit('update:open', $event)">
    <DialogContent class="max-h-[90dvh] overflow-y-auto bg-paper sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ editing ? '编辑故事团' : '新建故事团' }}</DialogTitle>
        <DialogDescription>
          把围绕同一线索、人物或场景的零散碎片聚到一起，不影响原碎片内容与入篇状态。
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <label for="cluster-title-input" class="block text-meta font-medium text-ink-2">故事团名称</label>
          <Input
            id="cluster-title-input"
            v-model="title"
            required
            maxlength="300"
            placeholder="例如：灯塔旧信线索"
            class="min-h-11 rounded-xl bg-side text-base sm:min-h-9 sm:text-ui"
          />
        </div>

        <div class="space-y-1.5">
          <label for="cluster-summary-input" class="block text-meta font-medium text-ink-2">线索说明（可选）</label>
          <Textarea
            id="cluster-summary-input"
            v-model="summary"
            rows="3"
            maxlength="4000"
            placeholder="记录这团碎片打算串起哪条线或要写什么气氛…"
            class="min-h-20 rounded-xl bg-side text-base sm:text-ui"
          />
        </div>

        <div class="space-y-1.5">
          <span class="block text-meta font-medium text-ink-2">归属范围</span>
          <DropdownMenu :modal="false">
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="outline"
                aria-label="选择故事团归属范围"
                class="min-h-11 w-full justify-between rounded-xl bg-side/60 font-normal sm:min-h-9"
              >
                <span class="truncate">{{ scopeLabel }}</span>
                <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="w-64 bg-paper">
              <DropdownMenuRadioGroup v-model="scope" aria-label="故事团归属">
                <DropdownMenuRadioItem value="">通用脑洞池（不绑作品）</DropdownMenuRadioItem>
                <DropdownMenuRadioItem v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">
                  {{ project.title }}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>

        <div v-if="editing && confirmDelete" class="space-y-2 rounded-2xl border border-brand/35 bg-side p-3.5">
          <p class="text-ui text-ink">确定解散这个故事团吗？团内的所有碎片和记录都会完整保留，不会被删除。</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" size="sm" class="min-h-11 rounded-full sm:min-h-8" :disabled="busy" @click="confirmDissolve">
              确认解散
            </Button>
            <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full sm:min-h-8" :disabled="busy" @click="confirmDelete = false">
              取消
            </Button>
          </div>
        </div>

        <DialogFooter class="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button
            v-if="editing && !confirmDelete"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-full text-brand hover:bg-sel-paper sm:min-h-8"
            :disabled="busy"
            @click="confirmDelete = true"
          >
            <Trash2 class="size-4" aria-hidden="true" />解散故事团
          </Button>
          <span v-else />
          <div class="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" class="min-h-11 rounded-full sm:min-h-9" :disabled="busy" @click="emit('update:open', false)">
              取消
            </Button>
            <Button type="submit" class="min-h-11 rounded-full px-5 sm:min-h-9" :disabled="busy || !title.trim()">
              {{ busy ? '正在保存…' : editing ? '保存故事团' : '创建故事团' }}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
