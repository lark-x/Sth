<script setup lang="ts" generic="T extends string = string">
// 丝滑滑动胶囊分段器：通过 CSSOM transform 驱动底层滑块，遵守 CSP style-src 'self'，自动适配换行。
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export interface SegmentOption<V extends string = string> {
  value: V
  label: string
  badge?: string | number
}

const props = withDefaults(defineProps<{
  modelValue: T
  options: ReadonlyArray<SegmentOption<T>>
  ariaLabel?: string
  size?: 'xs' | 'sm'
  fullWidth?: boolean
  disabled?: boolean
}>(), {
  size: 'sm',
  fullWidth: false,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

const trackRef = ref<HTMLElement>()
const btnRefs = new Map<string, HTMLElement>()
const thumbReady = ref(false)
const thumbStyle = ref<{ transform: string; width: string; height: string }>({
  transform: 'translate3d(0, 0, 0)',
  width: '0px',
  height: '0px',
})

function setBtnRef(value: string, el: unknown) {
  if (el instanceof HTMLElement) btnRefs.set(value, el)
  else btnRefs.delete(value)
}

function measure() {
  const active = btnRefs.get(props.modelValue)
  if (!active || !trackRef.value || active.offsetWidth === 0) {
    thumbReady.value = false
    return
  }
  thumbStyle.value = {
    transform: `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`,
    width: `${active.offsetWidth}px`,
    height: `${active.offsetHeight}px`,
  }
  thumbReady.value = true
}

let ro: ResizeObserver | undefined
onMounted(() => {
  void nextTick(measure)
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    ro = new ResizeObserver(() => measure())
    ro.observe(trackRef.value)
  }
})
onBeforeUnmount(() => ro?.disconnect())
watch(() => [props.modelValue, props.options], () => {
  void nextTick(measure)
}, { deep: true })
</script>

<template>
  <div
    ref="trackRef"
    role="group"
    :aria-label="ariaLabel"
    class="atelier-seg relative inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full"
    :class="[fullWidth ? 'w-full' : '', disabled ? 'opacity-60' : '']"
  >
    <span
      v-if="thumbReady"
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 rounded-full bg-seg-thumb shadow-(--shadow-seg-thumb) transition-[transform,width,height] duration-200 ease-[var(--ease-spring)] motion-reduce:transition-none"
      :style="thumbStyle"
    />
    <button
      v-for="opt in options"
      :key="opt.value"
      :ref="el => setBtnRef(opt.value, el)"
      type="button"
      :disabled="disabled"
      :aria-pressed="modelValue === opt.value"
      class="relative z-1 inline-flex items-center justify-center gap-1 rounded-full text-meta whitespace-nowrap outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/35 active:scale-[0.97] motion-reduce:active:scale-100"
      :class="[
        fullWidth ? 'min-w-0 flex-1' : '',
        size === 'xs' ? 'h-7.5 px-3 md:h-7 md:px-2.5' : 'h-8.5 px-3.5 md:h-7.5 md:px-3',
        modelValue === opt.value
          ? thumbReady
            ? 'font-semibold text-ink'
            : 'bg-seg-thumb font-semibold text-ink shadow-(--shadow-seg-thumb)'
          : 'font-medium text-ink-3 hover:text-ink',
      ]"
      @click="emit('update:modelValue', opt.value)"
    >
      <span class="truncate">{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="rounded-full bg-chip px-1.5 text-cap tabular-nums text-ink-3">{{ opt.badge }}</span>
    </button>
  </div>
</template>
