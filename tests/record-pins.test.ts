import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { openDatabase } from '../src/database.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

type Pin = { noteId: string; revision: number; excerpt?: string; title: string; href: string };
type Scene = { sceneId: string; revision: number; records?: Pin[] };
type Draft = { draftId: string; revision: number; records?: Pin[] };
type Note = { noteId: string; revision: number; title: string };
type Backlink = { kind: string; id: string; revision: number; title: string; href: string; recordRevision: number; excerpt?: string; current: boolean };

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON; ${operationsDDL} ${workspaceDDL}`);
  const operations = new Operations(db, workspaceOperations);
  const run = <T>(operationId: string, input: object = {}) =>
    operations.invoke('assistant:test', { operationId, input, stepId: randomUUID() }).result as T;
  return { run };
}

function operationError(statusCode: number, code: string) {
  return { name: 'OperationError', statusCode, code };
}

test('scenes and drafts cite exact record revisions, and only current citations mark a record as used', t => {
  const { run } = setup(t);
  const unused = () => new Set(run<{ items: Note[] }>('diary.list', { unusedOnly: true }).items.map(item => item.noteId));
  const harbor = run<Note>('diary.create', { body: '码头的风很冷。\n末班船十点开。' });
  const ferry = run<Note>('diary.create', { title: '渡船', body: '阿舟赶上了船。' });
  assert.deepEqual(unused(), new Set([harbor.noteId, ferry.noteId]));

  const scene = run<Scene>('scene.create', { title: '赶末班船', records: [{ noteId: harbor.noteId, revision: 1, excerpt: '末班船十点开。' }] });
  assert.deepEqual(scene.records, [{
    noteId: harbor.noteId, revision: 1, excerpt: '末班船十点开。', title: '码头的风很冷。', href: `/diaries/${harbor.noteId}?revision=1`,
  }]);
  assert.deepEqual(run<Scene>('scene.read', { sceneId: scene.sceneId }).records, scene.records);
  assert.deepEqual(unused(), new Set([ferry.noteId]));

  const rejected: [object[], object][] = [
    [[{ noteId: ferry.noteId, revision: 1, excerpt: '没有这句' }], operationError(400, 'record_excerpt_mismatch')],
    [[{ noteId: ferry.noteId, revision: 2 }], operationError(404, 'record_revision_not_found')],
    [[{ noteId: ferry.noteId, revision: 1 }, { noteId: ferry.noteId, revision: 1, excerpt: '阿舟' }], operationError(400, 'record_pin_duplicate')],
  ];
  for (const [records, error] of rejected) {
    assert.throws(() => run('draft.create', { sceneId: scene.sceneId, sceneRevision: 1, title: '候选', body: '正文', records }), error);
  }
  assert.deepEqual(run('draft.list', { sceneId: scene.sceneId }), { items: [] }, 'a rejected citation writes nothing');

  const draft = run<Draft>('draft.create', {
    sceneId: scene.sceneId, sceneRevision: 1, title: '候选 A', body: '阿舟跑过码头。', records: [{ noteId: ferry.noteId, revision: 1 }],
  });
  assert.equal(draft.records?.[0]?.title, '渡船');
  assert.deepEqual(unused(), new Set());

  const carried = run<Draft>('draft.revise', { draftId: draft.draftId, expectedRevision: 1, body: '阿舟跑过码头，赶上了船。' });
  assert.equal(carried.revision, 2);
  assert.deepEqual(carried.records, draft.records, 'omitted records carry forward');
  assert.equal(run<Draft>('draft.revise', { draftId: draft.draftId, expectedRevision: 2, records: [{ noteId: ferry.noteId, revision: 1 }] }).revision, 2,
    'resending the same citations is not a new revision');

  const links = run<{ items: Backlink[] }>('diary.backlinks', { noteId: ferry.noteId }).items;
  assert.deepEqual(links.map(link => [link.kind, link.revision, link.current]), [['draft', 2, true], ['draft', 1, false]]);
  assert.equal(links[0]!.href, `/drafts/${draft.draftId}?revision=2`);
  assert.equal(links[0]!.title, '候选 A');

  const cleared = run<Draft>('draft.revise', { draftId: draft.draftId, expectedRevision: 2, records: [] });
  assert.equal(cleared.records, undefined);
  assert.deepEqual(unused(), new Set([ferry.noteId]), 'a draft that dropped the citation no longer counts');
  assert.deepEqual(run('diary.backlinks', { noteId: ferry.noteId, currentOnly: true }), { items: [] });
  assert.equal(run<{ items: Backlink[] }>('diary.backlinks', { noteId: ferry.noteId }).items.length, 2, 'history keeps the old citations');
  assert.deepEqual(run<Draft>('draft.read', { draftId: draft.draftId, revision: 1 }).records, draft.records);

  const renamed = run<Scene>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 1, title: '赶末班船（二）' });
  assert.equal(renamed.revision, 2);
  assert.deepEqual(renamed.records, scene.records, 'scene.revise keeps records unless replaced');
  assert.equal(run<Scene>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 2, title: '赶末班船（二）' }).revision, 2, 'no change, no revision');
  assert.equal(run<Scene>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 2, records: [] }).records, undefined);
  assert.deepEqual(unused(), new Set([harbor.noteId, ferry.noteId]));
  assert.throws(() => run('diary.backlinks', { noteId: 'missing' }), operationError(404, 'diary_not_found'));
});

test('record backlinks include character entries that cite the record', t => {
  const { run } = setup(t);
  const note = run<Note>('diary.create', { body: '阿舟总穿着灰色短衫。' });
  const { characterId } = run<{ characterId: string }>('character.create', { name: '阿舟', persona: '港口长大。' });
  run('character.revise', { characterId, expectedRevision: 1, entries: [{
    label: '外貌', blocks: [{ type: 'reference', kind: 'diary', id: note.noteId, revision: 1, excerpt: '灰色短衫' }],
  }] });
  assert.deepEqual(run('diary.backlinks', { noteId: note.noteId }), { items: [{
    kind: 'character', id: characterId, revision: 2, title: '阿舟', href: `/characters/${characterId}?revision=2`,
    recordRevision: 1, excerpt: '灰色短衫', current: true,
  }] });
});

test('opening an existing database adds the record pin table', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sth-record-pins-'));
  try {
    const first = openDatabase(directory);
    first.exec('DROP TABLE record_pins');
    first.close();
    const again = openDatabase(directory);
    try {
      assert.ok(again.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'record_pins'").get());
    } finally {
      again.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
