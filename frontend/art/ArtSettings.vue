<script setup lang="ts">
import { AtelierDisclosure, AtelierSwitch } from '../components/atelier'
import { useMediaQuery } from '@vueuse/core'
import { useMobilePanel } from '../navigation/context'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../components/ui/dialog'
import { computed, onMounted, ref } from 'vue'
import { ChevronRight, Images, RefreshCw, X } from '@lucide/vue'
import { Button } from '../components/ui/button'
import {
  changeArtSettings, friendlyError, readArtSettings,
  type ArtServiceId, type ArtSettings,
} from './api'

const desktop = useMediaQuery('(min-width: 64rem)')
const panel = useMobilePanel('art-settings')
const desktopOpen = ref(false)
const dialogOpen = computed({
  get: () => desktop.value ? desktopOpen.value : panel.value,
  set: (value: boolean) => {
    if (desktop.value) desktopOpen.value = value
    else panel.value = value
  },
})

const settings = ref<ArtSettings | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')

async function load() {
  if (saving.value) return
  loading.value = true
  error.value = ''
  try {
    settings.value = await readArtSettings()
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    loading.value = false
  }
}

async function change(change: { promptPreview?: boolean; defaultService?: 'auto' | ArtServiceId }) {
  if (!settings.value || saving.value || loading.value) return
  saving.value = true
  error.value = ''
  try {
    settings.value = await changeArtSettings(settings.value.revision, change)
  } catch (cause) {
    error.value = friendlyError(cause)
    if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'art_settings_conflict') {
      saving.value = false
      await load()
    }
  } finally {
    saving.value = false
  }
}

function capabilities(service: ArtSettings['services'][number]) {
  const labels: string[] = []
  if (service.capabilities.generate) labels.push('文生图')
  if (service.capabilities.edit) labels.push('原图修改')
  if (service.capabilities.redraw) labels.push('按词重画')
  if (service.capabilities.multi) labels.push('1 / 2 / 4 候选')
  return labels
}

onMounted(load)
</script>

<template>
  <Dialog v-model:open="dialogOpen">
    <DialogTrigger as-child>
      <Button data-art-settings variant="ghost" class="group h-auto min-h-14 w-full justify-start gap-3.5 rounded-none px-0 py-2.5 text-left whitespace-normal has-[>svg]:px-0 active:bg-chip md:min-h-11 md:px-5 md:py-3.5 md:has-[>svg]:px-5 md:hover:bg-sel-paper/70">
        <span class="flex size-5 shrink-0 items-center justify-center text-ink-2 md:size-9 md:rounded-xl md:bg-accent-brand-soft md:text-accent-brand">
          <Images class="size-5 md:size-4" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-row font-normal text-ink md:font-semibold">绘图服务</span>
          <span class="mt-0.5 block truncate text-meta font-normal text-ink-3">
            {{ settings?.services.find(item => item.id === settings?.defaultService)?.label || '自动选择' }} · {{ settings?.promptPreview ? '生成前查看提示词' : '直接生成' }}
          </span>
        </span>
        <ChevronRight class="size-4 shrink-0 text-ink-3 md:group-hover:translate-x-0.5" />
      </Button>
    </DialogTrigger>
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet atelier-drawer flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden border-0 p-0 max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:pb-safe-inset md:max-h-[90dvh] md:max-w-xl md:gap-4 md:rounded-2xl md:border md:border-line md:p-6"
    >
      <div aria-hidden="true" class="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
      <div class="flex shrink-0 items-start justify-between gap-3 px-5 pt-2 md:px-0 md:pt-0">
        <div class="min-w-0">
          <DialogTitle class="text-head font-semibold">绘图服务</DialogTitle>
          <DialogDescription class="mt-1 text-meta text-ink-2 md:text-ui">选择默认服务和确认方式。</DialogDescription>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="sm" class="min-h-11 rounded-full px-3 md:min-h-8 md:rounded-lg" :disabled="loading || saving" @click="load">
            <RefreshCw class="size-3.5" aria-hidden="true" />
            重新检查
          </Button>
          <DialogClose as-child>
            <Button type="button" variant="ghost" size="icon" class="size-11 rounded-full bg-chip sm:size-11 md:size-8 md:bg-transparent" aria-label="关闭绘图服务">
              <X class="size-5 md:size-4" aria-hidden="true" />
            </Button>
          </DialogClose>
        </div>
      </div>

      <div class="scroll-sth min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain break-words px-5 py-4 md:px-0 md:py-0">

      <p v-if="error" role="alert" class="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-ui text-destructive">
        {{ error }}
      </p>

      <div v-if="loading && !settings" class="rounded-xl border border-line bg-paper px-4 py-5 text-ui text-ink-3">
        正在读取绘图设置…
      </div>

      <template v-else-if="settings">
        <div class="flex items-center justify-between gap-3 border-t border-line pt-4">
          <div class="min-w-0">
            <div class="text-ui font-medium text-ink">生成前查看提示词</div>
            <p class="mt-0.5 text-meta text-ink-3">
              开启后可以先修改提示词，再确认生成。
            </p>
          </div>
          <AtelierSwitch :model-value="settings.promptPreview" aria-label="生成前查看提示词"
            :disabled="saving" @update:model-value="change({ promptPreview: $event })" />
        </div>

        <div class="border-t border-line pt-4">
          <div class="text-ui font-medium text-ink">默认绘图服务</div>
          <p class="mt-0.5 text-meta text-ink-3">自动会按当前操作选择可用服务；原图修改优先选择支持编辑的服务。</p>
          <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label="默认绘图服务">
            <Button
              v-for="option in [
                { id: 'auto' as const, label: '自动选择' },
                { id: 'comfyui' as const, label: 'ComfyUI' },
                { id: 'gpt-image' as const, label: 'GPT Image' },
              ]"
              :key="option.id"
              :variant="settings.defaultService === option.id ? 'default' : 'outline'"
              size="sm"
              :aria-pressed="settings.defaultService === option.id"
              :disabled="saving"
              @click="change({ defaultService: option.id })"
            >
              {{ option.label }}
            </Button>
          </div>
        </div>

        <div class="divide-y divide-line border-t border-line">
          <div v-for="service in settings.services" :key="service.id" class="flex items-start justify-between gap-3 py-3">
            <div class="min-w-0">
              <h3 class="text-row font-semibold">{{ service.label }}</h3>
              <p v-if="service.available" class="mt-1 text-meta text-ink-3">{{ capabilities(service).join(' · ') }}</p>
            </div>
            <span class="shrink-0 text-meta text-ink-2">{{ service.available ? '已配置' : '未配置' }}</span>
          </div>
        </div>

        <AtelierDisclosure title="服务器配置说明" class="rounded-xl border border-line bg-paper px-4 py-3 text-meta text-ink-3">
          <div class="mt-3 space-y-2 break-all leading-6">
            <p v-for="service in settings.services.filter(item => !item.available)" :key="service.id">{{ service.message }}</p>
            <p><strong class="text-ink-2">ComfyUI：</strong>设置 <code>STH_COMFY_URL</code>、<code>STH_COMFY_WORKFLOW</code>、<code>STH_COMFY_PROMPT_NODE</code>、<code>STH_COMFY_OUTPUT_NODE</code>。原图修改还需要 <code>STH_COMFY_EDIT_WORKFLOW</code> 与 <code>STH_COMFY_IMAGE_NODE</code>。</p>
            <p><strong class="text-ink-2">GPT Image：</strong>设置 <code>STH_GPT_IMAGE_API_KEY</code>（或 <code>OPENAI_API_KEY</code>），可选 <code>STH_GPT_IMAGE_BASE_URL</code>、<code>STH_GPT_IMAGE_MODEL</code>、<code>STH_GPT_IMAGE_SIZE</code>、<code>STH_GPT_IMAGE_QUALITY</code>。</p>
          </div>
        </AtelierDisclosure>
      </template>
      </div>
    </DialogContent>
  </Dialog>
</template>
