<script setup lang="ts">
// 受控 404 页面：路由未命中或地址形状/编码非法时展示。
import { useRouter } from '../navigation/context'

defineProps<{ displayPath: string }>()
const { navigate } = useRouter()
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5 sm:px-8">
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">没有这个页面</h1>
    </header>
    <div class="px-5 py-4 text-ui leading-7 text-ink-2 sm:px-8">
      <p>「{{ displayPath }}」不是 Sth 的页面。地址可能抄错了，也可能来自已经删除的旧链接。</p>
      <p class="mt-2">
        <a href="/" class="text-ink underline" @click.prevent="navigate('/')">回到首页「今天」</a>
      </p>
    </div>
  </section>
</template>
