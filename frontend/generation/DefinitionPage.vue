<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DefinitionDetail from './DefinitionDetail.vue'
import DefinitionList from './DefinitionList.vue'

const props = defineProps<{ kind: 'template' | 'requirement' | 'plan', path: string, id?: string, revision?: number }>()
const isNew = computed(() => props.path.endsWith('/new'))
/** 新建身份的本地替换：创建落地后 URL 已换成真实 ID，组件身份同步换掉，不再等路由（P1-4）。
 *  仅当路由确实指向真实条目时才信任路由 id：守卫弹窗或别处的导航不会把组件骗出新建身份。 */
const identified = ref<string | undefined>(undefined)
watch(() => [props.path, props.id, props.kind] as const, () => {
  identified.value = props.id && props.id !== 'new' ? props.id : undefined
}, { immediate: true })
</script>

<template>
  <DefinitionList v-if="isNew === false && !props.id" :kind="kind" />
  <DefinitionDetail v-else :kind="kind" :id="identified" :revision="props.revision" :is-new="isNew && !identified" @identify="id => { identified = id }" />
</template>
