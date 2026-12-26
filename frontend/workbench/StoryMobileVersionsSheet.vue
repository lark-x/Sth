<script setup lang="ts">
import { CheckIcon as Check, ViewColumnsIcon as Columns2, XMarkIcon as X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { AtelierSegmented } from '../components/atelier'
import { useSheetDrag } from '../lib/sheet-drag'
import LastEditor from '../writing/LastEditor.vue'
import ActivityDialog from './ActivityDialog.vue'
import type { StoryBuffer, StoryScene } from './story-store'

defineProps<{
  open: boolean
  projectId: string
  scene: StoryScene
  buffer: StoryBuffer
  adopted: boolean
  adoptedLabel: string
  clean: boolean
  versionOptions: { value: string; label: string; badge?: string }[]
  compare: boolean
  locked: boolean
  preparing: boolean
}>()

const emit = defineEmits<{
  close: []
  switchVersion: [key: string]
  retryVersions: []
  openAdoption: []
  toggleCompare: []
  save: []
}>()

const mobileSheetDrag = useSheetDrag({ onClose: () => emit('close') })
</script>

<template>
  <Transition name="view-fade">
    <button
      v-if="open"
      type="button"
      aria-label="关闭版本与操作"
      class="absolute inset-0 z-30 bg-scrim backdrop-blur-xs"
      @click="emit('close')"
    />
  </Transition>
  <Transition name="sheet-up">
    <div
      v-if="open"
      role="dialog"
      aria-modal="true"
      aria-label="版本与操作"
      class="atelier-drawer absolute inset-x-0 bottom-0 z-40 mx-auto max-h-[90%] max-w-lg overflow-y-auto rounded-t-3xl border-t border-line bg-sheet-bg px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]"
      @touchstart.passive="mobileSheetDrag.onTouchStart"
      @touchmove="mobileSheetDrag.onTouchMove"
      @touchend="mobileSheetDrag.onTouchEnd()"
      @touchcancel="mobileSheetDrag.onTouchCancel"
    >
      <div data-sheet-handle>
        <div class="mx-auto mb-3 h-1 w-9 rounded-full bg-input" aria-hidden="true" />
        <div class="mb-4 flex items-center justify-between gap-2">
          <h2 class="text-row font-semibold text-ink">版本与操作</h2>
          <Button type="button" variant="ghost" size="icon" class="rounded-full bg-chip" aria-label="关闭" @click="emit('close')">
            <X class="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div class="space-y-3">
        <div v-if="buffer.server" data-story-revision class="space-y-2 text-row text-ink-2">
          <div class="flex items-center justify-between gap-2">
            <span>{{ adopted ? '采用稿' : '候选稿' }} · 修订 {{ buffer.server.revision }}</span>
            <ActivityDialog :key="buffer.key" :project-id="projectId" :draft="buffer.server" :can-review="clean && !adopted && !buffer.historical" />
          </div>
          <LastEditor compact kind="draft" :id="buffer.server.draftId" :revision="buffer.server.revision" />
          <p v-if="scene.scene?.adopted && !adopted">当前定稿为{{ adoptedLabel }}。确认采用后才会更换定稿。</p>
        </div>
        <p v-if="scene.versionsLoading" role="status" class="text-ui text-ink-2">正在读取其他版本…</p>
        <div v-if="scene.versionsError" role="alert" class="flex items-center justify-between gap-2 text-ui text-brand">
          <span>部分版本未读取，{{ scene.versionsError }}</span>
          <Button variant="ghost" class="min-h-11 shrink-0" @click="emit('retryVersions')">重试</Button>
        </div>
        <div v-if="versionOptions.length > 2" role="group" aria-label="正文版本" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Button v-for="option in versionOptions" :key="option.value" class="min-h-11 min-w-0 gap-1 rounded-xl px-1 text-ui"
            :variant="scene.selected === option.value ? 'default' : 'outline'"
            :aria-pressed="scene.selected === option.value" :disabled="locked"
            @click="emit('switchVersion', option.value)">
            {{ option.label }}<span v-if="option.badge" class="text-cap">{{ option.badge }}</span>
          </Button>
        </div>
        <AtelierSegmented
          v-else-if="versionOptions.length === 2"
          :model-value="scene.selected"
          :options="versionOptions"
          aria-label="正文版本"
          full-width
          :disabled="locked"
          @update:model-value="emit('switchVersion', $event)"
        />

        <div class="flex flex-col gap-2">
          <span v-if="adopted" class="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-prov-ai-soft text-ui font-semibold text-prov-ai">
            <Check class="size-4" aria-hidden="true" />已定稿
          </span>
          <Button v-else type="button" variant="default" class="min-h-11 w-full font-semibold" :disabled="!clean || locked" @click="emit('openAdoption')">
            {{ preparing ? '正在核对…' : '定稿采用' }}
          </Button>

          <div class="grid gap-2" :class="scene.buffers.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'">
            <Button v-if="scene.buffers.length >= 2" type="button" variant="outline" class="min-h-11" :aria-pressed="compare" :disabled="locked" @click="emit('toggleCompare')">
              <Columns2 class="size-4" aria-hidden="true" />{{ compare ? '结束对比' : '并排对比' }}
            </Button>
            <Button type="button" variant="outline" class="min-h-11" :disabled="locked || scene.titleWrite.saving || buffer.write.saving || scene.titleWrite.conflict || buffer.write.conflict" @click="emit('save')">
              保存
            </Button>
          </div>
        </div>
        <slot name="actions" />
      </div>
    </div>
  </Transition>
</template>
