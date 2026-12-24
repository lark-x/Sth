<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ChevronRightIcon,
  PhotoIcon,
  SparklesIcon,
} from '@heroicons/vue/24/outline'
import { AtelierSegmented, AtelierSwitch } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  changeArtSettings,
  friendlyError,
  readArtSettings,
  type ArtRouterProtocol,
  type ArtServiceId,
  type ArtSettings,
} from '../art/api'
import { useRouter } from '../navigation/context'
import AiModelsAdvanced from './AiModelsAdvanced.vue'
import { discoverModels, type DiscoveredModel } from './discover'
import ModelPickerSheet from './ModelPickerSheet.vue'
import { useTextModels } from './text-models'

const { back } = useRouter()
const {
  settings: textSettings,
  state,
  current: currentTextModel,
  editing: editingTextModel,
  sameAddress: sameTextAddress,
  hosted: hostedTextModel,
  load: loadTextModels,
  edit: editTextModel,
  reset: resetTextForm,
  change: changeText,
  save: saveTextForm,
  preset: presetTextModel,
} = useTextModels()
const textState = computed(() => state)

const artSettings = ref<ArtSettings | null>(null)
const artLoading = ref(false)
const artSaving = ref(false)
const error = ref('')
const notice = ref('')

const routerUrl = ref('')
const routerKey = ref('')
const routerProtocol = ref<ArtRouterProtocol>('auto')
const routerSize = ref('1024x1024')

const discovering = ref(false)
const discoverError = ref('')
const discovered = ref<DiscoveredModel[]>([])
const pickerRole = ref<'general' | 'image' | null>(null)
let routerUrlTouched = false
let discoverTicket = 0

function onRouterUrlInput(value: string) {
  routerUrlTouched = true
  routerUrl.value = value
}

const sizeOptions = [
  { value: '1024x1024', label: '1:1' },
  { value: '1024x1536', label: '竖图' },
  { value: '1536x1024', label: '横图' },
]

const normalizedRouterUrl = computed(() => routerUrl.value.trim().replace(/\/+$/, ''))
const sameArtRouterUrl = computed(() =>
  Boolean(artSettings.value?.router.baseUrl) && artSettings.value!.router.baseUrl === normalizedRouterUrl.value,
)
const matchingTextKeyModel = computed(() =>
  textSettings.value.items.find(item => item.hasKey && item.baseUrl === normalizedRouterUrl.value),
)
const hasSavedRouterKey = computed(() =>
  Boolean((sameArtRouterUrl.value && artSettings.value?.router.hasKey) || matchingTextKeyModel.value),
)

const gptService = computed(() => artSettings.value?.services.find(item => item.id === 'gpt-image'))
const comfyService = computed(() => artSettings.value?.services.find(item => item.id === 'comfyui'))

const generalCount = computed(() => discovered.value.filter(item => item.suggestedKind === 'text').length)
const imageCount = computed(() => discovered.value.filter(item => item.suggestedKind === 'image').length)
const discoveredSummary = computed(() =>
  generalCount.value && imageCount.value
    ? `通用 ${generalCount.value} · 生图 ${imageCount.value}`
    : `已发现 ${discovered.value.length} 个模型`,
)

const generalModelLabel = computed(() => currentTextModel.value?.model || '未选择')
const imageModelLabel = computed(() => {
  const s = artSettings.value
  if (!s) return '读取中…'
  if (s.defaultService === 'comfyui' && comfyService.value?.available) return 'ComfyUI'
  if (s.router.activeSource === 'router' && s.router.model) return s.router.model
  if (gptService.value?.available && s.router.activeSource !== 'router') return '环境变量已配置'
  if (comfyService.value?.available) return 'ComfyUI'
  return '未选择'
})

function syncArtForm(next: ArtSettings) {
  routerProtocol.value = next.router.protocol || 'auto'
  routerSize.value = ['1024x1024', '1024x1536', '1536x1024'].includes(next.router.size) ? next.router.size : '1024x1024'
}

async function loadArt() {
  if (artSaving.value) return
  artLoading.value = true
  try {
    const next = await readArtSettings()
    artSettings.value = next
    syncArtForm(next)
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    artLoading.value = false
  }
}

async function refreshAll() {
  error.value = ''
  notice.value = ''
  await Promise.all([loadTextModels(), loadArt()])
}

async function fetchModels(options: { silent?: boolean } = {}) {
  const target = normalizedRouterUrl.value
  if (!target || discovering.value) return
  const ticket = ++discoverTicket
  const isSilent = Boolean(options.silent)
  if (!isSilent) {
    discovering.value = true
    discoverError.value = ''
  }
  try {
    const typedKey = routerKey.value.trim()
    const reuseFromArt = !typedKey && sameArtRouterUrl.value && artSettings.value?.router.hasKey
    const reuseFromText = !typedKey && !reuseFromArt ? matchingTextKeyModel.value : undefined
    const result = await discoverModels({
      baseUrl: target,
      ...(typedKey
        ? { apiKey: typedKey }
        : reuseFromArt
          ? { reuseSavedFrom: 'art' as const }
          : reuseFromText
            ? { reuseSavedFrom: 'text' as const, modelId: reuseFromText.modelId }
            : {}),
    })
    if (ticket !== discoverTicket || normalizedRouterUrl.value !== target) return
    routerUrl.value = result.baseUrl
    discovered.value = result.models
    discoverError.value = ''
  } catch (cause) {
    if (ticket !== discoverTicket || normalizedRouterUrl.value !== target) return
    if (!isSilent) {
      discoverError.value = cause instanceof Error ? cause.message : '拉取模型列表失败。'
    }
  } finally {
    if (!isSilent && ticket === discoverTicket) {
      discovering.value = false
    }
  }
}

async function applyArtChange(change: Parameters<typeof changeArtSettings>[1], successMessage = '') {
  if (!artSettings.value || artSaving.value || artLoading.value) return false
  artSaving.value = true
  error.value = ''
  notice.value = ''
  try {
    const next = await changeArtSettings(artSettings.value.revision, change)
    artSettings.value = next
    if (change.router) syncArtForm(next)
    if (successMessage) notice.value = successMessage
    return true
  } catch (cause) {
    error.value = friendlyError(cause)
    if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'art_settings_conflict') {
      artSaving.value = false
      await loadArt()
    }
    return false
  } finally {
    artSaving.value = false
  }
}

async function onSelectGeneral(modelId: string) {
  const url = normalizedRouterUrl.value
  if (!url) {
    error.value = '请先填写模型路由地址。'
    pickerRole.value = null
    return
  }
  error.value = ''
  notice.value = ''
  const typedKey = routerKey.value.trim()
  const existing = textSettings.value.items.find(item => item.baseUrl === url && item.model === modelId)
  if (existing) {
    if (typedKey) {
      await changeText({
        action: 'save',
        modelId: existing.modelId,
        baseUrl: url,
        model: modelId,
        apiKey: typedKey,
        selfHosted: true,
      })
      if (state.error) return
    }
    if (existing.modelId !== textSettings.value.defaultId) {
      await changeText({ action: 'default', modelId: existing.modelId })
      if (state.error) return
    }
  } else if (currentTextModel.value && currentTextModel.value.baseUrl === url) {
    await changeText({
      action: 'save',
      modelId: currentTextModel.value.modelId,
      baseUrl: url,
      model: modelId,
      ...(typedKey ? { apiKey: typedKey } : {}),
      selfHosted: true,
    })
    if (state.error) return
  } else {
    await changeText({
      action: 'save',
      baseUrl: url,
      model: modelId,
      ...(typedKey ? { apiKey: typedKey } : {}),
      selfHosted: true,
    })
    if (state.error) return
    const created = textSettings.value.items.find(item => item.baseUrl === url && item.model === modelId)
    if (created && created.modelId !== textSettings.value.defaultId) {
      await changeText({ action: 'default', modelId: created.modelId })
      if (state.error) return
    }
  }
  pickerRole.value = null
  notice.value = `通用模型已设为 ${modelId}`
}

async function onSelectImage(modelId: string) {
  const url = normalizedRouterUrl.value
  if (!url) {
    error.value = '请先填写模型路由地址。'
    pickerRole.value = null
    return
  }
  const typedKey = routerKey.value.trim()
  const ok = await applyArtChange({
    ...(artSettings.value?.defaultService === 'comfyui' ? { defaultService: 'auto' as const } : {}),
    router: {
      baseUrl: url,
      model: modelId,
      protocol: routerProtocol.value,
      size: routerSize.value,
      ...(typedKey ? { apiKey: typedKey } : {}),
    },
  }, `生图模型已设为 ${modelId}`)
  if (ok) pickerRole.value = null
}

function updateSize(nextSize: string) {
  routerSize.value = nextSize
  if (artSettings.value?.router.baseUrl && artSettings.value.router.model) {
    void applyArtChange({
      router: {
        baseUrl: artSettings.value.router.baseUrl,
        model: artSettings.value.router.model,
        protocol: routerProtocol.value,
        size: nextSize,
      },
    })
  }
}

function updateProtocol(nextProtocol: ArtRouterProtocol) {
  routerProtocol.value = nextProtocol
  if (artSettings.value?.router.baseUrl && artSettings.value.router.model) {
    void applyArtChange({
      router: {
        baseUrl: artSettings.value.router.baseUrl,
        model: artSettings.value.router.model,
        protocol: nextProtocol,
        size: routerSize.value,
      },
    })
  }
}

function selectEngine(id: 'auto' | ArtServiceId) {
  if (!artSettings.value || artSettings.value.defaultService === id) return
  void applyArtChange({ defaultService: id })
}

async function clearArtRouter() {
  await applyArtChange({ router: { baseUrl: '', model: '' } }, '已清除生图路由配置。')
}

async function clearArtRouterKey() {
  if (!artSettings.value?.router.baseUrl || !artSettings.value.router.model) return
  await applyArtChange({
    router: {
      baseUrl: artSettings.value.router.baseUrl,
      model: artSettings.value.router.model,
      protocol: routerProtocol.value,
      size: routerSize.value,
      apiKey: '',
    },
  }, '已清除生图路由密钥。')
}

function openPicker(role: 'general' | 'image') {
  pickerRole.value = role
  if (!discovered.value.length && normalizedRouterUrl.value && !discovering.value) {
    void fetchModels()
  }
}

function startCustomConnection() {
  editTextModel()
  if (normalizedRouterUrl.value && !normalizedRouterUrl.value.includes('openrouter.ai')) {
    state.baseUrl = normalizedRouterUrl.value
  }
}

onMounted(async () => {
  await Promise.all([loadTextModels(), loadArt()])
  if (routerUrlTouched || routerUrl.value.trim()) return
  const defaultUrl = currentTextModel.value?.baseUrl
  if (defaultUrl && !defaultUrl.includes('openrouter.ai')) {
    routerUrl.value = defaultUrl
  } else if (artSettings.value?.router.baseUrl) {
    routerUrl.value = artSettings.value.router.baseUrl
  }
  if (routerUrl.value.trim() && !routerUrl.value.includes('openrouter.ai')) {
    void fetchModels({ silent: true })
  }
})
</script>

<template>
  <section data-col="editor" data-ai-models-page class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-4 pb-safe md:space-y-7 md:px-8 md:pt-8 md:pb-12">
        <header class="hidden items-center justify-between gap-2 md:flex">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="返回设置"
              class="-ml-2 flex-none rounded-full text-ink-2"
              as="a"
              href="/settings"
              @click.prevent="back('/settings')"
            >
              <ArrowLeftIcon class="size-4" aria-hidden="true" />
            </Button>
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">AI 模型</h1>
          </div>
          <Button variant="ghost" size="icon-sm" class="rounded-full text-ink-2" aria-label="刷新状态" :disabled="artLoading || textState.loading" @click="refreshAll">
            <ArrowPathIcon class="size-4" :class="(artLoading || textState.loading) && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
          </Button>
        </header>

        <p v-if="error" role="alert" class="rounded-2xl bg-brand/5 px-4 py-3 text-ui text-brand">
          {{ error }}
        </p>
        <p v-if="notice" role="status" class="rounded-2xl bg-accent-brand-soft px-4 py-2.5 text-ui text-accent-brand">
          {{ notice }}
        </p>

        <!-- Section 1: 模型路由 -->
        <section aria-labelledby="ai-router-cap" class="space-y-2">
          <div class="flex items-center justify-between gap-2 px-4 md:px-5">
            <h2 id="ai-router-cap" class="text-meta font-medium text-ink-3 md:text-cap md:font-semibold md:tracking-wide">模型路由</h2>
            <span v-if="discovered.length" class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">{{ discoveredSummary }}</span>
          </div>
          <div class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <div class="space-y-1 px-4 py-3 md:px-5">
              <div class="flex items-center justify-between gap-2">
                <label for="ai-router-url" class="text-meta font-medium text-ink-2">路由地址</label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full bg-accent-brand-soft px-3 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft/80"
                  :disabled="discovering || !normalizedRouterUrl"
                  @click="fetchModels()"
                >
                  <ArrowPathIcon v-if="discovering" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {{ discovering ? '拉取中…' : discovered.length ? '刷新模型' : '拉取模型' }}
                </Button>
              </div>
              <Input
                id="ai-router-url"
                :model-value="routerUrl"
                type="url"
                autocomplete="off"
                spellcheck="false"
                placeholder="http://192.168.65.254:3425/v1"
                class="h-9 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                @update:model-value="onRouterUrlInput(String($event))"
              />
              <p v-if="discoverError" role="alert" class="pt-0.5 text-meta text-brand">{{ discoverError }}</p>
            </div>

            <div class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
              <label for="ai-router-key" class="w-16 shrink-0 text-ui text-ink-2">密钥</label>
              <Input
                id="ai-router-key"
                v-model="routerKey"
                type="password"
                maxlength="4096"
                autocomplete="new-password"
                :placeholder="hasSavedRouterKey ? '已保存，留空不变' : '本地路由可留空'"
                class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
              />
              <span v-if="hasSavedRouterKey" class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">已保存</span>
            </div>
          </div>
          <p class="px-4 text-meta text-ink-3 md:px-5">填写 Magpie / 本机或局域网 OpenAI 兼容地址（以 /v1 结尾），拉取一次即可供两个用途共用。</p>
        </section>

        <!-- Section 2: 模型分配 -->
        <section aria-labelledby="ai-assign-cap" class="space-y-2">
          <h2 id="ai-assign-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">模型分配</h2>
          <div class="ios-group ios-list ios-list-icon md:[--ios-divider-inset:3.375rem]">
            <button
              type="button"
              data-slot-general
              aria-label="选择通用模型"
              class="group flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left outline-none transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:min-h-14 md:px-5 md:hover:bg-sel-side"
              @click="openPicker('general')"
            >
              <SparklesIcon class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline justify-between gap-2">
                  <span class="text-row font-medium text-ink">通用模型</span>
                  <span class="shrink-0 text-cap text-ink-3">对话与理解</span>
                </span>
                <span
                  class="mt-0.5 block truncate text-meta"
                  :class="currentTextModel ? 'text-ink-2' : 'text-ink-3'"
                >{{ currentTextModel ? generalModelLabel : '未选择 · 对话、理解、找注释与提示词整理' }}</span>
              </span>
              <ChevronRightIcon class="size-4 flex-none text-ink-3/70 transition md:group-hover:translate-x-0.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-slot-image
              aria-label="选择生图模型"
              class="group flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left outline-none transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:min-h-14 md:px-5 md:hover:bg-sel-side"
              @click="openPicker('image')"
            >
              <PhotoIcon class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline justify-between gap-2">
                  <span class="text-row font-medium text-ink">生图模型</span>
                  <span class="shrink-0 text-cap text-ink-3">生图与编辑</span>
                </span>
                <span
                  class="mt-0.5 block truncate text-meta"
                  :class="imageModelLabel !== '未选择' && imageModelLabel !== '读取中…' ? 'text-ink-2' : 'text-ink-3'"
                >{{ imageModelLabel !== '未选择' && imageModelLabel !== '读取中…' ? imageModelLabel : '未选择 · 图像生成与原图编辑' }}</span>
              </span>
              <ChevronRightIcon class="size-4 flex-none text-ink-3/70 transition md:group-hover:translate-x-0.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        <!-- Section 3: 生图偏好 -->
        <section v-if="artSettings" aria-labelledby="ai-image-pref-cap" class="space-y-2">
          <h2 id="ai-image-pref-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">生图偏好</h2>
          <div class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <div class="flex min-h-14 items-center justify-between gap-4 px-4 py-3 md:px-5">
              <div class="min-w-0">
                <p class="text-row font-medium text-ink">生成前查看提示词</p>
                <p class="mt-0.5 text-meta text-ink-3">开启后先检查提示词，再开始出图。</p>
              </div>
              <AtelierSwitch
                :model-value="artSettings.promptPreview"
                aria-label="生成前查看提示词"
                :disabled="artSaving"
                @update:model-value="applyArtChange({ promptPreview: $event })"
              />
            </div>

            <div class="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5 md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">画幅尺寸</span>
              <AtelierSegmented
                :model-value="routerSize"
                :options="sizeOptions"
                aria-label="画幅尺寸"
                size="xs"
                @update:model-value="updateSize"
              />
            </div>
          </div>
        </section>

        <AiModelsAdvanced
          :art-settings="artSettings"
          :art-saving="artSaving"
          :router-protocol="routerProtocol"
          :normalized-router-url="normalizedRouterUrl"
          :text-settings="textSettings"
          :text-state="textState"
          :editing-text-model="editingTextModel"
          :same-text-address="sameTextAddress"
          :hosted-text-model="hostedTextModel"
          @select-engine="selectEngine"
          @update-protocol="updateProtocol"
          @clear-art-router="clearArtRouter"
          @clear-art-router-key="clearArtRouterKey"
          @start-custom="startCustomConnection"
          @edit-text="editTextModel"
          @reset-text="resetTextForm()"
          @change-text="changeText"
          @save-text="saveTextForm"
          @preset-text="presetTextModel"
          @load-text="loadTextModels()"
        />
      </div>
    </ScrollArea>

    <ModelPickerSheet
      :open="pickerRole !== null"
      :title="pickerRole === 'image' ? '选择生图模型' : '选择通用模型'"
      :role="pickerRole === 'image' ? 'image' : 'general'"
      :models="discovered"
      :selected-id="pickerRole === 'image' ? (artSettings?.router.model || '') : (currentTextModel?.model || '')"
      :loading="discovering"
      :saving="artSaving || textState.saving"
      :error="discoverError"
      :has-router-url="Boolean(normalizedRouterUrl)"
      @update:open="!$event && (pickerRole = null)"
      @select="pickerRole === 'image' ? onSelectImage($event) : onSelectGeneral($event)"
      @refresh="fetchModels()"
    />
  </section>
</template>
