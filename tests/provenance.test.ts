import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Type } from '@sinclair/typebox';
import { authenticate, claim, connectionsDDL, issueCode } from '../src/connections.ts';
import { defineOperation, Operations, operationsDDL } from '../src/core/index.ts';
import { openDatabase } from '../src/database.ts';
import { createApp } from '../src/server.ts';
import { workspaceDDL, workspaceOperations, workspaceSchemaVersion } from '../src/workspace.ts';
import { migrateProvenance, provenanceDDL, recordProvenanceWrite, resolveActor, type ActivityResult,
  type ProvenanceState, type ResourceKind, type SearchItem } from '../src/provenance/index.ts';

const invalid = { name: 'OperationError', statusCode: 400, code: 'operation_invalid_input' };
const image = { name: '北港 Blue Harbor.png', contentType: 'image/png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64') };
type Identity = { projectId: string; characterId: string; entityId: string; chapterId: string; sceneId: string;
  draftId: string; decisionId: string; questionId: string; factId: string; sourceId: string; noteId: string; assetId: string; revision: number };
function directory(t: TestContext, beforeRemove: () => void = () => {}) {
  const path = mkdtempSync(join(tmpdir(), 'sth-provenance-'));
  t.after(() => {
    beforeRemove();
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(path.startsWith(join(tmpdir(), 'sth-provenance-')));
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}
function setup(t: TestContext) {
  let db: DatabaseSync;
  const path = directory(t, () => { if (db?.isOpen) db.close(); });
  db = openDatabase(path);
  const core = new Operations(db, workspaceOperations, { onWrite: recordProvenanceWrite });
  const pair = (clientName: string) => {
    const connection = claim(db, { code: issueCode(db).code, clientName });
    return { ...connection, namespace: authenticate(db, `Bearer ${connection.token}`) };
  };
  const codex = pair('Codex');
  const claude = pair('Claude Code');
  const run = <T = Identity>(op: string, input: object, namespace = codex.namespace, stepId: string = randomUUID()) =>
    core.invoke(namespace, { operationId: op, input, stepId }).result as T;
  const activity = (input: object = {}, namespace = 'web:owner') => run<ActivityResult>('provenance.activity.list', input, namespace);
  const state = (kind: ResourceKind, id: string) => activity({ resourceKind: kind, resourceId: id }).states[0]!;
  const review = (kind: ResourceKind, id: string, status: string, note?: string, namespace = 'web:owner') =>
    run<ProvenanceState>('provenance.review.set', { resourceKind: kind, resourceId: id, status, ...(note === undefined ? {} : { note }) }, namespace);
  const search = (input: object = {}) => run<{ items: SearchItem[]; total: number }>('workspace.search', input);
  return { path, db, core, codex, claude, run, activity, state, review, search };
}
function fixture(t: TestContext) {
  const ctx = setup(t);
  const { run } = ctx;
  const { projectId } = run('project.create', { title: '北港 Harbor' });
  const { assetId } = run('asset.import', image);
  run('project.profile.revise', { projectId, expectedRevision: 0, summary: '冬日世界 Winter Coast',
    styleBible: { aesthetic: '石灰与煤烟', masterAssetIds: [assetId] } });
  const { characterId } = run('character.create', { projectId, name: '渡鸦 Raven', persona: '北港船医 Calm Healer', entries: [
    { label: '外貌', role: 'appearance_spec', blocks: [{ type: 'text', text: '银发 Azure eyes 穿亚麻外衣' }] },
    { label: '肖像', role: 'visual_ref', blocks: [{ type: 'image', assetId }] },
  ] });
  const { entityId } = run('entity.create', { projectId, name: '灯塔 Lighthouse', kind: 'location', summary: '海湾铜钟 Bronze bell',
    entries: [{ label: '图', role: 'visual_ref', blocks: [{ type: 'image', assetId }] }] });
  const { chapterId } = run('chapter.create', { projectId, title: '潮声 Chapter' });
  const { sceneId } = run('chapter.scene.create', { chapterId, title: '码头 Arrival' });
  const { draftId } = run('draft.create', { sceneId, sceneRevision: 1, title: '候选 prose', body: '雾中传来汽笛 The silent ferry waited.' });
  const { decisionId } = run('decision.propose', { projectId, title: '不离开北港 Stay', body: '由船医守护港口 Guardian promise' });
  const { questionId } = run('question.save', { projectId, title: '谁敲钟 Bell keeper', body: '等待作者决定。' });
  const { factId } = run('story.fact.set', { projectId, key: 'harbor.weather', expectedRevision: 0,
    scope: 'world', valueType: 'string', value: '暴风雨 Storm', note: '天气 Weather' });
  const { sourceId } = run('source.create', { kind: 'setting', title: '航海日志 Logbook', body: '旧航路 Old route', projectIds: [projectId] });
  const { noteId } = run('diary.create', { projectId, title: '港口日记 Journal', body: '今夜月色如水 Moonlight', diaryDate: '2026-12-07' });
  return { ...ctx, projectId, assetId, characterId, entityId, chapterId, sceneId, draftId, decisionId, questionId, factId, sourceId, noteId };
}

test('fresh and pre-existing format-4 databases migrate additively, retaining Studio data and receipts', t => {
  for (const legacy of [false, true]) {
    const path = directory(t);
    if (legacy) {
      const old = new DatabaseSync(join(path, 'sth.sqlite'));
      old.exec(operationsDDL + workspaceDDL.replace(provenanceDDL, '') + connectionsDDL);
      old.exec(`PRAGMA application_id=0x53746831; PRAGMA user_version=4;
        CREATE TABLE studio_threads (thread_id TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;
        INSERT INTO studio_threads VALUES ('keep', 'Old conversation');
        INSERT INTO library_projects VALUES ('legacy', 'Old project');
        INSERT INTO operation_receipts VALUES ('old', 'step', 'project.create', 'hash', '{"projectId":"legacy"}');`);
      old.close();
    }
    for (let reopen = 0; reopen < 2; reopen++) {
      const db = openDatabase(path);
      try {
        assert.equal(workspaceSchemaVersion, 4);
        assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 4);
        assert.equal(db.prepare('SELECT version FROM provenance_schema').get()?.version, 1);
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM resource_review_states').get()?.n, 0);
        if (legacy) {
          assert.equal(db.prepare('SELECT body FROM studio_threads').get()?.body, 'Old conversation');
          assert.equal(db.prepare('SELECT title FROM library_projects').get()?.title, 'Old project');
          assert.equal(db.prepare('SELECT result_json FROM operation_receipts').get()?.result_json, '{"projectId":"legacy"}');
        } else assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='studio_threads'").get(), undefined);
      } finally { db.close(); }
    }
  }
});

test('migration requires a transaction and rejects a future provenance schema without changing data', t => {
  const { db, path } = setup(t);
  assert.throws(() => migrateProvenance(db), /startup transaction/);
  db.exec('UPDATE provenance_schema SET version=99');
  db.close();
  assert.throws(() => openDatabase(path), /Unsupported provenance schema 99/);
  const check = new DatabaseSync(join(path, 'sth.sqlite'), { readOnly: true });
  try { assert.equal(check.prepare('SELECT version FROM provenance_schema').get()?.version, 99); }
  finally { check.close(); }
});

test('paired Harness writes populate the inbox, including workspace assets and both draft and scene', t => {
  const ctx = fixture(t);
  const { activity, projectId, characterId, sceneId, draftId, assetId, state } = ctx;
  const out = activity({ projectId, actorKind: 'harness', limit: 100 });
  assert.equal(out.states.length, 12);
  assert.equal(out.counts.unseenAi, 12);
  assert.ok(out.states.every(s => s.createdByLabel === 'Codex' && s.lastEditedByKind === 'harness' && s.reviewStatus === 'unseen_ai'));
  assert.ok(out.events.every(e => e.actorKind === 'harness' && e.actorLabel === 'Codex'));
  assert.ok(out.events.some(e => e.resourceId === projectId && e.summary === '更新世界观与视觉设定'));
  assert.ok(out.states.some(s => s.resourceId === assetId && s.projectId === undefined));
  assert.equal(state('draft', draftId).projectId, projectId);
  assert.equal(state('scene', sceneId).projectId, projectId);
  assert.ok(out.events.some(e => e.resourceId === sceneId && e.operationId === 'draft.create'));
  assert.equal(state('character', characterId).coAuthored, false);
  assert.deepEqual(resolveActor(ctx.db, ctx.claude.namespace), { actorKind: 'harness', actorLabel: 'Claude Code' });
  assert.equal(resolveActor(ctx.db, 'connection:missing').actorLabel, 'AI 助手');
  assert.equal(resolveActor(ctx.db, 'batch:test').actorLabel, 'batch:test');
});

test('human edits, discussion readback, Harness changes and review form a shared chronological trail', t => {
  const { run, activity, state, review, projectId, characterId, claude } = fixture(t);
  run('character.revise', { characterId, expectedRevision: 1, persona: '我写的船医' }, 'web:owner');
  let current = state('character', characterId);
  assert.equal(current.coAuthored, true);
  assert.equal(current.lastEditedByLabel, '我');
  assert.equal(current.createdByLabel, 'Codex');
  assert.equal(current.reviewStatus, 'human_draft');
  const trail = activity({ resourceKind: 'character', resourceId: characterId }).events.toReversed();
  assert.deepEqual(trail.map(e => [e.actorLabel, e.action]), [['Codex', 'created'], ['我', 'updated']]);
  assert.ok(trail[0].createdAt < trail[1].createdAt);
  const note = '外貌改成粗麻布';
  review('character', characterId, 'discuss', note);
  const discussion = activity({ projectId, reviewStatus: 'discuss' }, claude.namespace);
  assert.deepEqual(discussion.states.map(s => [s.resourceId, s.reviewNote]), [[characterId, note]]);
  assert.equal(discussion.counts.unseenAi, 11);
  run('character.revise', { characterId, expectedRevision: 2, name: '渡鸦手记' }, 'web:owner');
  assert.equal(state('character', characterId).reviewStatus, 'discuss');
  run('character.revise', { characterId, expectedRevision: 3, persona: '船医穿粗麻布' }, claude.namespace);
  current = state('character', characterId);
  assert.equal(current.reviewStatus, 'unseen_ai');
  assert.equal(current.lastEditedByLabel, 'Claude Code');
  assert.equal(current.reviewNote, note);
  review('character', characterId, 'reviewed');
  for (const item of activity({ projectId, reviewStatus: 'unseen_ai', limit: 100 }).states) review(item.resourceKind, item.resourceId, 'reviewed');
  assert.equal(activity({ projectId }).counts.unseenAi, 0);
  assert.equal(activity({ projectId }).counts.reviewed, 12);
  assert.equal(state('character', characterId).reviewNote, undefined);
  run('character.revise', { characterId, expectedRevision: 4, name: '渡鸦新稿' }, claude.namespace);
  assert.equal(state('character', characterId).reviewStatus, 'unseen_ai');
});

test('human adoption and confirmation review content; Harness confirmations remain unseen', t => {
  const { run, state, sceneId, draftId, decisionId, claude } = fixture(t);
  run('scene.adopt', { sceneId, expectedRevision: 1, draftId, draftRevision: 1 }, 'web:owner');
  assert.equal(state('scene', sceneId).reviewStatus, 'reviewed');
  run('draft.revise', { draftId, expectedRevision: 1, body: 'Harness 新正文' }, claude.namespace);
  assert.equal(state('scene', sceneId).reviewStatus, 'unseen_ai');
  assert.equal(state('scene', sceneId).lastRevision, 2);
  run('decision.confirm', { decisionId, expectedRevision: 1, proposalRevision: 1, authorConfirmed: true, confirmedBy: 'Owner' }, 'web:owner');
  assert.equal(state('decision', decisionId).reviewStatus, 'reviewed');
  run('decision.confirm', { decisionId, expectedRevision: 2, proposalRevision: 1, authorConfirmed: true, confirmedBy: 'Owner' }, claude.namespace);
  assert.equal(state('decision', decisionId).reviewStatus, 'unseen_ai');
});

test('entity relations, questions, facts, sources, chapters and diaries resolve exact resources and revisions', t => {
  const { run, state, entityId, projectId, decisionId, questionId, factId, sourceId, noteId, chapterId } = fixture(t);
  const target = run('entity.create', { projectId, name: '钟', kind: 'item' });
  const relation = { fromEntityId: entityId, toEntityId: target.entityId, relation: 'uses' };
  run('entity.relation.add', { ...relation, expectedRevision: 1 });
  assert.equal(state('entity', entityId).lastRevision, 2);
  run('entity.relation.remove', { ...relation, expectedRevision: 2 });
  assert.equal(state('entity', entityId).lastRevision, 3);
  run('entity.revise', { entityId, expectedRevision: 3, name: '新灯塔' });
  assert.equal(state('entity', entityId).title, '新灯塔');
  run('decision.confirm', { decisionId, expectedRevision: 1, proposalRevision: 1, authorConfirmed: true, confirmedBy: '我' }, 'web:owner');
  run('question.resolve', { questionId, expectedRevision: 1, decision: { decisionId, revision: 2 } });
  run('question.reopen', { questionId, expectedRevision: 2 });
  run('question.save', { projectId, questionId, expectedRevision: 3, title: '新问题', body: '仍未解决' });
  assert.equal(state('question', questionId).lastRevision, 4);
  run('story.fact.delete', { factId, expectedRevision: 1 });
  assert.equal(state('fact', factId).lastRevision, 2);
  run('source.revise', { sourceId, expectedRevision: 1, body: '新来源' });
  assert.equal(state('source', sourceId).lastRevision, 2);
  run('diary.revise', { noteId, expectedRevision: 1, title: '新日记', body: '新正文', diaryDate: '2026-12-07' });
  assert.equal(state('diary', noteId).lastRevision, 2);
  run('chapter.revise', { chapterId, expectedRevision: 2, title: '新章节' });
  assert.equal(state('chapter', chapterId).title, '新章节');
});

test('legacy review preserves unknown authorship, validates scope and uses the authenticated actor', t => {
  const { db, run, core, state, review, claude, activity } = setup(t);
  const legacy = new Operations(db, workspaceOperations);
  const project = legacy.invoke('old', { operationId: 'project.create', stepId: 'legacy', input: { title: '旧作品' } }).result as Identity;
  const saved = review('project', project.projectId, 'discuss', '请核对', claude.namespace);
  assert.equal(saved.title, '旧作品');
  assert.equal(saved.createdByKind, 'legacy');
  assert.equal(saved.createdByLabel, '历史留存');
  assert.equal(saved.lastEditedByKind, 'legacy');
  assert.equal(saved.coAuthored, false);
  assert.equal(saved.reviewUpdatedByLabel, 'Claude Code');
  assert.equal(activity().events[0].actorLabel, 'Claude Code');
  assert.equal(activity().events.length, 1);
  run('project.profile.revise', { projectId: project.projectId, expectedRevision: 0, summary: '新世界' }, 'web:owner');
  assert.equal(state('project', project.projectId).createdByKind, 'legacy');
  assert.equal(state('project', project.projectId).lastEditedByKind, 'human');
  assert.equal(state('project', project.projectId).reviewStatus, 'discuss');
  assert.throws(() => review('character', 'missing', 'reviewed'), { code: 'provenance_resource_not_found' });
  assert.throws(() => run('provenance.review.set', { resourceKind: 'project', resourceId: project.projectId, projectId: 'other', status: 'reviewed' }),
    { code: 'provenance_project_mismatch' });
  assert.throws(() => run('provenance.review.set', { resourceKind: 'project', resourceId: project.projectId, expectedRevision: 999, status: 'discuss' }),
    { code: 'provenance_revision_conflict' });
  for (const input of [{ resourceKind: 'unknown', resourceId: project.projectId, status: 'reviewed' },
    { resourceKind: 'project', resourceId: project.projectId, status: 'wrong' },
    { resourceKind: 'project', resourceId: project.projectId, status: 'discuss', note: 'a'.repeat(2001) }]) {
    assert.throws(() => run('provenance.review.set', input), invalid);
  }
  assert.throws(() => review('project', project.projectId, 'discuss', 'bad\0note'), { code: 'provenance_invalid_text' });
  const request = { operationId: 'provenance.review.set', stepId: 'review-replay', input: { resourceKind: 'project', resourceId: project.projectId, status: 'reviewed' } };
  const first = core.invoke('web:owner', request);
  assert.deepEqual(core.invoke('web:owner', request), { ...first, replayed: true });
  assert.equal(activity().events.filter(e => e.operationId === 'provenance.review.set').length, 2);
});

test('unified search matches Chinese and case-insensitive AND tokens across real domain contents and thumbnails', t => {
  const { search, assetId, projectId, characterId, entityId, sceneId, draftId, decisionId, factId, sourceId, noteId } = fixture(t);
  for (const [query, expected] of [
    ['冬日 coast', projectId], ['石灰', projectId], ['银发 AZURE', characterId], ['calm HEALER', characterId],
    ['铜钟 BRONZE', entityId], ['汽笛 SILENT', sceneId], ['SILENT ferry', draftId], ['守护 GUARDIAN', decisionId],
    ['harbor.weather STORM', factId], ['天气', factId], ['北港 blue', assetId], ['航路 OLD', sourceId], ['月色 MOONLIGHT', noteId],
  ]) assert.ok(search({ query, limit: 100 }).items.some(item => item.resourceId === expected), query);
  assert.equal(search({ query: 'winter nonexistent-token' }).total, 0);
  assert.equal(search({ query: '%_' }).total, 0);
  const items = search({ projectId, limit: 100 }).items;
  assert.equal(items.length, 12);
  for (const id of [projectId, characterId, entityId, assetId]) assert.equal(items.find(i => i.resourceId === id)?.thumbnailAssetId, assetId);
  assert.ok(items.every(i => typeof i.excerpt === 'string' && i.provenance?.createdByLabel === 'Codex'));
  assert.equal(search({ limit: 1 }).total, 12);
  assert.equal(search({ kinds: [] }).total, 0);
});

test('search and activity combine kinds, contributor and review filters without filtering sidebar counts', t => {
  const { run, review, search, activity, characterId, entityId, projectId, state } = fixture(t);
  run('character.revise', { characterId, expectedRevision: 1, persona: 'Human change' }, 'web:owner');
  review('character', characterId, 'discuss', '更改外观');
  assert.deepEqual(search({ projectId, kinds: ['character', 'entity'], actorKind: 'co_authored', reviewStatus: 'discuss' }).items.map(i => i.resourceId), [characterId]);
  assert.equal(search({ kinds: ['entity'], actorKind: 'human' }).total, 0);
  assert.equal(search({ kinds: ['character'], actorKind: 'harness' }).total, 1);
  const filtered = activity({ projectId, reviewStatus: 'discuss', actorKind: 'co_authored', limit: 1 });
  assert.equal(filtered.states.length, 1);
  assert.equal(filtered.counts.unseenAi, 11);
  assert.equal(filtered.counts.discuss, 1);
  assert.equal(filtered.counts.coAuthored, 1);
  const before = state('character', characterId);
  run('character.revise', { characterId, expectedRevision: 2, persona: 'Human change' });
  assert.deepEqual(state('character', characterId), before);
  run('entity.revise', { entityId, expectedRevision: 1, summary: 'Newest edit' });
  assert.equal(search().items[0].resourceId, entityId);
  const all = activity({ limit: 100 });
  assert.deepEqual(activity({ limit: 1, offset: 1 }).states, all.states.slice(1, 2));
  assert.deepEqual(activity({ limit: 1, offset: 1 }).events, all.events.slice(1, 2));
  for (const input of [{ limit: 0 }, { limit: 101 }, { offset: -1 }, { actorKind: 'legacy' }]) assert.throws(() => activity(input), invalid);
  for (const input of [{ limit: 0 }, { kinds: ['bad'] }, { reviewStatus: 'bad' }]) assert.throws(() => search(input), invalid);
});

test('legacy resources are searchable, sources are scoped to all attached projects, and adopted prose stays searchable', t => {
  const { db, run, search, review, activity, sourceId, sceneId, draftId } = fixture(t);
  const { projectId } = run('project.create', { title: 'Other project' }, 'web:owner');
  const source = run<{ projectIds: string[] }>('source.read', { sourceId });
  run('source.revise', { sourceId, expectedRevision: 1, projectIds: [...source.projectIds, projectId] });
  assert.ok(search({ projectId }).items.some(i => i.resourceId === sourceId));
  assert.ok(activity({ projectId }).states.some(i => i.resourceId === sourceId));
  run('provenance.review.set', { projectId, resourceKind: 'source', resourceId: sourceId, status: 'discuss' });
  const old = new Operations(db, workspaceOperations);
  const legacy = old.invoke('legacy', { operationId: 'character.create', stepId: 'legacy-char', input: { name: '旧人物', persona: 'Legacy boat builder' } }).result as Identity;
  assert.equal(search({ query: 'boat BUILDER' }).items[0].provenance, null);
  assert.equal(search({ query: 'boat BUILDER' }).items[0].meta?.revision, 1);
  review('character', legacy.characterId, 'reviewed');
  assert.equal(search({ query: 'boat', reviewStatus: 'reviewed' }).items[0].provenance?.createdByKind, 'legacy');
  run('scene.adopt', { sceneId, expectedRevision: 1, draftId, draftRevision: 1 }, 'web:owner');
  run('draft.revise', { draftId, expectedRevision: 1, body: '最新文字 New text' });
  assert.equal(search({ kinds: ['scene'], query: 'silent ferry' }).total, 1);
  assert.equal(search({ kinds: ['draft'], query: 'silent ferry' }).total, 0);
  assert.equal(search({ kinds: ['scene'], query: '最新' }).total, 1);
});

test('write hook is atomic with domain changes and receipts, skips reads/replays, and remains optional', t => {
  const { db, core, run, activity } = setup(t);
  const fail = new Operations(db, workspaceOperations, { onWrite: event => {
    assert.equal(event.db.isTransaction, true);
    assert.ok(event.db.prepare('SELECT 1 FROM operation_receipts WHERE namespace=? AND step_id=?').get(event.namespace, event.stepId));
    recordProvenanceWrite(event);
    throw new Error('hook failure');
  } });
  const request = { operationId: 'project.create', stepId: 'atomic', input: { title: 'Atomic project' } };
  assert.throws(() => fail.invoke('web:owner', request), /hook failure/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM library_projects').get()?.n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_receipts').get()?.n, 0);
  assert.equal(activity().events.length, 0);
  const saved = core.invoke('web:owner', request);
  assert.deepEqual(core.invoke('web:owner', request), { ...saved, replayed: true });
  assert.equal(activity().events.length, 1);
  let writes = 0;
  const counter = new Operations(db, workspaceOperations, { onWrite: () => { writes++; } });
  counter.invoke('web:owner', { operationId: 'project.list', stepId: 'read', input: {} });
  counter.invoke('web:owner', { operationId: 'project.list', stepId: 'transient', input: {}, transient: true });
  counter.invoke('web:owner', request);
  assert.equal(writes, 0);
  const before = activity().events.length;
  assert.throws(() => run('character.revise', { characterId: 'missing', expectedRevision: 1, name: 'x' }));
  assert.equal(activity().events.length, before);
  const optional = new Operations(db, [defineOperation({ id: 'probe.write', effect: 'write', description: 'Probe', inputSchema: Type.Object({}),
    outputSchema: Type.Object({ namespace: Type.String() }), run: (_, ctx) => ({ namespace: ctx.namespace! }) })]);
  assert.deepEqual(optional.invoke('web:owner', { operationId: 'probe.write', stepId: 'optional', input: {} }).result, { namespace: 'web:owner' });
});

test('personal API and MCP discovery expose provenance operations and preserve cross-client authorship', { timeout: 30_000 }, async t => {
  const { db, codex, claude } = setup(t);
  const server = createApp(db);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  t.after(async () => { const closed = once(server, 'close'); server.close(); server.closeAllConnections(); await closed; });
  const post = (path: string, value: object, token?: string) => fetch(origin + path, { method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(value) });
  const api = '/api/v1/personal-operations/';
  const catalog = await (await post(api + 'catalog', { view: 'index' }, codex.token)).json();
  for (const id of ['provenance.activity.list', 'provenance.review.set', 'workspace.search']) assert.ok(catalog.operations.some((op: { id: string }) => op.id === id));
  const created = await (await post(api + 'invoke', { operationId: 'project.create', stepId: 'http-create', input: { title: 'From HTTP' } }, codex.token)).json();
  const projectId = created.result.projectId;
  const marked = await (await post('/api/web/invoke', { operationId: 'provenance.review.set', stepId: 'http-review',
    input: { resourceKind: 'project', resourceId: projectId, status: 'discuss', note: '继续细化' } })).json();
  assert.equal(marked.result.reviewUpdatedByLabel, '我');
  const read = await (await post(api + 'invoke', { operationId: 'provenance.activity.list', stepId: 'http-read', input: { projectId } }, claude.token)).json();
  assert.equal(read.result.states[0].reviewNote, '继续细化');
  assert.equal(read.result.states[0].createdByLabel, 'Codex');
  assert.equal((await fetch(origin + '/api/web/studio/threads')).status, 404);

  const child = spawn(process.execPath, [fileURLToPath(new URL('../adapters/mcp/cli.mjs', import.meta.url)), 'stdio'], {
    env: { ...process.env, STH_PERSONAL_OPERATIONS_ORIGIN: origin, STH_PERSONAL_OPERATIONS_TOKEN: codex.token },
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  let buffer = '';
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  child.stdout.on('data', chunk => {
    buffer += String(chunk);
    while (buffer.includes('\n')) {
      const end = buffer.indexOf('\n');
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      const response = JSON.parse(line);
      const waiter = pending.get(response.id);
      if (waiter) { pending.delete(response.id); response.error ? waiter.reject(new Error(JSON.stringify(response.error))) : waiter.resolve(response.result); }
    }
  });
  child.on('exit', code => { for (const item of pending.values()) item.reject(new Error(`MCP exited ${code}`)); });
  const request = (id: number, method: string, params: object) => new Promise<any>((resolve, reject) => {
    pending.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  await request(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'provenance-test', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const discovery = await request(2, 'tools/call', { name: 'sth_personal_discover', arguments: { view: 'index' } });
  assert.equal(discovery.isError, undefined);
  for (const id of ['provenance.activity.list', 'provenance.review.set', 'workspace.search']) {
    assert.ok(discovery.structuredContent.operations.some((op: { id: string }) => op.id === id));
  }
});

test('workspace.today aggregates review items, unused records, and batched project progress counts', t => {
  const { run, review } = setup(t);
  const { projectId } = run('project.create', { title: '汐风渡' }, 'web:owner');
  run('project.profile.revise', { projectId, expectedRevision: 0, summary: '潮汐与守灯人' }, 'web:owner');
  const { chapterId } = run('chapter.create', { projectId, title: '第一章' }, 'web:owner');
  const s1 = run<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId, title: '初雾' }, 'web:owner');
  const s2 = run<{ sceneId: string; revision: number }>('chapter.scene.create', { chapterId, title: '回港' }, 'web:owner');
  const draft = run<{ draftId: string; revision: number }>('draft.create', { sceneId: s1.sceneId, sceneRevision: s1.revision, title: '初稿', body: '雾散了。' });
  run('scene.adopt', { sceneId: s1.sceneId, expectedRevision: s1.revision, draftId: draft.draftId, draftRevision: draft.revision }, 'web:owner');
  run('decision.propose', { projectId, title: '守灯规矩', body: '满潮不渡。' });
  run('question.save', { projectId, title: '信是谁寄的？', body: '署名被海风吹糊了。' });

  const used = run<{ noteId: string; revision: number }>('diary.create', { title: '已编入日记', body: '船灯亮了。' }, 'web:owner');
  const unused = run<{ noteId: string }>('diary.create', { title: '未编入日记', body: '码头的绳结。' }, 'web:owner');
  run('scene.revise', { sceneId: s2.sceneId, expectedRevision: s2.revision, records: [{ noteId: used.noteId, revision: used.revision }] }, 'web:owner');
  review('scene', s2.sceneId, 'discuss', '补一段对话');

  const today = run<{
    reviewItems: ProvenanceState[];
    unusedRecords: Array<{ noteId: string }>;
    projects: Array<{ projectId: string; summary: string; counts: { scenes: number; adoptedScenes: number; pendingDecisions: number; openQuestions: number } }>;
    totalProjects: number;
  }>('workspace.today', {}, 'web:owner');

  assert.equal(today.totalProjects, 1);
  assert.deepEqual(today.unusedRecords.map(item => item.noteId), [unused.noteId]);
  assert.ok(today.reviewItems.some(item => item.resourceId === draft.draftId && item.reviewStatus === 'unseen_ai'));
  assert.ok(today.reviewItems.some(item => item.resourceId === s2.sceneId && item.reviewStatus === 'discuss'));
  const summary = today.projects.find(item => item.projectId === projectId);
  assert.ok(summary);
  assert.equal(summary.summary, '潮汐与守灯人');
  assert.deepEqual(summary.counts, { scenes: 2, adoptedScenes: 1, pendingDecisions: 1, openQuestions: 1 });
});
