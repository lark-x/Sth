import { describe, expect, it } from 'vitest'
import { diffTexts } from '../../frontend/lib/text-diff'

describe('text-diff', () => {
  it('treats identical text (including CRLF vs LF) as unchanged', () => {
    const res = diffTexts('风穿过雾港。\r\n\r\n船靠岸了。', '风穿过雾港。\n\n船靠岸了。')
    expect(res.changed).toBe(false)
    expect(res.addedChars).toBe(0)
    expect(res.removedChars).toBe(0)
    expect(res.leftParagraphs).toEqual([
      [{ kind: 'equal', text: '风穿过雾港。' }],
      [],
      [{ kind: 'equal', text: '船靠岸了。' }],
    ])
  })

  it('computes CJK word-level diffs inside paired paragraphs', () => {
    const before = '风穿过雾港老街，远处的航灯慢慢亮了。'
    const after = '风穿过雾港码头，远处的渔火微微亮了。'
    const res = diffTexts(before, after)

    expect(res.changed).toBe(true)
    expect(res.leftParagraphs).toHaveLength(1)
    expect(res.rightParagraphs).toHaveLength(1)
    expect(res.leftParagraphs[0]?.some(s => s.kind === 'equal' && s.text.includes('风穿过雾港'))).toBe(true)
    expect(res.leftParagraphs[0]?.filter(s => s.kind === 'del').map(s => s.text).join('')).toContain('老街')
    expect(res.rightParagraphs[0]?.filter(s => s.kind === 'ins').map(s => s.text).join('')).toContain('码头')
    expect(res.removedChars).toBeGreaterThan(0)
    expect(res.addedChars).toBeGreaterThan(0)
  })

  it('aligns multi-paragraph additions, deletions, and empty lines cleanly', () => {
    const before = ['第一段。', '', '第二段要删去。', '第三段不变。'].join('\n')
    const after = ['第一段。', '', '新增的过渡段。', '第三段不变。'].join('\n')
    const res = diffTexts(before, after)

    expect(res.changed).toBe(true)
    expect(res.leftParagraphs.map(p => p.map(s => `${s.kind}:${s.text}`).join('|'))).toEqual([
      'equal:第一段。',
      '',
      'del:第二段要删去。',
      'equal:第三段不变。',
    ])
    expect(res.rightParagraphs.map(p => p.map(s => `${s.kind}:${s.text}`).join('|'))).toEqual([
      'equal:第一段。',
      '',
      'ins:新增的过渡段。',
      'equal:第三段不变。',
    ])
  })

  it('degrades gracefully on oversized inputs without blowing up memory or timing out', () => {
    const bigLeft = Array.from({ length: 700 }, (_, i) => `第${i}行甲。`).join('\n')
    const bigRight = Array.from({ length: 700 }, (_, i) => `第${i}行乙。`).join('\n')
    const start = performance.now()
    const res = diffTexts(bigLeft, bigRight)
    const elapsed = performance.now() - start

    expect(res.changed).toBe(true)
    expect(res.leftParagraphs).toHaveLength(700)
    expect(res.rightParagraphs).toHaveLength(700)
    expect(res.unifiedParagraphs.length).toBeGreaterThanOrEqual(700)
    expect(elapsed).toBeLessThan(1000)
  })

  it('merges inline del and ins spans cleanly in unifiedParagraphs', () => {
    const res = diffTexts('风穿过雾港老街，远处的灯亮了。', '风穿过雾港码头，远处的灯亮了。')
    expect(res.unifiedParagraphs).toHaveLength(1)
    const row = res.unifiedParagraphs[0]!
    expect(row.some(s => s.kind === 'equal' && s.text.includes('风穿过雾港'))).toBe(true)
    expect(row.some(s => s.kind === 'del' && s.text.includes('老街'))).toBe(true)
    expect(row.some(s => s.kind === 'ins' && s.text.includes('码头'))).toBe(true)
    expect(row.some(s => s.kind === 'equal' && s.text.includes('灯亮了'))).toBe(true)
  })
})
