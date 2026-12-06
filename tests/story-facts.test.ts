import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import { openDatabase } from '../src/database.ts';
import { migrateCharacterEntryMeta } from '../src/library/character-entry-meta.ts';
import type { Scene } from '../src/story/contracts.ts';
import type { Decision } from '../src/story/decision-contracts.ts';
import type { StoryFact } from '../src/story/fact-contracts.ts';
import { migrateStoryFacts } from '../src/story/fact-schema.ts';
import { assertPreserved, backupTo, client, invalid, legacyDatabase, problem, setup, snapshot, temporaryDirectory } from './m2-fixture.ts';

const value = { scope: 'world', valueType: 'boolean', value: true };
const conflict = problem(409, 'story_fact_revision_conflict');
function fixture(t: TestContext) {
  const context = setup(t);
  const projectId = context.project();
  const set = (key: string, expectedRevision = 0, fields: object = {}, stepId?: string) => context.run<StoryFact>('story.fact.set',
    { projectId, key, expectedRevision, ...value, ...fields }, stepId);
  const read = (factId: string, revision?: number) => context.run<StoryFact>('story.fact.read', { factId, ...(revision === undefined ? {} : { revision }) });
  const list = (fields: object = {}) => context.run<{ items: StoryFact[] }>('story.fact.list', { projectId, ...fields }).items;
  const remove = (fact: StoryFact, fields: object = {}, stepId?: string) => context.run<StoryFact>('story.fact.delete',
    { factId: fact.factId, expectedRevision: fact.revision, ...fields }, stepId);
  const scene = (owner = projectId) => {
    const chapter = context.run<{ chapterId: string }>('chapter.create', { projectId: owner, title: 'Chapter' });
    return context.run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: 'Scene' });
  };
  const branch = (origin: Scene = scene()) => context.run<Scene>('scene.branch', {
    sceneId: origin.sceneId, revision: origin.revision, divergence: 'Another choice', branchName: 'IF',
  }).sceneId;
  return { ...context, projectId, set, read, list, remove, scene, branch };
}

test('fact lifecycle preserves stable identity, historical revisions, typed values, no-ops, tombstones and revival', t => {
  const { db, core, set, read, list, remove } = fixture(t);
  const operations = core.catalog().operations.filter(op => op.id.startsWith('story.fact.'));
  assert.deepEqual(operations.map(op => op.id), ['story.fact.set', 'story.fact.read', 'story.fact.list', 'story.fact.delete']);
  for (const operation of operations) {
    assert.equal(operation.inputSchema.additionalProperties, false);
    assert.equal(operation.outputSchema.additionalProperties, false);
  }
  const first = set('ferry.open');
  assert.match(first.factId, /^[0-9a-f-]{36}$/);
  assert.equal(first.branchId, null);
  assert.equal(first.status, 'active');
  assert.equal(new Date(first.createdAt).toISOString(), first.createdAt);
  assert.deepEqual(read(first.factId), first);
  assert.deepEqual(list(), [first]);
  assert.deepEqual(set(first.key, 1, { basis: { sources: [] } }), first);
  assert.throws(() => set(first.key), conflict);
  assert.throws(() => set('missing', 1), conflict);
  const second = set(first.key, 1, { valueType: 'integer', value: 23, note: 'Last departure' });
  assert.equal(second.factId, first.factId);
  assert.equal(second.revision, 2);
  assert.throws(() => set(first.key, 1, { value: false }), conflict);
  const deleted = remove(second, { note: 'Withdrawn' });
  assert.equal(deleted.revision, 3);
  assert.equal(deleted.value, 23);
  assert.equal(deleted.status, 'deleted');
  assert.deepEqual(list(), []);
  assert.deepEqual(list({ includeDeleted: true }), [deleted]);
  assert.deepEqual(remove(deleted, { note: 'Ignored on no-op' }), deleted);
  assert.throws(() => remove(second), conflict);
  assert.throws(() => set(first.key), conflict);
  const revived = set(first.key, 3, { valueType: 'string', value: 'Open' });
  assert.equal(revived.factId, first.factId);
  assert.equal(revived.revision, 4);
  assert.equal(Object.hasOwn(revived, 'note'), false);
  assert.deepEqual(list(), [revived]);
  for (const revision of [first, second, deleted, revived]) assert.deepEqual(read(first.factId, revision.revision), revision);
  assert.throws(() => read('missing'), problem(404, 'story_fact_not_found'));
  assert.throws(() => read(first.factId, 5), problem(404, 'story_fact_revision_not_found'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM story_fact_revisions').get()?.n, 4);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('fact contracts reject mismatched values, unsafe integers, malformed keys, unstorable text and unknown fields', t => {
  const { set, run, projectId } = fixture(t);
  for (const [valueType, factValue] of [['boolean', 1], ['integer', true], ['string', 1], ['boolean', 'true'], ['integer', '1']]) {
    assert.throws(() => set('invalid', 0, { valueType, value: factValue }), problem(400, 'story_fact_value_type_mismatch'));
  }
  for (const fields of [
    { valueType: 'number' }, { scope: 'scene' }, { valueType: 'integer', value: 1.5 }, { value: null },
    { value: Number.MAX_SAFE_INTEGER + 1 }, { value: Number.MIN_SAFE_INTEGER - 1 }, { value: Infinity },
    { valueType: 'string', value: 'x'.repeat(4001) }, { note: 'x'.repeat(4001) }, { extra: true },
    { scene: { sceneId: 'missing' } }, { scene: { revision: 1 } }, { basis: { other: true } },
  ]) assert.throws(() => set('invalid', 0, fields), invalid);
  for (const key of ['', 'Upper', '1key', 'bad key', 'a/b', 'a'.repeat(65), 'a\n']) assert.throws(() => set(key), invalid);
  for (const text of ['bad\0text', '\ud800', '\udfff']) {
    assert.throws(() => set('invalid', 0, { valueType: 'string', value: text }), problem(400, 'story_invalid_text'));
    assert.throws(() => set('invalid', 0, { note: text }), problem(400, 'story_invalid_text'));
  }
  for (const expectedRevision of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => set('invalid', expectedRevision), invalid);
  }
  for (const fields of [{ limit: 0 }, { limit: 51 }, { offset: -1 }, { keyPrefix: 'x'.repeat(65) }]) {
    assert.throws(() => run('story.fact.list', { projectId, ...fields }), invalid);
  }
  assert.equal(set('a'.repeat(64)).revision, 1);
  assert.equal(set('integer.min', 0, { valueType: 'integer', value: Number.MIN_SAFE_INTEGER }).value, Number.MIN_SAFE_INTEGER);
  assert.equal(set('integer.max', 0, { valueType: 'integer', value: Number.MAX_SAFE_INTEGER }).value, Number.MAX_SAFE_INTEGER);
  assert.equal(set('empty', 0, { valueType: 'string', value: '' }).value, '');
  assert.equal(set('long', 0, { valueType: 'string', value: 'x'.repeat(4000), note: 'x'.repeat(4000) }).note?.length, 4000);
  assert.equal(set('unicode', 0, { valueType: 'string', value: '渡口 🚢' }).value, '渡口 🚢');
});

test('world, character, entity and branch scopes enforce required targets and allow only personal or same-project associations', t => {
  const { set, project, run, branch, projectId, list } = fixture(t);
  const otherId = project('Other');
  const characters = [undefined, projectId, otherId].map(owner => run<{ characterId: string }>('character.create', owner ? { projectId: owner } : {}).characterId);
  const entities = [undefined, projectId, otherId].map(owner => run<{ entityId: string }>('entity.create', {
    name: 'Place', kind: 'location', ...(owner ? { projectId: owner } : {}),
  }).entityId);
  for (const scope of ['character', 'entity', 'branch']) assert.throws(() => set('needs.target', 0, { scope }), problem(400, 'story_fact_target_required'));
  const character = set('character.personal', 0, { scope: 'character', characterId: characters[0] });
  set('character.assigned', 0, { scope: 'character', characterId: characters[1] });
  const entity = set('entity.personal', 0, { scope: 'entity', entityId: entities[0] });
  set('entity.assigned', 0, { scope: 'entity', entityId: entities[1] });
  assert.deepEqual(list({ characterId: characters[0] }), [character]);
  assert.deepEqual(list({ entityId: entities[0], scope: 'entity' }), [entity]);
  for (const scope of ['world', 'character', 'entity']) {
    const targets = { characterId: characters[1], entityId: entities[1] };
    assert.throws(() => set('foreign.character', 0, { scope, ...targets, characterId: characters[2] }), problem(409, 'story_fact_project_mismatch'));
    assert.throws(() => set('foreign.entity', 0, { scope, ...targets, entityId: entities[2] }), problem(409, 'story_fact_project_mismatch'));
  }
  assert.throws(() => set('missing.character', 0, { characterId: 'missing' }), problem(404, 'character_not_found'));
  assert.throws(() => set('missing.entity', 0, { entityId: 'missing' }), problem(404, 'entity_not_found'));
  assert.throws(() => set('missing.project', 0, { projectId: 'missing' }), problem(404, 'project_not_found'));
  const branchId = branch();
  assert.equal(set('branch.flag', 0, { scope: 'branch', branchId }).scope, 'branch');
  assert.throws(() => set('foreign.branch', 0, { branchId, projectId: otherId }), problem(409, 'story_project_mismatch'));
  assert.throws(() => set('missing.branch', 0, { branchId: 'missing' }), problem(404, 'branch_not_found'));
});

test('fact scenes pin exact versions and reject mainline, sibling, nested and cross-project scope mismatches', t => {
  const { set, read, list, run, project, scene, branch } = fixture(t);
  const main = scene();
  const branchId = branch(main);
  const sibling = branch(main);
  const continuation = run<Scene>('scene.create', { branchId, title: 'Continuation' });
  const nested = branch(continuation);
  const foreign = scene(project('Foreign'));
  const pin = { sceneId: main.sceneId, revision: 1 };
  const baseline = set('main', 0, { scene: pin });
  const onBranch = set('branch', 0, { branchId, scene: { sceneId: continuation.sceneId, revision: 1 } });
  set('nested', 0, { branchId: nested, scene: { sceneId: nested, revision: 1 } });
  assert.deepEqual(list({ sceneId: main.sceneId }), [baseline]);
  assert.deepEqual(list({ branchId, sceneId: continuation.sceneId }), [onBranch]);
  for (const fields of [
    { branchId, scene: pin }, { scene: { sceneId: branchId, revision: 1 } },
    { branchId: sibling, scene: { sceneId: continuation.sceneId, revision: 1 } },
    { branchId, scene: { sceneId: nested, revision: 1 } },
  ]) assert.throws(() => set('wrong.scene', 0, fields), problem(409, 'story_basis_branch_mismatch'));
  assert.throws(() => set('foreign.scene', 0, { scene: { sceneId: foreign.sceneId, revision: 1 } }), problem(409, 'story_project_mismatch'));
  assert.throws(() => set('missing.scene', 0, { scene: { sceneId: 'missing', revision: 1 } }), problem(404, 'scene_not_found'));
  assert.throws(() => set('missing.version', 0, { scene: { ...pin, revision: 99 } }), problem(404, 'scene_revision_not_found'));
  run('scene.revise', { sceneId: main.sceneId, expectedRevision: 1, title: 'Later' });
  assert.deepEqual(read(baseline.factId), baseline);
  const updated = set('main', 1, { scene: { ...pin, revision: 2 } });
  assert.equal(updated.revision, 2);
  assert.deepEqual(read(baseline.factId, 1).scene, pin);
  assert.equal(Object.hasOwn(set('main', 2), 'scene'), false);
});

test('fact basis requires exact confirmed decisions in the same scope and validates source revision excerpts and ranges', t => {
  const { set, read, run, project, branch, projectId } = fixture(t);
  const branchId = branch();
  const propose = (fields: object = {}) => run<Decision>('decision.propose', { projectId, title: 'Decision', body: 'Open ferry', ...fields });
  const confirm = (decision: Decision) => run<Decision>('decision.confirm', {
    decisionId: decision.decisionId, expectedRevision: decision.revision, proposalRevision: decision.revision,
    authorConfirmed: true, confirmedBy: 'Fixture author',
  });
  const reference = (decision: Decision) => ({ decisionId: decision.decisionId, revision: decision.revision });
  const pending = propose();
  assert.throws(() => set('pending', 0, { basis: { decision: reference(pending) } }), problem(409, 'story_fact_confirmed_decision_required'));
  const confirmed = confirm(pending);
  const foreign = confirm(propose({ projectId: project('Other') }));
  const branchDecision = confirm(propose({ branchId }));
  assert.throws(() => set('foreign', 0, { basis: { decision: reference(foreign) } }), problem(409, 'story_scope_mismatch'));
  assert.throws(() => set('foreign', 0, { basis: { decision: reference(branchDecision) } }), problem(409, 'story_scope_mismatch'));
  assert.throws(() => set('foreign', 0, { branchId, basis: { decision: reference(confirmed) } }), problem(409, 'story_scope_mismatch'));
  assert.equal(set('branch.evidence', 0, { branchId, basis: { decision: reference(branchDecision) } }).revision, 1);
  assert.throws(() => set('missing.decision', 0, { basis: { decision: { decisionId: 'missing', revision: 1 } } }), problem(404, 'decision_revision_not_found'));
  const source = run<{ sourceId: string }>('source.create', { title: 'Source', kind: 'setting', body: 'Open. Open.' });
  const pin = { sourceId: source.sourceId, revision: 1, excerpt: 'Open.', range: { start: 6, end: 11 } };
  const basis = { decision: reference(confirmed), sources: [pin] };
  const first = set('evidence', 0, { basis, note: 'Pinned' });
  assert.deepEqual(first.basis, basis);
  assert.deepEqual(set('evidence', 1, { basis: { sources: [pin], decision: reference(confirmed) }, note: 'Pinned' }), first);
  run('source.revise', { sourceId: source.sourceId, expectedRevision: 1, body: 'Closed.' });
  propose({ decisionId: confirmed.decisionId, expectedRevision: confirmed.revision, body: 'Unconfirmed change' });
  assert.deepEqual(read(first.factId), first);
  assert.deepEqual(set('evidence', 1, { basis, note: 'Pinned' }), first);
  for (const badPin of [{ ...pin, excerpt: 'Closed.' }, { sourceId: pin.sourceId, revision: 2, excerpt: pin.excerpt }, { ...pin, range: { start: 0, end: 4 } }]) {
    assert.throws(() => set('bad.excerpt', 0, { basis: { sources: [badPin] } }), problem(400, 'source_excerpt_mismatch'));
  }
  assert.throws(() => set('bad.range', 0, { basis: { sources: [{ ...pin, revision: 2 }] } }), problem(400, 'source_range_invalid'));
  assert.throws(() => set('bad.source', 0, { basis: { sources: [{ sourceId: 'missing', revision: 1, excerpt: 'x' }] } }), problem(404, 'source_not_found'));
  assert.throws(() => set('duplicate', 0, { basis: { sources: [pin, pin] } }), invalid);
  const cleared = set('evidence', 1);
  assert.equal(cleared.revision, 2);
  assert.equal(Object.hasOwn(cleared, 'basis'), false);
  assert.deepEqual(read(first.factId, 1), first);
});

test('branch baseline merging resolves overrides and tombstones before filters and pagination with deterministic literal prefixes', t => {
  const { db, set, list, remove, branch, run, projectId } = fixture(t);
  const branchId = branch();
  const sibling = branch();
  const a = set('a');
  const baseB = set('b');
  set('c');
  const d = set('d');
  const b = set('b', 0, { branchId, value: false });
  const deleted = remove(set('c', 0, { branchId }));
  const e = set('e', 0, { branchId });
  const underscore = set('prefix_a');
  set('prefixxa');
  const merged = { branchId, includeBaseline: true };
  assert.deepEqual(list({ branchId }), [b, e]);
  assert.equal(list({ branchId: null }).find(item => item.key === 'b')?.factId, baseB.factId);
  assert.deepEqual(list({ branchId: sibling }), []);
  const all = list(merged);
  assert.deepEqual(all.map(item => item.key), ['a', 'b', 'd', 'e', 'prefix_a', 'prefixxa']);
  assert.deepEqual(all.slice(0, 4), [a, b, d, e]);
  assert.deepEqual(list({ ...merged, limit: 2, offset: 1 }), [b, d]);
  assert.deepEqual(list({ ...merged, offset: 99 }), []);
  assert.deepEqual(list({ ...merged, keyPrefix: 'c' }), []);
  assert.deepEqual(list({ ...merged, keyPrefix: 'c', includeDeleted: true }), [deleted]);
  assert.deepEqual(list({ keyPrefix: 'prefix_' }), [underscore]);
  assert.deepEqual(list({ keyPrefix: '%' }), []);
  assert.deepEqual(list({ keyPrefix: 'A' }), []);
  const characterId = run<{ characterId: string }>('character.create', {}).characterId;
  set('a', 0, { branchId, scope: 'character', characterId });
  assert.equal(list({ ...merged, scope: 'world' }).some(item => item.key === 'a'), false);
  assert.equal(list({ ...merged, characterId }).length, 1);
  const context = run<{ revision: number }>('story.context', { projectId, branchId });
  assert.equal(context.revision, 0);
  assert.equal(db.prepare('SELECT revision FROM story_context_scopes WHERE branch_id = ?').get(branchId)?.revision, 0);
});

test('facts claim unassigned legacy branch ownership without leaking into other projects or decision contexts', t => {
  const { set, run, project, projectId, branch, list } = fixture(t);
  const independent = run<Scene>('scene.create', { title: 'Unplaced' });
  const branchId = branch(independent);
  set('owned', 0, { branchId });
  const other = project('Other');
  assert.throws(() => set('other', 0, { branchId, projectId: other }), problem(409, 'story_project_mismatch'));
  assert.throws(() => list({ branchId, projectId: other }), problem(409, 'story_project_mismatch'));
  assert.throws(() => run('decision.propose', { projectId: other, branchId, title: 'Wrong owner', body: 'No' }), problem(409, 'story_project_mismatch'));
  assert.equal(run<Decision>('decision.propose', { projectId, branchId, title: 'Owner', body: 'Yes' }).contextRevision, 1);
});

test('fact set and delete replay exact receipts and roll back identities, revisions and branch ownership on receipt failure', t => {
  const { db, set, read, remove, invoke, core, projectId, run, branch } = fixture(t);
  const branchId = branch(run<Scene>('scene.create', { title: 'Unassigned' }));
  const input = { projectId, branchId, key: 'retry', expectedRevision: 0, ...value };
  db.exec(`CREATE TRIGGER reject_fact_receipt BEFORE INSERT ON operation_receipts WHEN NEW.step_id = 'failure'
    BEGIN SELECT RAISE(ABORT, 'fact receipt failure'); END`);
  assert.throws(() => invoke('story.fact.set', input, 'failure'), /fact receipt failure/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM story_facts').get()?.n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM story_fact_revisions').get()?.n, 0);
  assert.equal(db.prepare('SELECT 1 FROM story_context_scopes WHERE branch_id = ?').get(branchId), undefined);
  assert.throws(() => core.receipt('m2-test', { operationId: 'story.fact.set', stepId: 'failure' }), problem(404, 'operation_receipt_not_found'));
  db.exec('DROP TRIGGER reject_fact_receipt');
  const saved = invoke('story.fact.set', input, 'failure');
  const first = saved.result as StoryFact;
  const second = set('retry', 1, { branchId, value: false });
  assert.deepEqual(invoke('story.fact.set', input, 'failure'), { ...saved, replayed: true });
  assert.throws(() => invoke('story.fact.set', { ...input, value: false }, 'failure'), problem(409, 'operation_step_conflict'));
  db.exec(`CREATE TRIGGER reject_fact_revision BEFORE INSERT ON operation_receipts WHEN NEW.step_id = 'write-failure'
    BEGIN SELECT RAISE(ABORT, 'fact revision failure'); END`);
  assert.throws(() => set('retry', 2, { branchId, value: true }, 'write-failure'), /fact revision failure/);
  assert.throws(() => remove(second, {}, 'write-failure'), /fact revision failure/);
  assert.deepEqual(read(first.factId), second);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM story_fact_revisions').get()?.n, 2);
  db.exec('DROP TRIGGER reject_fact_revision');
  const deleted = remove(second, {}, 'delete');
  set('retry', 3, { branchId });
  assert.deepEqual(remove(second, {}, 'delete'), deleted);
  assert.deepEqual(read(first.factId, 1), first);
  assert.equal(read(first.factId).revision, 4);
});

async function race(directory: string, round: string, calls: { operationId: string; input: object }[]) {
  const script = `
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      const { openDatabase } = await import(workerData.databaseModule);
      const { client } = await import(workerData.fixtureModule);
      const db = openDatabase(workerData.directory);
      const caller = client(db, workerData.namespace);
      parentPort.once('message', () => {
        try { parentPort.postMessage({ ok: true, result: caller.invoke(workerData.call.operationId, workerData.call.input, 'race') }); }
        catch (error) { parentPort.postMessage({ ok: false, code: error.code }); }
        finally { db.close(); parentPort.close(); }
      });
      parentPort.postMessage('ready');
    })().catch(error => { throw error; });
  `;
  const workers = calls.map((call, index) => new Worker(script, { eval: true, workerData: {
    directory, call, namespace: `fact-racer-${round}-${index}`,
    databaseModule: new URL('../src/database.ts', import.meta.url).href, fixtureModule: new URL('./m2-fixture.ts', import.meta.url).href,
  } }));
  try {
    await Promise.all(workers.map(async worker => assert.equal((await once(worker, 'message'))[0], 'ready')));
    const results = workers.map(async worker => (await once(worker, 'message'))[0] as { ok: boolean; code?: string });
    workers.forEach(worker => worker.postMessage('go'));
    return await Promise.all(results);
  } finally { await Promise.all(workers.map(worker => worker.terminate())); }
}

test('simultaneous fact creators and update/delete writers serialize with one winner and one durable receipt', { timeout: 25_000 }, async t => {
  const { directory, db, core, projectId, list, read } = fixture(t);
  const input = { projectId, key: 'race', expectedRevision: 0, ...value };
  const created = await race(directory, 'create', [{ operationId: 'story.fact.set', input }, { operationId: 'story.fact.set', input: { ...input, value: false } }]);
  assert.equal(created.filter(item => item.ok).length, 1);
  assert.equal(created.find(item => !item.ok)?.code, 'story_fact_revision_conflict');
  const first = list()[0];
  const changed = await race(directory, 'change', [
    { operationId: 'story.fact.set', input: { ...input, expectedRevision: 1, value: !first.value } },
    { operationId: 'story.fact.delete', input: { factId: first.factId, expectedRevision: 1 } },
  ]);
  assert.equal(changed.filter(item => item.ok).length, 1);
  assert.equal(changed.find(item => !item.ok)?.code, 'story_fact_revision_conflict');
  assert.equal(read(first.factId).revision, 2);
  assert.deepEqual(read(first.factId, 1), first);
  for (const [round, results] of [['create', created], ['change', changed]] as const) {
    results.forEach((result, index) => {
      const query = { operationId: round === 'change' && index === 1 ? 'story.fact.delete' : 'story.fact.set', stepId: 'race' };
      if (result.ok) assert.equal(core.receipt(`fact-racer-${round}-${index}`, query).replayed, true);
      else assert.throws(() => core.receipt(`fact-racer-${round}-${index}`, query), problem(404, 'operation_receipt_not_found'));
    });
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM operation_receipts WHERE namespace LIKE 'fact-racer-%'").get()?.n, 2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('fact identities and revisions are append-only and SQLite enforces sequence, typed values and confirmed basis', t => {
  const { db, set, read, run, projectId } = fixture(t);
  const first = set('immutable');
  for (const table of ['story_facts', 'story_fact_revisions']) {
    assert.throws(() => db.exec(`UPDATE ${table} SET fact_id = fact_id`), /append-only/);
    assert.throws(() => db.exec(`DELETE FROM ${table}`), /append-only/);
  }
  const insert = db.prepare(`INSERT INTO story_fact_revisions
    (fact_id, revision, status, scope, value_type, value_json, basis_json, created_at) VALUES (?, ?, 'active', ?, ?, ?, ?, ?)`);
  assert.throws(() => insert.run(first.factId, 3, 'world', 'boolean', 'true', null, first.createdAt), /consecutive/);
  assert.throws(() => insert.run(first.factId, 2, 'world', 'integer', 'true', null, first.createdAt), /CHECK/);
  assert.throws(() => insert.run(first.factId, 2, 'branch', 'boolean', 'true', null, first.createdAt), /require a branch/);
  const pending = run<Decision>('decision.propose', { projectId, title: 'Pending', body: 'Unconfirmed' });
  assert.throws(() => insert.run(first.factId, 2, 'world', 'boolean', 'true',
    JSON.stringify({ decision: { decisionId: pending.decisionId, revision: 1 } }), first.createdAt), /confirmed decision/);
  assert.deepEqual(read(first.factId), first);
});

test('pre-M2 v4 facts upgrade and backup/restore preserve all prior objects, rows, history, tombstones and receipts', async t => {
  const root = temporaryDirectory(t);
  const live = join(root, 'legacy');
  const restored = join(root, 'restored');
  const old = legacyDatabase(live);
  const legacy = client(old);
  const projectId = legacy.project();
  const profile = legacy.run('project.profile.revise', { projectId, expectedRevision: 0, kind: 'world', summary: 'Keep' });
  const entity = legacy.run<{ entityId: string }>('entity.create', { projectId, name: 'Harbor', kind: 'location' });
  const before = snapshot(old);
  try { await backupTo(live, restored); } finally { old.close(); }
  for (let pass = 0; pass < 2; pass++) {
    const db = openDatabase(restored);
    try {
      assertPreserved(db, before);
      assert.equal(db.prepare('SELECT version FROM story_facts_schema').get()?.version, 1);
    } finally { db.close(); }
  }
  const db = openDatabase(restored);
  const caller = client(db);
  const input = { projectId, key: 'harbor.open', expectedRevision: 0, ...value, scope: 'entity', entityId: entity.entityId };
  const saved = caller.invoke('story.fact.set', input, 'backup-fact');
  const first = saved.result as StoryFact;
  const deleted = caller.run<StoryFact>('story.fact.delete', { factId: first.factId, expectedRevision: 1, note: 'Closed' });
  try { await backupTo(restored, join(root, 'm2-backup')); } finally { db.close(); }
  const backup = openDatabase(join(root, 'm2-backup'));
  try {
    const restoredCaller = client(backup);
    assert.deepEqual(restoredCaller.run('project.profile.read', { projectId }), profile);
    assert.deepEqual(restoredCaller.run('story.fact.read', { factId: first.factId, revision: 1 }), first);
    assert.deepEqual(restoredCaller.run('story.fact.read', { factId: first.factId }), deleted);
    assert.deepEqual(restoredCaller.run('story.fact.list', { projectId }), { items: [] });
    assert.deepEqual(restoredCaller.run('story.fact.list', { projectId, includeDeleted: true }), { items: [deleted] });
    assert.deepEqual(restoredCaller.invoke('story.fact.set', input, 'backup-fact'), { ...saved, replayed: true });
    assert.equal(backup.prepare('PRAGMA user_version').get()?.user_version, 4);
    assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { backup.close(); }
});

test('M2 migrations require startup transactions and reject future versions, FK corruption and late DDL atomically', t => {
  const memory = new DatabaseSync(':memory:');
  try {
    assert.throws(() => migrateCharacterEntryMeta(memory), /startup transaction/);
    assert.throws(() => migrateStoryFacts(memory), /startup transaction/);
  } finally { memory.close(); }
  for (const mode of ['future-meta', 'future-facts', 'foreign-key', 'late-ddl']) {
    const directory = temporaryDirectory(t);
    const old = legacyDatabase(directory);
    old.exec("INSERT INTO library_projects VALUES ('keep', 'Untouched')");
    if (mode.startsWith('future')) {
      const table = mode === 'future-meta' ? 'library_character_entry_meta_schema' : 'story_facts_schema';
      old.exec(`CREATE TABLE ${table} (singleton INTEGER PRIMARY KEY, version INTEGER); INSERT INTO ${table} VALUES (1, 99)`);
    } else if (mode === 'foreign-key') {
      old.exec("PRAGMA foreign_keys=OFF; INSERT INTO library_characters VALUES ('orphan', 'missing')");
    } else old.exec('CREATE TABLE story_facts (fact_id TEXT PRIMARY KEY) STRICT');
    const before = snapshot(old);
    old.close();
    assert.throws(() => openDatabase(directory), mode.startsWith('future') ? /Unsupported/ : mode === 'foreign-key' ? /Foreign key check failed/ : /branch_id/);
    const check = new DatabaseSync(join(directory, 'sth.sqlite'), { readOnly: true });
    try {
      assert.deepEqual(snapshot(check), before);
      assert.equal(check.prepare('PRAGMA user_version').get()?.user_version, 4);
    } finally { check.close(); }
  }
});
