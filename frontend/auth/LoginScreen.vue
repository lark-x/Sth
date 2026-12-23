<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { APP_VERSION_LABEL } from '../lib/version'
import { AUTH, login } from './store'

const password = ref('')
onMounted(() => { void nextTick(() => document.getElementById('workspace-password')?.focus()) })
async function submit() {
  if (AUTH.ready && !AUTH.busy) await login(password.value)
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-grouped-bg px-4 py-8 pt-safe safe-top-base-8 pb-safe md:bg-canvas">
    <section class="ios-group w-full max-w-sm rounded-3xl p-7 sm:p-8 md:atelier-surface-group md:shadow-lg" aria-labelledby="login-title">
      <div class="flex items-center gap-2.5 text-ink">
        <img src="../../web/assets/app-icon.svg" alt="" class="size-8" />
        <span class="text-head font-semibold tracking-tight">Sth</span>
        <span class="text-meta text-ink-3" data-app-version>{{ APP_VERSION_LABEL }}</span>
      </div>

      <h1 id="login-title" class="page-title mt-5 text-ink">进入工作区</h1>
      <p v-if="!AUTH.ready || AUTH.expired" class="mt-2 text-ui text-ink-2">
        {{ AUTH.ready ? '登录状态已失效，请重新登录。' : '正在检查登录状态…' }}
      </p>

      <form v-if="AUTH.ready" class="mt-6 space-y-4" action="/api/web/session/login" method="post" @submit.prevent="submit">
        <div class="space-y-1.5">
          <label for="workspace-password" class="block text-meta font-medium text-ink-2">工作区密码</label>
          <Input
            id="workspace-password"
            v-model="password"
            class="min-h-11 w-full rounded-xl bg-side px-3 text-body text-ink"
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
        <Button class="min-h-11 w-full rounded-full text-ui font-semibold" type="submit" :disabled="AUTH.busy || !password">
          {{ AUTH.busy ? '正在登录…' : '登录' }}
        </Button>
      </form>
    </section>
  </main>
</template>
