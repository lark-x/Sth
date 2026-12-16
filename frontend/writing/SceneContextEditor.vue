<script lang="ts">
import { reactive } from 'vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { Scene } from '../../src/story/contracts.ts'
import type { EntityPin } from '../../src/story/entity-pin-contracts.ts'
import type { CharacterSummary } from '../characters/types'
import type { Entity } from '../entities/types'
import { all } from '../api/paginate'

// The file boundary is intentionally self-contained for Wave 1. Business state
// lives at module scope, keyed by scene, so switching props cannot cross drafts.
type CharacterChoice = { characterId: string, revision: number, name: string }
type EntityChoice = EntityPin & { name: string }
interface SceneContextDraft {
  time: string
  place: string
  characters: CharacterChoice[]
  entities: EntityChoice[]
}
interface SceneContextState {
  sceneId: string
  scene?: Scene
  draft?: SceneContextDraft
  loading: boolean
  saving: boolean
  uncertain: boolean
  error: string
  notice: string
  conflict: boolean
  latest?: Scene
  conflictLoading: boolean
  characters: CharacterSummary[]
  entities: Entity[]
  targetsLoading: boolean
  targetsError: string
  loadTicket: number
  targetTicket: number
}
type SceneRevisionInput = {
  sceneId: string
  expectedRevision: number
  title: string
  time: string | null
  place: string | null
  characters: { characterId: string, revision: number }[]
  entities: EntityPin[]
}
const contexts = reactive<Record<string, SceneContextState>>({})
const contextLogKey = (sceneId: string) => `scene-context:${sceneId}`
function contextFor(sceneId: string): SceneContextState {
  contexts[sceneId] ??= {
    sceneId, loading: false, saving: false, uncertain: !!loggedPending(contextLogKey(sceneId)),
    error: '', notice: '', conflict: false, conflictLoading: false, characters: [], entities: [],
    targetsLoading: false, targetsError: '', loadTicket: 0, targetTicket: 0,
  }
  return contexts[sceneId]!
}
function draftFromScene(scene: Scene): SceneContextDraft {
  return {
    time: scene.time ?? '', place: scene.place ?? '',
    characters: scene.characters.map(({ characterId, revision, name }) => ({ characterId, revision, name })),
    entities: (scene.entities ?? []).map(({ entityId, revision, role, name }) => ({ entityId, revision, role, name })),
  }
}
function isContextDirty(state: SceneContextState): boolean {
  if (!state.scene || !state.draft) return false
  const base = draftFromScene(state.scene)
  return JSON.stringify(state.draft) !== JSON.stringify(base)
}
async function loadContext(state: SceneContextState, projectId?: string) {
  const ticket = ++state.loadTicket
  state.loading = true
  if (!isContextDirty(state)) state.error = ''
  try {
    const scene = await invoke<Scene>('scene.read', { sceneId: state.sceneId })
    if (ticket !== state.loadTicket) return
    const dirty = isContextDirty(state)
    // Background reads must not replace the baseline of a local edit.
    if (!dirty && !state.saving && !state.uncertain && (!state.scene || scene.revision >= state.scene.revision)) {
      state.scene = scene
      state.draft = draftFromScene(scene)
    } else if (!state.scene) {
      state.scene = scene
      state.draft ??= draftFromScene(scene)
    }
    await loadContextTargets(state, scene.placement?.projectId ?? projectId)
    if (ticket !== state.loadTicket) return
    const pending = loggedPending(contextLogKey(state.sceneId))
    if (pending && !dirty && !state.saving) {
      const input = pending.input as SceneRevisionInput
      state.draft = {
        time: input.time ?? '', place: input.place ?? '',
        characters: input.characters.map(pin => ({ ...pin, name: scene.characters.find(c => c.characterId === pin.characterId)?.name
          ?? state.characters.find(c => c.characterId === pin.characterId)?.name ?? '原有角色（名称暂不可用）' })),
        entities: input.entities.map(pin => ({ ...pin, name: scene.entities?.find(e => e.entityId === pin.entityId)?.name
          ?? state.entities.find(e => e.entityId === pin.entityId)?.name ?? '原有实体（名称暂不可用）' })),
      }
    }
  } catch (error) {
    if (ticket === state.loadTicket) state.error = describe(error)
  } finally { if (ticket === state.loadTicket) state.loading = false }
}
async function loadContextTargets(state: SceneContextState, projectId?: string) {
  const ticket = ++state.targetTicket
  state.targetsLoading = true; state.targetsError = ''
  try {
    const [characters, entities] = await Promise.all([
      all<CharacterSummary>('character.list', {}), all<Entity>('entity.list', {}),
    ])
    if (ticket !== state.targetTicket) return
    const belongs = (entry: { projectId?: string }) => !projectId || !entry.projectId || entry.projectId === projectId
    state.characters = characters.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    state.entities = entities.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  } catch (error) {
    if (ticket === state.targetTicket) state.targetsError = describe(error)
  } finally { if (ticket === state.targetTicket) state.targetsLoading = false }
}
function resetContext(state: SceneContextState) {
  if (state.saving || state.uncertain || !state.scene) return
  state.draft = draftFromScene(state.scene)
  state.conflict = false; state.latest = undefined; state.error = ''; state.notice = ''
}
async function readLatestContext(state: SceneContextState) {
  if (state.conflictLoading) return
  state.conflictLoading = true
  try {
    state.latest = await invoke<Scene>('scene.read', { sceneId: state.sceneId })
  } catch (error) { state.error = `最新设定没有读出来：${describe(error)}。你的改动仍保留，请重新读取。` }
  finally { state.conflictLoading = false }
}
function resolveContext(state: SceneContextState, keepMine: boolean) {
  if (!state.latest || state.saving) return
  state.scene = state.latest
  if (!keepMine) state.draft = draftFromScene(state.latest)
  state.latest = undefined; state.conflict = false; state.error = ''
  state.notice = keepMine ? '已保留你的改动，请核对后保存。' : '已改用最新设定。'
}
function toggleCharacter(state: SceneContextState, character: CharacterSummary, checked: boolean) {
  const draft = state.draft
  if (!draft || state.saving || state.uncertain) return
  state.notice = ''
  if (!checked) { draft.characters = draft.characters.filter(c => c.characterId !== character.characterId); return }
  if (draft.characters.some(c => c.characterId === character.characterId) || draft.characters.length >= 32) return
  draft.characters.push({ characterId: character.characterId, revision: character.revision, name: character.name })
}
function toggleEntity(state: SceneContextState, entity: Entity, checked: boolean) {
  const draft = state.draft
  if (!draft || state.saving || state.uncertain) return
  state.notice = ''
  if (!checked) { draft.entities = draft.entities.filter(e => e.entityId !== entity.entityId); return }
  if (draft.entities.some(e => e.entityId === entity.entityId) || draft.entities.length >= 32) return
  const role: EntityPin['role'] = entity.kind === 'location' ? 'location' : entity.kind === 'item' ? 'prop'
    : entity.kind === 'faction' ? 'faction' : entity.kind === 'concept' ? 'concept' : 'featured'
  draft.entities.push({ entityId: entity.entityId, revision: entity.revision, name: entity.name, role })
}
async function saveContext(state: SceneContextState): Promise<Scene | undefined> {
  if (state.saving || state.conflict) return
  const pending = loggedPending(contextLogKey(state.sceneId))
  const draft = state.draft
  let input: SceneRevisionInput
  if (pending) input = pending.input as SceneRevisionInput
  else {
    if (!draft || !state.scene) return
    input = {
      sceneId: state.sceneId, expectedRevision: state.scene.revision, title: state.scene.title,
      time: draft.time.trim() || null, place: draft.place.trim() || null,
      characters: draft.characters.map(({ characterId, revision }) => ({ characterId, revision })),
      entities: draft.entities.map(({ entityId, revision, role }) => ({ entityId, revision, ...(role ? { role } : {}) })),
    }
  }
  state.saving = true; state.error = ''; state.notice = ''
  try {
    // Sources are omitted, so scene.revise preserves every existing source pin.
    const { result } = await onceLogged<Scene>(contextLogKey(state.sceneId), pending, 'scene.revise', input)
    state.scene = result; state.uncertain = false; state.draft = draftFromScene(result)
    state.notice = '本幕设定已保存。'
    return result
  } catch (error) {
    state.uncertain = error instanceof UncertainError
    if (error instanceof ApiError && error.code === 'scene_revision_conflict') {
      state.conflict = true
      state.error = '这一幕已在别处更新。你的改动仍保留，请核对最新设定后再保存。'
      await readLatestContext(state)
    } else state.error = state.uncertain ? '保存结果尚未确认，请核对上次保存结果。你的改动仍保留。' : describe(error)
  } finally { state.saving = false }
}
</script>

<script setup lang="ts">
import { computed, nextTick, useId, watch } from 'vue'
import { ChevronDown, Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const props = defineProps<{ sceneId: string, projectId?: string, sceneRevision?: number }>()
const emit = defineEmits<{ updated: [scene: Scene] }>()
const uid = useId()
const state = computed(() => contextFor(props.sceneId))
const draft = computed(() => state.value.draft)
const dirty = computed(() => isContextDirty(state.value))
const locked = computed(() => state.value.saving || state.value.uncertain)
const roles: { value: NonNullable<EntityPin['role']>, label: string }[] = [
  { value: 'location', label: '地点' }, { value: 'featured', label: '重要出场' },
  { value: 'prop', label: '道具' }, { value: 'faction', label: '势力' }, { value: 'concept', label: '概念' },
]
const roleLabel = (role?: EntityPin['role']) => roles.find(r => r.value === role)?.label ?? '未指定用途'
const characterSelected = (id: string) => !!draft.value?.characters.some(c => c.characterId === id)
const entitySelected = (id: string) => !!draft.value?.entities.some(e => e.entityId === id)
watch(() => [props.sceneId, props.projectId] as const, () => { void loadContext(state.value, props.projectId) }, { immediate: true })
watch(() => props.sceneRevision, revision => {
  if (revision === undefined) return
  const current = state.value
  if (!isContextDirty(current) && !current.saving && current.scene && current.scene.revision < revision) {
    void loadContext(current, props.projectId)
  }
})
function cancel() {
  resetContext(state.value)
}
async function save() {
  const owner = state.value
  const result = await saveContext(owner)
  // The parent receives the saved identity, even if it is now viewing another scene.
  if (result) emit('updated', result)
  if (owner !== state.value) return
  await nextTick()
  if (!result) document.getElementById(`${uid}-error`)?.focus()
}
function removeCharacter(id: string) { if (draft.value && !locked.value) { state.value.notice = ''; draft.value.characters = draft.value.characters.filter(c => c.characterId !== id) } }
function removeEntity(id: string) { if (draft.value && !locked.value) { state.value.notice = ''; draft.value.entities = draft.value.entities.filter(e => e.entityId !== id) } }
function stopImeSubmit(event: KeyboardEvent) { if (event.key === 'Enter' && event.isComposing) event.preventDefault() }
</script>

<template>
  <section class="min-w-0 text-ink" aria-label="时空与出场设定">
    <p v-if="state.loading && !state.scene" role="status" class="py-2 text-meta text-ink-2">正在读取本幕设定…</p>

    <form v-if="draft" :id="`${uid}-form`" class="space-y-4 pt-2" aria-label="直接编辑本幕设定" :aria-busy="state.saving" @submit.prevent="save" @keydown="stopImeSubmit">
      <fieldset :disabled="locked" class="min-w-0 space-y-3.5">
        <legend class="sr-only">编辑本幕设定</legend>
        <div class="atelier-surface-group divide-y divide-line overflow-hidden">
          <div class="grid grid-cols-[4.25rem_1fr] items-center">
            <label :for="`${uid}-time`" class="px-3 py-2 text-meta font-medium text-ink-2">时间</label>
            <Input :id="`${uid}-time`" v-model="draft.time" name="time" :maxlength="1000" placeholder="可选，例如：深秋傍晚" class="h-11 rounded-none border-0 bg-transparent px-3 text-body shadow-none focus-visible:ring-0 sm:h-8 sm:text-ui coarse:h-11" />
          </div>
          <div class="grid grid-cols-[4.25rem_1fr] items-center">
            <label :for="`${uid}-place`" class="px-3 py-2 text-meta font-medium text-ink-2">地点</label>
            <Input :id="`${uid}-place`" v-model="draft.place" name="place" :maxlength="1000" placeholder="可选，例如：老渡口茶馆" class="h-11 rounded-none border-0 bg-transparent px-3 text-body shadow-none focus-visible:ring-0 sm:h-8 sm:text-ui coarse:h-11" />
          </div>
        </div>

        <fieldset class="min-w-0 space-y-2 border-t border-line pt-3">
          <div class="flex items-center justify-between gap-2">
            <legend class="text-meta font-semibold text-ink-2">出场角色</legend>
            <DropdownMenu :modal="false">
              <DropdownMenuTrigger as-child>
                <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7" :disabled="locked || state.targetsLoading || !state.characters.length">
                  <Plus class="size-3.5" aria-hidden="true" />勾选添加角色
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="max-h-64 max-w-72 rounded-xl bg-paper" aria-label="出场角色">
                <DropdownMenuCheckboxItem v-for="character in state.characters" :key="character.characterId" :model-value="characterSelected(character.characterId)" :disabled="locked || (!characterSelected(character.characterId) && draft.characters.length >= 32)" class="whitespace-normal break-words" @select.prevent @update:model-value="toggleCharacter(state, character, $event === true)">{{ character.name }}</DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <ul v-if="draft.characters.length" class="flex flex-wrap gap-1.5">
            <li v-for="character in draft.characters" :key="character.characterId" class="inline-flex items-center gap-1 rounded-lg bg-side px-2 py-1 text-meta text-ink ring-1 ring-line">
              <span class="break-words">{{ character.name }}</span>
              <span class="text-cap text-ink-3">R{{ character.revision }}</span>
              <Button type="button" variant="ghost" size="icon-xs" class="min-h-11 min-w-11 sm:min-h-5 sm:min-w-5" :aria-label="`移除角色 ${character.name}`" @click="removeCharacter(character.characterId)">
                <X class="size-3" aria-hidden="true" />
              </Button>
            </li>
          </ul>
          <p v-else-if="!state.targetsLoading && !state.characters.length && !state.targetsError" class="text-meta text-ink-3">还没有可选角色，可先在“角色”中创建。</p>
          <p v-else-if="!draft.characters.length" class="text-meta text-ink-3">尚未添加出场角色。</p>
          <p v-if="draft.characters.length >= 32" class="text-meta text-ink-2">一幕最多添加 32 位角色。</p>
        </fieldset>

        <fieldset class="min-w-0 space-y-2 border-t border-line pt-3">
          <div class="flex items-center justify-between gap-2">
            <legend class="text-meta font-semibold text-ink-2">关联地点 / 物品</legend>
            <DropdownMenu :modal="false">
              <DropdownMenuTrigger as-child>
                <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7" :disabled="locked || state.targetsLoading || !state.entities.length">
                  <Plus class="size-3.5" aria-hidden="true" />勾选添加实体
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="max-h-64 max-w-72 rounded-xl bg-paper" aria-label="关联实体">
                <DropdownMenuCheckboxItem v-for="entity in state.entities" :key="entity.entityId" :model-value="entitySelected(entity.entityId)" :disabled="locked || (!entitySelected(entity.entityId) && draft.entities.length >= 32)" class="whitespace-normal break-words" @select.prevent @update:model-value="toggleEntity(state, entity, $event === true)">{{ entity.name }}</DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <ul v-if="draft.entities.length" class="space-y-2">
            <li v-for="entity in draft.entities" :key="entity.entityId" class="flex min-w-0 items-center justify-between gap-2 rounded-xl bg-side px-2.5 py-1.5 ring-1 ring-line">
              <div class="min-w-0 flex-1">
                <span class="block truncate text-meta font-medium text-ink">{{ entity.name }}</span>
                <DropdownMenu :modal="false">
                  <DropdownMenuTrigger as-child>
                    <Button type="button" variant="ghost" size="xs" :disabled="locked" :aria-label="`${entity.name}的用途：${roleLabel(entity.role)}`" class="-ml-1.5 min-h-11 text-cap text-ink-3 sm:min-h-6">
                      {{ roleLabel(entity.role) }}<ChevronDown class="size-3" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" class="rounded-xl bg-paper">
                    <DropdownMenuRadioGroup v-model="entity.role" :aria-label="`${entity.name}的用途`">
                      <DropdownMenuRadioItem v-for="role in roles" :key="role.value" :value="role.value">{{ role.label }}</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <Button type="button" variant="ghost" size="icon-xs" class="min-h-11 min-w-11 shrink-0 sm:min-h-6 sm:min-w-6" :aria-label="`移除实体 ${entity.name}`" @click="removeEntity(entity.entityId)">
                <X class="size-3.5" aria-hidden="true" />
              </Button>
            </li>
          </ul>
          <p v-else-if="!state.targetsLoading && !state.entities.length && !state.targetsError" class="text-meta text-ink-3">还没有可选实体，可先创建地点或物品设定。</p>
          <p v-else-if="!draft.entities.length" class="text-meta text-ink-3">尚未关联地点或物品。</p>
          <p v-if="draft.entities.length >= 32" class="text-meta text-ink-2">一幕最多关联 32 个实体。</p>
        </fieldset>
        <p class="text-cap text-ink-3">添加的角色与实体会固定为当前修订，后续修改原设定不会自动改变这一幕。</p>
      </fieldset>

      <div v-if="state.conflict" class="space-y-3 rounded-xl border border-brand/40 bg-side p-3 text-ui text-ink-2">
        <p v-if="state.conflictLoading" role="status">正在读取最新设定…</p>
        <template v-else-if="state.latest">
          <p class="font-medium text-ink">最新设定</p>
          <dl class="space-y-1 text-meta">
            <div><dt class="inline text-ink-3">时间：</dt><dd class="inline break-words">{{ state.latest.time || '未填写' }}</dd></div>
            <div><dt class="inline text-ink-3">地点：</dt><dd class="inline break-words">{{ state.latest.place || '未填写' }}</dd></div>
            <div><dt class="inline text-ink-3">角色：</dt><dd class="inline break-words">{{ state.latest.characters.map(c => c.name).join('、') || '无' }}</dd></div>
            <div><dt class="inline text-ink-3">实体：</dt><dd class="inline break-words">{{ state.latest.entities?.map(e => `${e.name}（${roleLabel(e.role)}）`).join('、') || '无' }}</dd></div>
          </dl>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" :disabled="locked" @click="resolveContext(state, true)">保留我的改动</Button>
            <Button type="button" variant="ghost" size="sm" :disabled="locked" @click="resolveContext(state, false)">改用最新设定</Button>
          </div>
        </template>
        <Button v-else type="button" variant="ghost" size="sm" @click="readLatestContext(state)">重新读取最新设定</Button>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" :variant="dirty || state.uncertain ? 'default' : 'outline'" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked || state.conflict || (!dirty && !state.uncertain)">
          {{ state.saving ? '正在保存…' : '保存设定' }}
        </Button>
        <Button v-if="dirty" type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="locked" @click="cancel">还原</Button>
      </div>
    </form>

    <p v-if="state.error" :id="`${uid}-error`" tabindex="-1" role="alert" class="mt-3 text-ui text-brand">{{ state.error }}</p>
    <Button v-if="state.error && !state.scene" type="button" variant="ghost" size="sm" :disabled="state.loading" @click="loadContext(state, projectId)">重新读取设定</Button>
    <div v-if="state.uncertain" class="mt-3 space-y-2">
      <p class="text-meta text-ink-2">先核对上次保存的结果，再继续编辑。</p>
      <Button type="button" variant="outline" size="sm" class="bg-side" :disabled="state.saving" @click="save">{{ state.saving ? '正在核对…' : '核对上次保存结果' }}</Button>
    </div>
    <div v-if="state.targetsError" class="mt-3 space-y-1">
      <p role="alert" class="text-meta text-brand">选择列表未能读取：{{ state.targetsError }}</p>
      <Button type="button" variant="ghost" size="sm" :disabled="state.targetsLoading" @click="loadContextTargets(state, state.scene?.placement?.projectId ?? projectId)">重新读取角色与实体</Button>
    </div>
    <p v-if="state.targetsLoading" role="status" class="mt-3 text-meta text-ink-2">正在读取角色与实体…</p>
    <p v-if="state.notice" role="status" class="mt-3 text-meta text-ink-2">{{ state.notice }}</p>
  </section>
</template>
