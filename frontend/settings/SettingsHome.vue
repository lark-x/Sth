<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { ChevronRight, FlaskConical, Globe, Link2, Sparkles, Type, Wifi } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useRouter } from '../navigation/context'
import { SETTINGS, enterSettings, loadMedia } from './store'
import { ORIGINS, buildSwitchUrl, hydrateOrigins, isAndroidHost, setPreferredOrigin, switchToOrigin, type PreferredOrigin } from './origins'
import { AUTH, logout } from '../auth/store'
import { APP_VERSION_LABEL } from '../lib/version'
import { STUDIO_SHELL } from '../layouts/studio-state'
import ReadingOptions from '../workbench/ReadingOptions.vue'
import { reader, sizes, themes } from '../workbench/reading'
import ArtSettings from '../art/ArtSettings.vue'
import TextModels from './TextModels.vue'

defineProps<{ showLab?: boolean }>()
const { navigate, routePath, requestExternalLeave } = useRouter()

const mine = enterSettings()
onMounted(() => {
  void loadMedia(mine)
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

const appearanceSummary = computed(() => {
  const theme = themes[reader.theme as keyof typeof themes] ?? '浅色'
  const size = sizes[reader.size as keyof typeof sizes] ?? '标准'
  return `${theme} · 正文${size}`
})
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-5 pt-3 pb-6 md:space-y-7 md:px-8 md:pt-8 md:pb-12">
        <header class="hidden items-center justify-between gap-3 md:flex">
          <h1 class="page-title min-w-0 flex-1 truncate tracking-tight text-ink">设置</h1>
        </header>

        <!-- 连接与供应商分组卡 -->
        <section aria-labelledby="connections-cap" class="space-y-1 md:space-y-2.5">
          <h2 id="connections-cap" class="mobile-section md:px-1 md:text-cap md:font-semibold md:tracking-wide md:text-ink-3">连接与服务</h2>
          <div class="divide-y divide-line md:overflow-hidden md:rounded-xl md:bg-side/65">
            <a
              href="/settings/connections"
              class="group flex min-h-14 items-center gap-3.5 px-0 py-2.5 outline-none transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:min-h-11 md:px-5 md:py-3.5 md:hover:bg-sel-paper/70 md:active:bg-sel-paper md:focus-visible:outline-hidden md:focus-visible:ring-2 md:focus-visible:ring-ring/45"
              @click.prevent="navigate('/settings/connections')"
            >
              <span class="flex size-5 shrink-0 items-center justify-center text-ink-2 md:size-9 md:rounded-xl md:bg-accent-brand-soft md:text-accent-brand" aria-hidden="true">
                <Link2 class="size-5 md:size-4" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="text-row font-normal text-ink md:font-semibold">连接</p>
                <p class="mt-0.5 truncate text-meta text-ink-3">配对助手与管理连接</p>
              </div>
              <ChevronRight class="size-4 flex-none text-ink-3 transition md:group-hover:translate-x-0.5" aria-hidden="true" />
            </a>

            <TextModels />
            <ArtSettings />
            <a v-if="showLab" href="/settings/lab"
              class="flex min-h-14 items-center gap-3.5 px-5 py-3.5 hover:bg-sel-paper focus-visible:outline-2 focus-visible:outline-ring"
              @click.prevent="navigate('/settings/lab')">
              <FlaskConical class="size-5 text-ink-2" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="text-row font-semibold">AI 实验室</p>
                <p class="text-meta text-ink-3">管理提示词与 Skill，测试和比较版本</p>
              </div>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </a>
            <div
              v-if="showMediaRow || STUDIO_SHELL.desktop"
              class="flex min-h-14 items-center gap-3.5 px-0 py-2.5 md:min-h-11 md:px-5 md:py-3.5"
            >
              <span class="flex size-5 shrink-0 items-center justify-center text-ink-2 md:size-9 md:rounded-xl md:bg-chip" aria-hidden="true">
                <Sparkles class="size-5 md:size-4" />
              </span>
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

        <section v-if="!showLab" aria-labelledby="appearance-cap" class="space-y-1 md:space-y-2.5">
          <h2 id="appearance-cap" class="mobile-section md:px-1 md:text-cap md:font-semibold md:tracking-wide md:text-ink-3">外观</h2>
          <div class="divide-y divide-line md:overflow-hidden md:rounded-xl md:bg-side/65">
            <ReadingOptions>
              <template #trigger>
                <Button
                  type="button"
                  variant="ghost"
                  class="group h-auto min-h-14 w-full justify-start gap-3.5 rounded-none px-0 py-2.5 text-left whitespace-normal has-[>svg]:px-0 active:bg-chip md:min-h-11 md:px-5 md:py-3.5 md:has-[>svg]:px-5 md:hover:bg-sel-paper/70"
                >
                  <span class="flex size-5 shrink-0 items-center justify-center text-ink-2 md:size-9 md:rounded-xl md:bg-chip">
                    <Type class="size-5 md:size-4" aria-hidden="true" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-row font-normal text-ink md:font-semibold">外观与排版</span>
                    <span class="mt-0.5 block truncate text-meta font-normal text-ink-3">{{ appearanceSummary }}</span>
                  </span>
                  <ChevronRight class="size-4 shrink-0 text-ink-3 md:group-hover:translate-x-0.5" aria-hidden="true" />
                </Button>
              </template>
            </ReadingOptions>
          </div>
        </section>

        <!-- 访问入口分组卡 -->
        <section v-if="showOriginsSection" class="space-y-1 md:space-y-2.5" aria-labelledby="origins-cap" data-origins-section>
          <h2 id="origins-cap" class="mobile-section md:px-1 md:text-cap md:font-semibold md:tracking-wide md:text-ink-3">访问入口</h2>
          <div class="divide-y divide-line md:overflow-hidden md:rounded-xl md:bg-side/65">
            <div :class="{ 'max-md:hidden': !hasBothOrigins }" class="flex min-h-14 flex-wrap items-center justify-between gap-2 px-0 py-2.5 md:min-h-11 md:gap-3 md:px-5 md:py-3.5">
              <p class="min-w-0 flex-1 text-ui text-ink-2" data-current-origin>
                当前通过{{ currentOriginLabel }}访问<span v-if="currentOriginAddress" class="hidden break-all text-ink-3 md:inline"> · {{ currentOriginAddress }}</span>
              </p>

              <div v-if="hasBothOrigins" class="atelier-seg flex flex-wrap items-center gap-1" role="group" aria-label="默认访问入口">
                <Button
                  v-for="opt in originOptions"
                  :key="opt.kind"
                  type="button"
                  size="sm"
                  variant="ghost"
                  :data-default-origin="opt.kind"
                  :aria-pressed="ORIGINS.preferred === opt.kind"
                  :disabled="ORIGINS.saving"
                  class="min-h-11 rounded-lg px-3 text-meta font-medium sm:min-h-8"
                  :class="ORIGINS.preferred === opt.kind ? 'bg-paper text-ink shadow-xs hover:bg-paper' : 'text-ink-2 hover:bg-transparent hover:text-ink'"
                  @click="chooseDefault(opt.kind)"
                >
                  {{ opt.label }}
                </Button>
              </div>
            </div>

            <div
              v-for="item in originItems"
              :key="item.kind"
              class="flex min-h-14 flex-wrap items-center justify-between gap-2 px-0 py-3 md:min-h-11 md:gap-3 md:px-5 md:py-3.5"
            >
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="flex flex-wrap items-center gap-2">
                  <component :is="item.kind === 'lan' ? Wifi : Globe" class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <span class="text-ui font-medium text-ink">{{ item.label }}</span>
                  <span
                    v-if="hasBothOrigins && ORIGINS.preferred === item.kind"
                    class="rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3"
                  >默认</span>
                </div>
                <p class="break-all text-meta text-ink-3">{{ item.origin }}</p>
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

          <p v-if="ORIGINS.error" role="alert" class="px-1 text-ui text-brand">{{ ORIGINS.error }}</p>
          <p v-if="hasBothOrigins" class="px-1 text-meta text-ink-3">切换会保留当前页面路径；局域网与公网登录状态相互独立，首次切换需重新登录。</p>
        </section>

        <!-- 关于卡片 -->
        <section class="space-y-1 md:space-y-2.5" aria-labelledby="about-cap">
          <h2 id="about-cap" class="mobile-section md:px-1 md:text-cap md:font-semibold md:tracking-wide md:text-ink-3">关于</h2>
          <div class="px-0 py-2.5 md:rounded-xl md:bg-side/65 md:p-6">
            <div class="flex min-h-11 items-center justify-between gap-3">
              <span class="text-row font-normal text-ink md:text-ui md:font-medium">版本号</span>
              <span class="text-ui text-ink-2" data-app-version>{{ APP_VERSION_LABEL }}</span>
            </div>
            <p class="mt-3 hidden text-ui leading-7 text-ink-2 md:block">Sth 在本机运行，作品、角色、日记与任务都保存在这台机器上。助手通过连接码配对后才能访问；网页和助手看到的是同一个工作区。</p>
          </div>
        </section>

        <!-- 账户与退出卡片 -->
        <section v-if="AUTH.mode === 'session'" class="space-y-1 md:space-y-2">
          <h2 class="mobile-section md:hidden">账户</h2>
          <div class="flex min-h-14 flex-wrap items-center justify-between gap-3 px-0 py-2.5 md:min-h-11 md:rounded-xl md:bg-side/65 md:px-5 md:py-4">
            <div class="min-w-0 flex-1">
              <p class="text-ui font-medium text-ink">会话登录</p>
              <p class="text-meta text-ink-3">退出后会清除当前浏览器的工作区登录状态。</p>
            </div>
            <Button variant="outline" class="min-h-11 rounded-full px-4 text-ui" :disabled="AUTH.busy" @click="logout">
              {{ AUTH.busy ? '正在退出…' : '退出登录' }}
            </Button>
          </div>
          <p v-if="AUTH.error" role="alert" class="px-1 text-ui text-brand">{{ AUTH.error }}</p>
        </section>
      </div>
    </ScrollArea>
  </section>
</template>
