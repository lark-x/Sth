import assert from 'node:assert/strict'
import test from 'node:test'
import { Value } from '@sinclair/typebox/value'
import {
  addSimpleNote, cardModelToEntries, entriesToCardModel, isCardModelEqual,
  type CardMediaModel, type EntryBlock, type EntryRole, type GenericEntry, type ReferenceBlock,
} from '../frontend/projects/card-mapper.ts'
import type { CharacterBlock, CharacterEntry } from '../frontend/characters/types.ts'
import { authorEntries as characterEntries, type CharacterBlock as BackendCharacterBlock } from '../src/library/character-contracts.ts'
import { authorEntries as entityEntries, type EntityBlock as BackendEntityBlock } from '../src/entities/contracts.ts'

const reference = {
  type: 'reference', kind: 'source', id: 'source-1', revision: 3,
  excerpt: '🌲杉渡', range: { start: 1, end: 5 },
} satisfies ReferenceBlock

function validForBoth(entries: GenericEntry[]) {
  assert.equal(Value.Check(characterEntries, entries), true, JSON.stringify([...Value.Errors(characterEntries, entries)]))
  assert.equal(Value.Check(entityEntries, entries), true, JSON.stringify([...Value.Errors(entityEntries, entries)]))
}

function complexEntries(): GenericEntry[] {
  return [
    { entryId: 'note-before', label: '开场', blocks: [{ ...reference }, { type: 'text', text: '  原始笔记\n第二行  ' }, { type: 'text', text: '第二个文本块' }] },
    { entryId: 'visual-primary', label: '立绘', role: 'visual_ref', exportPolicy: 'include', blocks: [
      { ...reference }, { type: 'image', assetId: 'image-a' }, { type: 'text', text: '图例' },
      { type: 'image', assetId: 'image-b' }, { type: 'audio', assetId: 'visual-audio' },
    ] },
    { entryId: 'visual-secondary', label: '背面参考', role: 'visual_ref', exportPolicy: 'exclude', blocks: [
      { type: 'image', assetId: 'image-c' }, { ...reference }, { type: 'text', text: '背部纹饰' },
    ] },
    { entryId: 'appearance-primary', label: '外貌硬约束', role: 'appearance_spec', exportPolicy: 'include', blocks: [
      { ...reference }, { type: 'text', text: '黑发🌲绿衣' }, { type: 'text', text: '银质纽扣' },
      { type: 'image', assetId: 'detail-image' }, { type: 'audio', assetId: 'detail-audio' },
    ] },
    { entryId: 'appearance-secondary', label: '材质补充', role: 'appearance_spec', blocks: [{ type: 'text', text: '亚麻' }, { ...reference }] },
    { entryId: 'voice-primary', label: '声线', role: 'voice_ref', exportPolicy: 'exclude', blocks: [
      { type: 'text', text: '低声' }, { type: 'audio', assetId: 'audio-a' }, { ...reference },
      { type: 'audio', assetId: 'audio-b' }, { type: 'image', assetId: 'voice-image' },
    ] },
    { entryId: 'voice-secondary', label: '另一段声音', role: 'voice_ref', blocks: [{ type: 'audio', assetId: 'audio-c' }, { ...reference }] },
    { entryId: 'dialogue', label: '口头禅', role: 'dialogue_hook', blocks: [{ type: 'text', text: '渡河吗？' }, { ...reference }] },
    { entryId: 'routine', label: '习惯', role: 'behavior_routine', exportPolicy: 'include', blocks: [{ type: 'text', text: '每天巡河' }] },
    { entryId: 'canon', label: '规则', role: 'canon_rule', blocks: [{ ...reference }, { type: 'text', text: '渡船日落停航' }] },
    { entryId: 'wip', label: '废案', role: 'wip', exportPolicy: 'include', blocks: [{ type: 'text', text: '未采用' }] },
    { label: '', role: 'note', exportPolicy: 'exclude', blocks: [] },
  ]
}

test('empty cards create backend-valid character and entity entries', () => {
  const model = entriesToCardModel<CharacterBlock>([])
  assert.deepEqual(cardModelToEntries(model), [])
  model.visualRefAssetIds.push('image-1')
  model.appearanceSpec = '  深色长发，灰绿亚麻衣  '
  model.voiceRefAssetIds.push('audio-1')
  model.notes.push(addSimpleNote(model, '经历', '从杉渡出发'))
  model.notes.push(addSimpleNote(model, '关系', '与船夫熟识'))
  const entries: CharacterEntry[] = cardModelToEntries(model)
  assert.deepEqual(entries, [
    { label: '外貌与材质约束', role: 'appearance_spec', blocks: [{ type: 'text', text: '  深色长发，灰绿亚麻衣  ' }] },
    { label: '视觉参考图', role: 'visual_ref', blocks: [{ type: 'image', assetId: 'image-1' }] },
    { label: '声音参考', role: 'voice_ref', blocks: [{ type: 'audio', assetId: 'audio-1' }] },
    { label: '经历', blocks: [{ type: 'text', text: '从杉渡出发' }] },
    { label: '关系', blocks: [{ type: 'text', text: '与船夫熟识' }] },
  ])
  validForBoth(entries)
})

test('complex AI entries round-trip exactly, retaining original entry and block ordering', () => {
  const entries = complexEntries()
  validForBoth(entries)
  const model = entriesToCardModel(entries)
  assert.deepEqual(model.visualRefAssetIds, ['image-a', 'image-b'])
  assert.equal(model.appearanceSpec, '黑发🌲绿衣')
  assert.deepEqual(model.voiceRefAssetIds, ['audio-a', 'audio-b'])
  assert.deepEqual(model.notes.map(note => note.entryId), [
    'note-before', 'visual-secondary', 'appearance-secondary', 'voice-secondary', 'dialogue', 'routine', 'canon', 'wip', undefined,
  ])
  assert.deepEqual(model.references, entries.flatMap(entry => entry.blocks.flatMap((block, blockIndex) => block.type === 'reference'
    ? [{ entryId: entry.entryId, entryLabel: entry.label, blockIndex, block }] : [])))
  assert.equal(model.references[0].block.excerpt, `a🌲杉渡z`.slice(reference.range!.start, reference.range!.end))
  assert.deepEqual(cardModelToEntries(model), entries)
  assert.deepEqual(cardModelToEntries(JSON.parse(JSON.stringify(model)) as CardMediaModel), entries)
})

test('editing appearance and note text changes only the primary text, preserving UTF-16 references and IDs', () => {
  const entries = complexEntries()
  const model = entriesToCardModel(entries)
  model.appearanceSpec = '白发，深蓝长袍'
  model.notes[0].text = '新的开场🌊'
  model.notes.find(note => note.entryId === 'visual-secondary')!.text = '更新背部纹饰'
  const expected = structuredClone(entries)
  expected[0].blocks[1].text = '新的开场🌊'
  expected[2].blocks[2].text = '更新背部纹饰'
  expected[3].blocks[1].text = '白发，深蓝长袍'
  const output = cardModelToEntries(model)
  assert.deepEqual(output, expected)
  validForBoth(output)
  assert.deepEqual(entries, complexEntries(), 'editing and saving must not mutate the backend response')
})

test('supports the strict backend block unions, including entity references', () => {
  const characters: GenericEntry<BackendCharacterBlock>[] = [{ entryId: 'c-1', label: '来源', blocks: [reference] }]
  const characterModel = entriesToCardModel(characters)
  characterModel.appearanceSpec = '黑发'
  const characterOutput: GenericEntry<BackendCharacterBlock>[] = cardModelToEntries(characterModel)
  assert.equal(Value.Check(characterEntries, characterOutput), true)

  const entities: GenericEntry<BackendEntityBlock>[] = [
    { entryId: 'e-1', label: '材质', role: 'appearance_spec', blocks: [{ ...reference, kind: 'entity' }, { type: 'text', text: '青石' }] },
    { entryId: 'e-2', label: '地点关系', blocks: [{ ...reference, kind: 'entity' }, { type: 'image', assetId: 'map-1' }] },
  ]
  const model = entriesToCardModel(entities)
  assert.deepEqual(cardModelToEntries(model), entities)
  model.appearanceSpec = '白石'
  model.notes[0].text = '位于北港'
  const output: GenericEntry<BackendEntityBlock>[] = cardModelToEntries(model)
  assert.equal(Value.Check(entityEntries, output), true)
  assert.deepEqual(output[0].blocks, [{ ...reference, kind: 'entity' }, { type: 'text', text: '白石' }])
  assert.deepEqual(output[1].blocks, [{ type: 'text', text: '位于北港' }, ...entities[1].blocks])
  assert.equal(model.references[0].block.kind, 'entity')
})

test('clearing dedicated fields removes empty cards, including cards with persisted IDs', () => {
  const model = entriesToCardModel<EntryBlock>([])
  model.appearanceSpec = '原始外貌'
  model.visualRefAssetIds = ['image-a']
  model.voiceRefAssetIds = ['audio-a']
  const restored = entriesToCardModel(cardModelToEntries(model).map((entry, index) => ({ ...entry, entryId: `saved-${index}` })))
  restored.appearanceSpec = ' \n '
  restored.visualRefAssetIds = []
  restored.voiceRefAssetIds = []
  assert.deepEqual(cardModelToEntries(restored), [])
})

test('clearing dedicated fields retains references, other media, secondary text, labels and policies', () => {
  const entries = complexEntries()
  const model = entriesToCardModel(entries)
  model.appearanceSpec = ''
  model.visualRefAssetIds = []
  model.voiceRefAssetIds = []
  const expected = structuredClone(entries)
  expected[1].blocks = expected[1].blocks.filter(block => block.type !== 'image')
  expected[3].blocks[1].text = ''
  expected[5].blocks = expected[5].blocks.filter(block => block.type !== 'audio')
  assert.deepEqual(cardModelToEntries(model), expected)
  validForBoth(cardModelToEntries(model))
})

test('reference-only cards and notes retain empty labels and do not acquire spurious text', () => {
  const entries: GenericEntry[] = ['appearance_spec', 'visual_ref', 'voice_ref', 'note'].map((role, index) => ({
    entryId: `reference-${index}`, label: '', role: role as EntryRole, blocks: [{ ...reference }],
  }))
  const model = entriesToCardModel(entries)
  assert.deepEqual(cardModelToEntries(model), entries)
  assert.equal(model.notes[0].text, '')
  model.appearanceSpec = '新增外貌'
  model.visualRefAssetIds.push('new-image')
  model.voiceRefAssetIds.push('new-audio')
  const output = cardModelToEntries(model)
  assert.deepEqual(output[0].blocks, [{ type: 'text', text: '新增外貌' }, reference])
  assert.deepEqual(output[1].blocks, [{ type: 'image', assetId: 'new-image' }, reference])
  assert.deepEqual(output[2].blocks, [{ type: 'audio', assetId: 'new-audio' }, reference])
  validForBoth(output)
})

test('plain notes can toggle WIP on and off without retaining exclusion', () => {
  const model = entriesToCardModel<EntryBlock>([])
  const note = addSimpleNote(model, '草案', '待定内容')
  model.notes.push(note)
  note.isWip = true
  const wip = cardModelToEntries(model)
  assert.equal(wip[0].role, 'wip')
  assert.equal(note.role, undefined, 'serialization must not mutate the editable note')
  const reloaded = entriesToCardModel(wip)
  reloaded.notes[0].isWip = false
  const normal = cardModelToEntries(reloaded)
  assert.equal(Object.hasOwn(normal[0], 'role'), false)
  assert.equal(Object.hasOwn(normal[0], 'exportPolicy'), false)
  validForBoth(normal)
})

test('WIP toggles preserve every semantic role, rich blocks, and explicit include policies on undo', () => {
  const roles: EntryRole[] = ['dialogue_hook', 'behavior_routine', 'canon_rule', 'appearance_spec', 'visual_ref', 'voice_ref']
  for (const role of roles) {
    const model = entriesToCardModel<EntryBlock>([])
    const note = addSimpleNote(model, '语义笔记', '原始内容')
    Object.assign(note, { entryId: 'semantic-1', role, exportPolicy: 'include' })
    note.extraBlocks.push({ ...reference })
    model.notes.push(note)
    note.isWip = true
    const excludedEntries = cardModelToEntries(model)
    assert.equal(excludedEntries[0].role, role)
    assert.equal(excludedEntries[0].exportPolicy, 'exclude')
    assert.deepEqual(excludedEntries[0].blocks[1], reference)
    note.isWip = false
    assert.equal(cardModelToEntries(model)[0].exportPolicy, 'include')
    note.exportPolicy = 'exclude'
    const normal = cardModelToEntries(model)
    assert.equal(normal[0].role, role)
    assert.equal(Object.hasOwn(normal[0], 'exportPolicy'), false)
    assert.equal(normal[0].entryId, 'semantic-1')
    validForBoth(normal)
  }
})

test('existing exclusion combinations round-trip exactly and can all be cleared', () => {
  const entries: GenericEntry[] = [undefined, 'note', 'dialogue_hook', 'behavior_routine', 'canon_rule', 'wip'].flatMap(role =>
    [undefined, 'include', 'exclude'].map(exportPolicy => ({
      label: '笔记', ...(role ? { role: role as EntryRole } : {}),
      ...(exportPolicy ? { exportPolicy: exportPolicy as 'include' | 'exclude' } : {}), blocks: [],
    })))
  const model = entriesToCardModel(entries)
  assert.deepEqual(cardModelToEntries(model), entries)
  model.notes.forEach(note => { note.isWip = false })
  const output = cardModelToEntries(model)
  assert.equal(output.some(entry => entry.role === 'wip' || entry.exportPolicy === 'exclude'), false)
  validForBoth(output)
})

test('deduplicates primary image/audio IDs while preserving interleaved extra blocks and secondary media entries', () => {
  const entries: GenericEntry[] = [
    { entryId: 'images', label: '图', role: 'visual_ref', blocks: [
      { type: 'image', assetId: 'a' }, reference, { type: 'image', assetId: 'b' }, { type: 'image', assetId: 'a' },
    ] },
    { entryId: 'audio', label: '音', role: 'voice_ref', blocks: [
      { type: 'audio', assetId: 'c' }, reference, { type: 'audio', assetId: 'd' }, { type: 'audio', assetId: 'c' },
    ] },
    { label: '第二张图卡', role: 'visual_ref', blocks: [{ type: 'image', assetId: 'a' }, { type: 'image', assetId: 'a' }] },
  ]
  const model = entriesToCardModel(entries)
  model.visualRefAssetIds.push('b', 'e', 'e')
  model.voiceRefAssetIds.push('d', 'f', 'f')
  const output = cardModelToEntries(model)
  assert.deepEqual(output[0].blocks, [{ type: 'image', assetId: 'a' }, reference, { type: 'image', assetId: 'b' }, { type: 'image', assetId: 'e' }])
  assert.deepEqual(output[1].blocks, [{ type: 'audio', assetId: 'c' }, reference, { type: 'audio', assetId: 'd' }, { type: 'audio', assetId: 'f' }])
  assert.deepEqual(output[2], entries[2])
  validForBoth(output)
})

test('drops only empty new notes, keeping existing empty entries with or without IDs and notes with rich blocks', () => {
  const entries: GenericEntry[] = [
    { entryId: 'empty-1', label: '', blocks: [] }, { label: ' ', blocks: [{ type: 'text', text: '' }] }, { label: '', blocks: [] },
  ]
  const model = entriesToCardModel(entries)
  model.notes.push(addSimpleNote(model, ' \t', '\n '))
  const rich = addSimpleNote(model)
  rich.extraBlocks.push(reference)
  model.notes.push(rich)
  model.notes.push(addSimpleNote(model, '仅标题'))
  assert.deepEqual(cardModelToEntries(model), [...entries, { label: '', blocks: [reference] }, { label: '仅标题', blocks: [] }])
})

test('note factory is deterministic, pure, and gives unique keys as notes are appended', () => {
  const model = entriesToCardModel(complexEntries())
  const before = structuredClone(model)
  const first = addSimpleNote(model, '新笔记', '内容')
  assert.deepEqual(model, before)
  assert.deepEqual(addSimpleNote(model, '新笔记', '内容'), first)
  model.notes.push(first)
  const second = addSimpleNote(model)
  assert.notEqual(second.key, first.key)
  model.notes.push(second)
  assert.equal(new Set(model.notes.map(note => note.key)).size, model.notes.length)
})

test('current note order and deletions are honored without losing primary entries', () => {
  const entries = complexEntries()
  const model = entriesToCardModel(entries)
  model.notes.reverse()
  model.notes.splice(2, 1)
  model.notes.push(addSimpleNote(model, '新笔记', '新内容'))
  const output = cardModelToEntries(model)
  const primaryIds = ['visual-primary', 'appearance-primary', 'voice-primary']
  assert.deepEqual(output.filter(entry => !primaryIds.includes(entry.entryId ?? '')).map(entry => entry.label), model.notes.map(note => note.label))
  for (const id of primaryIds) assert.deepEqual(output.find(entry => entry.entryId === id), entries.find(entry => entry.entryId === id))
  validForBoth(output)
})

test('dirty tracking compares effective content and detects all saved fields including hidden rich content', () => {
  const baseline = entriesToCardModel(complexEntries())
  assert.equal(isCardModelEqual(baseline, entriesToCardModel(complexEntries())), true)
  assert.equal(isCardModelEqual(baseline, entriesToCardModel(cardModelToEntries(baseline))), true)
  const changes: Array<(model: CardMediaModel) => void> = [
    model => { model.appearanceSpec += '！' },
    model => { model.visualRefAssetIds.push('new-image') },
    model => { model.voiceRefAssetIds.reverse() },
    model => { model.notes[0].text += '！' },
    model => { model.notes[0].label += '！' },
    model => { model.notes[0].entryId = 'new-id' },
    model => { model.notes[0].role = 'canon_rule' },
    model => { model.notes[0].exportPolicy = 'include' },
    model => { model.notes[0].isWip = true },
    model => { model.notes[0].extraBlocks[0].range!.end++ },
    model => { model.notes[0].extraBlocks[1].text += '！' },
    model => { model.notes.reverse() },
    model => { model.notes.pop() },
    model => { model._preservedVisualRefEntry!.blocks[0].excerpt += '！' },
    model => { model._preservedVoiceRefEntry!.exportPolicy = 'include' },
  ]
  for (const change of changes) {
    const edited = structuredClone(baseline)
    change(edited)
    assert.equal(isCardModelEqual(baseline, edited), false, change.toString())
    assert.equal(isCardModelEqual(edited, baseline), false)
  }
})

test('dirty tracking ignores reference display snapshots, duplicate media IDs, empty new notes and object key order', () => {
  const baseline = entriesToCardModel(complexEntries())
  const equivalent = structuredClone(baseline)
  equivalent.references = []
  equivalent.visualRefAssetIds.push('image-a')
  equivalent.voiceRefAssetIds.push('audio-a')
  equivalent.notes.forEach((note, index) => { note.key = `different-ui-key:${index}` })
  equivalent.notes.push(addSimpleNote(equivalent))
  const block = equivalent.notes[0].extraBlocks[0]
  equivalent.notes[0].extraBlocks[0] = Object.fromEntries(Object.entries(block).reverse()) as EntryBlock
  assert.equal(isCardModelEqual(baseline, equivalent), true)

  const fresh = entriesToCardModel<EntryBlock>([])
  fresh.notes.push(addSimpleNote(fresh, '笔记', '正文'))
  const changedKey = structuredClone(fresh)
  changedKey.notes[0].key = 'another-ui-key'
  assert.equal(isCardModelEqual(fresh, changedKey), true)
})

test('mapping, serialization, comparison and returned blocks do not alias source snapshots', () => {
  const entries = complexEntries()
  const baseline = structuredClone(entries)
  const model = entriesToCardModel(entries)
  const unchanged = structuredClone(model)
  const output = cardModelToEntries(model)
  isCardModelEqual(model, entriesToCardModel(entries))
  assert.deepEqual(model, unchanged)
  output[0].blocks[0].range!.start = 100
  output[1].blocks[0].range!.start = 200
  assert.deepEqual(model, unchanged)
  model.references[0].block.range!.start = 300
  assert.deepEqual(cardModelToEntries(model), entries, 'display snapshots must not change saved references')
  model.notes[0].extraBlocks[0].range!.start = 400
  model._preservedVisualRefEntry!.blocks[0].range!.start = 500
  assert.deepEqual(entries, baseline)
})
