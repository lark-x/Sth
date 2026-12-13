import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { maxAssetBytes, readAssetBinary, readAssetRange } from '../src/assets/index.ts';
import { openDatabase } from '../src/database.ts';
import type { StoryPack } from '../src/export/contracts.ts';
import { client, legacyDatabase, temporaryDirectory } from './m2-fixture.ts';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function snapshot(source: string, destination: string) {
  await mkdir(destination);
  await promisify(execFile)(process.execPath, [join(import.meta.dirname, '../scripts/backup.ts'), join(destination, 'sth.sqlite')], {
    windowsHide: true, env: { ...process.env, STH_DATA_DIR: source },
  });
}

test('upgraded v4 backup retains long adopted text, pinned history and maximum-size audio across two restores', async t => {
  const root = temporaryDirectory(t);
  const source = join(root, 'old');
  const upgraded = join(root, 'upgrade');
  const restored = join(root, 'restore');
  const legacy = legacyDatabase(source, true);
  try {
    legacy.exec("INSERT INTO library_projects(project_id, title) VALUES ('harbor', '北港')");
    await snapshot(source, upgraded);
  } finally { legacy.close(); }

  const projectId = 'harbor';
  const body = '第三声钟响，渡船返航。\n'.repeat(10000).slice(0, 100000);
  const audio = Buffer.alloc(maxAssetBytes);
  Buffer.from('UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==', 'base64').copy(audio);
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.writeUInt32LE(audio.length - 44, 40);
  audio.write('END!', audio.length - 4);
  const db = openDatabase(upgraded);
  let pack: StoryPack;
  let assetId: string;
  const start = performance.now();
  try {
    const { run } = client(db);
    const { noteId } = run<{ noteId: string }>('diary.create', { body: '返航', projectId, tags: ['潮汐'] });
    const { chapterId } = run<{ chapterId: string }>('chapter.create', { projectId, title: '第一章' });
    const { sceneId } = run<{ sceneId: string }>('chapter.scene.create', { chapterId, title: '夜航' });
    const { draftId } = run<{ draftId: string }>('draft.create', {
      sceneId, sceneRevision: 1, title: '夜航', body, records: [{ noteId, revision: 1 }],
    });
    run('scene.adopt', { sceneId, expectedRevision: 1, draftId, draftRevision: 1 });
    run('diary.revise', { noteId, expectedRevision: 1, body: '返航后。' });
    const imported = run<{ assetId: string }>('asset.import', { contentType: 'audio/wav', data: audio.toString('base64') });
    assetId = imported.assetId;
    run('character.create', { name: '船长', projectId, entries: [{
      label: '声音', role: 'voice_ref', blocks: [{ type: 'audio', assetId }],
    }] });
    const seeded = performance.now();
    pack = run<StoryPack>('export.pack.snapshot', { projectId });
    assert.equal(pack.story.chapters[0]?.scenes[0]?.adoptedDraft?.body, body);
    assert.deepEqual(pack.story.records?.map(record => record.revision), [1, 2]);
    assert.equal(pack.assets[0]?.sha256, sha(audio));
    const exported = performance.now();
    await snapshot(upgraded, restored);
    t.diagnostic(JSON.stringify({ chars: body.length, bytes: audio.length, seedMs: Math.round(seeded - start),
      snapshotMs: Math.round(exported - seeded), backupMs: Math.round(performance.now() - exported) }));
    run('draft.revise', { draftId, expectedRevision: 1, body: '备份之后的修改' });
  } finally { db.close(); }
  const copy = openDatabase(restored);
  try {
    assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(copy.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.equal(sha(readAssetBinary(copy, assetId).bytes), sha(audio));
    const seek = performance.now();
    for (const offset of [0, 1, 8, 65535, audio.length - 4]) {
      assert.deepEqual(Buffer.from(readAssetRange(copy, assetId, offset, 4)), audio.subarray(offset, offset + 4));
    }
    t.diagnostic('Five 4-byte ranges from restored audio in ' + Math.round(performance.now() - seek) + ' ms');
    const { run } = client(copy);
    const result = run<StoryPack>('export.pack.snapshot', { projectId });
    assert.equal(result.contentSha256, pack.contentSha256);
    assert.deepEqual(result.story, pack.story);
    assert.equal(copy.prepare('SELECT tag FROM library_diary_tags').get()?.tag, '潮汐');
  } finally { copy.close(); }
});
