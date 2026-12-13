<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { ArrowLeft, ChevronRight, Globe, Wifi } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useRouter } from '../navigation/context'
import { SETTINGS, enterSettings, loadMedia } from './store'
import { ORIGINS, buildSwitchUrl, hydrateOrigins, isAndroidHost, setPreferredOrigin, switchToOrigin, type PreferredOrigin } from './origins'
import { AUTH, logout } from '../auth/store'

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
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回首页" class="-ml-2 flex-none text-ink-2 md:hidden" @click="navigate('/')"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">设置</h1>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto max-w-[36em] px-5 pb-16 pt-4 sm:px-14">
        <a
          href="/settings/connections"
          class="group flex min-h-11 items-center gap-3 rounded-md px-3 py-3 outline-none transition-colors hover:bg-sel-paper/60 focus-visible:ring-2 focus-visible:ring-ring/45"
          @click.prevent="navigate('/settings/connections')"
        >
          <div class="min-w-0 flex-1">
            <p class="text-ui font-semibold text-ink">连接</p>
            <p class="mt-0.5 text-meta text-ink-3">配对助手、撤销连接、查看出图供应商状态</p>
          </div>
          <ChevronRight class="size-4 flex-none text-ink-3" />
        </a>

        <section v-if="showOriginsSection" class="mt-8" aria-labelledby="origins-cap" data-origins-section>
          <h2 id="origins-cap" class="text-cap font-semibold tracking-wide text-ink-3">访问入口</h2>
          <p class="mt-2 text-ui text-ink-2" data-current-origin>
            当前通过{{ currentOriginLabel }}访问<span v-if="currentOriginAddress" class="break-all text-ink-3"> · {{ currentOriginAddress }}</span>
          </p>

          <div v-if="hasBothOrigins" class="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="默认访问入口">
            <span class="text-meta text-ink-3">默认入口</span>
            <Button
              v-for="opt in originOptions"
              :key="opt.kind"
              type="button"
              size="sm"
              :variant="ORIGINS.preferred === opt.kind ? 'default' : 'outline'"
              :data-default-origin="opt.kind"
              :aria-pressed="ORIGINS.preferred === opt.kind"
              :disabled="ORIGINS.saving"
              class="min-h-11 sm:min-h-8"
              @click="chooseDefault(opt.kind)"
            >
              {{ opt.label }}
            </Button>
          </div>

          <div class="mt-3 divide-y divide-line rounded-lg border border-line bg-paper">
            <div
              v-for="item in originItems"
              :key="item.kind"
              class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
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
              <span v-if="ORIGINS.current === item.kind" class="text-meta font-medium text-ink-2">当前使用</span>
              <Button
                v-else
                type="button"
                variant="outline"
                size="sm"
                :data-switch-origin="item.kind"
                :data-origin-target="item.url"
                class="min-h-11 shrink-0 sm:min-h-8"
                @click="switchToOrigin(item.kind, requestExternalLeave)"
              >
                切到{{ item.label }}
              </Button>
            </div>
          </div>

          <p v-if="ORIGINS.error" role="alert" class="mt-2 text-ui text-brand">{{ ORIGINS.error }}</p>
          <p class="mt-2 text-meta text-ink-3">切换会保留当前页面路径；局域网与公网登录状态相互独立，首次切换需重新登录。</p>
        </section>

        <section class="mt-8" aria-labelledby="media-cap">
          <h2 id="media-cap" class="text-cap font-semibold tracking-wide text-ink-3">出图供应商</h2>
          <p class="mt-2 text-ui text-ink-2" data-media-status>{{ mediaLabel }}</p>
        </section>

        <section v-if="AUTH.mode === 'session'" class="mt-8 border-t border-line pt-5">
          <Button variant="outline" class="min-h-11 text-ui" :disabled="AUTH.busy" @click="logout">{{ AUTH.busy ? '正在退出…' : '退出登录' }}</Button>
          <p v-if="AUTH.error" role="alert" class="mt-2 text-ui text-brand">{{ AUTH.error }}</p>
        </section>

        <section class="mt-8" aria-labelledby="about-cap">
          <h2 id="about-cap" class="text-cap font-semibold tracking-wide text-ink-3">关于</h2>
          <p class="mt-2 text-ui leading-7 text-ink-2">Sth 在本机运行，作品、角色、日记与任务都保存在这台机器上。助手通过连接码配对后才能访问；网页和助手看到的是同一个工作区。</p>
        </section>
      </div>
    </ScrollArea>
  </section>
</template>
