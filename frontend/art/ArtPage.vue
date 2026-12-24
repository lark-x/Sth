<script setup lang="ts">
import { ref } from 'vue'
import {
  ArrowLeftIcon as ArrowLeft,
  ChevronLeftIcon as ChevronLeft,
  ArrowPathIcon as RefreshCw,
} from '@heroicons/vue/24/outline'
import type { ArtSource } from '../navigation/art-source'
import { Button } from '../components/ui/button'
import ArtComposer from './ArtComposer.vue'
import ArtTimeline from './ArtTimeline.vue'
import { useArtStudio } from './use-art-studio'

const props = defineProps<{ imageKey?: string; initialText?: string; branchId?: string; origin?: ArtSource }>()
const emit = defineEmits<{ back: []; branch: [id: string]; openImage: [key: string] }>()

const timelineRef = ref<InstanceType<typeof ArtTimeline> | null>(null)
const studio = useArtStudio(props, {
  getMessagesEl: () => timelineRef.value?.scrollEl ?? null,
  onBranch: id => emit('branch', id),
  onBack: () => emit('back'),
  onOpenImage: key => emit('openImage', key),
})
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper" data-art-page aria-label="图片创作">
    <!-- Mobile header -->
    <header class="mobile-header border-b border-line/70 bg-paper lg:hidden">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="返回上一级"
        class="-ml-2 size-11 shrink-0 rounded-full text-ink hover:bg-chip/60 active:bg-chip sm:size-11"
        @click="studio.goBack"
      >
        <ChevronLeft class="size-6" aria-hidden="true" />
      </Button>
      <h1 class="mobile-title">{{ studio.state.value?.concept.title ?? '图片创作' }}</h1>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        :disabled="studio.polling.value || !studio.state.value"
        aria-label="刷新当前对话"
        class="-mr-2 size-11 shrink-0 rounded-full text-ink-2 hover:bg-chip/60 active:bg-chip sm:size-11"
        @click="studio.refreshBranch(false)"
      >
        <RefreshCw class="size-4.5" :class="studio.polling.value && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
      </Button>
    </header>

    <!-- Desktop header -->
    <header class="hidden h-12 shrink-0 items-center gap-2 border-b border-line px-4 lg:flex">
      <Button variant="ghost" size="icon-sm" aria-label="返回上一级" class="rounded-full text-ink-2" @click="studio.goBack">
        <ArrowLeft class="size-4" aria-hidden="true" />
      </Button>
      <h1 class="min-w-0 flex-1 truncate text-row font-semibold text-ink">{{ studio.state.value?.concept.title ?? '图片创作' }}</h1>
      <Button variant="ghost" size="icon-sm" :disabled="studio.polling.value || !studio.state.value" aria-label="刷新当前对话" class="rounded-full text-ink-2" @click="studio.refreshBranch(false)">
        <RefreshCw class="size-4" :class="studio.polling.value && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
      </Button>
    </header>

    <div v-if="studio.draftConflict.value" role="alert" class="mx-4 mt-2 flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-brand/6 px-3.5 py-2.5 text-meta text-ink-2">
      <span class="min-w-0 flex-1">草稿版本冲突，本机内容已保留。</span>
      <div class="flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="outline" class="h-8 min-h-8 coarse:h-8 rounded-full px-3 text-meta" :disabled="studio.draftResolving.value" @click="studio.resolveDraftConflict('server')">改用服务器稿</Button>
        <Button size="sm" variant="outline" class="h-8 min-h-8 coarse:h-8 rounded-full px-3 text-meta" :disabled="studio.draftResolving.value" @click="studio.resolveDraftConflict('local')">用本机稿覆盖</Button>
      </div>
    </div>
    <p v-if="studio.error.value" role="alert" class="mx-4 mt-2 shrink-0 rounded-2xl bg-brand/6 px-3.5 py-2 text-meta text-brand">
      {{ studio.error.value }}
    </p>
    <p v-if="studio.notice.value" role="status" aria-live="polite" class="mx-4 mt-2 shrink-0 rounded-2xl bg-side px-3.5 py-2 text-meta text-ink-2">
      {{ studio.notice.value }}
    </p>

    <div class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,max-content)] overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(22rem,0.9fr)] lg:grid-rows-1">
      <ArtTimeline
        ref="timelineRef"
        :loading="studio.loading.value"
        :busy="studio.busy.value"
        :draft-conflict="studio.draftConflict.value"
        :state="studio.state.value"
        :timeline="studio.timeline.value"
        :service-label="studio.serviceLabel"
        :method-label="studio.methodLabel"
        @dismiss-keyboard="studio.dismissMobileKeyboard"
        @open-image="studio.openImage"
        @use-as-reference="studio.useAsReference"
        @retry="studio.retry"
      />

      <ArtComposer
        :state="studio.state.value"
        :settings="studio.settings.value"
        :loading="studio.loading.value"
        :busy="studio.busy.value"
        :draft-conflict="studio.draftConflict.value"
        :draft-resolving="studio.draftResolving.value"
        :has-pending="studio.hasPending.value"
        :can-generate="studio.canGenerate.value"
        :service-warning="studio.serviceWarning.value"
        :reference-key="studio.referenceKey.value"
        :reference-href="studio.referenceHref.value"
        :image-mode="studio.imageMode.value"
        :preview-open="studio.previewOpen.value"
        :preview-prompt="studio.previewPrompt.value"
        :composer="studio.composer.value"
        :compact-options-label="studio.compactOptionsLabel.value"
        :options-open="studio.optionsOpen.value"
        :refine="studio.refine.value"
        :candidate-count="studio.candidateCount.value"
        :comfy-available="studio.comfyAvailable.value"
        :selected-service="studio.selectedService.value"
        :service-seg-options="studio.serviceSegOptions.value"
        @update:image-mode="studio.imageMode.value = $event"
        @update:preview-open="studio.previewOpen.value = $event"
        @update:preview-prompt="studio.previewPrompt.value = $event"
        @update:composer="studio.composer.value = $event"
        @update:options-open="studio.optionsOpen.value = $event"
        @update:refine="studio.refine.value = $event"
        @update:candidate-count="studio.candidateCount.value = $event"
        @choose-service="studio.chooseService"
        @go-to-settings="studio.goToSettings"
        @open-image="studio.openImage"
        @clear-reference="studio.clearReference"
        @fill-preview-from-composer="studio.fillPreviewFromComposer"
        @submit-generate="studio.submitGenerate"
        @insert-prompt="studio.insertPrompt"
        @switch-to-image-branch="studio.switchToImageBranch"
        @send-chat="studio.sendChat"
        @open-preview="studio.openPreview"
      />
    </div>
  </section>
</template>

<style scoped>
@media (width < 64rem) {
  [data-art-page] {
    container-type: size;
  }
}
@container (height < 490px) {
  .mobile-header {
    min-height: calc(48px + env(safe-area-inset-top, 0px));
  }
  :deep(.art-empty) {
    padding-block: 0.75rem;
  }
  :deep(.art-empty p + p) {
    display: none;
  }
  :deep(.art-card) {
    padding-top: 0.5rem;
    padding-bottom: 0.375rem;
  }
  :deep(.art-textarea) {
    min-height: 2.25rem;
    max-height: 16cqh;
  }
  :deep(.art-actions) {
    margin-top: 0.25rem;
  }
}
</style>
