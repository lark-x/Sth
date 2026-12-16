import type { ClassValue } from 'clsx'
import { clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// These are font sizes from theme.css, not text colors. Without this mapping,
// text-ui removes text-primary-foreground and makes solid buttons unreadable.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: ['cap', 'meta', 'ui', 'input', 'row', 'excerpt', 'body', 'head', 'title', 'cmp', 'sup'] }] } },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
