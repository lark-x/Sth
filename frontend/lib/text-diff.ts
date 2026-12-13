// 双阶段中英文词/句粒度纯文本对比：先按段落对齐，再对成对修改段做词元级 LCS，超长文本自动降级保护。
export type DiffKind = 'equal' | 'del' | 'ins'

export interface DiffSpan {
  kind: DiffKind
  text: string
}

export interface DiffSummary {
  changed: boolean
  addedChars: number
  removedChars: number
  leftParagraphs: DiffSpan[][]
  rightParagraphs: DiffSpan[][]
}

const MAX_DP_CELLS = 400_000
const zhSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null

function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function pushSpan(target: DiffSpan[], kind: DiffKind, text: string): void {
  if (!text) return
  const prev = target[target.length - 1]
  if (prev && prev.kind === kind) {
    prev.text += text
    return
  }
  target.push({ kind, text })
}

function lcsOps<T>(
  left: readonly T[],
  right: readonly T[],
  equals: (a: T, b: T) => boolean,
): Array<{ kind: DiffKind; value: T }> | null {
  const m = left.length
  const n = right.length
  if (m * n > MAX_DP_CELLS) return null

  // Trim identical prefix & suffix before building DP table.
  let start = 0
  while (start < m && start < n && equals(left[start]!, right[start]!)) start++
  let endL = m - 1
  let endR = n - 1
  while (endL >= start && endR >= start && equals(left[endL]!, right[endR]!)) {
    endL--
    endR--
  }

  const out: Array<{ kind: DiffKind; value: T }> = []
  for (let i = 0; i < start; i++) out.push({ kind: 'equal', value: left[i]! })

  const subM = endL - start + 1
  const subN = endR - start + 1
  if (subM > 0 || subN > 0) {
    if (subM === 0) {
      for (let j = start; j <= endR; j++) out.push({ kind: 'ins', value: right[j]! })
    } else if (subN === 0) {
      for (let i = start; i <= endL; i++) out.push({ kind: 'del', value: left[i]! })
    } else {
      const cols = subN + 1
      const dp = new Int32Array((subM + 1) * cols)
      for (let i = subM - 1; i >= 0; i--) {
        const row = i * cols
        const nextRow = (i + 1) * cols
        const lv = left[start + i]!
        for (let j = subN - 1; j >= 0; j--) {
          if (equals(lv, right[start + j]!)) {
            dp[row + j] = dp[nextRow + j + 1]! + 1
          } else {
            const down = dp[nextRow + j]!
            const rightCell = dp[row + j + 1]!
            dp[row + j] = down >= rightCell ? down : rightCell
          }
        }
      }
      let i = 0
      let j = 0
      while (i < subM && j < subN) {
        if (equals(left[start + i]!, right[start + j]!)) {
          out.push({ kind: 'equal', value: left[start + i]! })
          i++
          j++
        } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
          out.push({ kind: 'del', value: left[start + i]! })
          i++
        } else {
          out.push({ kind: 'ins', value: right[start + j]! })
          j++
        }
      }
      while (i < subM) {
        out.push({ kind: 'del', value: left[start + i]! })
        i++
      }
      while (j < subN) {
        out.push({ kind: 'ins', value: right[start + j]! })
        j++
      }
    }
  }

  for (let i = endL + 1; i < m; i++) out.push({ kind: 'equal', value: left[i]! })
  return out
}

function tokenizeWords(line: string): string[] {
  if (!line) return []
  if (zhSegmenter) {
    const out: string[] = []
    for (const seg of zhSegmenter.segment(line)) out.push(seg.segment)
    return out
  }
  return line.match(/\s+|[\u4e00-\u9fff]|[A-Za-z0-9_]+|./gu) ?? [line]
}

function tokenizeSentences(line: string): string[] {
  if (!line) return []
  return line.match(/\s+|[^。！？；.!?;]+[。！？；.!?;]*|./gu) ?? [line]
}

function diffInlinePair(beforeLine: string, afterLine: string): { left: DiffSpan[]; right: DiffSpan[] } {
  const left: DiffSpan[] = []
  const right: DiffSpan[] = []

  if (beforeLine === afterLine) {
    pushSpan(left, 'equal', beforeLine)
    pushSpan(right, 'equal', afterLine)
    return { left, right }
  }
  if (!beforeLine || !afterLine) {
    pushSpan(left, 'del', beforeLine)
    pushSpan(right, 'ins', afterLine)
    return { left, right }
  }

  let ops = lcsOps(tokenizeWords(beforeLine), tokenizeWords(afterLine), (a, b) => a === b)
  if (!ops) {
    ops = lcsOps(tokenizeSentences(beforeLine), tokenizeSentences(afterLine), (a, b) => a === b)
  }
  if (!ops) {
    pushSpan(left, 'del', beforeLine)
    pushSpan(right, 'ins', afterLine)
    return { left, right }
  }

  let equalChars = 0
  for (const op of ops) {
    if (op.kind === 'equal') equalChars += op.value.replace(/[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g, '').length
  }
  const minLen = Math.min(
    beforeLine.replace(/[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g, '').length,
    afterLine.replace(/[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g, '').length,
  )
  // Unrelated rewrites that accidentally share one filler word or punctuation stay cleaner as full-line del/ins.
  if (minLen > 0 && equalChars / minLen < 0.25) {
    pushSpan(left, 'del', beforeLine)
    pushSpan(right, 'ins', afterLine)
    return { left, right }
  }

  for (const op of ops) {
    if (op.kind === 'equal') {
      pushSpan(left, 'equal', op.value)
      pushSpan(right, 'equal', op.value)
    } else if (op.kind === 'del') {
      pushSpan(left, 'del', op.value)
    } else {
      pushSpan(right, 'ins', op.value)
    }
  }
  return { left, right }
}

function countNonSpace(text: string): number {
  return text.replace(/\s+/g, '').length
}

export function diffTexts(before: string, after: string): DiffSummary {
  const normBefore = normalizeEol(before)
  const normAfter = normalizeEol(after)
  const beforeLines = normBefore.split('\n')
  const afterLines = normAfter.split('\n')

  if (normBefore === normAfter) {
    return {
      changed: false,
      addedChars: 0,
      removedChars: 0,
      leftParagraphs: beforeLines.map(line => (line ? [{ kind: 'equal', text: line }] : [])),
      rightParagraphs: afterLines.map(line => (line ? [{ kind: 'equal', text: line }] : [])),
    }
  }

  const lineOps =
    lcsOps(beforeLines, afterLines, (a, b) => a === b) ?? [
      ...beforeLines.map(value => ({ kind: 'del' as const, value })),
      ...afterLines.map(value => ({ kind: 'ins' as const, value })),
    ]

  const leftParagraphs: DiffSpan[][] = []
  const rightParagraphs: DiffSpan[][] = []

  let i = 0
  while (i < lineOps.length) {
    const current = lineOps[i]!
    if (current.kind === 'equal') {
      leftParagraphs.push(current.value ? [{ kind: 'equal', text: current.value }] : [])
      rightParagraphs.push(current.value ? [{ kind: 'equal', text: current.value }] : [])
      i++
      continue
    }

    const dels: string[] = []
    const ins: string[] = []
    while (i < lineOps.length && lineOps[i]!.kind !== 'equal') {
      const entry = lineOps[i]!
      if (entry.kind === 'del') dels.push(entry.value)
      else ins.push(entry.value)
      i++
    }

    const paired = Math.min(dels.length, ins.length)
    for (let k = 0; k < paired; k++) {
      const pair = diffInlinePair(dels[k]!, ins[k]!)
      leftParagraphs.push(pair.left)
      rightParagraphs.push(pair.right)
    }
    for (let k = paired; k < dels.length; k++) {
      const line = dels[k]!
      leftParagraphs.push(line ? [{ kind: 'del', text: line }] : [])
    }
    for (let k = paired; k < ins.length; k++) {
      const line = ins[k]!
      rightParagraphs.push(line ? [{ kind: 'ins', text: line }] : [])
    }
  }

  let addedChars = 0
  let removedChars = 0
  for (const para of leftParagraphs) {
    for (const span of para) {
      if (span.kind === 'del') removedChars += countNonSpace(span.text)
    }
  }
  for (const para of rightParagraphs) {
    for (const span of para) {
      if (span.kind === 'ins') addedChars += countNonSpace(span.text)
    }
  }

  return {
    changed: true,
    addedChars,
    removedChars,
    leftParagraphs,
    rightParagraphs,
  }
}
