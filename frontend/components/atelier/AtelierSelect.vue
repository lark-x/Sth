<script setup lang="ts">
// 客户端统一弹出式选择器：彻底替代浏览器原生 <select>，保持桌面 32px / 手机 44px 与键盘语义。
import { computed } from 'vue'
import { ChevronDownIcon as ChevronDown } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface SelectOption {
  value: string
  label: string
}

const props = withDefaults(defineProps<{
  id?: string
  modelValue: string
  options: ReadonlyArray<SelectOption>
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  triggerClass?: string
}>(), {
  id: undefined,
  placeholder: '请选择',
  ariaLabel: undefined,
  disabled: false,
  triggerClass: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const currentLabel = computed(() =>
  props.options.find(opt => opt.value === props.modelValue)?.label || props.placeholder,
)
</script>

<template>
  <DropdownMenu :modal="false">
    <DropdownMenuTrigger as-child>
      <Button
        :id="id"
        type="button"
        variant="outline"
        :disabled="disabled"
        :aria-label="ariaLabel"
        class="min-h-11 w-full justify-between rounded-lg bg-paper font-normal text-ink sm:min-h-8"
        :class="triggerClass"
      >
        <span class="truncate" :class="!modelValue && placeholder ? 'text-ink-3' : ''">{{ currentLabel }}</span>
        <ChevronDown class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="max-h-64 min-w-52 bg-popover">
      <DropdownMenuRadioGroup
        :model-value="modelValue"
        :aria-label="ariaLabel"
        @update:model-value="val => emit('update:modelValue', String(val))"
      >
        <DropdownMenuRadioItem
          v-for="opt in options"
          :key="opt.value"
          :value="opt.value"
          class="min-h-11 whitespace-normal break-words sm:min-h-8"
        >
          {{ opt.label }}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
