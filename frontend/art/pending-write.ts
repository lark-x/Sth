import { ApiError, invoke, newStep, receipt } from '../api/invoke'

export interface PendingWrite {
  operationId: string
  stepId: string
  input: object
}

function sameInput(left: object, right: object) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export async function writeWithRecovery<T>(
  operationId: string,
  input: object,
  pending: PendingWrite | null,
  setPending: (next: PendingWrite | null) => void,
): Promise<T> {
  if (pending) {
    const landed = await receipt<T>(pending.operationId, pending.stepId)
    if (landed !== null) {
      setPending(null)
      if (pending.operationId === operationId && sameInput(pending.input, input)) return landed
    }
  }

  const reuse = pending
    && pending.operationId === operationId
    && sameInput(pending.input, input)
  const stepId = reuse ? pending.stepId : newStep()
  setPending({ operationId, stepId, input })

  try {
    const result = await invoke<T>(operationId, input, { write: true, stepId })
    setPending(null)
    return result
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'network')) setPending(null)
    throw error
  }
}
