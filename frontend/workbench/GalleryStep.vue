<script setup lang="ts">
// 作品页「素材画廊」标签（PRODUCT.md）：承接资产馆的视觉画廊与详情抽屉，数据仍来自资产馆 store。
import { watch } from 'vue'
import { Button } from '@/components/ui/button'
import AssetInspectorDrawer from '../vault/AssetInspectorDrawer.vue'
import VaultGalleryView from '../vault/VaultGalleryView.vue'
import { VAULT, loadVault } from '../vault/store'

const props = defineProps<{ projectId: string }>()
watch(() => props.projectId, id => { void loadVault(id) }, { immediate: true })
</script>

<template>
  <section data-gallery-step aria-labelledby="gallery-step-title" class="space-y-4">
    <h2 id="gallery-step-title" class="text-head font-semibold text-ink">素材画廊</h2>
    <div v-if="VAULT.error" role="alert" class="flex flex-wrap items-center gap-2">
      <p class="text-ui text-brand">{{ VAULT.error }}</p>
      <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="loadVault(projectId)">重新读取</Button>
    </div>
    <VaultGalleryView />
    <AssetInspectorDrawer />
  </section>
</template>
