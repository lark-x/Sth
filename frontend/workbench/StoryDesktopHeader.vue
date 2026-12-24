<script setup lang="ts">
import { CheckIcon as Check, ViewColumnsIcon as Columns2, ViewfinderCircleIcon as Focus, AdjustmentsHorizontalIcon as SlidersHorizontal } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { AtelierSegmented } from '../components/atelier'
import type { StoryBuffer, StoryScene } from './story-store'

defineProps<{
  uid: string
  active: StoryScene
  buffer: StoryBuffer
  adopted: boolean
  clean: boolean
  saveStatus: string
  versionOptions: { value: string; label: string; badge?: string }[]
  compare: boolean
  drawerOpen: boolean
  locked: boolean
  preparing: boolean
}>()

const emit = defineEmits<{
  switchVersion: [key: string]
  toggleCompare: []
  save: []
  toggleDrawer: []
  toggleImmersive: []
  openAdoption: []
}>()
</script>

<template>
  <div class="flex min-w-0 items-center gap-1 lg:gap-1.5" data-story-revision>
    <span
      class="hidden shrink-0 rounded-md px-2 py-0.5 text-cap font-semibold xl:inline-flex"
      :class="adopted ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-2'"
    >
      {{ adopted ? '采用稿' : '候选稿' }} · R{{ buffer.server?.revision ?? '0' }}
    </span>
    <span
      v-if="!clean || active.titleWrite.saving || buffer.write.saving"
      :id="`${uid}-save-status`"
      role="status"
      class="shrink-0 text-cap text-brand"
    >
      {{ saveStatus }}
    </span>
    <span v-else :id="`${uid}-save-status`" role="status" class="sr-only">{{ saveStatus }}</span>

    <template v-if="active.buffers.length >= 2">
      <div class="scroll-sth max-w-56 overflow-x-auto">
        <AtelierSegmented
          :model-value="active.selected"
          :options="versionOptions"
          aria-label="正文版本"
          size="xs"
          :disabled="locked"
          @update:model-value="emit('switchVersion', $event)"
        />
      </div>
      <Button
        variant="ghost"
        size="sm"
        class="shrink-0 rounded-lg px-2 text-meta"
        :class="compare ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
        :aria-pressed="compare"
        :title="compare ? '结束对比' : '并排对比'"
        :disabled="locked"
        @click="emit('toggleCompare')"
      >
        <Columns2 class="size-4" aria-hidden="true" />
        <span class="max-lg:sr-only">{{ compare ? '结束对比' : '并排对比' }}</span>
      </Button>
    </template>

    <Button
      v-if="!clean || active.titleWrite.saving || buffer.write.saving || active.titleWrite.conflict || buffer.write.conflict"
      variant="outline"
      size="sm"
      class="shrink-0 rounded-lg border-accent-brand/40 bg-paper px-2.5 text-meta font-medium text-accent-brand shadow-xs"
      :disabled="locked || active.titleWrite.saving || buffer.write.saving || active.titleWrite.conflict || buffer.write.conflict"
      @click="emit('save')"
    >
      {{ active.titleWrite.saving || buffer.write.saving ? '保存中…' : '保存' }}
    </Button>

    <Button
      :id="`${uid}-settings`"
      variant="ghost"
      size="sm"
      class="shrink-0 rounded-lg px-2 text-meta"
      :class="drawerOpen ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
      :disabled="locked"
      :aria-expanded="drawerOpen"
      title="本幕设定"
      :aria-controls="`${uid}-drawer`"
      @click="emit('toggleDrawer')"
    >
      <SlidersHorizontal class="size-4 lg:hidden" aria-hidden="true" />
      <span class="max-lg:sr-only">本幕设定</span>
    </Button>
    <Button
      variant="ghost"
      size="sm"
      class="shrink-0 rounded-lg px-2 text-meta text-ink-2"
      :disabled="locked || compare || drawerOpen"
      title="专注写作"
      @click="emit('toggleImmersive')"
    >
      <Focus class="size-4 lg:hidden" aria-hidden="true" />
      <span class="max-lg:sr-only">专注写作</span>
    </Button>
    <span
      v-if="adopted"
      class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-prov-ai-soft px-2 py-1 text-cap font-semibold text-prov-ai"
    >
      <Check class="size-3.5" aria-hidden="true" />已定稿
    </span>
    <Button
      v-else
      variant="default"
      size="sm"
      class="shrink-0 rounded-lg px-2.5 font-medium"
      :disabled="!clean || locked"
      @click="emit('openAdoption')"
    >
      {{ preparing ? '正在核对…' : '定稿采用' }}
    </Button>
  </div>
</template>
