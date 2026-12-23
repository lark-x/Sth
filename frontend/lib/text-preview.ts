export interface NotePreviewInput {
  title?: string
  body?: string
  untitled?: boolean
}

export interface NoteListPreview {
  headline: string
  excerpt: string
}

const FALLBACK_HEADLINE = '无标题记录'

function normalizeLines(text: string | undefined): string[] {
  if (!text) return []
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function findPunctuationInRange(
  text: string,
  pattern: RegExp,
  start: number,
  endInclusive: number,
): number {
  const slice = text.slice(start, endInclusive + 1)
  const offset = slice.search(pattern)
  return offset === -1 ? -1 : start + offset
}

export function noteListPreview(note: NotePreviewInput): NoteListPreview {
  const rawTitle = (note.title ?? '').replace(/\s+/g, ' ').trim()
  const lines = normalizeLines(note.body)

  if (!note.untitled && rawTitle) {
    const firstBodyLine = lines[0] ?? ''
    return {
      headline: rawTitle,
      excerpt: firstBodyLine === rawTitle ? '' : firstBodyLine,
    }
  }

  if (lines.length >= 2) {
    return {
      headline: lines[0],
      excerpt: lines.slice(1).join(' '),
    }
  }

  if (lines.length === 1) {
    const single = lines[0]
    if (single.length > 22) {
      const sentenceEnd = findPunctuationInRange(single, /[。！？!?]/, 6, 28)
      if (sentenceEnd !== -1) {
        return {
          headline: single.slice(0, sentenceEnd + 1).trim(),
          excerpt: single.slice(sentenceEnd + 1).trim(),
        }
      }

      const clauseEnd = findPunctuationInRange(single, /[，,；;、]/, 8, 26)
      if (clauseEnd !== -1) {
        return {
          headline: single.slice(0, clauseEnd).trim(),
          excerpt: single.slice(clauseEnd + 1).trim(),
        }
      }
    }

    return { headline: single, excerpt: '' }
  }

  return { headline: FALLBACK_HEADLINE, excerpt: '' }
}
