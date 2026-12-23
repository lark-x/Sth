<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CheckIcon, PlusIcon } from '@heroicons/vue/24/outline'
import { AtelierCheckbox, AtelierDisclosure, AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { OperationInput, OperationOutput } from '../api/invoke'
import type { ArtRouterProtocol, ArtServiceId, ArtSettings } from '../art/api'
import type { useTextModels } from './text-models'

type TextSettings = OperationOutput<'generation.models.read'>
type TextModelItem = TextSettings['items'][number]
type TextChange = OperationInput<'generation.models.change'>['change']
type TextModelsState = ReturnType<typeof useTextModels>['state']

const props = defineProps<{
  artSettings: ArtSettings | null
  artSaving: boolean
  routerProtocol: ArtRouterProtocol
  normalizedRouterUrl: string
  textSettings: TextSettings
  textState: TextModelsState
  editingTextModel: TextModelItem | undefined
  sameTextAddress: boolean
  hostedTextModel: boolean
}>()

const emit = defineEmits<{
  selectEngine: [id: 'auto' | ArtServiceId]
  updateProtocol: [protocol: ArtRouterProtocol]
  clearArtRouter: []
  clearArtRouterKey: []
  startCustom: []
  editText: [item?: TextModelItem]
  resetText: []
  changeText: [change?: TextChange]
  saveText: []
  presetText: [hosted: boolean]
  loadText: []
}>()

const protocolOptions = [
  { value: 'auto', label: '自动' },
  { value: 'images', label: 'Images' },
  { value: 'chat', label: 'Chat' },
]

const gptService = computed(() => props.artSettings?.services.find(item => item.id === 'gpt-image'))
const comfyService = computed(() => props.artSettings?.services.find(item => item.id === 'comfyui'))
const showEngineSwitcher = computed(() => Boolean(comfyService.value?.available))
const customFormEl = ref<HTMLElement>()

function capabilities(service: ArtSettings['services'][number] | undefined) {
  if (!service?.available) return ''
  const labels: string[] = []
  if (service.capabilities.generate) labels.push('文生图')
  if (service.capabilities.edit) labels.push('原图修改')
  if (service.capabilities.multi) labels.push('多候选')
  return labels.join(' · ')
}

watch(() => props.textState.editing, editing => {
  if (!editing) return
  requestAnimationFrame(() => customFormEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
})
</script>

<template>
  <AtelierDisclosure title="高级设置" class="ios-group px-4 py-3 md:px-5">
    <div class="mt-4 space-y-5">
      <!-- 生图通道（仅在配置了本地 ComfyUI 时展示） -->
      <div v-if="props.artSettings && showEngineSwitcher" class="space-y-2">
        <h3 class="text-meta font-medium text-ink-3">生图通道</h3>
        <div role="radiogroup" aria-label="生图通道" class="ios-list overflow-hidden rounded-xl bg-grouped-bg/75 [--ios-divider-inset:0.875rem]">
          <button
            type="button"
            role="radio"
            :aria-checked="props.artSettings.defaultService === 'auto'"
            :disabled="props.artSaving"
            class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip"
            :class="props.artSettings.defaultService === 'auto' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
            @click="emit('selectEngine', 'auto')"
          >
            <span class="min-w-0 flex-1">
              <span class="block text-ui font-medium text-ink">自动</span>
              <span class="mt-0.5 block truncate text-meta text-ink-3">优先使用已选生图模型</span>
            </span>
            <span v-if="props.artSettings.defaultService === 'auto'" class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <CheckIcon class="size-3.5 stroke-[2.5]" />
            </span>
            <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
          </button>

          <button
            type="button"
            role="radio"
            :aria-checked="props.artSettings.defaultService === 'gpt-image'"
            :disabled="props.artSaving || !gptService?.available"
            class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip disabled:opacity-50"
            :class="props.artSettings.defaultService === 'gpt-image' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
            @click="emit('selectEngine', 'gpt-image')"
          >
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-center gap-2">
                <span class="text-ui font-medium text-ink">模型路由</span>
                <span class="rounded-full px-2 py-0.5 text-cap font-medium" :class="gptService?.available ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-3'">
                  {{ gptService?.available ? '已就绪' : '未配置' }}
                </span>
              </span>
              <span v-if="gptService?.available" class="mt-0.5 block truncate text-meta text-ink-3">{{ capabilities(gptService) }}</span>
            </span>
            <span v-if="props.artSettings.defaultService === 'gpt-image'" class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <CheckIcon class="size-3.5 stroke-[2.5]" />
            </span>
            <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
          </button>

          <button
            type="button"
            role="radio"
            :aria-checked="props.artSettings.defaultService === 'comfyui'"
            :disabled="props.artSaving || !comfyService?.available"
            class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip disabled:opacity-50"
            :class="props.artSettings.defaultService === 'comfyui' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
            @click="emit('selectEngine', 'comfyui')"
          >
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-center gap-2">
                <span class="text-ui font-medium text-ink">ComfyUI</span>
                <span class="rounded-full px-2 py-0.5 text-cap font-medium" :class="comfyService?.available ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-3'">
                  {{ comfyService?.available ? '已就绪' : '未配置' }}
                </span>
              </span>
              <span class="mt-0.5 block truncate text-meta text-ink-3">{{ comfyService?.available ? capabilities(comfyService) : '本地未配置' }}</span>
            </span>
            <span v-if="props.artSettings.defaultService === 'comfyui'" class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <CheckIcon class="size-3.5 stroke-[2.5]" />
            </span>
            <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- 生图接口协议与清除 -->
      <div v-if="props.artSettings" class="space-y-3">
        <div class="flex min-h-11 items-center justify-between gap-3">
          <span class="shrink-0 text-ui text-ink-2">生图接口协议</span>
          <AtelierSegmented
            :model-value="props.routerProtocol"
            :options="protocolOptions"
            aria-label="生图接口协议"
            size="xs"
            @update:model-value="emit('updateProtocol', $event as ArtRouterProtocol)"
          />
        </div>
        <div v-if="props.artSettings.router.baseUrl || props.artSettings.router.model" class="flex flex-wrap items-center gap-2">
          <Button v-if="props.artSettings.router.hasKey" type="button" variant="outline" size="sm" class="min-h-9 rounded-full px-3 md:min-h-8" :disabled="props.artSaving" @click="emit('clearArtRouterKey')">
            清除路由密钥
          </Button>
          <Button type="button" variant="ghost" size="sm" class="min-h-9 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="props.artSaving" @click="emit('clearArtRouter')">
            清除生图路由
          </Button>
        </div>
      </div>

      <!-- 已保存的通用模型连接 -->
      <div class="space-y-2.5 border-t border-line pt-4">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-meta font-medium text-ink-3">已保存的通用模型连接</h3>
          <Button type="button" variant="outline" size="sm" class="min-h-9 rounded-full px-3 md:min-h-8" @click="emit('startCustom')">
            <PlusIcon class="size-3.5" aria-hidden="true" />添加自定义连接
          </Button>
        </div>

        <div v-if="props.textSettings.items.length" class="ios-list overflow-hidden rounded-xl bg-grouped-bg/75 [--ios-divider-inset:0.875rem]">
          <div v-for="item in props.textSettings.items" :key="item.modelId" class="px-3.5 py-3">
            <div class="flex items-center gap-3">
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-2 text-ui font-medium break-all text-ink">
                  {{ item.model }}
                  <span v-if="item.modelId === props.textSettings.defaultId" class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-cap font-medium text-accent-brand">默认</span>
                </span>
                <span class="mt-0.5 block text-meta break-all text-ink-3">{{ item.baseUrl }}</span>
              </span>
            </div>
            <div v-if="props.textState.removeId === item.modelId" class="mt-2 flex flex-wrap items-center gap-2">
              <span class="text-ui text-ink-2">移除这个连接？</span>
              <Button type="button" size="sm" variant="ghost" class="min-h-9 rounded-full md:min-h-8" :disabled="props.textState.saving" @click="props.textState.removeId = ''">取消</Button>
              <Button type="button" size="sm" class="min-h-9 rounded-full md:min-h-8" :disabled="props.textState.saving" @click="emit('changeText', { action: 'remove', modelId: item.modelId })">确认移除</Button>
            </div>
            <div v-else class="-ml-2 mt-1.5 flex flex-wrap items-center gap-1">
              <Button v-if="item.modelId !== props.textSettings.defaultId" size="sm" variant="outline" class="min-h-9 rounded-full px-3 shadow-none md:min-h-8" :disabled="props.textState.saving || props.textState.pending" @click="emit('changeText', { action: 'default', modelId: item.modelId })">设为默认</Button>
              <Button size="sm" variant="ghost" class="min-h-9 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="props.textState.saving || props.textState.pending" @click="emit('editText', item)">编辑</Button>
              <Button v-if="item.modelId !== props.textSettings.defaultId || props.textSettings.items.length === 1" size="sm" variant="ghost" class="min-h-9 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="props.textState.saving || props.textState.pending" @click="props.textState.removeId = item.modelId">移除</Button>
            </div>
          </div>
        </div>
        <p v-else class="text-meta text-ink-3">尚未保存通用模型连接。</p>

        <!-- 自定义连接 / OpenRouter 表单 -->
        <form v-if="props.textState.editing" ref="customFormEl" class="space-y-3 rounded-xl bg-grouped-bg/75 p-3.5" @submit.prevent="emit('saveText')">
          <p class="text-ui font-medium text-ink">{{ props.editingTextModel ? '编辑通用模型' : '添加自定义连接' }}</p>
          <fieldset class="min-w-0 space-y-3" :disabled="props.textState.saving || props.textState.pending">
            <div v-if="!props.editingTextModel" class="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" class="min-h-9 rounded-full px-3 md:min-h-8" :variant="props.hostedTextModel ? 'ghost' : 'secondary'" :aria-pressed="!props.hostedTextModel" @click="emit('presetText', false)">自托管 / 路由</Button>
              <Button type="button" size="sm" class="min-h-9 rounded-full px-3 md:min-h-8" :variant="props.hostedTextModel ? 'secondary' : 'ghost'" :aria-pressed="props.hostedTextModel" @click="emit('presetText', true)">OpenRouter 免费模型</Button>
            </div>
            <div class="ios-group ios-list">
              <label class="flex min-h-12 items-center gap-3 px-3.5 py-1">
                <span class="w-18 shrink-0 text-ui text-ink-2">服务地址</span>
                <Input
                  :model-value="props.textState.baseUrl"
                  required
                  type="url"
                  maxlength="512"
                  autocomplete="off"
                  spellcheck="false"
                  class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                  @update:model-value="props.textState.baseUrl = String($event); props.textState.confirmedLocal = false; props.textState.key = ''"
                />
              </label>
              <label class="flex min-h-12 items-center gap-3 px-3.5 py-1">
                <span class="w-18 shrink-0 text-ui text-ink-2">模型名</span>
                <Input
                  :model-value="props.textState.model"
                  required
                  maxlength="200"
                  placeholder="服务中实际可用的模型名"
                  autocomplete="off"
                  spellcheck="false"
                  class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                  @update:model-value="props.textState.model = String($event)"
                />
              </label>
              <label class="flex min-h-12 items-center gap-3 px-3.5 py-1">
                <span class="w-18 shrink-0 text-ui text-ink-2">密钥</span>
                <Input
                  :model-value="props.textState.key"
                  type="password"
                  maxlength="4096"
                  autocomplete="new-password"
                  :disabled="props.textState.clearKey"
                  class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                  :placeholder="props.editingTextModel?.hasKey && props.sameTextAddress ? '已保存，留空不变' : props.hostedTextModel ? '仅保存在 Sth 服务端' : '可选，仅保存在服务端'"
                  @update:model-value="props.textState.key = String($event)"
                />
              </label>
            </div>
            <div class="space-y-2">
              <AtelierCheckbox
                v-if="props.editingTextModel?.hasKey && props.sameTextAddress && !props.hostedTextModel"
                :model-value="props.textState.clearKey"
                label="清除原密钥"
                @update:model-value="props.textState.clearKey = $event; props.textState.key = ''"
              />
              <p v-if="props.hostedTextModel" class="text-meta leading-relaxed text-ink-3">只允许 openrouter/free 或名称以 :free 结尾的免费版本。</p>
              <AtelierCheckbox
                v-else
                :model-value="props.textState.confirmedLocal"
                label="我确认这是自托管推理服务，不会转发给付费模型"
                @update:model-value="props.textState.confirmedLocal = $event"
              />
            </div>
          </fieldset>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" class="min-h-10 rounded-full px-4 md:min-h-8" :disabled="props.textState.saving" @click="emit('resetText')">取消</Button>
            <Button type="submit" class="min-h-10 rounded-full px-5 md:min-h-8" :disabled="props.textState.saving || props.textState.pending || (!props.hostedTextModel && !props.textState.confirmedLocal)">
              {{ props.textState.saving ? '正在保存…' : '保存模型' }}
            </Button>
          </div>
        </form>

        <div v-if="props.textState.error" role="alert" class="space-y-2 rounded-xl bg-brand/5 px-3.5 py-2.5 text-ui text-brand">
          <p class="break-words">{{ props.textState.error }}</p>
          <Button v-if="props.textState.pending" variant="outline" size="sm" class="min-h-9 rounded-full md:min-h-8" :disabled="props.textState.saving" @click="emit('changeText')">核对上次操作</Button>
          <Button v-if="props.textState.conflict" variant="outline" size="sm" class="min-h-9 rounded-full md:min-h-8" @click="emit('loadText')">重新读取</Button>
        </div>
      </div>

      <!-- 桌面端环境变量说明 -->
      <div class="hidden space-y-2 border-t border-line pt-4 text-meta leading-6 break-all text-ink-3 md:block">
        <p v-for="service in props.artSettings?.services.filter(item => !item.available) ?? []" :key="service.id">{{ service.message }}</p>
        <p><strong class="text-ink-2">ComfyUI：</strong>设置 <code>STH_COMFY_URL</code>、<code>STH_COMFY_WORKFLOW</code>、<code>STH_COMFY_PROMPT_NODE</code>、<code>STH_COMFY_OUTPUT_NODE</code>。原图修改还需要 <code>STH_COMFY_EDIT_WORKFLOW</code> 与 <code>STH_COMFY_IMAGE_NODE</code>。</p>
        <p><strong class="text-ink-2">GPT Image 环境变量：</strong>未在上方配置路由时回退读取 <code>STH_GPT_IMAGE_API_KEY</code>（或 <code>OPENAI_API_KEY</code>）及 <code>STH_GPT_IMAGE_BASE_URL</code> / <code>STH_GPT_IMAGE_MODEL</code>。</p>
      </div>
    </div>
  </AtelierDisclosure>
</template>
