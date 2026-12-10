<script setup lang="ts">
import { computed, inject, onMounted } from 'vue'
import { ArrowLeft, ChevronRight } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { SETTINGS, enterSettings, loadMedia } from './store'
import { AUTH, logout } from '../auth/store'

const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })
const returnToLibrary = inject<() => void>('domainEscape', () => {})

const mine = enterSettings()
onMounted(() => { void loadMedia(mine) })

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
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 flex-none text-ink-2 md:hidden" @click="returnToLibrary()"><ArrowLeft class="size-4" /></Button>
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

        <a
          href="/settings/projects"
          class="group flex min-h-11 items-center gap-3 rounded-md px-3 py-3 outline-none transition-colors hover:bg-sel-paper/60 focus-visible:ring-2 focus-visible:ring-ring/45"
          @click.prevent="navigate('/settings/projects')"
        >
          <div class="min-w-0 flex-1">
            <p class="text-ui font-semibold text-ink">作品设定与导出</p>
            <p class="mt-0.5 text-meta text-ink-3">作品层级、视觉圣经与离线 Story Pack 自检</p>
          </div>
          <ChevronRight class="size-4 flex-none text-ink-3" />
        </a>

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
