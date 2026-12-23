<script setup lang="ts">
import { ChevronDownIcon as ChevronDown } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

defineProps<{ label: string, choices: { value: string, title: string }[] }>()
const value = defineModel<string>({ required: true })
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="outline" class="w-full min-w-0 justify-between" :aria-label="label">
        <span class="truncate">{{ choices.find(c => c.value === value)?.title ?? label }}</span>
        <ChevronDown aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent class="max-h-64 max-w-64 overflow-y-auto">
      <DropdownMenuRadioGroup v-model="value">
        <DropdownMenuRadioItem v-for="c in choices" :key="c.value" :value="c.value">
          <span class="truncate">{{ c.title }}</span>
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
