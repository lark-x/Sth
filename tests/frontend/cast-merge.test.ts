import { afterEach, describe, expect, it } from 'vitest'
import type { Entity } from '../../frontend/entities/types'
import { _resetLeaveGuardsForTest } from '../../frontend/navigation/guards'
import { mergeCastConflict, type CastForm } from '../../frontend/workbench/cast-store'
import { entriesToCardModel } from '../../frontend/projects/card-mapper'

function entityDoc(overrides: Partial<Entity> = {}): Entity {
  return {
    entityId: 'ent-1',
    projectId: 'proj-1',
    kind: 'location',
    name: '北港灯塔',
    summary: '老石砌灯塔',
    revision: 1,
    href: '/entities/ent-1',
    entries: [
      { entryId: 'vis-1', label: '视觉', role: 'visual_ref', blocks: [{ type: 'image', assetId: 'img-1' }] },
      { entryId: 'aud-1', label: '声音', role: 'voice_ref', blocks: [{ type: 'audio', assetId: 'aud-1' }] },
      { entryId: 'app-1', label: '外貌', role: 'appearance_spec', blocks: [{ type: 'text', text: '风化灰石墙' }] },
      { entryId: 'note-keep', label: '守灯规矩', role: 'note', blocks: [{ type: 'text', text: '旧规矩' }] },
      { entryId: 'note-del', label: '待删除', role: 'note', blocks: [{ type: 'text', text: '草稿想法' }] },
    ],
    ...overrides,
  }
}

describe('mergeCastConflict', () => {
  afterEach(() => {
    _resetLeaveGuardsForTest()
  })

  it('merges changed local scalar fields, assets, notes, and WIP flags onto latest server revision', () => {
    const baseDoc = entityDoc()
    const base: CastForm = {
      name: baseDoc.name,
      intro: baseDoc.summary,
      kind: baseDoc.kind,
      slug: '',
      parentEntityId: '',
      media: entriesToCardModel(baseDoc.entries),
    }

    // Server revised `name` and added a second image (`img-server`) while author edited `intro`, `appearanceSpec`, assets, and notes.
    const latestDoc = entityDoc({
      revision: 2,
      name: '北港老灯塔',
      slug: 'north-lighthouse',
      entries: [
        { entryId: 'vis-1', label: '视觉', role: 'visual_ref', blocks: [{ type: 'image', assetId: 'img-1' }, { type: 'image', assetId: 'img-server' }] },
        { entryId: 'aud-1', label: '声音', role: 'voice_ref', blocks: [{ type: 'audio', assetId: 'aud-1' }] },
        { entryId: 'app-1', label: '外貌', role: 'appearance_spec', blocks: [{ type: 'text', text: '风化灰石墙' }] },
        { entryId: 'note-keep', label: '守灯规矩', role: 'note', blocks: [{ type: 'text', text: '旧规矩' }] },
        { entryId: 'note-del', label: '待删除', role: 'note', blocks: [{ type: 'text', text: '草稿想法' }] },
      ],
    })

    const local: CastForm = {
      ...base,
      name: base.name, // untouched locally -> server's '北港老灯塔' should win
      intro: '守着雾港航道的老灯塔',
      slug: '', // untouched locally -> server's 'north-lighthouse' should win
      media: {
        ...entriesToCardModel(baseDoc.entries),
        appearanceSpec: '风化灰石墙 + 绿色铜顶',
        visualRefAssetIds: ['img-local'], // removed img-1, added img-local
        voiceRefAssetIds: ['aud-1'],
        notes: [
          { ...base.media.notes[0]!, text: '本地修改过的规矩', isWip: true },
          // deleted `note-del`
          { key: 'new-temp', label: '本地新增笔记', text: '灯塔底下有暗礁', isWip: false, extraBlocks: [] },
        ],
      },
    }

    const merged = mergeCastConflict(base, local, latestDoc)

    expect(merged.name).toBe('北港老灯塔')
    expect(merged.slug).toBe('north-lighthouse')
    expect(merged.intro).toBe('守着雾港航道的老灯塔')
    expect(merged.media.appearanceSpec).toBe('风化灰石墙 + 绿色铜顶')
    expect(merged.media.visualRefAssetIds).toEqual(['img-server', 'img-local'])
    expect(merged.media.voiceRefAssetIds).toEqual(['aud-1'])
    expect(merged.media.notes.map(n => n.label)).toEqual(['守灯规矩', '本地新增笔记'])
    expect(merged.media.notes[0]).toMatchObject({ text: '本地修改过的规矩', isWip: true, exportPolicy: 'exclude' })
    expect(merged.media.notes[1]).toMatchObject({ label: '本地新增笔记', text: '灯塔底下有暗礁' })
    expect(merged.media.notes[1]!.key).not.toBe('new-temp')
  })
})
