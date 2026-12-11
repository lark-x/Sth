import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { connectionsDDL } from '../src/connections.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { migrateDecisions } from '../src/story/decision-schema.ts';
import { migrateProjectProfiles } from '../src/library/project-profile.ts';
import { migrateEntities } from '../src/entities/schema.ts';
import { migrateSceneEntityPins } from '../src/story/entity-pins.ts';
import { migrateCharacterEntryMeta } from '../src/library/character-entry-meta.ts';
import { migrateStoryFacts } from '../src/story/fact-schema.ts';
import { migrateProvenance } from '../src/provenance/schema.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';
import type { Static } from '@sinclair/typebox';
import type { projectInventory } from '../src/library/project-inventory.ts';

type Inventory = Static<typeof projectInventory>;
type Project = { projectId: string; title: string };
type List<T> = { items: T[] };
type Scene = { sceneId: string; revision: number };
type Chapter = { chapterId: string; revision: number };
type Draft = { draftId: string; revision: number };
type Character = { characterId: string; revision: number };
type Entity = { entityId: string; revision: number };
type Source = { sourceId: string; revision: number };
type Decision = { decisionId: string; revision: number; status: string };
type Question = { questionId: string; revision: number; status: string };
type StoryFact = { factId: string; revision: number; status: string };
type Asset = { assetId: string };
const problem = (statusCode: number, code: string) => ({ name: 'OperationError', statusCode, code });

// Identical bytes dedupe to one asset; each inventory image needs its own byte sequence.
function pngWithSeed(seed: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1);
  header.writeUInt32BE(1, 4);
  header[8] = 8; header[9] = 2;
  const pixels = Buffer.from([0, seed & 0xff, (seed >> 8) & 0xff, (seed >> 16) & 0xff]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(operationsDDL + workspaceDDL + connectionsDDL);
  db.exec('BEGIN IMMEDIATE');
  try {
    migrateDecisions(db);
    migrateProjectProfiles(db);
    migrateEntities(db);
    migrateSceneEntityPins(db);
    migrateCharacterEntryMeta(db);
    migrateStoryFacts(db);
    migrateProvenance(db);
  } finally { db.exec('COMMIT'); }
  t.after(() => db.close());
  const core = new Operations(db, workspaceOperations);
  let step = 0;
  const invoke = (operationId: string, input: object, stepId = `step-${++step}`) =>
    core.invoke('inventory-test', { operationId, stepId, input });
  const run = <T>(operationId: string, input: object, stepId?: string) => invoke(operationId, input, stepId).result as T;
  const inventory = (projectId: string) => run<Inventory>('project.inventory', { projectId });
  return { db, core, invoke, run, inventory };
}

test('an empty project inventories with zero counts and no gaps', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '空项目' });
  const result = inventory(projectId);
  assert.equal(result.project.projectId, projectId);
  assert.equal(result.project.title, '空项目');
  assert.deepEqual(result.parentChain, []);
  assert.equal(result.counts.scenes, 0);
  assert.equal(result.counts.charactersOwned, 0);
  assert.equal(result.counts.projectAssets, 0);
  assert.equal(result.counts.workspaceAssets, 0);
  assert.deepEqual(result.chapters, []);
  assert.deepEqual(result.gaps, []);
  assert.deepEqual(result.characters, []);
  assert.deepEqual(result.entities, []);
  assert.deepEqual(result.sources, []);
  assert.deepEqual(result.judgments, []);
  assert.deepEqual(result.diaries, []);
  assert.deepEqual(result.branches, []);
  assert.deepEqual(result.assets, []);
});

test('missing projects are rejected with the project not found code', t => {
  const { inventory } = setup(t);
  assert.throws(() => inventory('missing-project'), problem(404, 'project_not_found'));
});

test('scene adoption states: adopted, adopted with newer draft, unadopted with candidates, and empty', t => {
  const base = setup(t);
  const { run, inventory } = base;
  const { projectId } = run<Project>('project.create', { title: '作品' });
  const chapter = run<Chapter>('chapter.create', { projectId, title: '第一章' });

  // Adopted, exactly at the adopted revision.
  const adoptedScene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '已定稿场景' });
  const adoptedDraft = run<Draft>('draft.create', { sceneId: adoptedScene.sceneId, sceneRevision: adoptedScene.revision, title: '稿', body: '正文一。' });
  run('scene.adopt', { sceneId: adoptedScene.sceneId, expectedRevision: adoptedScene.revision, draftId: adoptedDraft.draftId, draftRevision: adoptedDraft.revision });

  // Adopted, then the adopted draft was revised further.
  const newerScene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '采用后有新改' });
  const newerDraft = run<Draft>('draft.create', { sceneId: newerScene.sceneId, sceneRevision: newerScene.revision, title: '稿', body: '第一版。' });
  run('scene.adopt', { sceneId: newerScene.sceneId, expectedRevision: newerScene.revision, draftId: newerDraft.draftId, draftRevision: newerDraft.revision });
  run<Draft>('draft.revise', { draftId: newerDraft.draftId, expectedRevision: 1, title: '稿', body: '第二版。' });

  // Candidates exist but nothing was adopted.
  const unadoptedScene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '未定稿场景' });
  run<Draft>('draft.create', { sceneId: unadoptedScene.sceneId, sceneRevision: unadoptedScene.revision, title: '候选一', body: '甲。' });
  run<Draft>('draft.create', { sceneId: unadoptedScene.sceneId, sceneRevision: unadoptedScene.revision, title: '候选二', body: '乙。' });

  // No candidates at all.
  run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '空场景' });

  const result = inventory(projectId);
  assert.equal(result.counts.chapters, 1);
  assert.equal(result.counts.scenes, 4);
  assert.equal(result.counts.adoptedScenes, 2);
  assert.equal(result.counts.adoptedWithNewerDraft, 1);
  assert.equal(result.counts.unadoptedScenes, 1);
  assert.equal(result.counts.emptyScenes, 1);
  assert.equal(result.counts.multiCandidateScenes, 1);

  const scenes = result.chapters[0]!.scenes;
  const byTitle = new Map(scenes.map(scene => [scene.title, scene]));
  assert.equal(byTitle.get('已定稿场景')?.status, 'adopted');
  assert.equal(byTitle.get('已定稿场景')?.candidateCount, 1);
  assert.equal(byTitle.get('采用后有新改')?.status, 'adopted_newer_draft');
  assert.equal(byTitle.get('采用后有新改')?.adoptedRevision, 1);
  assert.equal(byTitle.get('采用后有新改')?.latestDraftRevision, 2);
  assert.equal(byTitle.get('未定稿场景')?.status, 'unadopted');
  assert.equal(byTitle.get('未定稿场景')?.candidateCount, 2);
  assert.equal(byTitle.get('空场景')?.status, 'empty');
  assert.equal(byTitle.get('空场景')?.candidateCount, 0);

  const gapCodes = result.gaps.map(gap => gap.code).sort();
  assert.deepEqual(gapCodes, ['scene_empty', 'scene_newer_draft', 'scene_unadopted']);
});

test('characters and entities are split into owned, inherited and referenced buckets', t => {
  const base = setup(t);
  const { run, inventory } = base;
  const parent = run<Project>('project.create', { title: '父宇宙' });
  const child = run<Project>('project.create', { title: '子作品' });
  run('project.profile.revise', { projectId: child.projectId, expectedRevision: 0, parentProjectId: parent.projectId });

  const ownedCharacter = run<Character>('character.create', { projectId: child.projectId, name: '本作品角色' });
  const inheritedCharacter = run<Character>('character.create', { projectId: parent.projectId, name: '父作品角色' });
  const sharedCharacter = run<Character>('character.create', { name: '个人共享角色' });

  const chapter = run<Chapter>('chapter.create', { projectId: child.projectId, title: '第一章' });
  const scene = run<Scene>('scene.create', { title: '出场', characters: [
    { characterId: sharedCharacter.characterId, revision: sharedCharacter.revision },
  ] });
  run('chapter.arrange', { chapterId: chapter.chapterId, expectedRevision: chapter.revision, sceneIds: [scene.sceneId] });

  const ownedEntity = run<Entity>('entity.create', { projectId: child.projectId, name: '本作品地点', kind: 'location' });
  const inheritedEntity = run<Entity>('entity.create', { projectId: parent.projectId, name: '父作品世界观', kind: 'world' });
  const sharedEntity = run<Entity>('entity.create', { name: '个人共享实体', kind: 'item' });
  const currentScene = run<Scene & { revision: number }>('scene.read', { sceneId: scene.sceneId });
  run('scene.revise', {
    sceneId: scene.sceneId, expectedRevision: currentScene.revision, title: '出场',
    characters: [{ characterId: sharedCharacter.characterId, revision: sharedCharacter.revision }],
    entities: [{ entityId: sharedEntity.entityId, revision: sharedEntity.revision }],
  });
  run('entity.relation.add', { fromEntityId: ownedEntity.entityId, toEntityId: inheritedEntity.entityId,
    relation: 'located_in', expectedRevision: ownedEntity.revision });

  const result = inventory(child.projectId);
  assert.equal(result.counts.charactersOwned, 1);
  assert.equal(result.counts.charactersInherited, 1);
  assert.equal(result.counts.charactersReferenced, 1);
  assert.equal(result.counts.entitiesOwned, 1);
  assert.equal(result.counts.entitiesInherited, 1);
  assert.equal(result.counts.entitiesReferenced, 1);
  assert.equal(result.counts.relations, 1);

  const characterById = new Map(result.characters.map(row => [row.characterId, row]));
  assert.equal(characterById.get(ownedCharacter.characterId)?.ownership, 'owned');
  assert.equal(characterById.get(inheritedCharacter.characterId)?.ownership, 'inherited');
  assert.equal(characterById.get(sharedCharacter.characterId)?.ownership, 'referenced');
  assert.equal(characterById.get(sharedCharacter.characterId)?.projectId, undefined);

  const entityById = new Map(result.entities.map(row => [row.entityId, row]));
  assert.equal(entityById.get(ownedEntity.entityId)?.ownership, 'owned');
  assert.equal(entityById.get(inheritedEntity.entityId)?.ownership, 'inherited');
  assert.equal(entityById.get(sharedEntity.entityId)?.ownership, 'referenced');

  assert.deepEqual(result.parentChain, [{ projectId: parent.projectId, title: '父宇宙' }]);
});

test('relation counts include outgoing, incoming and reciprocal edges once across entity chunks', t => {
  const { db, run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '关系作品' });
  const projectEntities = Array.from({ length: 401 }, (_, index) =>
    run<Entity>('entity.create', { projectId, name: `作品实体 ${index}`, kind: 'concept' }));
  const external = run<Entity>('entity.create', { name: '外部实体', kind: 'concept' });

  const relations = [
    ['outgoing', projectEntities[0]!.entityId, external.entityId],
    ['incoming', external.entityId, projectEntities[1]!.entityId],
    ['reciprocal-forward', projectEntities[2]!.entityId, projectEntities[3]!.entityId],
    ['reciprocal-reverse', projectEntities[3]!.entityId, projectEntities[2]!.entityId],
    // Both endpoints belong to the same 400-ID chunk, so the row matches twice there.
    ['same-chunk', projectEntities[4]!.entityId, projectEntities[5]!.entityId],
    // The last endpoint falls in the next chunk, so this row is returned by two queries.
    ['cross-chunk', projectEntities[0]!.entityId, projectEntities[400]!.entityId],
  ] as const;
  const insert = db.prepare(`INSERT INTO entity_relations
    (relation_id, from_entity_id, to_entity_id, relation, note, created_at)
    VALUES (?, ?, ?, 'related_to', NULL, '2026-12-11T00:00:00.000Z')`);
  for (const [id, from, to] of relations) insert.run(id, from, to);

  assert.equal(inventory(projectId).counts.relations, relations.length);
});

test('fact references to personal characters and entities mark them as referenced', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '作品' });
  const character = run<Character>('character.create', { name: '个人角色' });
  const entity = run<Entity>('entity.create', { name: '个人实体', kind: 'concept' });
  run<StoryFact>('story.fact.set', { projectId, key: 'hero.alive', expectedRevision: 0, scope: 'character',
    characterId: character.characterId, valueType: 'boolean', value: true });
  run<StoryFact>('story.fact.set', { projectId, key: 'relic.known', expectedRevision: 0, scope: 'entity',
    entityId: entity.entityId, valueType: 'boolean', value: true });
  const result = inventory(projectId);
  assert.equal(result.counts.charactersReferenced, 1);
  assert.equal(result.counts.entitiesReferenced, 1);
  assert.equal(result.counts.facts, 2);
  assert.equal(result.characters[0]?.ownership, 'referenced');
  assert.equal(result.entities[0]?.ownership, 'referenced');
});

test('sources, judgments and diaries attach only to their own project', t => {
  const { run, inventory } = setup(t);
  const own = run<Project>('project.create', { title: '本作品' });
  const other = run<Project>('project.create', { title: '别的作品' });

  const ownSource = run<Source>('source.create', { kind: 'setting', title: '本作品资料', body: '内容甲。', projectIds: [own.projectId] });
  const otherSource = run<Source>('source.create', { kind: 'setting', title: '别作品资料', body: '内容乙。', projectIds: [other.projectId] });
  run('source.create', { kind: 'excerpt', title: '无项目资料', body: '内容丙。' });

  run('judgment.create', { projectId: own.projectId, title: '本作品判断', statement: '判断正文。' });
  run('judgment.create', { projectId: other.projectId, title: '别作品判断', statement: '不应出现。' });

  run('diary.create', { projectId: own.projectId, title: '本作品日记', body: '日记正文。', diaryDate: '2026-12-01' });
  run('diary.create', { projectId: other.projectId, title: '别作品日记', body: '不应出现。', diaryDate: '2026-12-02' });
  run('diary.create', { title: '个人日记', body: '不应出现。', diaryDate: '2026-12-03' });

  const result = inventory(own.projectId);
  assert.equal(result.counts.sources, 1);
  assert.deepEqual(result.sources.map(row => row.sourceId), [ownSource.sourceId]);
  assert.equal(result.counts.judgments, 1);
  assert.equal(result.judgments[0]?.title, '本作品判断');
  assert.equal(result.counts.diaries, 1);
  assert.equal(result.diaries[0]?.title, '本作品日记');
  assert.ok(!result.sources.some(row => row.sourceId === otherSource.sourceId));
});

test('a source keeps its project link only while its current revision carries it', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '作品' });
  const source = run<Source>('source.create', { kind: 'setting', title: '资料', body: '第一版。', projectIds: [projectId] });
  assert.equal(inventory(projectId).counts.sources, 1);
  run<Source>('source.revise', { sourceId: source.sourceId, expectedRevision: 1, title: '资料', body: '第二版。', projectIds: [] });
  const result = inventory(projectId);
  assert.equal(result.counts.sources, 0);
  assert.deepEqual(result.sources, []);
});

test('decisions, questions, facts, branches, events and narratives aggregate into counts and gaps', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '作品' });
  const chapter = run<Chapter>('chapter.create', { projectId, title: '第一章' });
  const scene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '渡口' });
  const draft = run<Draft>('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: '稿', body: '正文。' });
  run('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: draft.draftId, draftRevision: draft.revision });

  const proposed = run<Decision>('decision.propose', { projectId, title: '待定决定', body: '提案正文。' });
  const confirmed = run<Decision>('decision.propose', { projectId, title: '已定决定', body: '决定正文。' });
  run<Decision>('decision.confirm', { decisionId: confirmed.decisionId, expectedRevision: confirmed.revision,
    proposalRevision: confirmed.revision, authorConfirmed: true, confirmedBy: '作者' });
  run<Question>('question.save', { projectId, title: '开放问题', body: '问题正文。' });
  const resolvedQuestion = run<Question>('question.save', { projectId, title: '已答问题', body: '问题正文。' });
  const confirmedDecision = run<Decision>('decision.read', { decisionId: confirmed.decisionId });
  run<Question>('question.resolve', { questionId: resolvedQuestion.questionId, expectedRevision: resolvedQuestion.revision,
    decision: { decisionId: confirmedDecision.decisionId, revision: confirmedDecision.revision } });
  run<StoryFact>('story.fact.set', { projectId, key: 'world.rule', expectedRevision: 0, scope: 'world', valueType: 'string', value: '规则' });
  const deleted = run<StoryFact>('story.fact.set', { projectId, key: 'world.gone', expectedRevision: 0, scope: 'world', valueType: 'string', value: '已删' });
  run<StoryFact>('story.fact.delete', { factId: deleted.factId, expectedRevision: deleted.revision });

  const fork = run<Scene>('scene.branch', { sceneId: scene.sceneId, revision: 2, divergence: '她没有上船。', branchName: '渡口 IF' });
  const mainEvent = run<{ eventId: string; revision: number }>('event.save', { title: '主线事件', summary: '摘要。' });
  run('event.save', { branchId: fork.sceneId, title: '分支事件', summary: '摘要。' });
  run('narrative.save', { sceneId: scene.sceneId, sceneRevision: 2, title: '叙事一', eventOrder: [],
    viewpoint: { kind: 'omniscient' }, knownEvents: [{ eventId: mainEvent.eventId, revision: mainEvent.revision }] });

  const result = inventory(projectId);
  assert.equal(result.counts.pendingDecisions, 1);
  assert.equal(result.counts.confirmedDecisions, 1);
  assert.equal(result.counts.openQuestions, 1);
  assert.equal(result.counts.facts, 1);
  assert.equal(result.counts.branches, 1);
  assert.equal(result.counts.events, 2);
  assert.equal(result.counts.narratives, 1);
  assert.deepEqual(result.branches.map(branch => branch.name), ['渡口 IF']);
  assert.equal(result.branches[0]?.divergence, '她没有上船。');

  const gapCodes = result.gaps.map(gap => gap.code).sort();
  assert.deepEqual(gapCodes, ['open_question', 'pending_decision']);
  const pendingGap = result.gaps.find(gap => gap.code === 'pending_decision');
  assert.equal(pendingGap?.id, proposed.decisionId);
  assert.match(pendingGap?.href ?? '', /proposal=/);
});

test('adoption status follows only the adopted draft, not a higher revision of another candidate', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '作品' });
  const chapter = run<Chapter>('chapter.create', { projectId, title: '章' });
  const scene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '场景' });
  const first = run<Draft>('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: 'A', body: 'A' });
  run('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: first.draftId, draftRevision: 1 });
  const second = run<Draft>('draft.create', { sceneId: scene.sceneId, sceneRevision: 2, title: 'B', body: 'B' });
  run('draft.revise', { draftId: second.draftId, expectedRevision: 1, title: 'B', body: 'B2' });
  assert.equal(inventory(projectId).chapters[0]?.scenes[0]?.status, 'adopted');
  run('draft.revise', { draftId: first.draftId, expectedRevision: 1, title: 'A', body: 'A2' });
  assert.equal(inventory(projectId).chapters[0]?.scenes[0]?.status, 'adopted_newer_draft');
});

test('nested IF tellings include their viewpoint and shared events without counting unrelated projects', t => {
  const { run, inventory } = setup(t);
  const { projectId } = run<Project>('project.create', { title: '本作品' });
  const other = run<Project>('project.create', { title: '别作品' });
  const chapter = run<Chapter>('chapter.create', { projectId, title: '章' });
  const scene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '起点' });
  const character = run<Character>('character.create', { name: '视点角色' });
  const event = run<{ eventId: string; revision: number }>('event.save', { title: '共享事件', summary: '事件' });
  const narrative = run<{ narrativeId: string; revision: number }>('narrative.save', {
    sceneId: scene.sceneId, sceneRevision: scene.revision, title: '讲述', eventOrder: [{ eventId: event.eventId, revision: event.revision }],
    viewpoint: { kind: 'character', characterId: character.characterId, revision: character.revision }, knownEvents: [{ eventId: event.eventId, revision: event.revision }],
  });
  const fork = run<Scene>('scene.branch', { sceneId: scene.sceneId, revision: scene.revision, divergence: 'IF', narrative: { narrativeId: narrative.narrativeId, revision: narrative.revision },
    sharedEvents: [{ eventId: event.eventId, revision: event.revision }] });
  run<Scene>('scene.branch', { sceneId: fork.sceneId, revision: fork.revision, divergence: '嵌套 IF' });
  const otherChapter = run<Chapter>('chapter.create', { projectId: other.projectId, title: '别章' });
  run<Scene>('chapter.scene.create', { chapterId: otherChapter.chapterId, title: '别场景' });
  run('event.save', { title: '无关事件', summary: '不应计入' });
  const result = inventory(projectId);
  assert.equal(result.counts.branches, 2);
  assert.equal(result.counts.events, 1, JSON.stringify(result.counts));
  assert.equal(result.counts.narratives, 1);
  assert.equal(result.counts.charactersReferenced, 1);
  assert.equal(inventory(other.projectId).counts.events, 0);
});

test('project assets count only master images and blocks referenced by this project; workspace pool stays separate', t => {
  const { run, inventory } = setup(t);
  const own = run<Project>('project.create', { title: '本作品' });
  const other = run<Project>('project.create', { title: '别的作品' });

  const importImage = (name: string, seed: number) =>
    run<Asset>('asset.import', { name, contentType: 'image/png', data: pngWithSeed(seed).toString('base64') });
  const master = importImage('母图.png', 0x010203);
  const ownImage = importImage('本作品引用.png', 0x112233);
  const otherImage = importImage('别作品引用.png', 0x223344);
  const unused = importImage('全库未引用.png', 0x334455);
  void unused;

  run('project.profile.revise', { projectId: own.projectId, expectedRevision: 0, styleBible: { masterAssetIds: [master.assetId] } });
  run<Character>('character.create', { projectId: own.projectId, name: '角色', entries: [
    { label: '视觉参考', role: 'visual_ref', blocks: [{ type: 'image', assetId: ownImage.assetId }] },
  ] });
  run<Character>('character.create', { projectId: other.projectId, name: '别作品角色', entries: [
    { label: '视觉参考', role: 'visual_ref', blocks: [{ type: 'image', assetId: otherImage.assetId }] },
  ] });

  const result = inventory(own.projectId);
  assert.equal(result.counts.workspaceAssets, 4);
  assert.equal(result.counts.projectAssets, 2);
  const assetIds = result.assets.map(asset => asset.assetId).sort();
  assert.deepEqual(assetIds, [master.assetId, ownImage.assetId].sort());
  assert.ok(!assetIds.includes(otherImage.assetId));
  const masterEntry = result.assets.find(asset => asset.assetId === master.assetId);
  assert.equal(masterEntry?.owners.some(owner => owner.kind === 'world'), true);
  const ownEntry = result.assets.find(asset => asset.assetId === ownImage.assetId);
  assert.equal(ownEntry?.owners.some(owner => owner.kind === 'character'), true);
});
