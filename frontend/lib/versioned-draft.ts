// 统一的版本化草稿与并发写保护引擎：防抖节流、IME 暂停、单飞并发收敛、uncertain 重试与 409 冲突恢复。
import { ApiError, UncertainError, describe } from '../api/invoke'

export interface VersionedWriteState<TLatest = unknown> {
  saving: boolean
  uncertain: boolean
  conflict: boolean
  readingLatest: boolean
  error: string
  latest?: TLatest
}

export interface VersionedWriterOptions<TResult, TLatest = TResult> {
  state: VersionedWriteState<TLatest>
  delayMs?: number
  uncertainRetryMs?: number
  isDirty: () => boolean
  hasPending?: () => boolean
  isComposing?: () => boolean
  shouldContinue?: () => boolean
  validate?: () => string | void
  commit: () => Promise<TResult>
  onCommitted: (result: TResult) => void
  isConflict: (error: unknown) => boolean
  readLatest: () => Promise<TLatest>
  applyResolution: (latest: TLatest, keepMine: boolean) => void
  conflictMessage?: string
  readLatestErrorPrefix?: string
  uncertainMessage?: string
  onStateChange?: () => void
  onError?: (error: unknown, state: VersionedWriteState<TLatest>) => void
}

export interface VersionedWriter {
  schedule: (customDelayMs?: number) => void
  cancel: () => void
  flush: () => Promise<boolean>
  reloadLatest: () => Promise<void>
  resolve: (keepMine: boolean) => Promise<boolean>
  reset: () => void
  isRunning: () => boolean
}

export function createWriteState<TLatest = unknown>(): VersionedWriteState<TLatest> {
  return {
    saving: false,
    uncertain: false,
    conflict: false,
    readingLatest: false,
    error: '',
    latest: undefined,
  }
}

export function createVersionedWriter<TResult, TLatest = TResult>(
  options: VersionedWriterOptions<TResult, TLatest>,
): VersionedWriter {
  const {
    state,
    delayMs = 1000,
    uncertainRetryMs,
    isDirty,
    hasPending,
    isComposing,
    shouldContinue,
    validate,
    commit,
    onCommitted,
    isConflict,
    readLatest,
    applyResolution,
    conflictMessage,
    readLatestErrorPrefix,
    uncertainMessage,
    onStateChange,
    onError,
  } = options

  let timer: ReturnType<typeof setTimeout> | undefined
  let activeRun: Promise<boolean> | undefined
  let latestRun: Promise<void> | undefined

  function cancel() {
    clearTimeout(timer)
    timer = undefined
  }

  function schedule(customDelayMs?: number) {
    if (state.conflict || isComposing?.()) return
    cancel()
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, customDelayMs ?? delayMs)
  }

  function reloadLatest(): Promise<void> {
    if (latestRun) return latestRun
    state.readingLatest = true
    onStateChange?.()
    const run = (async () => {
      try {
        state.latest = await readLatest()
      } catch (error) {
        state.error = `${readLatestErrorPrefix ?? '最新版本未能读取：'}${describe(error)}`
      } finally {
        state.readingLatest = false
        onStateChange?.()
      }
    })()
    let tracked: Promise<void>
    tracked = run.finally(() => {
      if (latestRun === tracked) latestRun = undefined
    })
    latestRun = tracked
    return tracked
  }

  function flush(): Promise<boolean> {
    if (activeRun) return activeRun
    cancel()

    const run = (async (): Promise<boolean> => {
      if (state.conflict || isComposing?.()) return false
      const pending = hasPending?.() ?? false
      if (!isDirty() && !pending) return true

      state.saving = true
      state.error = ''
      onStateChange?.()
      try {
        while (isDirty() || (hasPending?.() ?? false)) {
          if (!(hasPending?.() ?? false)) {
            const invalidMessage = validate?.()
            if (invalidMessage) {
              state.error = invalidMessage
              return false
            }
          }
          const result = await commit()
          state.uncertain = false
          onCommitted(result)
          onStateChange?.()
          if (isComposing?.() || shouldContinue?.() === false) return false
        }
        return true
      } catch (error) {
        if (isConflict(error)) {
          state.uncertain = false
          state.conflict = true
          state.error = conflictMessage ?? '内容已在别处更新。你的改动已保留，请对照最新版本后选择。'
          onError?.(error, state)
          await reloadLatest()
        } else {
          const uncertain = error instanceof UncertainError || (error instanceof ApiError && error.kind === 'network')
          state.uncertain = uncertain
          state.error = uncertain
            ? (uncertainMessage ?? '保存结果未确认，改动已保留；稍后会先核对上次回执。')
            : describe(error)
          onError?.(error, state)
          if (uncertain && uncertainRetryMs !== undefined) schedule(uncertainRetryMs)
        }
        return false
      } finally {
        state.saving = false
        onStateChange?.()
      }
    })()

    let tracked: Promise<boolean>
    tracked = run.finally(() => {
      if (activeRun === tracked) activeRun = undefined
    })
    activeRun = tracked
    return tracked
  }

  async function resolve(keepMine: boolean): Promise<boolean> {
    if (!state.latest || state.saving) return false
    const latest = state.latest
    state.latest = undefined
    state.conflict = false
    state.error = ''
    state.uncertain = false
    applyResolution(latest, keepMine)
    onStateChange?.()
    if (!keepMine) return true
    return flush()
  }

  function reset() {
    cancel()
    state.saving = false
    state.uncertain = false
    state.conflict = false
    state.readingLatest = false
    state.error = ''
    state.latest = undefined
  }

  return {
    schedule,
    cancel,
    flush,
    reloadLatest,
    resolve,
    reset,
    isRunning: () => activeRun !== undefined,
  }
}
