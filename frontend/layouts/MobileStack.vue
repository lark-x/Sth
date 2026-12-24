<script setup lang="ts">
// 移动端原生 scroll-snap 分层返回容器：底层页面静止微视差，顶层（含顶栏）整页 120Hz 跟手右滑退出。
import { defineComponent, provide, ref, toRef, type PropType } from 'vue'
import { useRouter, type BackOptions } from '../navigation/context'
import { MOBILE_STACK_KEY, useBackScroll } from './use-back-scroll'

// Only descendants inside #top lock this stack; stacks placed in #underlay are lower layers.
const MobileStackTopScope = defineComponent({
  name: 'MobileStackTopScope',
  props: {
    register: {
      type: Function as PropType<(id: symbol, open: boolean) => void>,
      required: true,
    },
  },
  setup(scopeProps, { slots }) {
    provide(MOBILE_STACK_KEY, { registerChildOpen: scopeProps.register })
    return () => slots.default?.()
  },
})

const props = withDefaults(defineProps<{
  open: boolean
  locked?: boolean
  bgClass?: string
  hasBlockingLeave?: () => boolean
  keepTopMounted?: boolean
  instantClose?: boolean
}>(), {
  locked: false,
  bgClass: 'bg-paper',
  keepTopMounted: false,
  instantClose: false,
})

const emit = defineEmits<{
  back: [options: BackOptions]
  afterLeave: []
  afterEnter: []
}>()

const { skipNextTransition } = useRouter()
const trackRef = ref<HTMLElement>()
const underlayRef = ref<HTMLElement>()
const scrimRef = ref<HTMLElement>()
const topRef = ref<HTMLElement>()

const { mountedTop, effectiveLocked, registerChildOpen, onScroll } = useBackScroll({
  open: toRef(props, 'open'),
  locked: () => props.locked,
  skipNextTransition,
  trackRef,
  underlayRef,
  scrimRef,
  topRef,
  hasBlockingLeave: props.hasBlockingLeave,
  instantClose: () => props.instantClose,
  onBack: opts => emit('back', opts),
  onAfterLeave: () => emit('afterLeave'),
  onAfterEnter: () => emit('afterEnter'),
})
</script>

<template>
  <div
    ref="trackRef"
    data-back-track
    :data-back-mounted="mountedTop || undefined"
    :data-back-open="open || undefined"
    :data-back-locked="effectiveLocked || undefined"
    class="mobile-back-track mobile-stack-host"
    @scroll.passive="onScroll"
  >
    <div v-if="mountedTop" class="mobile-back-snap-underlay" aria-hidden="true" />
    <div v-if="mountedTop" class="mobile-back-snap-top" aria-hidden="true" />
    <div
      ref="underlayRef"
      class="mobile-back-underlay mobile-stack-list flex min-h-0 flex-1 flex-col overflow-hidden"
      :class="bgClass"
      :data-stack-inactive="open || undefined"
      :inert="open || undefined"
      :aria-hidden="open || undefined"
    >
      <slot name="underlay" />
    </div>
    <div v-if="mountedTop" ref="scrimRef" class="mobile-back-scrim-layer" aria-hidden="true" />
    <div
      v-if="keepTopMounted || mountedTop"
      v-show="mountedTop"
      ref="topRef"
      class="mobile-back-top mobile-stack-detail flex min-h-0 flex-1 flex-col"
      :class="bgClass"
      :data-stack-inactive="!open || undefined"
      :inert="!open || undefined"
      :aria-hidden="!open || undefined"
    >
      <MobileStackTopScope :register="registerChildOpen">
        <slot name="top" />
      </MobileStackTopScope>
    </div>
  </div>
</template>
