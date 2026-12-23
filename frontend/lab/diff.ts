export interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

const MAX_DIFF_LINES = 320

export function diffLines(left: string, right: string): DiffLine[] {
  const leftLines = left.split(/\r?\n/)
  const rightLines = right.split(/\r?\n/)
  if (left === right) return leftLines.map(text => ({ kind: 'same', text }))
  if (leftLines.length > MAX_DIFF_LINES || rightLines.length > MAX_DIFF_LINES) {
    return [
      ...leftLines.map(text => ({ kind: 'removed' as const, text })),
      ...rightLines.map(text => ({ kind: 'added' as const, text })),
    ]
  }
  const rows = leftLines.length + 1
  const columns = rightLines.length + 1
  const table: Uint16Array[] = Array.from({ length: rows }, () => new Uint16Array(columns))
  for (let leftIndex = leftLines.length - 1; leftIndex >= 0; leftIndex -= 1) {
    for (let rightIndex = rightLines.length - 1; rightIndex >= 0; rightIndex -= 1) {
      table[leftIndex]![rightIndex] = leftLines[leftIndex] === rightLines[rightIndex]
        ? table[leftIndex + 1]![rightIndex + 1]! + 1
        : Math.max(table[leftIndex + 1]![rightIndex]!, table[leftIndex]![rightIndex + 1]!)
    }
  }
  const result: DiffLine[] = []
  let leftIndex = 0
  let rightIndex = 0
  while (leftIndex < leftLines.length && rightIndex < rightLines.length) {
    if (leftLines[leftIndex] === rightLines[rightIndex]) {
      result.push({ kind: 'same', text: leftLines[leftIndex]! })
      leftIndex += 1
      rightIndex += 1
    } else if (table[leftIndex + 1]![rightIndex]! >= table[leftIndex]![rightIndex + 1]!) {
      result.push({ kind: 'removed', text: leftLines[leftIndex]! })
      leftIndex += 1
    } else {
      result.push({ kind: 'added', text: rightLines[rightIndex]! })
      rightIndex += 1
    }
  }
  while (leftIndex < leftLines.length) {
    result.push({ kind: 'removed', text: leftLines[leftIndex]! })
    leftIndex += 1
  }
  while (rightIndex < rightLines.length) {
    result.push({ kind: 'added', text: rightLines[rightIndex]! })
    rightIndex += 1
  }
  return result
}
