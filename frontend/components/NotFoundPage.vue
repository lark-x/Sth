<script setup lang="ts">
// 受控 404 页面：路由未命中或地址形状/编码非法时展示。
import { LinkSlashIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useRouter } from '../navigation/context'

defineProps<{ displayPath: string }>()
const { navigate } = useRouter()
</script>

<template>
  <section class="min-h-0 flex-1 overflow-y-auto bg-paper">
    <div class="workspace-empty mx-auto max-w-lg">
      <LinkSlashIcon aria-hidden="true" />
      <h1 class="text-title font-semibold text-ink">没有这个页面</h1>
      <p class="max-w-full text-ui leading-relaxed text-ink-2 [overflow-wrap:anywhere]">请检查地址「{{ displayPath }}」，这条链接可能已经失效。</p>
      <Button as-child variant="default" class="min-h-11 rounded-xl">
        <a href="/" @click.prevent="navigate('/')">回到首页「今天」</a>
      </Button>
    </div>
  </section>
</template>
