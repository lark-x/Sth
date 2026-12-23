import { ApiError, loggedPending, newStep, onceLoggedOperation, pendingWritesLoad, UncertainError, type OperationInput, type OperationOutput, type PendingOp, type WriteOperationId } from '../api/invoke'

const pending = new Map<string, PendingOp>()
const saving = new Set<string>()

export async function researchWrite<Kind extends WriteOperationId>(operationId: Kind, input: OperationInput<Kind>): Promise<OperationOutput<Kind>> {
  if (saving.has(operationId)) throw new ApiError('conflict', 409, 'research_busy', '正在保存，请稍候')
  const prefix = `research:${operationId}:`
  const payload = JSON.stringify(input)
  const key = [...pending].find(([name, entry]) => name.startsWith(prefix) && JSON.stringify(entry.input) === payload)?.[0]
    ?? Object.entries(pendingWritesLoad()).find(([name, entry]) => name.startsWith(prefix) && entry.input === payload)?.[0]
    ?? prefix + newStep()
  saving.add(operationId)
  try {
    const previous = pending.get(key) ?? loggedPending(key)
    const { result } = await onceLoggedOperation(key, previous, operationId, input)
    pending.delete(key)
    return result
  } catch (cause) {
    if (cause instanceof UncertainError) {
      pending.set(key, cause.pending)
      throw new ApiError('network', 0, 'uncertain', '保存结果未确认，请保留输入并重试，将先核对上次回执。')
    }
    pending.delete(key)
    throw cause
  } finally {
    saving.delete(operationId)
  }
}
