import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { authenticate, claim, connectionsDDL, issueCode } from '../src/connections.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { openDatabase } from '../src/database.ts';
import { recordProvenanceWrite } from '../src/provenance/index.ts';
import { workspaceDDL, workspaceOperations, workspaceSchemaVersion } from '../src/workspace.ts';

function makeTempDir(t: TestContext, cleanup = () => {}) {
  const path = mkdtempSync(join(tmpdir(), 'sth-record-studio-'));
  t.after(() => {
    cleanup();
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(path.startsWith(join(tmpdir(), 'sth-record-studio-')));
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}

function setup(t: TestContext) {
  let db: DatabaseSync;
  const dir = makeTempDir(t, () => {
    if (db?.isOpen) db.close();
  });
  db = openDatabase(dir);
  const core = new Operations(db, workspaceOperations, { onWrite: recordProvenanceWrite });
  const pair = (clientName: string) => {
    const conn = claim(db, { code: issueCode(db).code, clientName });
    return authenticate(db, `Bearer ${conn.token}`);
  };
  const aiNamespace = pair('Codex');
  const ownerNamespace = 'web:owner';
  const run = <T = Record<string, unknown>>(
    op: string,
    input: object,
    namespace = ownerNamespace,
    stepId = randomUUID(),
  ): T => core.invoke(namespace, { operationId: op, stepId, input }).result as T;
  return { db, dir, core, aiNamespace, ownerNamespace, run };
}

test('diary.create with tags, diary.organize pool moves, character mismatch & review state sync', t => {
  const { db, run } = setup(t);
  const projA = run<{ projectId: string }>('project.create', { title: '雾港来信' });
  const projB = run<{ projectId: string }>('project.create', { title: '冬夜列车' });

  const universal = run<{ noteId: string; revision: number; projectId?: string; tags?: string[] }>('diary.create', {
    title: '钟楼阴影',
    body: '钟摆在十一点前停了一下。',
    tags: ['伏笔', '气氛', ' 伏笔 '],
  });
  assert.equal(universal.projectId, undefined);
  assert.deepEqual(universal.tags, ['伏笔', '气氛']);

  // Move universal note into projA and update tags
  const movedToA = run<typeof universal>('diary.organize', {
    noteId: universal.noteId,
    projectId: projA.projectId,
    tags: ['开篇', '伏笔'],
  });
  assert.equal(movedToA.projectId, projA.projectId);
  assert.equal(movedToA.revision, 1, 'organize must not bump content revision');
  assert.deepEqual(movedToA.tags, ['开篇', '伏笔']);
  const provRow = db
    .prepare("SELECT project_id FROM resource_review_states WHERE resource_kind = 'diary' AND resource_id = ?")
    .get(universal.noteId) as { project_id: string | null } | undefined;
  assert.equal(provRow?.project_id, projA.projectId);

  // Move back to universal pool (projectId: null) and clear tags
  const backToPool = run<typeof universal>('diary.organize', {
    noteId: universal.noteId,
    projectId: null,
    tags: [],
  });
  assert.equal(backToPool.projectId, undefined);
  assert.equal(backToPool.tags, undefined);
  const provCleared = db
    .prepare("SELECT project_id FROM resource_review_states WHERE resource_kind = 'diary' AND resource_id = ?")
    .get(universal.noteId) as { project_id: string | null } | undefined;
  assert.equal(provCleared?.project_id, null);

  // Character-bound diary cannot move outside its character project
  const charA = run<{ characterId: string; revision: number }>('character.create', {
    name: '林舟',
    projectId: projA.projectId,
  });
  const charDiary = run<{ noteId: string }>('diary.create', {
    body: '林舟擦拭灯芯。',
    characterId: charA.characterId,
    expectedCharacterRevision: charA.revision,
  });
  assert.throws(
    () => run('diary.organize', { noteId: charDiary.noteId, projectId: projB.projectId }),
    { statusCode: 409, code: 'character_project_mismatch' },
  );
});

test('diary.list filters (unassignedOnly, usedOnly, tag, clusterId) and diary.tags.list', t => {
  const { run } = setup(t);
  const proj = run<{ projectId: string }>('project.create', { title: '汐声港' });
  const poolNote = run<{ noteId: string; revision: number }>('diary.create', {
    title: '通用灯塔片段',
    body: '潮水涨到木桩第二格。',
    tags: ['海雾', '意象'],
  });
  const projNoteUnused = run<{ noteId: string; revision: number }>('diary.create', {
    title: '作品未入篇片段',
    body: '信封角落压着一枚海贝火漆。',
    projectId: proj.projectId,
    tags: ['海雾', '道具'],
  });
  const projNoteUsed = run<{ noteId: string; revision: number }>('diary.create', {
    title: '作品已入篇片段',
    body: '码头铜铃响了三声。',
    projectId: proj.projectId,
    tags: ['道具'],
  });
  run('scene.create', {
    title: '启程',
    records: [{ noteId: projNoteUsed.noteId, revision: projNoteUsed.revision, excerpt: '码头铜铃响了三声' }],
  });

  const poolList = run<{ items: { noteId: string }[] }>('diary.list', { unassignedOnly: true });
  assert.deepEqual(poolList.items.map(i => i.noteId), [poolNote.noteId]);

  const usedList = run<{ items: { noteId: string }[] }>('diary.list', { usedOnly: true });
  assert.deepEqual(usedList.items.map(i => i.noteId), [projNoteUsed.noteId]);

  const unusedProjList = run<{ items: { noteId: string }[] }>('diary.list', {
    projectId: proj.projectId,
    unusedOnly: true,
  });
  assert.deepEqual(unusedProjList.items.map(i => i.noteId), [projNoteUnused.noteId]);

  const tagList = run<{ items: { noteId: string }[] }>('diary.list', { tag: '  海雾 ' });
  assert.equal(tagList.items.length, 2);

  const allTags = run<{ items: { tag: string; count: number }[] }>('diary.tags.list', {});
  assert.equal(allTags.items.find(x => x.tag === '海雾')?.count, 2);
  assert.equal(allTags.items.find(x => x.tag === '道具')?.count, 2);

  assert.throws(
    () => run('diary.list', { projectId: proj.projectId, unassignedOnly: true }),
    { statusCode: 400, code: 'diary_filter_conflict' },
  );
  assert.throws(
    () => run('diary.list', { unusedOnly: true, usedOnly: true }),
    { statusCode: 400, code: 'diary_filter_conflict' },
  );
  assert.throws(
    () => run('diary.list', { clusterId: 'missing-cluster' }),
    { statusCode: 404, code: 'record_cluster_not_found' },
  );
});

test('diary.link.save / respond / remove protect author decisions against harness overrides', t => {
  const { run, aiNamespace, ownerNamespace } = setup(t);
  const a = run<{ noteId: string }>('diary.create', { title: '片段 A', body: '旧钟楼敲响之前。' });
  const b = run<{ noteId: string }>('diary.create', { title: '片段 B', body: '阁楼窗棂结了薄霜。' });
  const c = run<{ noteId: string }>('diary.create', { title: '片段 C', body: '渡轮甲板空无一人。' });

  assert.throws(
    () => run('diary.link.save', { noteId: a.noteId, targetNoteId: a.noteId }),
    { statusCode: 400, code: 'record_link_self' },
  );

  // AI saves a suggested link between A & B
  const suggested = run<{ linkId: string; status: string; actorKind: string; actorLabel: string; reason: string }>(
    'diary.link.save',
    { noteId: b.noteId, targetNoteId: a.noteId, reason: '两条共用同一晚十一点时间线' },
    aiNamespace,
  );
  assert.equal(suggested.status, 'suggested');
  assert.equal(suggested.actorKind, 'harness');
  assert.equal(suggested.actorLabel, 'Codex');

  // Calling in reverse direction from AI updates existing suggestion in canonical order without duplicate rows
  const updatedSuggestion = run<typeof suggested>(
    'diary.link.save',
    { noteId: a.noteId, targetNoteId: b.noteId, reason: '补：与十一点钟声直接照应' },
    aiNamespace,
  );
  assert.equal(updatedSuggestion.linkId, suggested.linkId);
  assert.equal(updatedSuggestion.reason, '补：与十一点钟声直接照应');

  // Author confirms it, and AI subsequent write cannot downgrade/overwrite it
  const confirmed = run<typeof suggested>(
    'diary.link.respond',
    { linkId: suggested.linkId, status: 'confirmed' },
    ownerNamespace,
  );
  assert.equal(confirmed.status, 'confirmed');
  const aiRetryAfterConfirm = run<typeof suggested>(
    'diary.link.save',
    { noteId: a.noteId, targetNoteId: b.noteId, reason: '试图覆写' },
    aiNamespace,
  );
  assert.equal(aiRetryAfterConfirm.status, 'confirmed');
  assert.equal(aiRetryAfterConfirm.reason, '补：与十一点钟声直接照应');

  // Author dismisses an AI suggestion between A & C -> AI cannot re-suggest over dismissed
  const sugAC = run<typeof suggested>('diary.link.save', { noteId: a.noteId, targetNoteId: c.noteId, reason: '猜测关联' }, aiNamespace);
  run('diary.link.respond', { linkId: sugAC.linkId, status: 'dismissed' }, ownerNamespace);
  const aiAfterDismiss = run<typeof suggested>('diary.link.save', { noteId: a.noteId, targetNoteId: c.noteId, reason: '再试' }, aiNamespace);
  assert.equal(aiAfterDismiss.status, 'dismissed');

  // Author removes link cleanly
  const removed = run<{ linkId: string; removed: boolean }>('diary.link.remove', { linkId: sugAC.linkId }, ownerNamespace);
  assert.deepEqual(removed, { linkId: sugAC.linkId, removed: true });
  assert.throws(() => run('diary.link.remove', { linkId: sugAC.linkId }), { statusCode: 404, code: 'record_link_not_found' });
});

test('diary.related surfaces confirmed, suggested, clusters & explainable autoRelated candidates', t => {
  const { run, aiNamespace } = setup(t);
  const proj = run<{ projectId: string }>('project.create', { title: '灯塔日志' });
  run('character.create', { name: '林舟', projectId: proj.projectId });
  run('entity.create', { name: '老旧天文台', kind: 'location', summary: '山顶圆顶建筑。', projectId: proj.projectId });

  const focus = run<{ noteId: string }>('diary.create', {
    title: '夜雾值班',
    body: '林舟提着黄铜提灯走进老旧天文台，窗外潮声阵阵。',
    tags: ['夜班线索'],
  });
  const matchedByRefAndKw = run<{ noteId: string }>('diary.create', {
    title: '旧灯芯',
    body: '林舟在老旧天文台地下室收好那盏黄铜提灯。',
  });
  const matchedByTag = run<{ noteId: string }>('diary.create', {
    title: '另一晚值守',
    body: '海鸥绕过悬崖。',
    tags: ['夜班线索'],
  });
  const dismissedPartner = run<{ noteId: string }>('diary.create', {
    title: '已忽略碎片',
    body: '林舟和老旧天文台的草稿。',
    tags: ['夜班线索'],
  });
  const filler = Array.from({ length: 6 }, (_, i) =>
    run<{ noteId: string }>('diary.create', { title: `日常 ${i}`, body: `天气晴朗第 ${i} 天，海面风平浪静。` }),
  );
  assert.equal(filler.length, 6);

  const linkToDismiss = run<{ linkId: string }>(
    'diary.link.save',
    { noteId: focus.noteId, targetNoteId: dismissedPartner.noteId, reason: 'AI' },
    aiNamespace,
  );
  run('diary.link.respond', { linkId: linkToDismiss.linkId, status: 'dismissed' });

  const cluster = run<{ clusterId: string }>('diary.cluster.create', {
    title: '天文台之夜',
    noteIds: [focus.noteId, matchedByRefAndKw.noteId],
  });

  const rel = run<{
    confirmed: unknown[];
    suggested: unknown[];
    clusters: { clusterId: string }[];
    autoRelated: { noteId: string; score: number; reasons: string[] }[];
  }>('diary.related', { noteId: focus.noteId });

  assert.deepEqual(rel.clusters.map(c => c.clusterId), [cluster.clusterId]);
  assert.equal(rel.autoRelated.some(item => item.noteId === dismissedPartner.noteId), false, 'dismissed partners must stay excluded');

  const top = rel.autoRelated.find(item => item.noteId === matchedByRefAndKw.noteId);
  assert.ok(top, 'should match shared character, entity, cluster, and CJK keywords');
  assert.ok(top.reasons.some(r => r.includes('林舟')));
  assert.ok(top.reasons.some(r => r.includes('老旧天文台')));
  assert.ok(top.reasons.some(r => r.includes('天文台之夜')));
  assert.ok(top.reasons.some(r => r.includes('黄铜提灯')));

  const tagged = rel.autoRelated.find(item => item.noteId === matchedByTag.noteId);
  assert.ok(tagged);
  assert.ok(tagged.reasons.some(r => r === '同标签：夜班线索'));
});

test('diary.cluster lifecycle (create, list, read, revise, delete without deleting records)', t => {
  const { run } = setup(t);
  const proj = run<{ projectId: string }>('project.create', { title: '长篇测试' });
  const n1 = run<{ noteId: string; revision: number }>('diary.create', { title: '第一碎片', body: '港口雾起。' });
  const n2 = run<{ noteId: string; revision: number }>('diary.create', { title: '第二碎片', body: '旧钟响了。' });
  const n3 = run<{ noteId: string; revision: number }>('diary.create', { title: '第三碎片', body: '信箱钥匙。' });
  run('scene.create', { title: '第一章', records: [{ noteId: n2.noteId, revision: n2.revision }] });

  const created = run<{
    clusterId: string;
    title: string;
    revision: number;
    itemCount: number;
    items: { noteId: string; position: number; used: boolean }[];
  }>('diary.cluster.create', {
    title: '港湾伏笔堆',
    summary: '前期零散收集',
    projectId: proj.projectId,
    noteIds: [n1.noteId, n2.noteId, n1.noteId],
  });
  assert.equal(created.revision, 1);
  assert.equal(created.itemCount, 2);
  assert.deepEqual(
    created.items.map(i => [i.noteId, i.position, i.used]),
    [
      [n1.noteId, 0, false],
      [n2.noteId, 1, true],
    ],
  );

  // Ordered diary.list by clusterId
  const inCluster = run<{ items: { noteId: string }[] }>('diary.list', { clusterId: created.clusterId });
  assert.deepEqual(inCluster.items.map(i => i.noteId), [n1.noteId, n2.noteId]);

  // Incremental revise with addNoteIds / removeNoteIds
  const revised = run<typeof created>('diary.cluster.revise', {
    clusterId: created.clusterId,
    expectedRevision: 1,
    addNoteIds: [n3.noteId],
    removeNoteIds: [n1.noteId],
    projectId: null,
  });
  assert.equal(revised.revision, 2);
  assert.deepEqual(revised.items.map(i => i.noteId), [n2.noteId, n3.noteId]);

  // Stale expectedRevision rejected with 409
  assert.throws(
    () => run('diary.cluster.revise', { clusterId: created.clusterId, expectedRevision: 1, title: '旧版写' }),
    { statusCode: 409, code: 'record_cluster_revision_conflict' },
  );
  // Conflicting noteIds + addNoteIds rejected with 400
  assert.throws(
    () => run('diary.cluster.revise', { clusterId: created.clusterId, expectedRevision: 2, noteIds: [n1.noteId], addNoteIds: [n3.noteId] }),
    { statusCode: 400, code: 'record_cluster_items_conflict' },
  );

  // Dissolving cluster keeps all diaries untouched
  const deleted = run<{ clusterId: string; deleted: boolean }>('diary.cluster.delete', {
    clusterId: created.clusterId,
    expectedRevision: 2,
  });
  assert.deepEqual(deleted, { clusterId: created.clusterId, deleted: true });
  assert.throws(() => run('diary.cluster.read', { clusterId: created.clusterId }), { statusCode: 404, code: 'record_cluster_not_found' });
  assert.equal(run<{ noteId: string }>('diary.read', { noteId: n1.noteId }).noteId, n1.noteId);
  assert.equal(run<{ noteId: string }>('diary.read', { noteId: n2.noteId }).noteId, n2.noteId);
});

test('existing v4 database upgrades seamlessly with additive Stage A tables', t => {
  let db: DatabaseSync;
  const dir = makeTempDir(t, () => {
    if (db?.isOpen) db.close();
  });
  const raw = new DatabaseSync(join(dir, 'sth.sqlite'));
  raw.exec(`
    ${operationsDDL}
    ${workspaceDDL}
    ${connectionsDDL}
    DROP TABLE IF EXISTS record_cluster_items;
    DROP TABLE IF EXISTS record_clusters;
    DROP TABLE IF EXISTS record_links;
    DROP TABLE IF EXISTS library_diary_tags;
    INSERT INTO library_diaries (note_id) VALUES ('old-note');
    INSERT INTO library_diary_revisions (note_id, revision, title, body, diary_date, has_source_pins)
      VALUES ('old-note', 1, '旧碎片', '老数据库保留内容', '', 0);
    PRAGMA application_id=0x53746831;
    PRAGMA user_version=4;
  `);
  raw.close();

  db = openDatabase(dir);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, workspaceSchemaVersion);

  const core = new Operations(db, workspaceOperations, { onWrite: recordProvenanceWrite });
  const organized = core.invoke('web:owner', {
    operationId: 'diary.organize',
    stepId: randomUUID(),
    input: { noteId: 'old-note', tags: ['旧库迁移'] },
  }).result as { noteId: string; tags?: string[] };
  assert.equal(organized.noteId, 'old-note');
  assert.deepEqual(organized.tags, ['旧库迁移']);
});

test('batch assignment is atomic, guards content and project, preserves other tags, and replays by step', t => {
  const { run, db, ownerNamespace } = setup(t);
  const { projectId } = run<{ projectId: string }>('project.create', { title: '海上' });
  type Note = { noteId: string; revision: number; tags?: string[]; projectId?: string };
  const notes = ['东', '西'].map(body => ({
    noteId: run<Note>('diary.create', { body }).noteId, expectedRevision: 1, expectedProjectId: null,
  }));
  const input = { notes, projectId, addTags: ['夜', 'DAY'] };
  const read = () => run<Note>('diary.read', { noteId: notes[0]!.noteId });
  const batch = (step = randomUUID()) => run('diary.organize-batch', input, ownerNamespace, step);
  run('diary.organize', { noteId: notes[1]!.noteId, projectId });
  assert.throws(() => batch(), { code: 'diary_batch_conflict' });
  assert.equal(read().projectId, undefined);
  assert.equal(read().tags, undefined);
  assert.equal(db.prepare('SELECT project_id FROM resource_review_states WHERE resource_id = ?').get(notes[0]!.noteId)?.project_id, null);
  run('diary.organize', { noteId: notes[1]!.noteId, projectId: null });
  run('diary.organize', { noteId: notes[0]!.noteId, tags: ['day', '雨'] });
  const step = randomUUID();
  assert.deepEqual(batch(step), { noteIds: notes.map(n => n.noteId) });
  assert.deepEqual(batch(step), { noteIds: notes.map(n => n.noteId) });
  assert.deepEqual(read().tags, ['day', '雨', '夜']);
  assert.equal(read().revision, 1);
  assert.equal(read().projectId, projectId);
  run('diary.revise', { noteId: notes[1]!.noteId, expectedRevision: 1, body: '西海' });
  assert.throws(() => run('diary.organize-batch', {
    notes: notes.map(n => ({ ...n, expectedProjectId: projectId })), addTags: ['雾'],
  }), { code: 'diary_batch_conflict' });
  assert.deepEqual(read().tags, ['day', '雨', '夜']);
});
