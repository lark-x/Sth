// Konsta UI v5 (iOS) shared theme overrides aligned with Claude warm-parchment & terracotta tokens.
// Kept explicit so desktop shadcn-vue components retain their own --color-primary (#262522) without collision.

export const KONSTA_ACCENT_BUTTON_COLORS = {
  textIos: 'text-accent-brand',
  fillTextIos: 'text-accent-brand-ink',
  fillBgIos: 'bg-accent-brand active:bg-accent-brand/88',
  clearBgIos: 'bg-transparent active:bg-accent-brand-soft',
  outlineBgIos: 'bg-transparent active:bg-accent-brand-soft',
  outlineBorderIos: 'border-accent-brand',
  tonalBgIos: 'bg-accent-brand-soft active:bg-accent-brand/20',
  tonalTextIos: 'text-accent-brand',
}

export const KONSTA_TOGGLE_COLORS = {
  bgIos: 'bg-switch-off',
  checkedBgIos: 'bg-accent-brand',
  thumbBgIos: 'bg-switch-thumb',
  checkedThumbBgIos: 'bg-switch-thumb',
}

export const KONSTA_SEGMENTED_COLORS = {
  strongBgIos: 'bg-chip',
  strongHighlightBgIos: 'bg-seg-thumb shadow-(--shadow-seg-thumb)',
  borderIos: 'border-line',
  divideIos: 'divide-line',
}

export const KONSTA_LIST_COLORS = {
  strongBgIos: 'bg-grouped-card shadow-(--grouped-shadow)',
  outlineIos: 'border-line',
}

export const KONSTA_LIST_ITEM_COLORS = {
  primaryTextIos: 'text-ink',
  secondaryTextIos: 'text-ink-3',
  activeBgIos: 'active:bg-sel-paper',
}

export const KONSTA_ACTIONS_BUTTON_COLORS = {
  textIos: 'text-ink',
  activeBgIos: 'active:bg-sel-paper',
}

export const KONSTA_ACTIONS_DANGER_COLORS = {
  textIos: 'text-brand',
  activeBgIos: 'active:bg-brand/10',
}

export const KONSTA_ACTIONS_CANCEL_COLORS = {
  textIos: 'text-ink',
  activeBgIos: 'active:bg-sel-paper',
}
