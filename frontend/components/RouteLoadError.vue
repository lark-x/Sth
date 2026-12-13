<script setup lang="ts">
// 异步路由分块加载失败兜底卡片，允许用户一键刷新页面或返回首页。
import { Button } from './ui/button'
import { useRouter } from '../navigation/context'

const { navigate } = useRouter()

function reloadPage() {
  window.location.reload()
}
</script>

<template>
  <section role="alert" class="mx-auto my-8 max-w-md space-y-4 rounded-lg border border-line bg-paper p-5 text-ink">
    <h1 class="text-head font-semibold">页面加载失败</h1>
    <p class="text-ui text-ink-2">页面模块没有加载成功，可能是服务刚刚更新。</p>
    <div class="flex flex-wrap gap-2">
      <Button type="button" variant="default" class="min-h-11 sm:min-h-9" @click="reloadPage">重新加载</Button>
      <Button type="button" variant="outline" class="min-h-11 sm:min-h-9" @click="navigate('/')">回到首页</Button>
    </div>
  </section>
</template>
