import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { connectionsDDL } from '../src/connections.ts';
import { openDatabase } from '../src/database.ts';
import { entitiesDDL, migrateEntities } from '../src/entities/schema.ts';
import { migrateProjectProfiles, type ProjectProfile } from '../src/library/project-profile.ts';
import { migrateDecisions } from '../src/story/decision-schema.ts';
import { migrateSceneEntityPins, sceneEntityPinsDDL } from '../src/story/entity-pins.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

const problem = (statusCode: number, code: string) => ({ name: 'OperationError', statusCode, code });
const invalid = problem(400, 'operation_invalid_input');

function client(db: DatabaseSync) {
  const core = new Operations(db, workspaceOperations);
  const invoke = (operationId: string, input: object, stepId: string = randomUUID()) => core.invoke('profile-test', { operationId, input, stepId });
  const run = <T>(operationId: string, input: object, stepId?: string) => invoke(operationId, input, stepId).result as T;
  const project = (title: string) => run<{ projectId: string }>('project.create', { title }).projectId;
  const read = (projectId: string, options: object = {}) => run<ProjectProfile>('project.profile.read', { projectId, ...options });
  const revise = (projectId: string, expectedRevision: number, fields: object = {}, stepId?: string) =>
    run<ProjectProfile>('project.profile.revise', { projectId, expectedRevision, ...fields }, stepId);
  return { core, invoke, run, project, read, revise };
}

function temporaryDirectory(t: TestContext, close: () => void = () => {}) {
  const directory = mkdtempSync(join(tmpdir(), 'sth-m1-profile-'));
  t.after(() => { close(); rmSync(directory, { recursive: true, force: true }); });
  return directory;
}

function setup(t: TestContext) {
  const directory = temporaryDirectory(t, () => db.close());
  const db = openDatabase(directory);
  return { db, directory, ...client(db) };
}

test('unsaved profiles are revision zero, optional resolution is empty, and missing history is explicit', t => {
  const { project, read, revise } = setup(t);
  const projectId = project('北港');
  const initial = { projectId, title: '北港', revision: 0, kind: 'standalone', summary: '' };
  assert.deepEqual(read(projectId), initial);
  assert.deepEqual(read(projectId, { resolveInheritance: true }), { ...initial, parentChain: [] });
  assert.deepEqual(revise(projectId, 0), initial);
  assert.throws(() => read(projectId, { revision: 1 }), problem(404, 'project_profile_revision_not_found'));
  assert.throws(() => read('missing'), problem(404, 'project_not_found'));
  assert.throws(() => revise('missing', 0), problem(404, 'project_not_found'));
  assert.throws(() => revise(projectId, 1, { summary: 'stale' }), problem(409, 'project_profile_revision_conflict'));
});

test('profile revisions preserve exact history, nullable fields, no-ops and optimistic concurrency', t => {
  const { db, project, read, revise } = setup(t);
  const parent = project('母宇宙');
  const projectId = project('子世界');
  const first = revise(projectId, 0, { kind: 'world', slug: 'first-world', parentProjectId: parent,
    summary: '第一世界', styleBible: { aesthetic: '水彩', paletteKeywords: ['暖白'], notes: '' } });
  assert.equal(first.revision, 1);
  assert.equal(typeof first.updatedAt, 'string');
  assert.deepEqual(revise(projectId, 1, { styleBible: { notes: '', paletteKeywords: ['暖白'], aesthetic: '水彩' } }), first);
  assert.deepEqual(revise(projectId, 1), first);
  const second = revise(projectId, 1, { parentProjectId: null, styleBible: null, slug: null, summary: '' });
  assert.equal(second.revision, 2);
  for (const field of ['slug', 'parentProjectId', 'styleBible']) assert.equal(Object.hasOwn(second, field), false);
  assert.deepEqual(read(projectId, { revision: 1 }), first);
  assert.deepEqual(read(projectId), second);
  assert.throws(() => revise(projectId, 1, { summary: 'old' }), problem(409, 'project_profile_revision_conflict'));
  assert.throws(() => read(projectId, { revision: 3 }), problem(404, 'project_profile_revision_not_found'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM library_project_profile_revisions').get()?.n, 2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('inheritance walks root to parent, overrides arrays and blank strings, and records field provenance', t => {
  const { project, read, revise } = setup(t);
  const root = project('母宇宙');
  const middle = project('世界');
  const leaf = project('河谷');
  revise(root, 0, { kind: 'universe', styleBible: { aesthetic: '水彩', paletteKeywords: ['白'], notes: 'root', lightingMood: '柔光' } });
  revise(middle, 0, { kind: 'world', parentProjectId: root, styleBible: { paletteKeywords: ['蓝'], architectureMaterials: ['木'], notes: 'middle' } });
  const own = revise(leaf, 0, { parentProjectId: middle, styleBible: { paletteKeywords: [], notes: '' } });
  const resolved = read(leaf, { resolveInheritance: true });
  assert.deepEqual(resolved.parentChain?.map(item => item.projectId), [root, middle]);
  assert.deepEqual(resolved.resolvedStyleBible, { aesthetic: '水彩', paletteKeywords: [], architectureMaterials: ['木'], notes: '', lightingMood: '柔光' });
  assert.deepEqual(resolved.styleBibleSources?.aesthetic, { inheritedFromProjectId: root, revision: 1 });
  assert.deepEqual(resolved.styleBibleSources?.paletteKeywords, { inheritedFromProjectId: leaf, revision: 1 });
  assert.deepEqual(resolved.styleBibleSources?.architectureMaterials, { inheritedFromProjectId: middle, revision: 1 });
  revise(root, 1, { styleBible: { aesthetic: '素描' } });
  assert.deepEqual(read(leaf), own);
  assert.equal(read(leaf, { revision: 1, resolveInheritance: true }).resolvedStyleBible?.aesthetic, '素描');
  revise(leaf, 1, { styleBible: null });
  assert.deepEqual(read(leaf, { resolveInheritance: true }).resolvedStyleBible?.paletteKeywords, ['蓝']);
  assert.deepEqual(read(leaf, { revision: 1 }).styleBible, own.styleBible);
});

test('project hierarchy rejects self and indirect cycles and checks descendant depth on ancestor moves', t => {
  const { project, read, revise } = setup(t);
  const ids = Array.from({ length: 6 }, (_, index) => project(`world ${index}`));
  for (let index = 1; index <= 4; index++) revise(ids[index], 0, { parentProjectId: ids[index - 1] });
  assert.equal(read(ids[4], { resolveInheritance: true }).parentChain?.length, 4);
  assert.throws(() => revise(ids[0], 0, { parentProjectId: ids[0] }), problem(400, 'project_profile_parent_cycle'));
  assert.throws(() => revise(ids[0], 0, { parentProjectId: ids[4] }), problem(400, 'project_profile_parent_cycle'));
  assert.throws(() => revise(ids[5], 0, { parentProjectId: ids[4] }), problem(400, 'project_profile_depth_exceeded'));
  assert.throws(() => revise(ids[0], 0, { parentProjectId: ids[5] }), problem(400, 'project_profile_depth_exceeded'));
  assert.throws(() => revise(ids[0], 0, { parentProjectId: 'missing' }), problem(404, 'project_not_found'));
  assert.equal(read(ids[0]).revision, 0);
  revise(ids[2], 1, { parentProjectId: null });
  revise(ids[0], 0, { parentProjectId: ids[5] });
  assert.equal(read(ids[1], { resolveInheritance: true }).parentChain?.length, 2);
});

test('profile contracts validate all style fields, image masters, slugs and storable text', t => {
  const { project, read, revise, run } = setup(t);
  const projectId = project('visual');
  const image = run<{ assetId: string }>('asset.import', { contentType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4ZkAAAAASUVORK5CYII=' });
  const audio = run<{ assetId: string }>('asset.import', { contentType: 'audio/wav', data: 'UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==' });
  const bible = { aesthetic: '水彩', eraAndCulture: '近代', paletteKeywords: ['暖白'], lightingMood: '柔光',
    architectureMaterials: ['木'], framingRules: '平视', negativeConstraints: ['粗描边'], masterAssetIds: [image.assetId], notes: '原画' };
  assert.deepEqual(revise(projectId, 0, { styleBible: bible }).styleBible, bible);
  assert.throws(() => revise(projectId, 1, { styleBible: { masterAssetIds: [audio.assetId] } }), problem(400, 'project_profile_asset_kind_mismatch'));
  assert.throws(() => revise(projectId, 1, { styleBible: { masterAssetIds: [image.assetId, 'missing'] } }), problem(404, 'asset_not_found'));
  for (const fields of [
    { extra: true }, { kind: 'game' }, { expectedRevision: -1 }, { slug: 'Bad' }, { slug: 'x'.repeat(65) },
    { styleBible: { unknown: true } }, { styleBible: { aesthetic: [] } }, { styleBible: { masterAssetIds: Array(17).fill(image.assetId) } },
    ...['paletteKeywords', 'architectureMaterials', 'negativeConstraints'].map(key => ({ styleBible: { [key]: Array(17).fill('x') } })),
  ]) assert.throws(() => revise(projectId, 1, fields), invalid);
  assert.throws(() => revise(projectId, 1, { styleBible: { notes: 'bad\0text' } }), problem(400, 'library_invalid_text'));
  assert.equal(read(projectId).revision, 1);
  revise(projectId, 1, { slug: 'shared-slug' });
  const other = project('other');
  assert.throws(() => revise(other, 0, { slug: 'shared-slug' }), problem(409, 'project_profile_slug_conflict'));
  revise(projectId, 2, { slug: null });
  assert.equal(revise(other, 0, { slug: 'shared-slug' }).slug, 'shared-slug');
});

test('profile receipts replay exact results after later edits and roll back all writes when receipt insertion fails', t => {
  const { db, core, invoke, project, read, revise } = setup(t);
  const projectId = project('receipts');
  const input = { projectId, expectedRevision: 0, summary: 'first' };
  const first = invoke('project.profile.revise', input, 'first');
  revise(projectId, 1, { summary: 'second' });
  assert.deepEqual(invoke('project.profile.revise', input, 'first'), { ...first, replayed: true });
  assert.throws(() => invoke('project.profile.revise', { ...input, summary: 'different' }, 'first'), problem(409, 'operation_step_conflict'));
  db.exec(`CREATE TRIGGER reject_profile_receipt BEFORE INSERT ON operation_receipts WHEN NEW.step_id = 'failure'
    BEGIN SELECT RAISE(ABORT, 'receipt unavailable'); END`);
  assert.throws(() => revise(projectId, 2, { summary: 'third' }, 'failure'), /receipt unavailable/);
  assert.equal(read(projectId).summary, 'second');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM library_project_profile_revisions').get()?.n, 2);
  assert.throws(() => core.receipt('profile-test', { operationId: 'project.profile.revise', stepId: 'failure' }), problem(404, 'operation_receipt_not_found'));
  db.exec('DROP TRIGGER reject_profile_receipt');
  assert.equal(revise(projectId, 2, { summary: 'third' }, 'failure').revision, 3);
});

function legacyDatabase(directory: string) {
  const db = new DatabaseSync(join(directory, 'sth.sqlite'));
  db.exec(operationsDDL + workspaceDDL.replace(entitiesDDL, '').replace(sceneEntityPinsDDL, '') + connectionsDDL);
  db.exec('PRAGMA application_id=0x53746831; PRAGMA user_version=4; BEGIN IMMEDIATE');
  migrateDecisions(db);
  db.exec('COMMIT');
  return db;
}

function snapshot(db: DatabaseSync) {
  const schema = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const tables = schema.filter(item => item.type === 'table').map(item => String(item.name));
  return { schema, rows: tables.map(name => ({ name, rows: db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all() })) };
}

function assertPreserved(db: DatabaseSync, original: ReturnType<typeof snapshot>) {
  for (const item of original.schema) assert.deepEqual(db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name = ?').get(item.name), item);
  for (const item of original.rows) assert.deepEqual(db.prepare(`SELECT * FROM "${item.name.replaceAll('"', '""')}"`).all(), item.rows);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 4);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
}

test('a pre-M1 v4 backup snapshot upgrades additively and idempotently without changing any old schema, rows or receipts', async t => {
  const root = temporaryDirectory(t);
  const live = join(root, 'legacy');
  const restore = join(root, 'restored');
  mkdirSync(live);
  mkdirSync(restore);
  const old = legacyDatabase(live);
  let original: ReturnType<typeof snapshot>;
  let saved: ReturnType<Operations['invoke']>;
  const input = { title: 'pre-M1' };
  try {
    const caller = client(old);
    saved = caller.invoke('project.create', input, 'legacy-project');
    const projectId = (saved.result as { projectId: string }).projectId;
    const source = caller.run<{ sourceId: string }>('source.create', { kind: 'setting', title: '资料', body: '旧资料正文' });
    caller.run('diary.create', { title: '旧日记', body: '正文', diaryDate: '2026-12-01', projectId,
      sourcePins: [{ sourceId: source.sourceId, revision: 1, excerpt: '旧资料' }] });
    caller.run('character.create', { name: '旧角色', projectId, entries: [{ label: '备注', blocks: [{ type: 'text', text: '不变' }] }] });
    old.exec(`CREATE TABLE user_extension (id TEXT PRIMARY KEY, payload BLOB) STRICT;
      INSERT INTO user_extension VALUES ('keep', x'00ff80');
      INSERT INTO connections VALUES ('old-connection', '助手', 'keep-token-digest', 'before', NULL);
      INSERT INTO story_scenes (scene_id) VALUES ('old-scene');
      INSERT INTO story_scene_revisions (scene_id, revision, title, title_key) VALUES ('old-scene', 1, '旧场景', '旧场景')`);
    assert.equal(old.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('entities', 'library_project_profiles', 'story_scene_entity_pins')").get(), undefined);
    original = snapshot(old);
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/backup.ts', import.meta.url)), join(restore, 'sth.sqlite')],
      { env: { ...process.env, STH_DATA_DIR: live }, windowsHide: true });
  } finally { old.close(); }
  for (let attempt = 0; attempt < 2; attempt++) {
    const db = openDatabase(restore);
    try {
      assertPreserved(db, original!);
      assert.deepEqual(client(db).invoke('project.create', input, 'legacy-project'), { ...saved!, replayed: true });
      for (const table of ['library_project_profile_schema', 'entities_schema', 'story_scene_entity_pins_schema']) {
        assert.equal(db.prepare(`SELECT version FROM ${table} WHERE singleton = 1`).get()?.version, 1);
      }
    } finally { db.close(); }
  }
  const db = openDatabase(restore);
  try {
    const caller = client(db);
    const scene = caller.run<object>('scene.read', { sceneId: 'old-scene' });
    assert.equal(Object.hasOwn(scene, 'entities'), false);
    assert.equal(caller.revise((saved!.result as { projectId: string }).projectId, 0, { summary: 'upgraded' }).revision, 1);
    assert.equal(caller.run<{ revision: number }>('entity.create', { name: '地点', kind: 'location' }).revision, 1);
  } finally { db.close(); }
});

test('M1 migrations require startup transactions and reject unknown versions without changing user data', t => {
  const memory = new DatabaseSync(':memory:');
  try {
    for (const migrate of [migrateProjectProfiles, migrateEntities, migrateSceneEntityPins]) assert.throws(() => migrate(memory), /startup transaction/);
  } finally { memory.close(); }
  for (const table of ['library_project_profile_schema', 'entities_schema', 'story_scene_entity_pins_schema']) {
    const directory = temporaryDirectory(t);
    const db = openDatabase(directory);
    client(db).project('keep');
    db.exec(`UPDATE ${table} SET version = 99`);
    const original = snapshot(db);
    db.close();
    assert.throws(() => openDatabase(directory), /Unsupported/);
    const check = new DatabaseSync(join(directory, 'sth.sqlite'), { readOnly: true });
    try { assert.deepEqual(snapshot(check), original); } finally { check.close(); }
  }
});

test('M1 foreign key or late DDL failures roll back every new table and singleton', t => {
  for (const mode of ['foreign-key', 'late-ddl']) {
    const directory = temporaryDirectory(t);
    const old = legacyDatabase(directory);
    old.exec("INSERT INTO library_projects VALUES ('keep', 'untouched')");
    if (mode === 'foreign-key') old.exec("PRAGMA foreign_keys=OFF; INSERT INTO library_characters VALUES ('orphan', 'missing')");
    else old.exec('CREATE TABLE story_scene_entity_pins (scene_id TEXT PRIMARY KEY) STRICT');
    const original = snapshot(old);
    old.close();
    assert.throws(() => openDatabase(directory), mode === 'foreign-key' ? /Foreign key check failed/ : /entity_id/);
    const check = new DatabaseSync(join(directory, 'sth.sqlite'), { readOnly: true });
    try {
      assert.deepEqual(snapshot(check), original);
      assert.equal(check.prepare('PRAGMA user_version').get()?.user_version, 4);
    } finally { check.close(); }
  }
});
