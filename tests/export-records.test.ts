import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StoryPack } from '../src/export/contracts.ts';
import { contentDigest } from '../src/export/pack-builder.ts';
import { client, setup } from './m2-fixture.ts';

type Ref = { noteId: string; revision: number };

test('story packs include the records woven into a project, and record-free packs keep their old shape', t => {
  const { run, project } = setup(t);
  const projectId = project('北港');
  const other = project('别处');
  const snapshot = () => run<StoryPack>('export.pack.snapshot', { projectId });
  const plain = snapshot();
  assert.equal('records' in plain.story, false);
  assert.equal('records' in plain.counts, false);

  const note = (input: object) => run<Ref>('diary.create', input);
  const sceneNote = note({ body: '码头的风很冷。\n第二行' });
  const draftNote = note({ title: '渡船', body: '阿舟赶上了船。', diaryDate: '2026-12-11' });
  const cardNote = note({ body: '阿舟总穿灰色短衫。' });
  const owned = note({ body: '北港的写作札记。', projectId });
  note({ body: '与作品无关的随手记。' });
  note({ body: '另一部作品的记录。', projectId: other });
  run('diary.revise', { noteId: draftNote.noteId, expectedRevision: 1, body: '阿舟赶上了末班船。' });

  const chapter = run<{ chapterId: string }>('chapter.create', { projectId, title: '离港' });
  const scene = run<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId: chapter.chapterId, title: '赶末班船' });
  const revised = run<{ revision: number }>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 1, records: [{ noteId: sceneNote.noteId, revision: 1 }] });
  const draft = run<{ draftId: string }>('draft.create', {
    sceneId: scene.sceneId, sceneRevision: revised.revision, title: '候选', body: '正文', records: [{ noteId: draftNote.noteId, revision: 1 }],
  });
  run('scene.adopt', { sceneId: scene.sceneId, expectedRevision: revised.revision, draftId: draft.draftId, draftRevision: 1 });
  run('character.create', { name: '阿舟', projectId, entries: [{
    label: '外貌', blocks: [{ type: 'reference', kind: 'diary', id: cardNote.noteId, revision: 1 }],
  }] });

  const pack = snapshot();
  const expected = [sceneNote, draftNote, cardNote, owned].map(ref => [ref.noteId, 1] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  assert.deepEqual(pack.story.records?.map(record => [record.noteId, record.revision]), expected,
    'cited and project-owned records only; loose and foreign records stay out');
  assert.equal(pack.counts.records, 4);
  const byId = new Map(pack.story.records!.map(record => [record.noteId, record]));
  assert.equal(byId.get(draftNote.noteId)?.body, '阿舟赶上了船。', 'the cited revision, not the later one');
  assert.equal(byId.get(draftNote.noteId)?.diaryDate, '2026-12-11');
  assert.equal(byId.get(sceneNote.noteId)?.title, '码头的风很冷。');
  assert.equal(byId.get(sceneNote.noteId)?.untitled, true);
  assert.equal(byId.get(owned.noteId)?.projectId, projectId);

  const packedScene = pack.story.chapters[0]!.scenes[0]!;
  assert.deepEqual(packedScene.records?.map(pin => pin.noteId), [sceneNote.noteId]);
  assert.deepEqual(packedScene.adoptedDraft?.records?.map(pin => pin.noteId), [draftNote.noteId]);
  const { contentSha256, validation: _validation, counts: _counts, ...content } = pack;
  assert.equal(contentSha256, contentDigest(content));
  assert.deepEqual(snapshot(), pack, 'deterministic');
});

test('assistant draft, author edit and adoption retain the selected citations after a newer candidate drops them', t => {
  const { run, project, db } = setup(t);
  const assistant = client(db, 'harness:assistant');
  const projectId = project('听潮');
  const { chapterId } = run<{ chapterId: string }>('chapter.create', { projectId, title: '风信' });
  const { sceneId } = run<{ sceneId: string }>('chapter.scene.create', { chapterId, title: '码头' });
  const { noteId } = run<Ref>('diary.create', { body: '水面有光。' });
  const records = [{ noteId, revision: 1 }];
  assert.throws(() => run('scene.revise', { sceneId, expectedChapterId: 'another', expectedRevision: 1, records }),
    { code: 'scene_chapter_conflict' });
  const { draftId } = assistant.run<{ draftId: string }>('draft.create', {
    sceneId, sceneRevision: 1, title: '夜航', body: '光芒浮动。', records,
  });
  run('draft.revise', { draftId, expectedRevision: 1, body: '塔下浮动着点点银光。' });
  run('scene.adopt', { sceneId, expectedRevision: 1, draftId, draftRevision: 2 });
  assistant.run('draft.revise', { draftId, expectedRevision: 2, body: '潮水退了。', records: [] });
  run('diary.revise', { noteId, expectedRevision: 1, body: '月光。' });
  type Links = { items: { revision: number; current: boolean; adopted?: true; projectId: string }[] };
  const links = run<Links>('diary.backlinks', { noteId }).items;
  assert.deepEqual(links.map(b => [b.revision, b.current, b.adopted, b.projectId]), [[2, false, true, projectId], [1, false, undefined, projectId]]);
  assert.deepEqual(run('diary.list', { unusedOnly: true }), { items: [] });
  const { story } = run<StoryPack>('export.pack.snapshot', { projectId });
  assert.equal(story.records?.[0]?.body, '水面有光。');
  assert.equal(story.chapters[0]!.scenes[0]!.adoptedDraft?.body, '塔下浮动着点点银光。');
  run('scene.adopt', { sceneId, expectedRevision: 2, draftId, draftRevision: 3 });
  assert.equal(run<{items: Ref[]}>('diary.list', { unusedOnly: true }).items[0]?.noteId, noteId);
});
