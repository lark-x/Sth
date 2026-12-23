import { computed, reactive, ref } from 'vue'
import { ApiError, callOperation, describe, once, UncertainError, type OperationInput, type OperationOutput, type PendingOp } from '../api/invoke'

type Settings = OperationOutput<'generation.models.read'>
type Model = Settings['items'][number]
type Change = OperationInput<'generation.models.change'>['change']
const routerAddress = 'https://openrouter.ai/api/v1'
const localAddress = 'http://127.0.0.1:11434/v1'

export function useTextModels() {
  const settings = ref<Settings>({ revision: 0, defaultId: null, items: [] })
  const state = reactive({
    loading: false, saving: false, editing: false, ready: false, conflict: false, error: '',
    editingId: '', removeId: '', baseUrl: '', model: '', key: '', clearKey: false, confirmedLocal: false,
    pending: false,
  })
  let pending: PendingOp | undefined
  let ticket = 0
  const current = computed(() => settings.value.items.find(item => item.modelId === settings.value.defaultId))
  const editing = computed(() => settings.value.items.find(item => item.modelId === state.editingId))
  const sameAddress = computed(() => editing.value?.baseUrl === state.baseUrl.trim().replace(/\/+$/, ''))
  const hosted = computed(() => state.baseUrl.trim().replace(/\/+$/, '') === routerAddress)

  async function load() {
    if (state.saving) return
    const mine = ++ticket
    state.loading = true
    state.error = ''
    try {
      const next = await callOperation('generation.models.read', {})
      if (mine !== ticket) return
      settings.value = next
      state.ready = true
      state.conflict = false
    } catch (error) {
      if (mine === ticket) state.error = describe(error)
    } finally {
      if (mine === ticket) state.loading = false
    }
  }

  function reset() {
    state.editing = false
    state.editingId = ''
    state.key = ''
    state.clearKey = false
    state.confirmedLocal = false
    state.removeId = ''
    state.error = ''
    state.pending = false
    pending = undefined
  }

  function edit(item?: Model) {
    reset()
    state.editing = true
    state.editingId = item?.modelId ?? ''
    state.baseUrl = item?.baseUrl ?? localAddress
    state.model = item?.model ?? ''
    state.confirmedLocal = Boolean(item && !hosted.value)
  }

  function preset(remote: boolean) {
    state.baseUrl = remote ? routerAddress : localAddress
    state.model = remote ? 'openrouter/free' : ''
    state.key = ''
    state.confirmedLocal = false
  }

  async function change(change?: Change) {
    if (state.loading || state.saving || state.conflict || !state.ready) return
    const input = pending?.input ?? (change ? { change, expectedRevision: settings.value.revision } : null)
    if (!input) return
    state.saving = true
    state.error = ''
    try {
      // Never put a model key into the persistent browser pending-write log.
      const { result } = await once<Settings>(pending, 'generation.models.change', input)
      settings.value = result
      reset()
    } catch (error) {
      if (error instanceof UncertainError) {
        pending = error.pending
        state.pending = true
        state.error = '保存结果还未确认，请核对上次操作。'
      } else {
        state.pending = false
        pending = undefined
        state.conflict = error instanceof ApiError && error.kind === 'conflict'
        state.error = error instanceof ApiError && error.code.startsWith('model_') ? error.message : describe(error)
      }
    } finally {
      state.saving = false
    }
  }

  function save() {
    return change({
      action: 'save', model: state.model.trim(), baseUrl: state.baseUrl.trim(),
      ...(state.editingId ? { modelId: state.editingId } : {}),
      ...(state.key ? { apiKey: state.key } : state.clearKey ? { apiKey: '' } : {}),
      selfHosted: !hosted.value && state.confirmedLocal,
    })
  }

  return { settings, state, current, editing, sameAddress, hosted, load, edit, reset, change, save, preset }
}
