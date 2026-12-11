<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { AUTH, login } from './store'
import QuietHarbor from '../components/QuietHarbor.vue'

const password = ref('')
onMounted(() => { void nextTick(() => document.getElementById('workspace-password')?.focus()) })
async function submit() {
  if (AUTH.ready && !AUTH.busy) await login(password.value)
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-side px-4 py-8 pt-safe safe-top-base-8 pb-safe">
    <section class="w-full max-w-md overflow-hidden rounded-xl border border-line bg-paper shadow-paper" aria-labelledby="login-title">
      <QuietHarbor class="mt-6 w-full" />
      <div class="px-7 pt-3 pb-9 sm:px-12 sm:pb-12">
        <h1 id="login-title" class="text-title font-semibold tracking-tight text-ink">Sth 工作区</h1>
        <p v-if="!AUTH.ready || AUTH.expired" class="mt-2 text-ui text-ink-2">{{ AUTH.ready ? '登录状态已失效，请重新登录。' : '正在检查登录状态…' }}</p>
        <form v-if="AUTH.ready" class="mt-6 space-y-4" action="/api/web/session/login" method="post" @submit.prevent="submit">
          <div class="space-y-2">
            <label for="workspace-password" class="text-ui font-medium text-ink">工作区密码</label>
            <Input
              id="workspace-password"
              v-model="password"
              class="min-h-12 w-full bg-paper px-3 text-body text-ink focus-visible:ring-2 focus-visible:ring-ring/45"
              type="password"
              name="password"
              autocomplete="current-password"
              enterkeyhint="done"
              autocapitalize="off"
              spellcheck="false"
              required
              placeholder="输入工作区密码"
              :disabled="AUTH.busy"
            />
          </div>
          <p v-if="AUTH.error" role="alert" class="text-ui text-brand">{{ AUTH.error }}</p>
          <Button class="min-h-11 w-full text-ui" type="submit" :disabled="AUTH.busy || !password">
            {{ AUTH.busy ? '正在登录…' : '登录' }}
          </Button>
        </form>
      </div>
    </section>
  </main>
</template>
