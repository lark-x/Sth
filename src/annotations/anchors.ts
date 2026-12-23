// Text positions use UTF-16, like textarea selections. Markers never enter the text.
export type TextRange = { start: number; end: number };

export function validRange(body: string, range: TextRange): boolean {
  const { start, end } = range;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > body.length) return false;
  const text = body.slice(start, end);
  return !!text.trim() && !/[\0\p{Surrogate}]/u.test(text);
}

export function uniqueAnchor(body: string, phrase: string | null): TextRange | null {
  if (!phrase?.trim()) return null;
  const start = body.indexOf(phrase);
  if (start < 0 || body.indexOf(phrase, start + 1) !== -1) return null;
  const range = { start, end: start + phrase.length };
  return validRange(body, range) ? range : null;
}

/** Reuse an intact prefix/suffix or a unique unchanged phrase between independent edits.
 * Never transfer a deleted occurrence to its surviving twin. */
export function relocateAnchor(before: string, after: string, range: TextRange | null): TextRange | null {
  if (!range || !validRange(before, range)) return null;
  if (before === after) return range;
  const { start, end } = range;
  const phrase = before.slice(start, end);
  const shift = after.length - before.length;
  const prefix = after.startsWith(before.slice(0, end));
  const suffix = after.endsWith(before.slice(start));
  if (prefix && suffix && shift !== 0) return null;
  if (before.indexOf(phrase) !== before.lastIndexOf(phrase)) {
    // A change in occurrence count makes the identity of repeated text uncertain.
    const occurrences = (text: string) => {
      let count = 0;
      for (let i = text.indexOf(phrase); i !== -1; i = text.indexOf(phrase, i + 1)) count++;
      return count;
    };
    if (occurrences(before) !== occurrences(after)) return null;
  }
  if (prefix) return range;
  if (suffix) return { start: start + shift, end: end + shift };
  if (!uniqueAnchor(before, phrase)) return null;
  return uniqueAnchor(after, phrase);
}

export function annotationNumber(index: number): string {
  if (index >= 1 && index <= 20) return String.fromCodePoint(0x2460 + index - 1);
  if (index >= 21 && index <= 35) return String.fromCodePoint(0x3251 + index - 21);
  if (index >= 36 && index <= 50) return String.fromCodePoint(0x32b1 + index - 36);
  return `(${index})`;
}
