<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { artSourceFor } from '../navigation/art-source'
import GalleryPage from '../gallery/GalleryPage.vue'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'

const ArtPage = lazyView(() => import('../art/ArtPage.vue'))
const desktop = useMediaQuery('(min-width: 64rem)')
const { navigate, back, replace, routePath, navDirection, skipNextTransition } = useRouter()
const gallery = ref<InstanceType<typeof GalleryPage>>()
const params = computed(() => new URL(routePath.value, location.origin).searchParams)
const source = computed(() => params.value.get('compose'))
const origin = computed(() => artSourceFor(params.value.get('source')))
const branch = computed(() => params.value.get('branch') || undefined)
const composing = computed(() => source.value !== null)
const composeImageKey = computed(() => (composing.value ? (params.value.get('image') || '') : ''))
const composeBaseUrl = computed(() =>
  '/gallery?compose=' + encodeURIComponent(source.value ?? '')
  + (branch.value ? '&branch=' + encodeURIComponent(branch.value) : ''),
)
const pageTransition = computed(() => {
  if (skipNextTransition.value) return ''
  return navDirection.value === 'pop' ? 'gallery-workspace-pop' : 'gallery-workspace-push'
})
const editorBranch = ref(branch.value)
const editorKey = ref(0)

function onBeforeLeave(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
}
function onEnter(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = false
    el.removeAttribute('aria-hidden')
  }
}

function compose(key?: string) {
  navigate('/gallery?compose=' + encodeURIComponent(key ?? ''), { transition: 'push' })
}

function openComposeImage(key: string) {
  if (desktop.value) {
    gallery.value?.openImage(key)
    return
  }
  navigate(composeBaseUrl.value + '&image=' + encodeURIComponent(key), { transition: 'push' })
}

function rememberBranch(id: string) {
  if (!composing.value) return
  editorBranch.value = id
  if (branch.value !== id) replace('/gallery?compose=&branch=' + encodeURIComponent(id))
}

watch(composing, active => {
  if (!active) {
    editorBranch.value = undefined
    void gallery.value?.reload()
  }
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
    <Transition :name="pageTransition" @before-leave="onBeforeLeave" @enter="onEnter">
      <div
        v-show="!composing"
        class="flex min-h-0 flex-1 flex-col overflow-hidden"
        :inert="composing || undefined"
        :aria-hidden="composing || undefined"
      >
        <GalleryPage ref="gallery" @compose="compose" />
      </div>
    </Transition>
    <Transition :name="pageTransition" @before-leave="onBeforeLeave" @enter="onEnter">
      <div
        v-if="composing || editorBranch"
        v-show="composing"
        class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper"
        :inert="!composing || undefined"
        :aria-hidden="!composing || undefined"
      >
        <div
          v-show="desktop || !composeImageKey"
          class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper"
          :inert="(!desktop && Boolean(composeImageKey)) || undefined"
          :aria-hidden="(!desktop && Boolean(composeImageKey)) || undefined"
        >
          <ArtPage
            :key="editorKey"
            :branch-id="editorBranch"
            :origin="origin"
            :image-key="source || undefined"
            :initial-text="origin?.text"
            @branch="rememberBranch"
            @back="back('/gallery')"
            @open-image="openComposeImage"
          />
        </div>
        <Transition :name="skipNextTransition ? '' : (navDirection === 'pop' ? 'gallery-overlay-pop' : 'gallery-overlay-push')" @before-leave="onBeforeLeave" @enter="onEnter">
          <div
            v-if="!desktop && composeImageKey"
            :key="'compose-detail-' + composeImageKey"
            class="absolute inset-0 z-10 flex min-h-0 flex-col overflow-hidden bg-paper"
          >
            <GalleryPage
              :detail-only-key="composeImageKey"
              @compose="compose"
            />
          </div>
        </Transition>
      </div>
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
.gallery-overlay-push-enter-active,
.gallery-overlay-push-leave-active,
.gallery-overlay-pop-enter-active,
.gallery-overlay-pop-leave-active {
  position: absolute;
  inset: 0;
  z-index: 10;
  transition: transform 240ms var(--ease-out-expo), opacity 200ms ease;
}
.gallery-overlay-push-enter-from,
.gallery-overlay-pop-leave-to { transform: translate3d(100%, 0, 0); }
@media (prefers-reduced-motion: reduce) {
  .gallery-workspace-push-enter-active,
  .gallery-workspace-push-leave-active,
  .gallery-workspace-pop-enter-active,
  .gallery-workspace-pop-leave-active,
  .gallery-overlay-push-enter-active,
  .gallery-overlay-push-leave-active,
  .gallery-overlay-pop-enter-active,
  .gallery-overlay-pop-leave-active { transition: none; }
}
</style>
