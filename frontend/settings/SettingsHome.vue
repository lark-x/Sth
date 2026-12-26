<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  BeakerIcon as FlaskConical,
  SparklesIcon as Sparkles,
} from '@/components/icons'
import {
  ChevronRightIcon as IconChevronRight,
  ClipboardDocumentCheckIcon as IconTasks,
  GlobeAltIcon as IconGlobe,
  LinkIcon as IconLink,
  MagnifyingGlassIcon as IconSearch,
  SparklesIcon as IconModels,
  WifiIcon as IconWifi,
} from '@/components/icons'
import { AtelierSegmented } from '@/components/atelier'
import AtelierListRow from '@/components/atelier/AtelierListRow.vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useRouter } from '../navigation/context'
import { readArtSettings, type ArtSettings } from '../art/api'
import { SETTINGS, enterSettings, loadMedia } from './store'
import { ORIGINS, buildSwitchUrl, hydrateOrigins, isAndroidHost, setPreferredOrigin, switchToOrigin, type PreferredOrigin } from './origins'
import { useTextModels } from './text-models'
import { AUTH, logout } from '../auth/store'
import { APP_VERSION_LABEL } from '../lib/version'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { densityOptions, measureOptions, reader, sizeOptions, spacingOptions, themeOptions } from '../workbench/reading'

defineProps<{ showLab?: boolean }>()
const { navigate, openSearch, routePath, requestExternalLeave } = useRouter()
const { current: currentTextModel, state: textModelState, load: loadTextModels } = useTextModels()
const artSettings = ref<ArtSettings | null>(null)

const mine = enterSettings()
onMounted(() => {
  void loadMedia(mine)
  void loadTextModels()
  void readArtSettings().then(next => { artSettings.value = next }).catch(() => {})
  if (!ORIGINS.loaded) void hydrateOrigins()
})

const showOriginsSection = computed(() => !isAndroidHost() && Boolean(ORIGINS.lanOrigin || ORIGINS.publicOrigin))
const hasBothOrigins = computed(() => Boolean(ORIGINS.lanOrigin && ORIGINS.publicOrigin))
const currentOriginLabel = computed(() => (ORIGINS.current === 'lan' ? '局域网' : ORIGINS.current === 'public' ? '公网' : '本机'))
const currentOriginAddress = computed(() =>
  ORIGINS.current === 'lan' ? ORIGINS.lanOrigin : ORIGINS.current === 'public' ? ORIGINS.publicOrigin : location.origin,
)

const originOptions = [
  { kind: 'lan' as const, label: '局域网' },
  { kind: 'public' as const, label: '公网' },
]

const originItems = computed(() => {
  void routePath.value
  const items: Array<{ kind: PreferredOrigin; label: string; origin: string; url: string }> = []
  if (ORIGINS.lanOrigin) {
    items.push({ kind: 'lan', label: '局域网', origin: ORIGINS.lanOrigin, url: buildSwitchUrl(ORIGINS.lanOrigin, location) })
  }
  if (ORIGINS.publicOrigin) {
    items.push({ kind: 'public', label: '公网', origin: ORIGINS.publicOrigin, url: buildSwitchUrl(ORIGINS.publicOrigin, location) })
  }
  return items
})

function chooseDefault(kind: PreferredOrigin) {
  void setPreferredOrigin(kind)
}

const aiModelsSummary = computed(() => {
  const parts: string[] = []
  if (currentTextModel.value) parts.push(`通用 · ${currentTextModel.value.model}`)
  else if (textModelState.loading) parts.push('读取中…')
  else if (textModelState.error) parts.push(textModelState.error)
  const s = artSettings.value
  if (s) {
    const available = s.services.filter(item => item.available)
    const preferred = available.find(item => item.id === s.defaultService) ?? available[0]
    if (s.defaultService === 'comfyui' && available.some(item => item.id === 'comfyui')) parts.push('生图 · ComfyUI')
    else if (s.router.activeSource === 'router' && s.router.model) parts.push(`生图 · ${s.router.model}`)
    else if (preferred) parts.push(`生图 · ${preferred.label}`)
  }
  return parts.join(' · ') || '配置通用模型与生图模型'
})

const mediaLabel = computed(() => {
  const m = SETTINGS.media
  if (!m) return '状态未知'
  switch (m.status) {
    case 'ready': return `已就绪${m.provider ? ` · ${m.provider}` : ''}`
    case 'unconfigured': return '尚未配置出图供应商'
    case 'unreachable': return `连不上${m.provider ? ` · ${m.provider}` : ''}`
    case 'invalid_config': return '配置无效'
    default: return m.status
  }
})

const showMediaRow = computed(() => {
  if (SETTINGS.media) return SETTINGS.media.status !== 'unconfigured'
  return SETTINGS.mediaState === 'error'
})

const rowClass = 'group flex min-h-[var(--row-min-h)] w-full items-center gap-3.5 px-4 py-[var(--row-py)] text-left outline-none transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:px-5 md:hover:bg-sel-side md:active:bg-sel-side md:focus-visible:outline-hidden md:focus-visible:ring-2 md:focus-visible:ring-ring/45'
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-[var(--section-gap)] px-4 pt-4 pb-safe sm:px-8 md:pt-8 md:pb-12">
        <header class="hidden items-center justify-between gap-3 md:flex">
          <h1 class="page-title min-w-0 flex-1 truncate tracking-tight text-ink">设置</h1>
        </header>

        <section v-if="!STUDIO_SHELL.desktop" aria-labelledby="settings-shortcuts-heading" class="space-y-2">
          <h2 id="settings-shortcuts-heading" class="text-row font-semibold text-ink md:text-head">常用入口</h2>
          <div class="ios-group ios-list [--ios-divider-inset:3rem]">
            <AtelierListRow
              link-component="a"
              :link-props="{ href: '/jobs', 'data-settings-shortcut': '' }"
              title="任务"
              :chevron="true"
              @click.prevent="navigate('/jobs', { transition: 'push' })"
            >
              <template #media><IconTasks class="size-5 text-ink-2" aria-hidden="true" /></template>
              <template #subtitle><span class="mt-0.5 block text-meta leading-relaxed text-ink-3">查看生成与批处理进度</span></template>
            </AtelierListRow>
            <AtelierListRow link-component="button" :link-props="{ type: 'button', 'data-settings-shortcut': '' }" title="全站搜索" :chevron="true" @click="openSearch()">
              <template #media><IconSearch class="size-5 text-ink-2" aria-hidden="true" /></template>
              <template #subtitle><span class="mt-0.5 block text-meta leading-relaxed text-ink-3">查找记录、正文与人物</span></template>
            </AtelierListRow>
            <AtelierListRow
              link-component="a"
              :link-props="{ href: '/settings/connections', 'data-settings-shortcut': '' }"
              title="连接"
              :chevron="true"
              @click.prevent="navigate('/settings/connections', { transition: 'push' })"
            >
              <template #media><IconLink class="size-5 text-ink-2" aria-hidden="true" /></template>
              <template #subtitle><span class="mt-0.5 block text-meta leading-relaxed text-ink-3">配对助手与管理连接</span></template>
            </AtelierListRow>
            <AtelierListRow
              link-component="a"
              :link-props="{ href: '/settings/models', 'data-ai-models': '', 'data-text-models': '', 'data-settings-shortcut': '' }"
              title="AI 模型"
              :chevron="true"
              @click.prevent="navigate('/settings/models', { transition: 'push' })"
            >
              <template #media><IconModels class="size-5 text-ink-2" aria-hidden="true" /></template>
              <template #subtitle><span class="mt-0.5 block text-meta leading-relaxed text-balance text-ink-3 [overflow-wrap:anywhere]">{{ aiModelsSummary }}</span></template>
            </AtelierListRow>
          </div>
        </section>

        <!-- 连接与服务 -->
        <section v-if="showMediaRow || STUDIO_SHELL.desktop" aria-labelledby="connections-cap" class="space-y-2">
          <h2 id="connections-cap" class="text-row font-semibold text-ink md:text-head"><span class="hidden md:inline">连接与服务</span><span class="md:hidden">服务状态</span></h2>
          <div class="ios-group ios-list ios-list-icon md:[--ios-divider-inset:3.375rem]">
            <a
              v-if="STUDIO_SHELL.desktop"
              href="/settings/connections"
              :class="rowClass"
              @click.prevent="navigate('/settings/connections', { transition: 'push' })"
            >
              <IconLink class="size-5 shrink-0 text-ink-2" />
              <span class="min-w-0 flex-1">
                <span class="block text-row font-medium text-ink">连接</span>
                <span class="mt-0.5 line-clamp-2 text-pretty whitespace-normal text-meta text-ink-3 [overflow-wrap:anywhere] md:line-clamp-1">配对助手与管理连接</span>
              </span>
              <IconChevronRight class="size-4 flex-none text-ink-3/70 transition md:group-hover:translate-x-0.5" />
            </a>

            <a
              v-if="STUDIO_SHELL.desktop"
              href="/settings/models"
              data-ai-models
              data-text-models
              :class="rowClass"
              @click.prevent="navigate('/settings/models', { transition: 'push' })"
            >
              <IconModels class="size-5 shrink-0 text-ink-2" />
              <span class="min-w-0 flex-1">
                <span class="block text-row font-medium text-ink">AI 模型</span>
                <span class="mt-0.5 line-clamp-2 text-pretty whitespace-normal text-meta text-ink-3 [overflow-wrap:anywhere] md:line-clamp-1">{{ aiModelsSummary }}</span>
              </span>
              <IconChevronRight class="size-4 flex-none text-ink-3/70 transition md:group-hover:translate-x-0.5" />
            </a>

            <a
              v-if="showLab"
              href="/settings/lab"
              :class="rowClass"
              @click.prevent="navigate('/settings/lab', { transition: 'push' })"
            >
              <FlaskConical class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block text-row font-medium text-ink">AI 实验室</span>
                <span class="mt-0.5 line-clamp-2 text-pretty whitespace-normal text-meta text-ink-3 [overflow-wrap:anywhere] md:line-clamp-1">管理提示词与 Skill，测试和比较版本</span>
              </span>
              <IconChevronRight class="size-4 flex-none text-ink-3/70 transition md:group-hover:translate-x-0.5" />
            </a>

            <div
              v-if="showMediaRow || STUDIO_SHELL.desktop"
              class="flex min-h-[var(--row-min-h)] items-center gap-3.5 px-4 py-[var(--row-py)] md:px-5"
            >
              <Sparkles class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="text-meta font-medium text-ink-3">出图供应商</p>
                <div v-if="SETTINGS.mediaState === 'loading' && !SETTINGS.media" role="status" class="mt-1">
                  <span class="sr-only">正在读取…</span>
                  <div class="atelier-skeleton h-4 w-36 animate-pulse" aria-hidden="true" />
                </div>
                <p v-else class="mt-0.5 text-ui font-medium text-ink-2" data-media-status>{{ mediaLabel }}</p>
              </div>
            </div>
          </div>
        </section>

        <!-- 外观 -->
        <section aria-labelledby="appearance-cap" class="space-y-2">
          <h2 id="appearance-cap" class="text-row font-semibold text-ink md:text-head">外观</h2>
          <div data-appearance-card class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <div class="flex min-h-[var(--row-min-h)] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 sm:gap-3 md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">主题</span>
              <AtelierSegmented
                :model-value="reader.theme"
                :options="themeOptions"
                aria-label="主题"
                size="xs"
                @update:model-value="reader.theme = $event"
              />
            </div>
            <div class="flex min-h-[var(--row-min-h)] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 sm:gap-3 md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">界面密度</span>
              <AtelierSegmented
                :model-value="reader.density"
                :options="densityOptions"
                aria-label="界面密度"
                size="xs"
                @update:model-value="reader.density = $event"
              />
            </div>
            <div class="flex min-h-[var(--row-min-h)] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 sm:gap-3 md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">字体大小</span>
              <AtelierSegmented
                :model-value="reader.size"
                :options="sizeOptions"
                aria-label="字体大小"
                size="xs"
                @update:model-value="reader.size = $event"
              />
            </div>
            <div class="flex min-h-[var(--row-min-h)] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 sm:gap-3 md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">行距</span>
              <AtelierSegmented
                :model-value="reader.spacing"
                :options="spacingOptions"
                aria-label="行距"
                size="xs"
                @update:model-value="reader.spacing = $event"
              />
            </div>
            <div class="hidden min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3 md:flex md:px-5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">正文宽度</span>
              <AtelierSegmented
                :model-value="reader.measure"
                :options="measureOptions"
                aria-label="正文宽度"
                size="xs"
                @update:model-value="reader.measure = $event"
              />
            </div>
          </div>
        </section>

        <!-- 访问入口 -->
        <section v-if="showOriginsSection" class="space-y-2" aria-labelledby="origins-cap" data-origins-section>
          <h2 id="origins-cap" class="text-row font-semibold text-ink md:text-head">访问入口</h2>
          <div class="ios-group ios-list ios-list-icon md:[--ios-divider-inset:3.375rem]">
            <div :class="{ 'max-md:hidden': !hasBothOrigins }" class="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 md:min-h-12 md:gap-3 md:px-5 md:py-3.5">
              <p class="min-w-0 flex-1 text-ui text-ink-2" data-current-origin>
                当前通过{{ currentOriginLabel }}访问<span v-if="currentOriginAddress" class="hidden break-all text-ink-3 md:inline"> · {{ currentOriginAddress }}</span>
              </p>

              <div v-if="hasBothOrigins" class="atelier-seg flex flex-wrap items-center gap-0.5 rounded-full" role="group" aria-label="默认访问入口">
                <Button
                  v-for="opt in originOptions"
                  :key="opt.kind"
                  type="button"
                  size="sm"
                  variant="ghost"
                  :data-default-origin="opt.kind"
                  :aria-pressed="ORIGINS.preferred === opt.kind"
                  :disabled="ORIGINS.saving"
                  class="min-h-11 rounded-lg border px-3 text-ui md:min-h-8 md:text-meta"
                  :class="ORIGINS.preferred === opt.kind ? 'border-line bg-seg-thumb font-semibold text-ink hover:bg-seg-thumb' : 'border-transparent font-medium text-ink-3 hover:border-transparent hover:bg-transparent hover:text-ink'"
                  @click="chooseDefault(opt.kind)"
                >
                  {{ opt.label }}
                </Button>
              </div>
            </div>

            <div
              v-for="item in originItems"
              :key="item.kind"
              class="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 md:min-h-12 md:gap-3 md:px-5 md:py-3.5"
            >
              <div class="flex min-w-0 flex-1 items-center gap-3.5">
                <component :is="item.kind === 'lan' ? IconWifi : IconGlobe" class="size-5 shrink-0 text-ink-2" />
                <div class="min-w-0 flex-1 space-y-0.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-ui font-medium text-ink">{{ item.label }}</span>
                    <span
                      v-if="hasBothOrigins && ORIGINS.preferred === item.kind"
                      class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3"
                    >默认</span>
                  </div>
                  <p class="break-all text-meta text-ink-3">{{ item.origin }}</p>
                </div>
              </div>
              <span v-if="ORIGINS.current === item.kind" class="rounded-full bg-accent-brand-soft px-2.5 py-1 text-meta font-medium text-accent-brand">当前使用</span>
              <Button
                v-else
                type="button"
                variant="outline"
                size="sm"
                :data-switch-origin="item.kind"
                :data-origin-target="item.url"
                class="min-h-11 shrink-0 rounded-full px-3.5 sm:min-h-8"
                @click="switchToOrigin(item.kind, requestExternalLeave)"
              >
                切到{{ item.label }}
              </Button>
            </div>
          </div>

          <p v-if="ORIGINS.error" role="alert" class="px-4 text-ui text-brand">{{ ORIGINS.error }}</p>
          <p v-if="hasBothOrigins" class="px-4 text-meta text-ink-3">切换后仍打开当前页面。局域网和公网分别登录，首次切换需重新登录。</p>
        </section>

        <!-- 关于 -->
        <section class="space-y-2" aria-labelledby="about-cap">
          <h2 id="about-cap" class="text-row font-semibold text-ink md:text-head">关于</h2>
          <div class="ios-group px-4 py-1 md:px-5 md:py-4">
            <div class="flex min-h-[var(--row-min-h)] items-center justify-between gap-3">
              <span class="text-row font-normal text-ink md:text-ui md:font-medium">版本号</span>
              <span class="text-ui text-ink-3 tabular-nums" data-app-version>{{ APP_VERSION_LABEL }}</span>
            </div>
            <p class="mt-3 hidden text-ui leading-7 text-ink-2 md:block">Sth 在本机运行，作品、角色、日记与任务都保存在这台机器上。助手通过连接码配对后才能访问；网页和助手看到的是同一个工作区。</p>
          </div>
        </section>

        <!-- 账户与退出 -->
        <section v-if="AUTH.mode === 'session'" class="space-y-2">
          <h2 class="text-row font-semibold text-ink md:text-head md:hidden">账户</h2>
          <div class="ios-group flex min-h-[var(--row-min-h)] flex-wrap items-center justify-between gap-3 px-4 py-[var(--row-py)] md:px-5 md:py-4">
            <div class="min-w-0 flex-1">
              <p class="text-ui font-medium text-ink">会话登录</p>
              <p class="text-meta text-ink-3">退出后会清除当前浏览器的工作区登录状态。</p>
            </div>
            <Button variant="outline" class="min-h-11 rounded-full px-4 text-ui shadow-none md:min-h-9" :disabled="AUTH.busy" @click="logout">
              {{ AUTH.busy ? '正在退出…' : '退出登录' }}
            </Button>
          </div>
          <p v-if="AUTH.error" role="alert" class="px-4 text-ui text-brand">{{ AUTH.error }}</p>
        </section>
      </div>
    </ScrollArea>
  </section>
</template>
