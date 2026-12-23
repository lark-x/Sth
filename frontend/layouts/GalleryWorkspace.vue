<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { artSourceFor } from '../navigation/art-source'
import GalleryPage from '../gallery/GalleryPage.vue'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'

const ArtPage = lazyView(() => import('../art/ArtPage.vue'))
const { navigate, back, replace, routePath, navDirection } = useRouter()
const gallery = ref<InstanceType<typeof GalleryPage>>()
const params = computed(() => new URL(routePath.value, location.origin).searchParams)
const source = computed(() => params.value.get('compose'))
const origin = computed(() => artSourceFor(params.value.get('source')))
const branch = computed(() => params.value.get('branch') || undefined)
const composing = computed(() => source.value !== null)
const pageTransition = computed(() => navDirection.value === 'pop' ? 'gallery-workspace-pop' : 'gallery-workspace-push')
const editorBranch = ref(branch.value)
const editorKey = ref(0)

function compose(key?: string) {
  navigate('/gallery?compose=' + encodeURIComponent(key ?? ''), { transition: 'push' })
}

function rememberBranch(id: string) {
  if (!composing.value) return
  editorBranch.value = id
  if (branch.value !== id) replace('/gallery?compose=&branch=' + encodeURIComponent(id))
}

watch(composing, active => {
  if (!active) void gallery.value?.reload()
})

// Keep unsent edits while inspecting a result, but start fresh for a different conversation.
watch(routePath, () => {
  if (params.value.has('image')) return
  if (editorBranch.value && composing.value && branch.value !== editorBranch.value) {
    editorKey.value++
  }
  editorBranch.value = branch.value
})
</script>

<template>
  <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
    <Transition :name="pageTransition">
    <div v-show="!composing" :inert="composing" :aria-hidden="composing || undefined" class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <GalleryPage ref="gallery" @compose="compose" />
    </div>
    </Transition>
    <Transition :name="pageTransition">
    <ArtPage v-if="composing || editorBranch" v-show="composing" :inert="!composing" :aria-hidden="!composing || undefined" :key="editorKey"
      :branch-id="editorBranch" :origin="origin" @branch="rememberBranch" :image-key="source || undefined" :initial-text="origin?.text"
      @back="back('/gallery')" @open-image="gallery?.openImage($event)" />
    </Transition>
  </div>
</template>

<style scoped>
.gallery-workspace-push-enter-active,
.gallery-workspace-push-leave-active,
.gallery-workspace-pop-enter-active,
.gallery-workspace-pop-leave-active {
  transition: transform 240ms var(--ease-out-expo), opacity 200ms ease;
}
.gallery-workspace-push-enter-active,
.gallery-workspace-pop-leave-active { position: relative; z-index: 2; }
.gallery-workspace-push-leave-active,
.gallery-workspace-pop-enter-active {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: var(--paper);
}
.gallery-workspace-push-enter-from { transform: translate3d(100%, 0, 0); }
.gallery-workspace-push-leave-to { transform: translate3d(-18%, 0, 0); opacity: .8; }
.gallery-workspace-pop-enter-from { transform: translate3d(-18%, 0, 0); opacity: .8; }
.gallery-workspace-pop-leave-to { transform: translate3d(100%, 0, 0); }
@media (prefers-reduced-motion: reduce) {
  .gallery-workspace-push-enter-active,
  .gallery-workspace-push-leave-active,
  .gallery-workspace-pop-enter-active,
  .gallery-workspace-pop-leave-active { transition: none; }
}
</style>
