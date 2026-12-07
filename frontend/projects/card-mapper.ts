import type { CharacterBlock, CharacterEntry, CharacterRef } from '../characters/types.ts'

export type EntryRole = NonNullable<CharacterEntry['role']>
export type ExportPolicy = NonNullable<CharacterEntry['exportPolicy']>
export type EntryBlock = Omit<CharacterBlock, 'kind'> & { kind?: CharacterBlock['kind'] | 'entity' }
export type ReferenceBlock = Omit<CharacterRef, 'kind'> & { kind: NonNullable<EntryBlock['kind']> }

export interface GenericEntry<B extends EntryBlock = EntryBlock> {
  entryId?: string
  label: string
  role?: EntryRole
  exportPolicy?: ExportPolicy
  blocks: B[]
}

export interface MappedNote<B extends EntryBlock = EntryBlock> {
  key: string
  entryId?: string
  label: string
  text: string
  role?: EntryRole
  exportPolicy?: ExportPolicy
  isWip: boolean
  extraBlocks: B[]
  /** Original text position and presence, including existing entries without IDs. */
  _preservedEntry?: GenericEntry<B>
  _entryIndex?: number
}

type MediaRole = 'appearance_spec' | 'visual_ref' | 'voice_ref'
const mediaRoles: readonly MediaRole[] = ['appearance_spec', 'visual_ref', 'voice_ref']
const defaultLabels: Record<MediaRole, string> = {
  appearance_spec: '外貌与材质约束',
  visual_ref: '视觉参考图',
  voice_ref: '声音参考',
}

export interface CardMediaModel<B extends EntryBlock = EntryBlock> {
  visualRefAssetIds: string[]
  appearanceSpec: string
  voiceRefAssetIds: string[]
  notes: MappedNote<B>[]
  /** Read-only display snapshot; original blocks remain the source of truth. */
  references: Array<{ entryId?: string, entryLabel: string, blockIndex: number, block: ReferenceBlock }>
  /** Plain data so Vue proxies, object spreads and JSON draft snapshots all work. */
  _preservedVisualRefEntry?: GenericEntry<B>
  _preservedAppearanceEntry?: GenericEntry<B>
  _preservedVoiceRefEntry?: GenericEntry<B>
  _entryOrder?: Array<MediaRole | number>
}

function copyBlock<B extends EntryBlock>(block: B): B {
  return { ...block, ...(block.range ? { range: { ...block.range } } : {}) }
}

function copyEntry<B extends EntryBlock>(entry: GenericEntry<B>): GenericEntry<B> {
  return { ...entry, blocks: entry.blocks.map(copyBlock) }
}

function metadata<B extends EntryBlock>(entry: GenericEntry<B>): Omit<GenericEntry<B>, 'blocks'> {
  const { blocks: _blocks, ...rest } = entry
  return rest
}

function excluded(entry: { role?: EntryRole, exportPolicy?: ExportPolicy }): boolean {
  return entry.role === 'wip' || entry.exportPolicy === 'exclude'
}

function primaryText<B extends EntryBlock>(blocks: readonly B[]) {
  const index = blocks.findIndex(block => block.type === 'text')
  return { index, text: index < 0 ? '' : blocks[index].text ?? '' }
}

/** Detaches every editable block/range from the backend response. */
export function entriesToCardModel<B extends EntryBlock>(entries: readonly GenericEntry<B>[]): CardMediaModel<B> {
  const model: CardMediaModel<B> = {
    visualRefAssetIds: [], appearanceSpec: '', voiceRefAssetIds: [], notes: [], references: [], _entryOrder: [],
  }
  entries.forEach((entry, entryIndex) => {
    entry.blocks.forEach((block, blockIndex) => {
      if (block.type === 'reference') {
        model.references.push({
          ...(entry.entryId === undefined ? {} : { entryId: entry.entryId }),
          entryLabel: entry.label, blockIndex,
          // Backend-validated references have all required reference fields.
          block: copyBlock(block) as B & ReferenceBlock,
        })
      }
    })

    if (entry.role === 'visual_ref' && !model._preservedVisualRefEntry) {
      model._preservedVisualRefEntry = copyEntry(entry)
      model.visualRefAssetIds = entry.blocks.filter(block => block.type === 'image').map(block => block.assetId!)
      model._entryOrder!.push('visual_ref')
    } else if (entry.role === 'appearance_spec' && !model._preservedAppearanceEntry) {
      model._preservedAppearanceEntry = copyEntry(entry)
      model.appearanceSpec = primaryText(entry.blocks).text
      model._entryOrder!.push('appearance_spec')
    } else if (entry.role === 'voice_ref' && !model._preservedVoiceRefEntry) {
      model._preservedVoiceRefEntry = copyEntry(entry)
      model.voiceRefAssetIds = entry.blocks.filter(block => block.type === 'audio').map(block => block.assetId!)
      model._entryOrder!.push('voice_ref')
    } else {
      const { index, text } = primaryText(entry.blocks)
      const key = `entry:${entryIndex}`
      model.notes.push({
        ...metadata(entry), key, text, isWip: excluded(entry),
        extraBlocks: entry.blocks.filter((_, blockIndex) => blockIndex !== index).map(copyBlock),
        _preservedEntry: copyEntry(entry), _entryIndex: entryIndex,
      })
      model._entryOrder!.push(entryIndex)
    }
  })
  return model
}

/** Replace exposed blocks in their original slots, keeping interleaved references/text. */
function mergeBlocks<B extends EntryBlock>(
  original: readonly B[], selected: (block: B, index: number) => boolean, primary: B[], extras: B[],
): B[] {
  const last = original.findLastIndex(selected)
  if (last < 0) return [...primary, ...extras].map(copyBlock)
  const blocks: B[] = []
  let primaryIndex = 0
  let extraIndex = 0
  original.forEach((block, index) => {
    if (selected(block, index)) {
      if (index === last) blocks.push(...primary.slice(primaryIndex))
      else if (primaryIndex < primary.length) blocks.push(primary[primaryIndex++])
    } else if (extraIndex < extras.length) blocks.push(extras[extraIndex++])
  })
  blocks.push(...extras.slice(extraIndex))
  return blocks.map(copyBlock)
}

function textBlocks<B extends EntryBlock>(original: readonly B[], text: string, extras: B[]): B[] {
  const { index } = primaryText(original)
  // Both backend block families support this same text shape. Preserve an existing
  // empty text block, but don't invent one in an untouched reference-only entry.
  const primary = index >= 0 ? [{ ...original[index], text }] : text ? [{ type: 'text', text } as B] : []
  return mergeBlocks(original, (_, blockIndex) => blockIndex === index, primary, extras)
}

function mediaEntry<B extends EntryBlock>(model: CardMediaModel<B>, role: MediaRole): GenericEntry<B> | undefined {
  const preserved = role === 'appearance_spec' ? model._preservedAppearanceEntry
    : role === 'visual_ref' ? model._preservedVisualRefEntry : model._preservedVoiceRefEntry
  const original = preserved?.blocks ?? []
  let blocks: B[]
  if (role === 'appearance_spec') {
    const { index } = primaryText(original)
    const extras = original.filter((_, blockIndex) => blockIndex !== index)
    if (!model.appearanceSpec.trim() && !extras.length) return undefined
    blocks = textBlocks(original, model.appearanceSpec, extras)
  } else {
    const type = role === 'visual_ref' ? 'image' : 'audio'
    const ids = role === 'visual_ref' ? model.visualRefAssetIds : model.voiceRefAssetIds
    const extras = original.filter(block => block.type !== type)
    if (!ids.length && !extras.length) return undefined
    const primary = [...new Set(ids)].map(assetId => ({ type, assetId } as B))
    blocks = mergeBlocks(original, block => block.type === type, primary, extras)
  }
  return { ...(preserved ? metadata(preserved) : { label: defaultLabels[role] }), role, blocks }
}

function noteEntry<B extends EntryBlock>(note: MappedNote<B>): GenericEntry<B> | undefined {
  if (!note._preservedEntry && note.entryId === undefined && !note.label.trim() && !note.text.trim() && !note.extraBlocks.length) {
    return undefined
  }
  const entry: GenericEntry<B> = {
    ...(note.entryId === undefined ? {} : { entryId: note.entryId }), label: note.label,
    ...(note.role === undefined ? {} : { role: note.role }),
    ...(note.exportPolicy === undefined ? {} : { exportPolicy: note.exportPolicy }),
    blocks: textBlocks(note._preservedEntry?.blocks ?? [], note.text, note.extraBlocks),
  }
  if (note.isWip && !excluded(entry)) {
    if (!entry.role || entry.role === 'note') entry.role = 'wip'
    else entry.exportPolicy = 'exclude'
  } else if (!note.isWip) {
    if (entry.role === 'wip') delete entry.role
    if (entry.exportPolicy === 'exclude') delete entry.exportPolicy
  }
  return entry
}

/** Lossless for untouched content, except requested media deduplication/empty-card removal. */
export function cardModelToEntries<B extends EntryBlock>(model: CardMediaModel<B>): GenericEntry<B>[] {
  const media = new Map(mediaRoles.map(role => [role, mediaEntry(model, role)]))
  const notes = model.notes.flatMap(note => {
    const entry = noteEntry(note)
    return entry ? [{ index: note._entryIndex, entry }] : []
  })
  const noteIndexes = new Set(notes.map(note => note.index))
  const entries: GenericEntry<B>[] = []
  let noteIndex = 0
  // Preserve original interleaving, while honoring the current notes array order.
  // Removed notes vacate their slots; newly added notes follow existing entries.
  for (const slot of model._entryOrder ?? []) {
    if (typeof slot === 'string') {
      const entry = media.get(slot)
      if (entry) entries.push(entry)
      media.delete(slot)
    } else if (noteIndexes.has(slot) && noteIndex < notes.length) {
      entries.push(notes[noteIndex++].entry)
    }
  }
  for (const entry of media.values()) if (entry) entries.push(entry)
  entries.push(...notes.slice(noteIndex).map(note => note.entry))
  return entries
}

/** Pure factory: the caller appends the result with model.notes.push(addSimpleNote(model)). */
export function addSimpleNote<B extends EntryBlock>(model: CardMediaModel<B>, label = '', text = ''): MappedNote<B> {
  const keys = new Set(model.notes.map(note => note.key))
  let index = 0
  while (keys.has(`note:${index}`)) index++
  return { key: `note:${index}`, label, text, isWip: false, extraBlocks: [] }
}

function equalData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => equalData(value, b[index]))
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left).filter(key => left[key] !== undefined)
  return keys.length === Object.keys(right).filter(key => right[key] !== undefined).length
    && keys.every(key => Object.hasOwn(right, key) && equalData(left[key], right[key]))
}

/** Compare effective backend content, ignoring UI keys, display indexes and empty new notes. */
export function isCardModelEqual<B extends EntryBlock>(a: CardMediaModel<B>, b: CardMediaModel<B>): boolean {
  return equalData(cardModelToEntries(a), cardModelToEntries(b))
}
