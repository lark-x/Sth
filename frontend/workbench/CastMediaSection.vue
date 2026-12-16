<script setup lang="ts">
// 角色/设定的视觉参考图、外貌材质硬约束与声音参考编辑区块。
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import { assetContentHref, type AssetMetadata } from '../api/assets'
import type { CardMediaModel } from '../projects/card-mapper'

defineProps<{
  uid: string
  editorKey: string
  cardModel: CardMediaModel
  assetNames: Record<string, string>
  mediaErrors: Record<string, boolean>
}>()

const emit = defineEmits<{
  addVisualRef: [asset: AssetMetadata]
  addVoiceRef: [asset: AssetMetadata]
}>()
</script>

<template>
  <section class="space-y-6 border-t border-line pt-6">
    <h3 class="text-head font-semibold tracking-tight text-ink">视觉与声音参考</h3>
    <div class="space-y-3">
      <h4 class="text-meta font-medium text-ink-2">视觉参考图</h4>
      <AssetPickerUpload :key="`${editorKey}-images`" mode="picker" kind="image" compact label="上传或选择参考图" :exclude-ids="cardModel.visualRefAssetIds" @select="emit('addVisualRef', $event)" />
      <ul v-if="cardModel.visualRefAssetIds.length" aria-label="已选视觉参考图" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="(id, index) in cardModel.visualRefAssetIds" :key="id" class="min-w-0 space-y-2">
          <img
            v-if="!mediaErrors[id]"
            :src="assetContentHref(id)"
            :alt="assetNames[id] || `视觉参考图 ${index + 1}`"
            loading="lazy"
            class="aspect-square w-full rounded-2xl border border-line bg-side object-contain"
            @error="mediaErrors[id] = true"
          />
          <p v-else class="rounded-2xl bg-side p-4 text-ui text-ink-2">参考图暂时无法预览，引用仍保留。</p>
          <div class="flex min-w-0 items-center gap-2">
            <span class="min-w-0 flex-1 break-words text-meta text-ink-2">{{ assetNames[id] || `参考图 ${index + 1}` }}</span>
            <Button type="button" variant="ghost" class="min-h-11 min-w-11 rounded-lg text-ui sm:min-h-8 sm:min-w-0" :aria-label="`移除参考图 ${index + 1}`" @click="cardModel.visualRefAssetIds.splice(index, 1)">移除</Button>
          </div>
        </li>
      </ul>
    </div>

    <div class="space-y-2 rounded-xl bg-side/70 p-4 transition focus-within:bg-paper focus-within:ring-1 focus-within:ring-line">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label :for="`${uid}-appearance`" class="block text-meta font-semibold text-ink-2">外貌 / 材质硬约束</label>
        <span class="rounded-full bg-accent-brand-soft px-2.5 py-0.5 text-cap font-medium text-accent-brand">传给生图模型</span>
      </div>
      <p :id="`${uid}-appearance-help`" class="sr-only">写明绝对不能画错的特征（发色、服饰、材质、体态），将自动传给画图模型。</p>
      <Textarea
        :id="`${uid}-appearance`"
        v-model="cardModel.appearanceSpec"
        name="appearance"
        rows="3"
        maxlength="100000"
        class="border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0"
        :aria-describedby="`${uid}-appearance-help`"
        placeholder="必须保持的固定视觉特征（例如：左眼下有一颗痣、旧呢大衣、旧银耳环）…"
      />
    </div>

    <div class="space-y-3 border-t border-line pt-5">
      <h4 class="text-meta font-medium text-ink-2">声音参考（可选）</h4>
      <AssetPickerUpload :key="`${editorKey}-audio`" mode="picker" kind="audio" compact label="上传或选择声音参考" :exclude-ids="cardModel.voiceRefAssetIds" @select="emit('addVoiceRef', $event)" />
      <ul v-if="cardModel.voiceRefAssetIds.length" aria-label="已选声音参考" class="space-y-4">
        <li v-for="(id, index) in cardModel.voiceRefAssetIds" :key="id" class="min-w-0 space-y-2 rounded-2xl bg-side/70 p-3">
          <div class="flex items-center gap-2">
            <span class="min-w-0 flex-1 break-words text-ui text-ink-2">{{ assetNames[id] || `声音参考 ${index + 1}` }}</span>
            <Button type="button" variant="ghost" class="min-h-11 min-w-11 rounded-lg text-ui sm:min-h-8 sm:min-w-0" :aria-label="`移除声音参考 ${index + 1}`" @click="cardModel.voiceRefAssetIds.splice(index, 1)">移除</Button>
          </div>
          <audio
            controls
            preload="none"
            :src="assetContentHref(id)"
            :aria-label="`试听${assetNames[id] || `声音参考 ${index + 1}`}`"
            class="w-full min-w-0 max-w-full"
            @error="mediaErrors[id] = true"
          />
          <p v-if="mediaErrors[id]" class="text-meta text-ink-2">音频暂时无法播放，引用仍保留。</p>
        </li>
      </ul>
    </div>
  </section>
</template>
