import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Static } from '@sinclair/typebox';
import { readAssetBinary } from '../src/assets/index.ts';
import { connectionsDDL } from '../src/connections.ts';
import { Operations, operationsDDL } from '../src/core/operations.ts';
import { openDatabase } from '../src/database.ts';
import type { Entity, Relation } from '../src/entities/contracts.ts';
import { migrateEntities } from '../src/entities/schema.ts';
import { migrateCharacterEntryMeta } from '../src/library/character-entry-meta.ts';
import type { character, CharacterEntry } from '../src/library/character-contracts.ts';
import { migrateProjectProfiles, type ProjectProfile } from '../src/library/project-profile.ts';
import { migrateDecisions } from '../src/story/decision-schema.ts';
import { migrateSceneEntityPins } from '../src/story/entity-pins.ts';
import { migrateStoryFacts } from '../src/story/fact-schema.ts';
import type { Draft, Scene } from '../src/story/contracts.ts';
import type { Decision, Question } from '../src/story/decision-contracts.ts';
import type { StoryFact } from '../src/story/fact-contracts.ts';
import { migrateStudio, studioDDL, studioSchemaVersion } from '../src/studio/schema.ts';
import { appendMessage, createThread, getOrCreateDefaultThread, listThreads, readThread, updateThread } from '../src/studio/storage.ts';
import { buildStudioSystemPrompt, executeStudioTool, STUDIO_TOOL_DEFINITIONS,
  type StudioImageRequest, type StudioToolContext } from '../src/studio/tools.ts';
import { workspaceDDL, workspaceOperations, workspaceSchemaVersion } from '../src/workspace.ts';

type Character = Static<typeof character>;
type Written = { chapter: { chapterId: string }; scene: Scene; draft: Draft };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=', 'base64');
const problem = (code: string) => ({ name: 'OperationError', code });
function temp(t: TestContext, close = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'sth-studio-test-'));
  t.after(() => {
    close();
    assert(resolve(root).startsWith(resolve(tmpdir()) + sep));
    assert(root.includes('sth-studio-test-'));
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
function client(db: DatabaseSync) {
  const operations = new Operations(db, workspaceOperations);
  const run = <T>(operationId: string, input: object): T => operations.invoke('studio-test', { operationId, input, stepId: randomUUID() }).result as T;
  return { operations, run };
}
function setup(t: TestContext) {
  const directory = temp(t, () => db.close());
  const db = openDatabase(directory);
  const { operations, run } = client(db);
  const projectId = run<{ projectId: string }>('project.create', { title: '暮潮港' }).projectId;
  const ctx: StudioToolContext = { db, operations, projectId };
  const tool = (name: string, args: object = {}, signal = new AbortController().signal) => executeStudioTool(ctx, name, JSON.stringify(args), signal);
  const result = async <T>(name: string, args: object = {}): Promise<T> => (await tool(name, args)).result as T;
  return { db, directory, projectId, ctx, operations, run, tool, result };
}
async function backupTo(directory: string, target: string) {
  await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/backup.ts', import.meta.url)), target],
    { env: { ...process.env, STH_DATA_DIR: directory }, windowsHide: true });
}
function snapshot(db: DatabaseSync) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'studio_%' ORDER BY name").all();
  return tables.map(row => ({ name: row.name, rows: db.prepare(`SELECT * FROM "${String(row.name).replaceAll('"', '""')}"`).all() }));
}

test('pre-Studio v4 migrates additively and idempotently, and old/new backups restore', async t => {
  const root = temp(t);
  const live = join(root, 'live');
  const oldRestore = join(root, 'old-restore');
  const newRestore = join(root, 'new-restore');
  for (const path of [live, oldRestore, newRestore]) mkdirSync(path);
  const legacy = new DatabaseSync(join(live, 'sth.sqlite'));
  legacy.exec(`PRAGMA foreign_keys=ON; BEGIN IMMEDIATE; ${operationsDDL}${workspaceDDL}${connectionsDDL}
    PRAGMA application_id=${0x53746831}; PRAGMA user_version=4;`);
  migrateDecisions(legacy); migrateProjectProfiles(legacy); migrateEntities(legacy);
  migrateSceneEntityPins(legacy); migrateCharacterEntryMeta(legacy); migrateStoryFacts(legacy);
  legacy.exec('COMMIT');
  const original = client(legacy);
  const project = original.run<{ projectId: string }>('project.create', { title: '旧作品' });
  const character = original.run<Character>('character.create', { projectId: project.projectId, name: '旧人物', persona: '完整保留' });
  const before = snapshot(legacy);
  assert.equal(legacy.prepare("SELECT 1 FROM sqlite_schema WHERE name='studio_schema'").get(), undefined);
  await backupTo(live, join(oldRestore, 'sth.sqlite'));
  legacy.close();
  let db = openDatabase(live);
  try {
    assert.equal(workspaceSchemaVersion, 4);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 4);
    assert.equal(db.prepare('PRAGMA application_id').get()?.application_id, 0x53746831);
    for (const table of before) assert.deepEqual(snapshot(db).find(item => item.name === table.name), table);
    assert.equal(db.prepare('SELECT version FROM studio_schema').get()?.version, studioSchemaVersion);
    const strictTables = db.prepare('PRAGMA table_list').all().filter(row => String(row.name).startsWith('studio_'));
    assert.equal(strictTables.length, 3); assert(strictTables.every(row => row.strict === 1));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='index' AND name LIKE 'studio_%'").get()?.n, 2);
    const thread = createThread(db, { projectId: project.projectId, title: '恢复后的讨论' });
    const message = appendMessage(db, thread.threadId, { role: 'user', text: '你好，旧世界' });
    const schemaBefore = db.prepare('SELECT sql FROM sqlite_schema ORDER BY name').all();
    db.exec('BEGIN IMMEDIATE'); migrateStudio(db); migrateStudio(db); db.exec(studioDDL); db.exec('COMMIT');
    assert.deepEqual(db.prepare('SELECT sql FROM sqlite_schema ORDER BY name').all(), schemaBefore);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    await backupTo(live, join(newRestore, 'sth.sqlite'));
    db.close(); db = openDatabase(live);
    assert.deepEqual(readThread(db, thread.threadId).messages, [message]);
    const restored = openDatabase(newRestore);
    try {
      assert.deepEqual(readThread(restored, thread.threadId), readThread(db, thread.threadId));
      assert.deepEqual(restored.prepare('SELECT * FROM operation_receipts ORDER BY namespace, step_id').all(),
        db.prepare('SELECT * FROM operation_receipts ORDER BY namespace, step_id').all());
      assert.deepEqual(client(restored).run<Character>('character.read', { characterId: character.characterId }), character);
      assert.equal(restored.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
    } finally { restored.close(); }
    const old = openDatabase(oldRestore);
    try {
      for (const table of before) assert.deepEqual(snapshot(old).find(item => item.name === table.name), table);
      assert.deepEqual(listThreads(old, project.projectId), []);
      assert.deepEqual(old.prepare('PRAGMA foreign_key_check').all(), []);
    } finally { old.close(); }
  } finally { db.close(); }
});

test('Studio migration requires startup transaction, rejects future versions and foreign key corruption', () => {
  const db = new DatabaseSync(':memory:');
  try {
    assert.throws(() => migrateStudio(db), /startup transaction/);
    db.exec('CREATE TABLE library_projects(project_id TEXT PRIMARY KEY) STRICT; BEGIN IMMEDIATE');
    migrateStudio(db);
    db.exec('UPDATE studio_schema SET version=2');
    assert.throws(() => migrateStudio(db), /Unsupported Studio schema 2/);
    db.exec('ROLLBACK');
    db.exec('PRAGMA foreign_keys=OFF');
    db.exec(`${studioDDL} INSERT INTO studio_threads VALUES ('bad','missing','broken',NULL,'now','now'); BEGIN IMMEDIATE`);
    assert.throws(() => migrateStudio(db), /Foreign key check failed/);
    db.exec('ROLLBACK');
  } finally { db.close(); }
});

test('threads and ordered messages persist across connections; failed appends and nested writes roll back', t => {
  const { db, directory, projectId } = setup(t);
  const first = getOrCreateDefaultThread(db, projectId, 'model-a');
  assert.equal(getOrCreateDefaultThread(db, projectId, 'model-b').threadId, first.threadId);
  assert.equal(listThreads(db, projectId).length, 1);
  const second = createThread(db, { projectId, title: '第二段', model: 'model-b' });
  const attachment = { assetId: 'asset-for-history', kind: 'image' as const, name: '参考.png' };
  const event = { name: 'upsert_character', toolCallId: 'call-1', status: 'done' as const, result: { characterId: 'saved' } };
  const user = appendMessage(db, first.threadId, { role: 'user', text: '  原文\n不裁切  ', attachments: [attachment] });
  const other = openDatabase(directory);
  try {
    const assistant = appendMessage(other, first.threadId, { role: 'assistant', text: '已写入右侧', toolEvents: [event], model: 'model-a' });
    assert.deepEqual([user.position, assistant.position], [1, 2]);
    const saved = readThread(other, first.threadId);
    assert.deepEqual(saved.messages, [user, assistant]);
    assert(saved.thread.updatedAt > first.updatedAt);
    assert.equal(listThreads(db, projectId)[0].threadId, first.threadId);
    assert.throws(() => appendMessage(db, first.threadId, { role: 'system' as 'user', text: 'bad' }), /CHECK/);
    assert.deepEqual(readThread(db, first.threadId), saved);
    db.exec('BEGIN IMMEDIATE');
    appendMessage(db, first.threadId, { role: 'user', text: '回滚内容' });
    db.exec('ROLLBACK');
    assert.deepEqual(readThread(db, first.threadId), saved);
    assert.equal(appendMessage(db, first.threadId, { role: 'user', text: '第三条' }).position, 3);
    const updated = updateThread(db, second.threadId, { title: '  新标题  ', model: null });
    assert.equal(updated.title, '新标题'); assert.equal(updated.model, undefined);
    assert.throws(() => createThread(db, { projectId: 'missing' }), problem('project_not_found'));
    assert.throws(() => readThread(db, 'missing'), problem('studio_thread_not_found'));
    assert.throws(() => updateThread(db, second.threadId, { title: '' }), problem('studio_invalid_title'));
  } finally { other.close(); }
});

test('world bible merges partial fields and inherited style, and writes durable fresh web:studio receipts', async t => {
  const { db, projectId, run, result, tool } = setup(t);
  const parent = run<{ projectId: string }>('project.create', { title: '母宇宙' }).projectId;
  run('project.profile.revise', { projectId: parent, expectedRevision: 0, styleBible: { aesthetic: '水彩', lightingMood: '柔光' } });
  run('project.profile.revise', { projectId, expectedRevision: 0, parentProjectId: parent, styleBible: { notes: '保留', paletteKeywords: ['青'] } });
  const changed = await tool('update_world_bible', { summary: '潮水里的港城', kind: 'world', slug: 'harbor', styleBible: { aesthetic: '钢笔', eraAndCulture: '海贸',
    architectureMaterials: ['木'], framingRules: '广角', negativeConstraints: ['无现代车'] } });
  assert.deepEqual(changed.canvasUpdates, [{ section: 'world', resourceKind: 'project', resourceId: projectId, label: '已更新世界与视觉圣经' }]);
  const profile = await result<ProjectProfile>('update_world_bible', { styleBible: { notes: '补充', paletteKeywords: [] } });
  assert.equal(profile.revision, 3);
  assert.deepEqual(profile.styleBible, { notes: '补充', paletteKeywords: [], aesthetic: '钢笔', eraAndCulture: '海贸', architectureMaterials: ['木'], framingRules: '广角', negativeConstraints: ['无现代车'] });
  const resolved = run<ProjectProfile>('project.profile.read', { projectId, resolveInheritance: true });
  assert.equal(resolved.resolvedStyleBible?.lightingMood, '柔光');
  const receipts = db.prepare("SELECT * FROM operation_receipts WHERE namespace='web:studio'").all();
  assert.equal(receipts.length, 2); assert.equal(new Set(receipts.map(row => row.step_id)).size, 2);
  for (const row of receipts) {
    assert.match(String(row.step_id), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(row.operation_id, 'project.profile.revise');
  }
});

function richEntries(run: ReturnType<typeof client>['run']): CharacterEntry[] {
  const image = run<{ assetId: string }>('asset.import', { contentType: 'image/png', data: png.toString('base64'), name: '旧图' });
  const voice = run<{ assetId: string }>('asset.import', { contentType: 'audio/mpeg', data: Buffer.from('ID3oldvoice').toString('base64') });
  const diary = run<{ noteId: string }>('diary.create', { title: '依据', body: '旧文本', diaryDate: '2026-12-07' });
  return [
    { entryId: 'visual', label: '原视觉', role: 'visual_ref', exportPolicy: 'include', blocks: [{ type: 'image', assetId: image.assetId }, { type: 'text', text: '旧图说明' }] },
    { entryId: 'voice', label: '声音', role: 'voice_ref', exportPolicy: 'exclude', blocks: [{ type: 'audio', assetId: voice.assetId }] },
    { entryId: 'appearance', label: '外貌', role: 'appearance_spec', exportPolicy: 'include', blocks: [{ type: 'text', text: '旧外貌' }, { type: 'reference', kind: 'diary', id: diary.noteId, revision: 1 }] },
    { entryId: 'draft-note', label: '暂存', role: 'wip', exportPolicy: 'exclude', blocks: [{ type: 'text', text: '逐字保留' }] },
  ];
}

test('character upsert preserves entries, references, IDs and policies losslessly, and matches normalized names', async t => {
  const { projectId, run, result, tool } = setup(t);
  const original = run<Character>('character.create', { projectId, name: 'Lina', persona: '旧简介', entries: richEntries(run) });
  const update = await tool('upsert_character', { name: '  LINA  ', persona: '灯塔守望者', appearanceSpec: '短发', note: { label: '口头禅', text: '风向变了', role: 'dialogue_hook' } });
  const saved = update.result as Character;
  assert.equal(saved.characterId, original.characterId); assert.equal(saved.persona, '灯塔守望者');
  for (const index of [0, 1, 3]) assert.deepEqual(saved.entries[index], original.entries[index]);
  assert.deepEqual(saved.entries[2], { ...original.entries[2], blocks: [{ type: 'text', text: '短发' }, original.entries[2].blocks[1]] });
  assert.equal(saved.entries[4].role, 'dialogue_hook'); assert.equal(update.canvasUpdates[0].section, 'cast');
  const renamed = await result<Character>('upsert_character', { characterId: saved.characterId, name: '琳娜' });
  assert.deepEqual(renamed.entries, saved.entries);
  const newOne = await result<Character>('upsert_character', { name: '新人物', persona: '新简介', appearanceSpec: '红围巾' });
  assert.equal(newOne.projectId, projectId); assert.equal(newOne.entries[0].role, 'appearance_spec');
  const diaryId = (original.entries[2].blocks[1] as { id: string }).id;
  const backlinks = run<{ items: { characterId: string }[] }>('character.backlinks', { kind: 'diary', id: diaryId, currentOnly: true });
  assert(backlinks.items.some(item => item.characterId === original.characterId));
});

test('entity upsert preserves complete entries and attributes; ID, slug, name and relations use registry revisions', async t => {
  const { projectId, run, result, tool } = setup(t);
  const world = await result<Entity>('upsert_entity', { name: '海岸', kind: 'world', slug: 'coast' });
  const original = run<Entity>('entity.create', { projectId, name: 'Harbor', kind: 'location', slug: 'harbor', summary: '旧港',
    attributes: { population: 500 }, parentEntityId: world.entityId, entries: richEntries(run) });
  const saved = await result<Entity>('upsert_entity', { slug: 'harbor', name: '港口', summary: '新港', appearanceSpec: '铜绿塔楼',
    relations: [{ targetNameOrId: 'coast', relation: 'located_in', note: '海岸东侧' }] });
  assert.equal(saved.entityId, original.entityId); assert.equal(saved.revision, 3);
  assert.deepEqual(saved.attributes, original.attributes); assert.equal(saved.parentEntityId, world.entityId);
  for (const index of [0, 1, 3]) assert.deepEqual(saved.entries[index], original.entries[index]);
  assert.deepEqual(saved.entries[2].blocks.slice(1), original.entries[2].blocks.slice(1));
  const relations = run<{ items: Relation[] }>('entity.relation.list', { entityId: saved.entityId }).items;
  assert.equal(relations[0].toEntityId, world.entityId); assert.equal(relations[0].note, '海岸东侧');
  const same = await result<Entity>('upsert_entity', { name: '港口', relations: [{ targetNameOrId: world.entityId, relation: 'located_in' }] });
  assert.equal(same.revision, saved.revision);
  const byId = await result<Entity>('upsert_entity', { entityId: saved.entityId, note: { label: '潮汐', text: '涨潮时关闭' } });
  assert.deepEqual(byId.entries.slice(0, 4), saved.entries);
  const count = run<{ items: Entity[] }>('entity.list', { projectId }).items.length;
  await assert.rejects(tool('upsert_entity', { name: '幽灵港', kind: 'location', relations: [{ targetNameOrId: '不存在', relation: 'located_in' }] }), problem('studio_target_not_found'));
  assert.equal(run<{ items: Entity[] }>('entity.list', { projectId }).items.length, count);
});

test('write_scene creates chapter, scene, candidate and exact pins; revisions preserve adopted text until explicit adoption', async t => {
  const { projectId, run, result, tool } = setup(t);
  const person = await result<Character>('upsert_character', { name: '琳娜', persona: '守望者' });
  const entity = await result<Entity>('upsert_entity', { name: '灯塔', kind: 'location' });
  const first = await result<Written>('write_scene', { chapterTitle: 'Chapter One', sceneTitle: 'At Dawn', body: '她推开门。',
    characterNames: ['琳娜'], entityNames: ['灯塔'], time: '黎明', place: '塔顶' });
  assert.equal(first.scene.adopted, undefined);
  assert.deepEqual(first.scene.characters.map(({ characterId, revision }) => ({ characterId, revision })), [{ characterId: person.characterId, revision: person.revision }]);
  assert.equal(first.scene.entities?.[0].entityId, entity.entityId); assert.equal(first.scene.time, '黎明');
  assert.equal(first.draft.sceneRevision, first.scene.revision);
  const second = await result<Written>('write_scene', { chapterTitle: ' chapter one ', sceneTitle: ' at dawn ', body: '风涌进门。', adopt: true });
  assert.equal(second.chapter.chapterId, first.chapter.chapterId); assert.equal(second.scene.sceneId, first.scene.sceneId);
  assert.notEqual(second.draft.draftId, first.draft.draftId); assert.equal(second.scene.adopted?.body, '风涌进门。');
  const third = await result<Written>('write_scene', { chapterTitle: 'Chapter One', sceneTitle: 'At Dawn', body: '海风涌进门。', mode: 'revise_latest' });
  assert.equal(third.draft.draftId, second.draft.draftId); assert.equal(third.draft.revision, 2);
  assert.equal(third.scene.adopted?.body, '风涌进门。'); assert.equal(third.scene.characters[0].characterId, person.characterId);
  const final = await result<Written>('write_scene', { chapterTitle: 'Chapter One', sceneTitle: 'At Dawn', body: '海风涌进门。', mode: 'revise_latest', adopt: true });
  assert.equal(final.scene.adopted?.revision, final.draft.revision);
  assert.equal(run<Draft>('draft.read', { draftId: first.draft.draftId }).body, '她推开门。');
  await assert.rejects(tool('write_scene', { chapterTitle: '不该创建', sceneTitle: '空幕', body: '文字', characterNames: ['不存在'] }), problem('studio_target_not_found'));
  assert.equal(run<{ items: unknown[] }>('chapter.list', { projectId }).items.length, 1);
});

test('decisions require explicit confirmation; questions and structured facts revise and revive with current revisions', async t => {
  const { projectId, run, result, tool } = setup(t);
  const proposal = await result<Decision>('record_decision_or_fact', { kind: 'decision', title: '潮汐', body: '每天两次涨潮' });
  assert.equal(proposal.status, 'proposed');
  const confirmed = await result<Decision>('record_decision_or_fact', { kind: 'decision', decisionId: proposal.decisionId, title: '潮汐', body: '每天两次涨潮', confirm: true });
  assert.equal(confirmed.status, 'confirmed'); assert.equal(confirmed.revision, 3);
  if (confirmed.status === 'confirmed') assert.equal(confirmed.confirmation.proposalRevision, 2);
  const question = await result<Question>('record_decision_or_fact', { kind: 'question', title: '钟声', body: '谁在敲钟？' });
  assert.equal(question.status, 'open');
  const revised = await result<Question>('record_decision_or_fact', { kind: 'question', questionId: question.questionId, title: '钟声', body: '黎明是谁在敲钟？' });
  assert.equal(revised.revision, 2);
  const fact = await result<StoryFact>('record_decision_or_fact', { kind: 'fact', key: 'tide.daily', value: 2,
    factBasis: { decision: { decisionId: confirmed.decisionId, revision: confirmed.revision } } });
  assert.equal(fact.valueType, 'integer'); assert.equal(fact.scope, 'world'); assert.equal(fact.revision, 1);
  const next = await result<StoryFact>('record_decision_or_fact', { kind: 'fact', key: 'tide.daily', value: 3 });
  assert.equal(next.factId, fact.factId); assert.equal(next.revision, 2); assert.deepEqual(next.basis, fact.basis);
  run('story.fact.delete', { factId: fact.factId, expectedRevision: next.revision });
  const revived = await result<StoryFact>('record_decision_or_fact', { kind: 'fact', key: 'tide.daily', value: 2 });
  assert.equal(revived.factId, fact.factId); assert.equal(revived.revision, 4); assert.equal(revived.status, 'active');
  await assert.rejects(tool('record_decision_or_fact', { kind: 'fact', key: 'wrong', value: 'two', valueType: 'integer' }), problem('story_fact_value_type_mismatch'));
  assert.equal(run<{ items: StoryFact[] }>('story.fact.list', { projectId }).items.length, 1);
});

test('image generation imports PNGs and attaches all three targets without losing concurrent edits', async t => {
  const { db, projectId, ctx, run, result, tool } = setup(t);
  const character = run<Character>('character.create', { projectId, name: '琳娜', entries: richEntries(run) });
  const entity = run<Entity>('entity.create', { projectId, name: '灯塔', kind: 'location', entries: richEntries(run) });
  const oldAsset = (character.entries[0].blocks[0] as { assetId: string }).assetId;
  await tool('update_world_bible', { styleBible: { aesthetic: '水彩', notes: '保留' } });
  run('project.profile.revise', { projectId, expectedRevision: 1, styleBible: { aesthetic: '水彩', notes: '保留', masterAssetIds: [oldAsset] } });
  const requests: StudioImageRequest[] = [];
  ctx.generateImage = async (request, signal) => {
    requests.push(request); assert.equal(signal.aborted, false);
    if (requests.length === 1) run('project.profile.revise', { projectId, expectedRevision: 2,
      styleBible: { aesthetic: '水彩', notes: '并发世界笔记', masterAssetIds: [oldAsset] } });
    if (requests.length === 2) run('character.revise', { characterId: character.characterId, expectedRevision: character.revision,
      persona: '生成期间作者修改的简介', entries: [...character.entries, { label: '新笔记', blocks: [{ type: 'text', text: '并发保留' }] }] });
    if (requests.length === 3) run('entity.revise', { entityId: entity.entityId, expectedRevision: entity.revision,
      summary: '生成期间的新摘要', entries: [...entity.entries, { label: '补记', role: 'canon_rule', blocks: [{ type: 'text', text: '夜晚亮灯' }] }] });
    return { bytes: Buffer.concat([png, Buffer.from(String(requests.length))]), contentType: 'image/png', revisedPrompt: '完成' };
  };
  const outputs: Array<{ assetId: string; href: string }> = [];
  for (const targetKind of ['world', 'character', 'entity'] as const) {
    const response = await tool('generate_reference_image', { prompt: '画一张晨雾中的参考图', targetKind,
      ...(targetKind === 'world' ? {} : { targetIdOrName: targetKind === 'character' ? '琳娜' : entity.entityId }), referenceAssetIds: [oldAsset] });
    const image = response.result as { assetId: string; href: string };
    outputs.push(image);
    assert.match(image.href, /\/api\/web\/assets\/.+\/content/);
    assert.equal(response.canvasUpdates[0].section, targetKind === 'world' ? 'world' : 'cast');
    assert.equal(response.canvasUpdates[1].section, 'assets');
    assert.deepEqual(readAssetBinary(db, image.assetId).bytes, Buffer.concat([png, Buffer.from(String(outputs.length))]));
  }
  assert(requests.every(request => request.prompt.includes('水彩') && request.prompt.includes('世界视觉圣经')));
  assert.deepEqual(requests[0].referenceAssets?.[0].bytes, png);
  const profile = run<ProjectProfile>('project.profile.read', { projectId });
  assert.deepEqual(profile.styleBible?.masterAssetIds, [oldAsset, outputs[0].assetId]); assert.equal(profile.styleBible?.notes, '并发世界笔记');
  const savedCharacter = run<Character>('character.read', { characterId: character.characterId });
  const savedEntity = run<Entity>('entity.read', { entityId: entity.entityId });
  assert.equal(savedCharacter.persona, '生成期间作者修改的简介'); assert.equal(savedEntity.summary, '生成期间的新摘要');
  for (const [saved, original, assetId] of [[savedCharacter, character, outputs[1].assetId], [savedEntity, entity, outputs[2].assetId]] as const) {
    assert.deepEqual(saved.entries[0], { ...original.entries[0], blocks: [...original.entries[0].blocks, { type: 'image', assetId }] });
    assert.deepEqual(saved.entries.slice(1, 4), original.entries.slice(1)); assert.equal(saved.entries.length, 5);
  }
  const assets = await result<{ items: { assetId: string; kind: string; name: string; href: string }[] }>('list_project_assets');
  assert(assets.items.some(asset => asset.kind === 'audio'));
  for (const output of outputs) assert(assets.items.some(asset => asset.assetId === output.assetId && asset.href === output.href));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM operation_receipts WHERE namespace='web:studio' AND operation_id='asset.import'").get()?.n, 3);
});

test('overview includes inherited profile, referenced personal cards, relations, adopted summaries, canon and paginated assets', async t => {
  const { db, projectId, run, tool, result } = setup(t);
  const parent = run<{ projectId: string }>('project.create', { title: '上级世界' }).projectId;
  run('project.profile.revise', { projectId: parent, expectedRevision: 0, styleBible: { aesthetic: '水墨' } });
  run('project.profile.revise', { projectId, expectedRevision: 0, parentProjectId: parent });
  const personal = run<Character>('character.create', { name: '旅者', persona: '来自远方' });
  const unrelated = run<Character>('character.create', { name: '无关人物' });
  const foreignProject = run<{ projectId: string }>('project.create', { title: '别的作品' }).projectId;
  const foreign = run<Character>('character.create', { name: '其他作品人物', projectId: foreignProject });
  const person = await result<Character>('upsert_character', { name: '琳娜', persona: '港口向导' });
  const coast = await result<Entity>('upsert_entity', { name: '海岸', kind: 'world' });
  const entity = await result<Entity>('upsert_entity', { name: '灯塔', kind: 'location', relations: [{ targetNameOrId: coast.entityId, relation: 'located_in' }] });
  const scene = await result<Written>('write_scene', { chapterTitle: '第一章', sceneTitle: '晨雾', body: '潮声'.repeat(500),
    characterNames: [personal.characterId, person.name], entityNames: [entity.name], adopt: true });
  await tool('record_decision_or_fact', { kind: 'decision', title: '候选规则', body: '待定' });
  await tool('record_decision_or_fact', { kind: 'decision', title: '已确认规则', body: '确定', confirm: true });
  await tool('record_decision_or_fact', { kind: 'question', title: '谜团', body: '谁先到达？' });
  await tool('record_decision_or_fact', { kind: 'fact', key: 'gate.open', value: true });
  for (let i = 0; i < 52; i++) run('asset.import', { contentType: 'image/png', data: Buffer.concat([png, Buffer.from(String(i))]).toString('base64'), name: `图 ${i}` });
  const before = db.prepare('SELECT COUNT(*) AS n FROM operation_receipts').get()?.n;
  const response = await tool('get_project_overview');
  const view = response.result as {
    project: ProjectProfile; characters: Character[]; entities: Entity[]; relations: Relation[];
    chapters: { scenes: { sceneId: string; adoptedDraft: { summary: string } }[] }[];
    contexts: { pendingDecisions: Decision[]; confirmedDecisions: Decision[]; openQuestions: Question[] }[];
    facts: StoryFact[]; assets: { assetId: string }[];
  };
  assert.equal(view.project.resolvedStyleBible?.aesthetic, '水墨');
  assert.deepEqual(new Set(view.characters.map(item => item.characterId)), new Set([personal.characterId, person.characterId]));
  assert(!view.characters.some(item => [unrelated.characterId, foreign.characterId].includes(item.characterId)));
  assert.equal(view.entities.length, 2); assert.equal(view.relations[0].toEntityId, coast.entityId);
  assert.equal(view.chapters[0].scenes[0].sceneId, scene.scene.sceneId); assert(view.chapters[0].scenes[0].adoptedDraft.summary.length < 1000);
  assert.equal(view.contexts[0].pendingDecisions.length, 1); assert.equal(view.contexts[0].confirmedDecisions.length, 1);
  assert.equal(view.contexts[0].openQuestions.length, 1); assert.equal(view.facts[0].value, true); assert.equal(view.assets.length, 52);
  assert.deepEqual(response.canvasUpdates, []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_receipts').get()?.n, before);
  assert.equal((await result<{ items: unknown[] }>('list_project_assets')).items.length, 52);
  const thread = createThread(db, { projectId });
  const message = appendMessage(db, thread.threadId, { role: 'assistant', text: '已读取作品', toolEvents: [{ name: 'get_project_overview', result: response.result }] });
  assert.deepEqual(readThread(db, thread.threadId).messages[0], message);
});

test('invalid arguments, ambiguous names, foreign targets and cancellation cannot silently mutate or import', async t => {
  const { db, ctx, projectId, run, tool, result } = setup(t);
  const another = run<{ projectId: string }>('project.create', { title: '另一作品' }).projectId;
  const otherCharacter = run<Character>('character.create', { projectId: another, name: '同名' });
  const otherEntity = run<Entity>('entity.create', { projectId: another, name: '外地', kind: 'location' });
  await assert.rejects(tool('upsert_character', { characterId: otherCharacter.characterId, persona: '禁止' }), problem('studio_project_mismatch'));
  await assert.rejects(tool('upsert_entity', { entityId: otherEntity.entityId, summary: '禁止' }), problem('studio_project_mismatch'));
  run('character.create', { projectId, name: '重复' }); run('character.create', { projectId, name: '重复' });
  await assert.rejects(tool('upsert_character', { name: '重复', persona: '不应任选' }), problem('studio_ambiguous_target'));
  const count = db.prepare('SELECT COUNT(*) AS n FROM operation_receipts').get()?.n;
  await assert.rejects(tool('unknown', {}), problem('studio_tool_not_found'));
  await assert.rejects(tool('record_decision_or_fact', { kind: 'decision', title: '缺少内容' }), problem('studio_invalid_arguments'));
  await assert.rejects(executeStudioTool(ctx, 'upsert_character', '{oops', new AbortController().signal), problem('studio_invalid_arguments'));
  await assert.rejects(tool('upsert_character', { name: '正常', unknown: '额外字段' }), problem('studio_invalid_arguments'));
  await assert.rejects(tool('upsert_character', {}), problem('studio_invalid_arguments'));
  await assert.rejects(tool('upsert_entity', {}), problem('studio_invalid_arguments'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM operation_receipts').get()?.n, count);
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(tool('upsert_character', { name: '被取消' }, aborted.signal), { name: 'AbortError' });
  await assert.rejects(tool('generate_reference_image', { targetKind: 'world', prompt: '画港口' }), problem('studio_image_unavailable'));
  const during = new AbortController();
  ctx.generateImage = async () => { during.abort(); return { bytes: png, contentType: 'image/png' }; };
  await assert.rejects(tool('generate_reference_image', { targetKind: 'world', prompt: '画港口' }, during.signal), { name: 'AbortError' });
  assert.equal((await result<{ items: unknown[] }>('list_project_assets')).items.length, 0);
  ctx.generateImage = async () => { throw new Error('provider unavailable'); };
  await assert.rejects(tool('generate_reference_image', { targetKind: 'world', prompt: '画港口' }), /provider unavailable/);
  assert.equal((await result<{ items: unknown[] }>('list_project_assets')).items.length, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('tool definitions and Chinese system prompt expose eight tools and explicit image/adoption gates', t => {
  const { db, projectId } = setup(t);
  assert.deepEqual(STUDIO_TOOL_DEFINITIONS.map(tool => tool.function.name), [
    'get_project_overview', 'update_world_bible', 'upsert_character', 'upsert_entity', 'write_scene',
    'record_decision_or_fact', 'generate_reference_image', 'list_project_assets',
  ]);
  for (const tool of STUDIO_TOOL_DEFINITIONS) {
    assert.equal(tool.type, 'function'); assert.equal(tool.function.parameters.type, 'object');
    assert.equal(tool.function.parameters.additionalProperties, false); assert(tool.function.description.length > 10);
  }
  const prompt = buildStudioSystemPrompt(db, projectId, { kind: 'character', name: '琳娜' });
  assert.match(prompt, /中文/); assert.match(prompt, /右侧画布/); assert.match(prompt, /只有用户明确要求画图/);
  assert.match(prompt, /adopt:true/); assert.match(prompt, /confirm:true/); assert.match(prompt, /琳娜/);
});
