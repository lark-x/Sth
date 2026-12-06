import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Static } from '@sinclair/typebox';
import { Operations } from '../src/core/index.ts';
import { openDatabase } from '../src/database.ts';
import type { Entity, EntityBlock, EntityReference, Relation, entityBacklink } from '../src/entities/contracts.ts';
import type { ProjectProfile } from '../src/library/project-profile.ts';
import type { Scene } from '../src/story/contracts.ts';
import { workspaceOperations, workspaceResourcePaths } from '../src/workspace.ts';

type List<T> = { items: T[] };
type Backlink = Static<typeof entityBacklink>;
const problem = (statusCode: number, code: string) => ({ name: 'OperationError', statusCode, code });
const invalid = problem(400, 'operation_invalid_input');

function client(db: ReturnType<typeof openDatabase>, namespace = 'entity-test') {
  const core = new Operations(db, workspaceOperations);
  const invoke = (operationId: string, input: object, stepId: string = randomUUID()) => core.invoke(namespace, { operationId, input, stepId });
  const run = <T>(operationId: string, input: object, stepId?: string) => invoke(operationId, input, stepId).result as T;
  const create = (fields: object = {}, stepId?: string) => run<Entity>('entity.create', { name: '渡口', kind: 'location', ...fields }, stepId);
  const read = (entityId: string, revision?: number) => run<Entity>('entity.read', { entityId, ...(revision === undefined ? {} : { revision }) });
  const revise = (entity: Entity, fields: object, stepId?: string) => run<Entity>('entity.revise', { entityId: entity.entityId, expectedRevision: entity.revision, ...fields }, stepId);
  const list = (fields: object = {}) => run<List<Entity>>('entity.list', fields).items;
  const project = (title: string) => run<{ projectId: string }>('project.create', { title }).projectId;
  const backlinks = (fields: object) => run<List<Backlink>>('entity.backlinks', fields).items;
  return { core, invoke, run, create, read, revise, list, project, backlinks };
}

function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'sth-m1-entities-'));
  const db = openDatabase(directory);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  return { directory, db, ...client(db) };
}

test('entities register synchronous strict operations and versioned result links in the workspace catalog', t => {
  const { core, create, read, revise } = setup(t);
  assert(workspaceResourcePaths.includes('entities'));
  assert.deepEqual(core.catalog().operations.filter(op => op.id.startsWith('entity.')).map(op => op.id), [
    'entity.create', 'entity.read', 'entity.list', 'entity.revise', 'entity.relation.add', 'entity.relation.remove', 'entity.relation.list', 'entity.backlinks',
  ]);
  for (const op of core.catalog().operations.filter(op => op.id.startsWith('entity.'))) {
    assert.equal(op.inputSchema.additionalProperties, false);
    assert.equal(op.outputSchema.additionalProperties, false);
  }
  const first = create({ name: ' North Harbor ', summary: '港口' });
  assert.equal(first.name, 'North Harbor');
  assert.equal(first.href, `/entities/${first.entityId}`);
  assert.deepEqual(read(first.entityId), first);
  assert.deepEqual(revise(first, {}), first);
  const second = revise(first, { name: 'South Harbor', kind: 'world', slug: 'south', summary: '' });
  assert.equal(second.revision, 2);
  assert.deepEqual(read(first.entityId, 1), { ...first, href: `${first.href}?revision=1` });
  assert.equal(read(first.entityId, 2).slug, 'south');
  assert.equal(read(first.entityId, 2).kind, 'world');
  assert.equal(read(first.entityId, 2).href, `${first.href}?revision=2`);
  assert.throws(() => revise(first, { name: 'stale' }), problem(409, 'entity_revision_conflict'));
  assert.throws(() => read(first.entityId, 3), problem(404, 'entity_revision_not_found'));
  assert.throws(() => read('missing'), problem(404, 'entity_not_found'));
  assert.deepEqual(core.catalog().operations.find(op => op.id === 'entity.read')?.interaction,
    { resultLink: { hrefField: 'href', labelField: 'name', revisionField: 'revision' } });
});

test('entity slugs are unique per project and across personal entities with nullable clears and immutable assignment', t => {
  const { db, create, revise, project, read } = setup(t);
  const projectId = project('A');
  const otherId = project('B');
  const personal = create({ slug: 'harbor' });
  const assigned = create({ projectId, slug: 'harbor' });
  create({ projectId: otherId, slug: 'harbor' });
  assert.throws(() => create({ slug: 'harbor' }), problem(409, 'entity_slug_conflict'));
  assert.throws(() => create({ projectId, slug: 'harbor' }), problem(409, 'entity_slug_conflict'));
  assert.throws(() => create({ projectId: 'missing' }), problem(404, 'project_not_found'));
  const noSlug = create({ projectId });
  assert.throws(() => revise(noSlug, { slug: 'harbor' }), problem(409, 'entity_slug_conflict'));
  assert.throws(() => revise(personal, { projectId }), invalid);
  const cleared = revise(assigned, { slug: null });
  assert.equal(Object.hasOwn(cleared, 'slug'), false);
  assert.equal(revise(noSlug, { slug: 'harbor' }).slug, 'harbor');
  assert.equal(read(assigned.entityId, 1).slug, 'harbor');
  assert.throws(() => db.prepare('INSERT INTO entities (entity_id, kind, slug) VALUES (?, ?, ?)').run('raw-duplicate', 'item', 'harbor'), /UNIQUE/);
});

test('entity hierarchy rejects cycles and foreign project parents, permits personal parents and preserves historical parents', t => {
  const { create, revise, project, read } = setup(t);
  const projectId = project('first');
  const other = project('other');
  const personal = create({ name: 'Shared', kind: 'world' });
  const root = create({ projectId, parentEntityId: personal.entityId });
  const child = create({ projectId, parentEntityId: root.entityId });
  assert.throws(() => revise(root, { parentEntityId: root.entityId }), problem(400, 'entity_parent_cycle'));
  assert.throws(() => revise(root, { parentEntityId: child.entityId }), problem(400, 'entity_parent_cycle'));
  assert.throws(() => create({ projectId: other, parentEntityId: root.entityId }), problem(409, 'entity_parent_project_mismatch'));
  assert.throws(() => create({ parentEntityId: root.entityId }), problem(409, 'entity_parent_project_mismatch'));
  assert.throws(() => revise(personal, { parentEntityId: child.entityId }), problem(409, 'entity_parent_project_mismatch'));
  assert.throws(() => revise(root, { parentEntityId: 'missing' }), problem(404, 'entity_not_found'));
  const unparented = revise(child, { parentEntityId: null });
  assert.equal(Object.hasOwn(unparented, 'parentEntityId'), false);
  assert.equal(read(child.entityId, 1).parentEntityId, root.entityId);
  assert.equal(revise(root, { parentEntityId: child.entityId }).parentEntityId, child.entityId);
});

test('entity list combines nullable assignment and parent filters, exact normalized name, substring query, kind, slug and pagination', t => {
  const { create, project, list } = setup(t);
  const projectId = project('A');
  const root = create({ kind: 'world', name: 'Root', slug: 'root' });
  const expected = create({ projectId, name: 'NORTH harbor', slug: 'north', parentEntityId: root.entityId });
  create({ projectId, kind: 'item', name: 'North lantern' });
  create({ name: 'NORTH harbor' });
  assert.deepEqual(list({ projectId, kind: 'location', parentEntityId: root.entityId, slug: 'north', name: ' north HARBOR ' }), [expected]);
  assert.equal(list({ projectId: null }).length, 2);
  assert.equal(list({ parentEntityId: null }).length, 3);
  assert.equal(list({ query: 'NoRtH' }).length, 3);
  assert.equal(list({ query: '%' }).length, 0);
  assert.equal(list({ name: 'north' }).length, 0);
  const all = list();
  assert.deepEqual(list({ limit: 2, offset: 1 }), all.slice(1, 3));
  assert.deepEqual(list({ offset: 999 }), []);
  assert.deepEqual(all.map(item => item.entityId), all.map(item => item.entityId).sort());
});

test('entity attributes are a strict flat bounded map and survive clear, no-op and historical reads', t => {
  const { create, revise, read } = setup(t);
  const attributes = { culture: '渡口', population: 2.5, inhabited: true, 'flora.native': ['杉', '苔'], 'map-x': -2, camelCase: false };
  const first = create({ attributes });
  assert.deepEqual(first.attributes, attributes);
  assert.deepEqual(revise(first, { attributes: { ...attributes } }), first);
  const second = revise(first, { attributes: null });
  assert.equal(Object.hasOwn(second, 'attributes'), false);
  assert.deepEqual(read(first.entityId, 1).attributes, attributes);
  assert.deepEqual(revise(second, { attributes: {} }).attributes, {});
  for (const value of [{ nested: {} }, { key: null }, { key: [1] }, { '0key': true }, { 'bad key': true }, { ['a'.repeat(65)]: 'x' },
    Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`key${index}`, index]))]) {
    assert.throws(() => create({ attributes: value }), invalid);
  }
  assert.throws(() => create({ attributes: { key: Infinity } }), invalid);
  assert.throws(() => create({ attributes: { key: 'bad\0text' } }), problem(400, 'library_invalid_text'));
  for (const fields of [{ extra: true }, { name: '' }, { kind: 'character' }, { slug: 'Bad' }, { slug: 'a/b' }]) {
    assert.throws(() => create(fields), invalid);
  }
});

test('entity entries preserve ordered mixed media, role, export policy and IDs across edits, carry-forward and clears', t => {
  const { db, create, revise, read, run } = setup(t);
  const image = run<{ assetId: string }>('asset.import', { contentType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4ZkAAAAASUVORK5CYII=' });
  const audio = run<{ assetId: string }>('asset.import', { contentType: 'audio/wav', data: 'UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==' });
  const blocks: EntityBlock[] = [{ type: 'text', text: '画与声音' }, { type: 'image', assetId: image.assetId }, { type: 'audio', assetId: audio.assetId }];
  const first = create({ entries: [{ label: '母图', role: 'visual_ref', exportPolicy: 'include', blocks },
    { entryId: 'empty', label: '', blocks: [] }, { label: '草稿', role: 'wip', exportPolicy: 'exclude', blocks: [] }] });
  assert.deepEqual(first.entries[0].blocks, blocks);
  assert.equal(first.entries[0].role, 'visual_ref');
  assert.equal(first.entries[0].exportPolicy, 'include');
  assert.deepEqual(first.entries[1], { entryId: 'empty', label: '', blocks: [] });
  const second = revise(first, { entries: [first.entries[2], first.entries[1], { ...first.entries[0], label: '原画', role: 'appearance_spec' }] });
  assert.deepEqual(second.entries.map(entry => entry.entryId), [first.entries[2].entryId, 'empty', first.entries[0].entryId]);
  const carried = revise(second, { summary: 'new summary' });
  assert.deepEqual(carried.entries, second.entries);
  assert.deepEqual(revise(carried, { entries: carried.entries }), carried);
  assert.deepEqual(revise(carried, { entries: [] }).entries, []);
  assert.deepEqual(read(first.entityId, 1).entries, first.entries);
  for (const role of ['note', 'appearance_spec', 'visual_ref', 'voice_ref', 'dialogue_hook', 'behavior_routine', 'canon_rule', 'wip']) {
    assert.equal(create({ entries: [{ label: 'x', role, blocks: [] }] }).entries[0].role, role);
  }
  assert.throws(() => create({ entries: [{ label: 'x', role: 'invalid', blocks: [] }] }), invalid);
  assert.throws(() => create({ entries: [{ label: 'x', exportPolicy: 'auto', blocks: [] }] }), invalid);
  assert.throws(() => create({ entries: [{ label: 'x', blocks: [{ type: 'image', assetId: audio.assetId }] }] }), problem(400, 'entity_asset_kind_mismatch'));
  assert.throws(() => create({ entries: [{ label: 'x', blocks: [{ type: 'audio', assetId: 'missing' }] }] }), problem(404, 'asset_not_found'));
  assert.throws(() => create({ entries: [first.entries[1], first.entries[1]] }), problem(400, 'entity_duplicate_entry_id'));
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('all seven entity reference kinds pin exact revisions with validated excerpts and paginated historical backlinks', t => {
  const { db, run, create, revise, backlinks } = setup(t);
  const target = create({ summary: '目标实体', entries: [{ label: 'x', blocks: [{ type: 'text', text: '实体正文' }] }] });
  const source = run<{ sourceId: string }>('source.create', { kind: 'setting', title: 'Source', body: '旧资料正文' });
  const character = run<{ characterId: string }>('character.create', { name: 'Lin', persona: '角色正文' });
  const diary = run<{ noteId: string }>('diary.create', { title: 'Diary', body: '日记正文', diaryDate: '2026-12-01' });
  const scene = run<Scene>('scene.create', { title: '场景正文' });
  const draft = run<{ draftId: string }>('draft.create', { sceneId: scene.sceneId, sceneRevision: 1, title: 'Draft', body: '稿件正文' });
  const judgment = run<{ judgmentId: string }>('judgment.create', { title: 'Judgment', statement: '判断正文' });
  const reference = (kind: EntityReference['kind'], id: string, excerpt: string): EntityReference => ({ type: 'reference', kind, id, revision: 1, excerpt });
  const blocks = [reference('source', source.sourceId, '旧资料'), reference('character', character.characterId, '角色'),
    reference('diary', diary.noteId, '日记'), reference('scene', scene.sceneId, '场景'), reference('draft', draft.draftId, '稿件'),
    reference('judgment', judgment.judgmentId, '判断'), reference('entity', target.entityId, '实体正文')];
  const owner = create({ entries: [{ entryId: 'refs', label: 'Links', role: 'canon_rule', blocks }] });
  assert.deepEqual(owner.entries[0].blocks, blocks);
  for (const [index, block] of blocks.entries()) {
    const hits = backlinks({ kind: block.kind, id: block.id, revision: 1 });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].entityId, owner.entityId);
    assert.equal(hits[0].blockIndex, index);
    assert.equal(hits[0].href, `${owner.href}?revision=1`);
    assert.deepEqual(hits[0].reference, block);
  }
  run('source.revise', { sourceId: source.sourceId, expectedRevision: 1, body: '新资料正文' });
  const newRef: EntityReference = { ...blocks[0], revision: 2, excerpt: '新资料' };
  const second = revise(owner, { entries: [{ ...owner.entries[0], blocks: [newRef, newRef] }] });
  const lookup = { kind: 'source', id: source.sourceId };
  const hits = backlinks(lookup);
  assert.deepEqual(hits.map(hit => [hit.revision, hit.blockIndex]), [[2, 0], [2, 1], [1, 0]]);
  assert.deepEqual(backlinks({ ...lookup, limit: 1, offset: 1 }), hits.slice(1, 2));
  assert.deepEqual(backlinks({ ...lookup, revision: 1, currentOnly: true }), []);
  assert.equal(backlinks({ ...lookup, currentOnly: true }).length, 2);
  const withBlock = (block: object) => revise(second, { entries: [{ label: 'bad', blocks: [block] }] });
  assert.throws(() => withBlock({ ...newRef, excerpt: '旧资料' }), problem(400, 'source_excerpt_mismatch'));
  assert.throws(() => withBlock({ ...blocks[6], excerpt: 'absent' }), problem(400, 'entity_reference_excerpt_mismatch'));
  assert.throws(() => withBlock({ ...blocks[6], revision: 99 }), problem(404, 'entity_revision_not_found'));
  assert.throws(() => withBlock({ ...blocks[6], range: { start: 0, end: 2 } }), problem(400, 'entity_reference_range_unsupported'));
  assert.throws(() => withBlock({ ...blocks[4], excerpt: 'absent' }), problem(400, 'character_reference_excerpt_mismatch'));
  assert.throws(() => withBlock({ ...blocks[3], revision: 99 }), problem(404, 'scene_revision_not_found'));
  assert.throws(() => backlinks({ kind: 'entity', id: 'missing' }), problem(404, 'entity_not_found'));
  const ranged = create({ entries: [{ label: 'exact', blocks: [{ ...newRef, range: { start: 0, end: 3 } }] }] });
  assert.deepEqual((ranged.entries[0].blocks[0] as EntityReference).range, { start: 0, end: 3 });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('relations enforce optimistic revisions, directed uniqueness, no self edges, filtering, removal and receipt replay', t => {
  const { db, create, run, invoke, read } = setup(t);
  const from = create({ name: 'From' });
  const to = create({ name: 'To' });
  const input = { fromEntityId: from.entityId, toEntityId: to.entityId, relation: 'located_in', expectedRevision: 1, note: 'inside' };
  const created = invoke('entity.relation.add', input, 'relation-create');
  const result = created.result as { entity: Entity; relation: Relation };
  assert.equal(result.entity.revision, 2);
  assert.equal(result.relation.note, 'inside');
  assert.deepEqual(invoke('entity.relation.add', input, 'relation-create'), { ...created, replayed: true });
  assert.throws(() => run('entity.relation.add', input), problem(409, 'entity_revision_conflict'));
  assert.deepEqual(run('entity.relation.add', { ...input, expectedRevision: 2 }), result);
  assert.throws(() => run('entity.relation.add', { ...input, expectedRevision: 2, note: 'other' }), problem(409, 'entity_relation_conflict'));
  assert.throws(() => run('entity.relation.add', { ...input, expectedRevision: 2, toEntityId: from.entityId }), problem(400, 'entity_self_relation'));
  assert.throws(() => run('entity.relation.add', { ...input, expectedRevision: 2, toEntityId: 'missing' }), problem(404, 'entity_not_found'));
  const list = (entityId: string, fields: object = {}) => run<List<Relation>>('entity.relation.list', { entityId, ...fields }).items;
  assert.deepEqual(list(from.entityId, { direction: 'outgoing' }), [result.relation]);
  assert.deepEqual(list(to.entityId, { direction: 'incoming' }), [result.relation]);
  assert.deepEqual(list(from.entityId, { direction: 'incoming' }), []);
  assert.deepEqual(list(from.entityId, { relation: 'uses' }), []);
  let version = 2;
  for (const relation of ['adjacent_to', 'belongs_to', 'uses', 'produces', 'opposes', 'related_to']) {
    const added = run<{ entity: Entity }>('entity.relation.add', { ...input, expectedRevision: version, relation });
    assert.equal(added.entity.revision, ++version);
  }
  const all = list(from.entityId);
  assert.deepEqual(list(from.entityId, { limit: 2, offset: 1 }), all.slice(1, 3));
  const { note, ...remove } = { ...input, expectedRevision: version };
  const removed = run<{ removed: boolean; entity: Entity }>('entity.relation.remove', remove, 'relation-remove');
  assert.equal(removed.removed, true);
  assert.equal(removed.entity.revision, version + 1);
  assert.equal(read(to.entityId).revision, 1);
  assert.deepEqual(run('entity.relation.remove', remove, 'relation-remove'), removed);
  assert.deepEqual(run('entity.relation.remove', { ...remove, expectedRevision: version + 1 }), { entity: removed.entity, removed: false });
  assert.throws(() => run('entity.relation.remove', remove), problem(409, 'entity_revision_conflict'));
  assert.deepEqual(list(from.entityId, { relation: 'located_in' }), []);
  assert.throws(() => db.prepare('INSERT INTO entity_relations VALUES (?, ?, ?, ?, NULL, ?)').run('self', from.entityId, from.entityId, 'uses', 'now'), /CHECK/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('scene pins use exact entity versions, deduplicate identical pins, carry forward, clear and preserve empty legacy reads', t => {
  const { db, create, revise, run } = setup(t);
  const entity = create({ slug: 'north' });
  const pin = { entityId: entity.entityId, revision: 1, role: 'location' };
  const scene = run<Scene>('scene.create', { title: '渡船', place: '自由地点文本', entities: [pin, pin] });
  const linked = { ...pin, name: entity.name, kind: entity.kind, slug: 'north', href: `${entity.href}?revision=1` };
  assert.deepEqual(scene.entities, [linked]);
  assert.equal(scene.place, '自由地点文本');
  assert.deepEqual(run('scene.revise', { sceneId: scene.sceneId, expectedRevision: 1, entities: [pin, pin] }), scene);
  revise(entity, { name: '新渡口', slug: 'south', kind: 'world' });
  const carried = run<Scene>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 1, title: '新标题' });
  assert.deepEqual(carried.entities, [linked]);
  const cleared = run<Scene>('scene.revise', { sceneId: scene.sceneId, expectedRevision: 2, entities: [] });
  assert.equal(Object.hasOwn(cleared, 'entities'), false);
  assert.deepEqual(run<Scene>('scene.read', { sceneId: scene.sceneId, revision: 1 }).entities, [linked]);
  const empty = run<Scene>('scene.create', { title: '原行为' });
  assert.deepEqual(empty, { sceneId: empty.sceneId, revision: 1, title: '原行为', href: `/scenes/${empty.sceneId}`, characters: [], sources: [] });
  assert.deepEqual(run('scene.revise', { sceneId: empty.sceneId, expectedRevision: 1, entities: [] }), empty);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('chapter creation, adoption, branches and continuation scenes retain entity pins', t => {
  const { create, project, run } = setup(t);
  const projectId = project('World');
  const entity = create({ projectId });
  const entities = [{ entityId: entity.entityId, revision: 1 }];
  const chapter = run<{ chapterId: string }>('chapter.create', { projectId, title: 'Chapter' });
  const scene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: 'Scene', entities });
  assert.equal(scene.entities?.length, 1);
  assert.equal(Object.hasOwn(scene.entities![0], 'role'), false);
  const draft = run<{ draftId: string }>('draft.create', { sceneId: scene.sceneId, sceneRevision: 1, title: 'Draft', body: 'Text' });
  const adopted = run<Scene>('scene.adopt', { sceneId: scene.sceneId, expectedRevision: 1, draftId: draft.draftId, draftRevision: 1 });
  assert.deepEqual(adopted.entities, scene.entities);
  const branch = run<Scene>('scene.branch', { sceneId: scene.sceneId, revision: 2, divergence: '另一种可能', branchName: 'IF' });
  assert.deepEqual(branch.entities, scene.entities);
  const continued = run<Scene>('scene.create', { branchId: branch.sceneId, title: 'Continuation', entities });
  assert.deepEqual(continued.entities, scene.entities);
});

test('invalid scene entity pins and failed chapter placements roll back scenes, revisions, pins and receipts', t => {
  const { db, create, run, project, core } = setup(t);
  const entity = create();
  const pins = [{ entityId: entity.entityId, revision: 1, role: 'prop' }];
  for (const [entities, expected] of [
    [[{ entityId: 'missing', revision: 1 }], problem(404, 'entity_not_found')],
    [[{ entityId: entity.entityId, revision: 99 }], problem(404, 'entity_revision_not_found')],
    [[...pins, { ...pins[0], role: 'featured' }], problem(400, 'scene_duplicate_entity')],
    [[{ ...pins[0], role: 'unknown' }], invalid], [Array(33).fill(pins[0]), invalid],
  ] as const) assert.throws(() => run('scene.create', { title: 'Bad', entities }), expected);
  assert.deepEqual(run('scene.list', {}), { items: [] });
  const projectId = project('World');
  const chapter = run<{ chapterId: string }>('chapter.create', { projectId, title: 'Chapter' });
  const input = { chapterId: chapter.chapterId, title: 'Retry', entities: pins };
  db.exec(`CREATE TRIGGER reject_entity_placement BEFORE INSERT ON story_chapter_scenes BEGIN SELECT RAISE(ABORT, 'placement failed'); END`);
  assert.throws(() => run('chapter.scene.create', input, 'chapter-retry'), /placement failed/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM story_scene_entity_pins').get()?.n, 0);
  assert.equal(run<{ revision: number }>('chapter.read', { chapterId: chapter.chapterId }).revision, 1);
  assert.throws(() => core.receipt('entity-test', { operationId: 'chapter.scene.create', stepId: 'chapter-retry' }), problem(404, 'operation_receipt_not_found'));
  db.exec('DROP TRIGGER reject_entity_placement');
  const created = run<Scene>('chapter.scene.create', input, 'chapter-retry');
  assert.deepEqual(run('chapter.scene.create', input, 'chapter-retry'), created);
  assert.throws(() => run('scene.revise', { sceneId: created.sceneId, expectedRevision: 1, entities: [{ entityId: entity.entityId, revision: 99 }] }), problem(404, 'entity_revision_not_found'));
  assert.deepEqual(run('scene.read', { sceneId: created.sceneId }), created);
});

test('entity content and relationship writes roll back together with receipts and retry without duplicate entries or edges', t => {
  const { db, create, run, invoke, list, read, backlinks, core } = setup(t);
  const target = create();
  const reference = { type: 'reference', kind: 'entity', id: target.entityId, revision: 1 };
  const input = { name: 'Owner', kind: 'concept', entries: [{ label: 'ref', blocks: [reference] }] };
  db.exec(`CREATE TRIGGER reject_entity_receipt BEFORE INSERT ON operation_receipts WHEN NEW.step_id = 'create-retry'
    BEGIN SELECT RAISE(ABORT, 'receipt failed'); END`);
  assert.throws(() => invoke('entity.create', input, 'create-retry'), /receipt failed/);
  assert.equal(list().length, 1);
  assert.deepEqual(backlinks({ kind: 'entity', id: target.entityId }), []);
  assert.throws(() => core.receipt('entity-test', { operationId: 'entity.create', stepId: 'create-retry' }), problem(404, 'operation_receipt_not_found'));
  db.exec('DROP TRIGGER reject_entity_receipt');
  const created = invoke('entity.create', input, 'create-retry');
  assert.deepEqual(invoke('entity.create', input, 'create-retry'), { ...created, replayed: true });
  const owner = created.result as Entity;
  db.exec(`CREATE TRIGGER reject_relation_receipt BEFORE INSERT ON operation_receipts WHEN NEW.operation_id = 'entity.relation.add'
    BEGIN SELECT RAISE(ABORT, 'relation receipt failed'); END`);
  const relation = { fromEntityId: owner.entityId, toEntityId: target.entityId, relation: 'related_to', expectedRevision: 1 };
  assert.throws(() => run('entity.relation.add', relation, 'edge-retry'), /relation receipt failed/);
  assert.deepEqual(read(owner.entityId), owner);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entity_relations').get()?.n, 0);
  assert.equal(backlinks({ kind: 'entity', id: target.entityId }).length, 1);
  db.exec('DROP TRIGGER reject_relation_receipt');
  assert.equal(run<{ entity: Entity }>('entity.relation.add', relation, 'edge-retry').entity.revision, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entity_relations').get()?.n, 1);
});

test('independent database connections reject stale entity and profile writes and retain durable receipts', t => {
  const { directory, create, project, run, invoke, read } = setup(t);
  const entity = create();
  const projectId = project('Concurrency');
  run('project.profile.revise', { projectId, expectedRevision: 0, summary: 'initial' });
  const secondDb = openDatabase(directory);
  try {
    const second = client(secondDb, 'other-client');
    const old = second.read(entity.entityId);
    second.run('project.profile.read', { projectId });
    const input = { entityId: entity.entityId, expectedRevision: 1, summary: 'winner' };
    const winner = invoke('entity.revise', input, 'winner');
    assert.throws(() => second.revise(old, { summary: 'loser' }), problem(409, 'entity_revision_conflict'));
    run('project.profile.revise', { projectId, expectedRevision: 1, summary: 'winner' });
    assert.throws(() => second.run('project.profile.revise', { projectId, expectedRevision: 1, summary: 'loser' }), problem(409, 'project_profile_revision_conflict'));
    assert.equal(read(entity.entityId).summary, 'winner');
    assert.deepEqual(client(secondDb).invoke('entity.revise', input, 'winner'), { ...winner, replayed: true });
  } finally { secondDb.close(); }
});

test('backup and reopen preserve M1 profiles, entity history, mixed entries, relations, scene pins and exact receipts', async t => {
  const { directory, create, revise, project, run, invoke } = setup(t);
  const projectId = project('Backup');
  const profile = run<ProjectProfile>('project.profile.revise', { projectId, expectedRevision: 0, kind: 'world', styleBible: { aesthetic: 'Watercolor' } });
  const target = create({ projectId, slug: 'harbor', attributes: { open: true }, entries: [{ label: 'WIP', role: 'wip', exportPolicy: 'exclude', blocks: [{ type: 'text', text: 'old' }] }] });
  const other = create({ projectId, kind: 'item' });
  const relation = run<{ entity: Entity; relation: Relation }>('entity.relation.add', { fromEntityId: target.entityId, toEntityId: other.entityId, relation: 'uses', expectedRevision: 1 });
  revise(relation.entity, { name: 'New name', attributes: { open: false } });
  const input = { title: 'Pinned', entities: [{ entityId: target.entityId, revision: 1, role: 'location' }] };
  const saved = invoke('scene.create', input, 'backup-scene');
  const restore = join(directory, 'restored');
  mkdirSync(restore);
  await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/backup.ts', import.meta.url)), join(restore, 'sth.sqlite')],
    { env: { ...process.env, STH_DATA_DIR: directory }, windowsHide: true });
  const db = openDatabase(restore);
  try {
    const caller = client(db);
    assert.deepEqual(caller.run('project.profile.read', { projectId }), profile);
    assert.deepEqual(caller.read(target.entityId, 1), { ...target, href: `${target.href}?revision=1` });
    assert.equal(caller.read(target.entityId).revision, 3);
    assert.deepEqual(caller.run('entity.relation.list', { entityId: target.entityId }), { items: [relation.relation] });
    assert.deepEqual(caller.invoke('scene.create', input, 'backup-scene'), { ...saved, replayed: true });
    assert.deepEqual(caller.run('scene.read', { sceneId: (saved.result as Scene).sceneId }), saved.result);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 4);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});
