import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { serializeJson } from '../src/core/json.ts';
import { buildStoryPack, contentDigest } from '../src/export/pack-builder.ts';
import type { PackManifest, PackOptions, StoryPack } from '../src/export/contracts.ts';
import type { Entity } from '../src/entities/contracts.ts';
import type { CharacterEntry } from '../src/library/character-contracts.ts';
import type { Draft, Scene } from '../src/story/contracts.ts';
import type { Decision } from '../src/story/decision-contracts.ts';
import type { StoryFact } from '../src/story/fact-contracts.ts';
import type { Event, Narrative } from '../src/story/narrative-contracts.ts';
import { invalid, problem, setup, snapshot, temporaryDirectory } from './m2-fixture.ts';

const cli = fileURLToPath(new URL('../scripts/export-pack.ts', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZ0AAAAASUVORK5CYII=', 'base64');
const wav = Buffer.alloc(46);
wav.write('RIFF'); wav.writeUInt32LE(38, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2, 40);
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function fixture(t: TestContext) {
  const f = setup(t);
  const { run, project } = f;
  const universe = project('Universe');
  const projectId = project('World');
  const foreign = project('Foreign');
  const asset = (bytes: Buffer, contentType: string) => run<{ assetId: string }>('asset.import', { data: bytes.toString('base64'), contentType }).assetId;
  const imageId = asset(png, 'image/png');
  const audioId = asset(wav, 'audio/wav');
  const excludedId = asset(Buffer.from('GIF89a12345'), 'image/gif');
  run('project.profile.revise', { projectId: universe, expectedRevision: 0, kind: 'universe', slug: 'universe',
    styleBible: { aesthetic: 'Watercolor', paletteKeywords: ['warm'], masterAssetIds: [imageId] } });
  run('project.profile.revise', { projectId, expectedRevision: 0, kind: 'world', slug: 'world', parentProjectId: universe,
    styleBible: { paletteKeywords: [], notes: 'World notes' } });
  const entries: CharacterEntry[] = [
    { entryId: 'visual', label: 'Visual', role: 'visual_ref', blocks: [{ type: 'image', assetId: imageId }] },
    { entryId: 'appearance', label: 'Appearance', role: 'appearance_spec', blocks: [{ type: 'text', text: 'Blue coat' }] },
    { entryId: 'voice', label: 'Voice', role: 'voice_ref', blocks: [{ type: 'audio', assetId: audioId }] },
    { entryId: 'wip', label: 'WIP', role: 'wip', blocks: [{ type: 'text', text: 'WIP secret' }] },
    { entryId: 'excluded', label: 'Excluded', role: 'visual_ref', exportPolicy: 'exclude', blocks: [{ type: 'image', assetId: excludedId }] },
    { entryId: 'allowed-wip', label: 'Allowed', role: 'wip', exportPolicy: 'include', blocks: [{ type: 'text', text: 'Explicitly included' }] },
  ];
  const character = (name: string, fields: object = {}) => {
    const { characterId, revision } = run<{ characterId: string; revision: number }>('character.create', { name, ...fields });
    return { characterId, revision };
  };
  const hero = character('Hero', { projectId, entries });
  const inheritedCharacter = character('Ancestor', { projectId: universe });
  const personal = character('Personal scene');
  const narrativeCharacter = character('Personal narrator');
  const branchCharacter = character('Personal checkpoint');
  const factCharacter = character('Personal fact');
  const unusedCharacter = character('Unused');
  character('Foreign', { projectId: foreign });
  const entity = (name: string, fields: object = {}) => run<Entity>('entity.create', { name, kind: 'location', ...fields });
  const inheritedEntity = entity('Inherited', { projectId: universe, slug: 'ancestor' });
  const location = entity('Harbor', { projectId, slug: 'harbor', entries });
  const personalEntity = entity('Personal pin');
  const relatedEntity = entity('Personal relation');
  const factEntity = entity('Personal fact');
  const unusedEntity = entity('Unused');
  const foreignEntity = entity('Foreign', { projectId: foreign });
  run('entity.relation.add', { fromEntityId: location.entityId, toEntityId: relatedEntity.entityId, relation: 'related_to', expectedRevision: 1 });
  run('entity.relation.add', { fromEntityId: foreignEntity.entityId, toEntityId: location.entityId, relation: 'related_to', expectedRevision: 1 });
  const chapter = run<{ chapterId: string }>('chapter.create', { projectId, title: 'First' });
  run('chapter.create', { projectId, title: 'Second' });
  let adoptedScene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: 'Adopted', entities: [{ entityId: personalEntity.entityId, revision: 1 }] });
  adoptedScene = run<Scene>('scene.revise', { sceneId: adoptedScene.sceneId, expectedRevision: 1, characters: [personal], time: 'Morning', place: 'Harbor' });
  const draft = run<Draft>('draft.create', { sceneId: adoptedScene.sceneId, sceneRevision: adoptedScene.revision, title: 'Selected', body: 'Adopted body.' });
  adoptedScene = run<Scene>('scene.adopt', { sceneId: adoptedScene.sceneId, expectedRevision: adoptedScene.revision, draftId: draft.draftId, draftRevision: 1 });
  run('draft.revise', { draftId: draft.draftId, expectedRevision: 1, body: 'Later unadopted revision.' });
  const unadoptedScene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: 'Unadopted' });
  const unadopted = run<Draft>('draft.create', { sceneId: unadoptedScene.sceneId, sceneRevision: 1, title: 'Candidate', body: 'UNADOPTED SECRET BODY' });
  const event = run<Event>('event.save', { title: 'Arrival', summary: 'Arrived', evidence: [{ kind: 'draft', draftId: draft.draftId, revision: 1, excerpt: 'Adopted' }] });
  const event2 = run<Event>('event.save', { title: 'Departure', summary: 'Departed' });
  run('event.order', { beforeEventId: event.eventId, afterEventId: event2.eventId });
  const ref = (event: Event) => ({ eventId: event.eventId, revision: event.revision });
  const narrative = run<Narrative>('narrative.save', { sceneId: adoptedScene.sceneId, sceneRevision: adoptedScene.revision, title: 'Narrator',
    eventOrder: [ref(event2), ref(event)], knownEvents: [ref(event)], viewpoint: { kind: 'character', ...narrativeCharacter } });
  run('event.save', { eventId: event.eventId, expectedRevision: 1, title: 'Later event', summary: 'Not the selected revision' });
  run('event.save', { title: 'Unrelated baseline event', summary: 'Must not leak' });
  const branch = run<Scene>('scene.branch', { sceneId: adoptedScene.sceneId, revision: adoptedScene.revision, divergence: 'Stay', branchName: 'IF' });
  run('branch.save', { branchId: branch.sceneId, expectedRevision: 1, sceneId: branch.sceneId, sceneRevision: 1,
    characterStates: [{ ...branchCharacter, state: 'Waiting' }] });
  const nested = run<Scene>('scene.branch', { sceneId: branch.sceneId, revision: 1, divergence: 'Nested', branchName: 'Nested' });
  const fact = (key: string, fields: object = {}) => run<StoryFact>('story.fact.set', { projectId, key, expectedRevision: 0, scope: 'world', valueType: 'boolean', value: true, ...fields });
  fact('baseline', { characterId: factCharacter.characterId, entityId: factEntity.entityId });
  fact('branch', { branchId: branch.sceneId, scope: 'branch' });
  fact('ancestor', { projectId: universe });
  const deleted = fact('deleted');
  run('story.fact.delete', { factId: deleted.factId, expectedRevision: 1 });
  fact('foreign', { projectId: foreign });
  const propose = (fields: object = {}) => run<Decision>('decision.propose', { projectId, title: 'Decision', body: 'Confirmed canon', ...fields });
  const confirm = (proposal: Decision) => run<Decision>('decision.confirm', { decisionId: proposal.decisionId, expectedRevision: proposal.revision,
    proposalRevision: proposal.revision, authorConfirmed: true, confirmedBy: 'Test author' });
  const ancestorDecision = confirm(propose({ projectId: universe }));
  propose({ projectId: universe, decisionId: ancestorDecision.decisionId, expectedRevision: 2, body: 'PENDING SECRET' });
  const mainDecision = confirm(propose());
  confirm(propose({ branchId: branch.sceneId }));
  propose({ body: 'PROPOSED SECRET' });
  propose({ branchId: branch.sceneId, body: 'BRANCH PROPOSED SECRET' });
  run('question.save', { projectId, title: 'Open', body: 'Why?' });
  run('question.save', { projectId: universe, title: 'Parent open', body: 'Why?' });
  const resolved = run<{ questionId: string }>('question.save', { projectId, title: 'Resolved', body: 'Why?' });
  run('question.resolve', { questionId: resolved.questionId, expectedRevision: 1, decision: { decisionId: mainDecision.decisionId, revision: 2 } });
  const pack = (options: Partial<PackOptions> = {}) => run<StoryPack>('export.pack.snapshot', { projectId, ...options });
  return { ...f, projectId, universe, foreign, imageId, audioId, excludedId, entries, hero, personal, inheritedCharacter, narrativeCharacter,
    branchCharacter, factCharacter, unusedCharacter, location, inheritedEntity, personalEntity, relatedEntity, factEntity, unusedEntity,
    adoptedScene, unadoptedScene, unadopted, branch, nested, ancestorDecision, narrative, event, pack };
}

test('snapshot exports inherited canon, filtered cards, personal references, exact adoption and scoped story context', t => {
  const f = fixture(t);
  const pack = f.pack();
  assert.equal(pack.schemaVersion, 'sth-story-pack/1');
  assert.deepEqual(pack.world.parentChain.map(item => item.projectId), [f.universe]);
  assert.equal(pack.world.styleBible?.aesthetic, 'Watercolor');
  assert.deepEqual(pack.world.styleBible?.paletteKeywords, []);
  assert.equal(pack.world.styleBibleSources?.aesthetic?.inheritedFromProjectId, f.universe);
  assert.equal(pack.world.confirmedDecisions.find(item => item.decisionId === f.ancestorDecision.decisionId)?.revision, 2);
  assert.equal(pack.world.openQuestionsCount, 2);
  assert.equal(pack.counts.confirmedDecisions, 3);
  assert(!JSON.stringify(pack).includes('PROPOSED SECRET'));
  assert(!JSON.stringify(pack).includes('PENDING SECRET'));
  assert(!JSON.stringify(pack).includes('UNADOPTED SECRET BODY'));
  assert(!JSON.stringify(pack).includes('Later unadopted revision.'));
  assert.deepEqual(pack.story.chapters.map(chapter => chapter.title), ['First', 'Second']);
  assert.equal(pack.story.chapters[0].scenes[0].revision, f.adoptedScene.revision);
  assert.equal(pack.story.chapters[0].scenes[0].adoptedDraft?.body, 'Adopted body.');
  assert.equal(pack.story.chapters[0].scenes[0].entities?.[0].entityId, f.personalEntity.entityId);
  assert.deepEqual(pack.story.facts.map(fact => fact.key).sort(), ['ancestor', 'baseline', 'branch']);
  assert.equal(pack.story.branches.length, 2);
  assert(pack.story.branches.some(branch => branch.branchId === f.nested.sceneId));
  assert.equal(pack.story.events.find(event => event.eventId === f.event.eventId)?.revision, 1);
  assert.equal(pack.story.events.length, 2);
  assert.equal(pack.story.eventOrder.length, 1);
  assert.equal(pack.story.narratives[0].narrativeId, f.narrative.narrativeId);
  for (const character of [f.hero, f.personal, f.inheritedCharacter, f.narrativeCharacter, f.branchCharacter, f.factCharacter]) assert(pack.characters.some(item => item.characterId === character.characterId));
  assert(!pack.characters.some(item => item.characterId === f.unusedCharacter.characterId));
  for (const entity of [f.location, f.inheritedEntity, f.personalEntity, f.relatedEntity, f.factEntity]) assert(pack.entities.items.some(item => item.entityId === entity.entityId));
  assert(!pack.entities.items.some(item => item.entityId === f.unusedEntity.entityId));
  assert.equal(pack.entities.relations.length, 1);
  for (const entries of [pack.characters.find(item => item.characterId === f.hero.characterId)!.entries, pack.entities.items.find(item => item.entityId === f.location.entityId)!.entries]) {
    assert.deepEqual(entries.map(entry => entry.entryId), ['visual', 'appearance', 'voice', 'allowed-wip']);
  }
  assert.deepEqual(pack.assets.map(asset => asset.assetId).sort(), [f.imageId, f.audioId].sort());
  assert.equal(pack.counts.scenes, 2);
  assert.equal(pack.counts.adoptedScenes, 1);
  assert.equal(pack.counts.assets, 2);
  const { contentSha256, validation, counts, ...content } = pack;
  assert.equal(contentSha256, contentDigest(content));
  assert.deepEqual(f.pack(), pack);
});

test('snapshot options independently control inheritance, branches, candidate bodies and excluded entries', t => {
  const f = fixture(t);
  const own = f.pack({ includeParent: false, includeBranches: false });
  assert.deepEqual(own.world.parentChain, []);
  assert.deepEqual(own.world.styleBible, { paletteKeywords: [], notes: 'World notes' });
  assert.equal(own.world.styleBibleSources, undefined);
  assert.equal(own.world.confirmedDecisions.length, 1);
  assert.equal(own.world.openQuestionsCount, 1);
  assert.deepEqual(own.story.branches, []);
  assert.deepEqual(own.story.facts.map(fact => fact.key), ['baseline']);
  assert(!own.entities.items.some(item => item.entityId === f.inheritedEntity.entityId));
  assert(!own.characters.some(item => item.characterId === f.branchCharacter.characterId || item.characterId === f.inheritedCharacter.characterId));
  const full = f.pack({ includeUnadoptedScenes: true, includeWipEntries: true });
  assert.equal(full.story.chapters[0].scenes[1].unadoptedDrafts?.[0].body, f.unadopted.body);
  assert.equal(full.story.chapters[0].scenes[0].unadoptedDrafts, undefined);
  assert.deepEqual(full.characters.find(item => item.characterId === f.hero.characterId)?.entries, f.entries);
  assert.deepEqual(full.entities.items.find(item => item.entityId === f.location.entityId)?.entries, f.entries);
  assert.equal(full.assets.length, 3);
  assert.notEqual(full.contentSha256, f.pack().contentSha256);
});

test('strict contracts, validation diagnostics and SELECT-only builder preserve database contents', t => {
  const f = fixture(t);
  const descriptor = f.core.catalog().operations.find(op => op.id === 'export.pack.snapshot')!;
  assert.equal(descriptor.effect, 'read');
  assert.equal(descriptor.inputSchema.additionalProperties, false);
  assert.equal(descriptor.outputSchema.additionalProperties, false);
  for (const fields of [{ out: 'arbitrary' }, { db: 'arbitrary' }, { includeParent: 'yes' }, { requireSlugs: 1 }]) assert.throws(() => f.pack(fields as Partial<PackOptions>), invalid);
  assert.throws(() => f.pack({ projectId: 'missing' }), problem(404, 'project_not_found'));
  const before = snapshot(f.db);
  const pack = buildStoryPack(f.db, { projectId: f.projectId, requireSlugs: true });
  assert.deepEqual(snapshot(f.db), before);
  assert.equal(f.db.prepare('PRAGMA user_version').get()?.user_version, 4);
  const transient = f.core.invoke('test', { operationId: 'export.pack.snapshot', stepId: 'read-only', input: { projectId: f.projectId, requireSlugs: true }, transient: true });
  assert.deepEqual(transient.result, pack);
  assert.deepEqual(snapshot(f.db), before);
  assert(pack.validation.errors.every(error => error.code === 'missing_entity_slug'));
  assert(pack.validation.warnings.some(warning => warning.code === 'scene_missing_adopted_draft' && warning.resourceId === f.unadoptedScene.sceneId));
  assert(pack.validation.warnings.some(warning => warning.code === 'unresolved_open_questions'));
  assert(pack.validation.warnings.some(warning => warning.code === 'character_missing_visual_ref' && warning.resourceId === f.personal.characterId));
  assert(pack.validation.warnings.some(warning => warning.code === 'character_missing_appearance_spec' && warning.resourceId === f.personal.characterId));
  assert(!pack.validation.warnings.some(warning => warning.resourceId === f.hero.characterId));
  const empty = f.project('Empty');
  const emptyPack = f.pack({ projectId: empty, requireSlugs: true });
  assert.deepEqual(emptyPack.validation.errors.map(error => error.code), ['missing_project_slug']);
  assert.deepEqual(emptyPack.validation.warnings.map(error => error.code), ['missing_style_bible']);
});

test('defensive asset checks return deterministic missing and invalid master diagnostics', t => {
  const f = fixture(t);
  f.db.prepare('UPDATE library_project_profiles SET style_bible_json = ? WHERE project_id = ?')
    .run(JSON.stringify({ masterAssetIds: ['missing', f.audioId] }), f.projectId);
  f.db.prepare('DELETE FROM workspace_assets WHERE asset_id = ?').run(f.imageId);
  const pack = f.pack();
  assert.deepEqual(pack.validation.errors.map(error => [error.code, error.resourceId]), [
    ['invalid_master_asset_kind', f.audioId], ...[f.imageId, 'missing'].sort().map(id => ['missing_asset', id]),
  ]);
  assert.equal(pack.assets.length, 1);
});

test('ancestor chains, attached legacy branches and large collections are not truncated by operation pagination', t => {
  const f = setup(t);
  const root = f.project('Root');
  const parent = f.project('Parent');
  const child = f.project('Child');
  f.run('project.profile.revise', { projectId: root, expectedRevision: 0, styleBible: { aesthetic: 'Root' } });
  f.run('project.profile.revise', { projectId: parent, expectedRevision: 0, parentProjectId: root });
  f.run('project.profile.revise', { projectId: child, expectedRevision: 0, parentProjectId: parent });
  for (let index = 0; index < 55; index++) {
    f.run('entity.create', { projectId: child, name: `Entity ${index}`, kind: 'concept' });
    f.run('story.fact.set', { projectId: child, key: `key${index}`, expectedRevision: 0, scope: 'world', valueType: 'integer', value: index });
  }
  const unplaced = f.run<Scene>('scene.create', { title: 'Unplaced' });
  const branch = f.run<Scene>('scene.branch', { sceneId: unplaced.sceneId, revision: 1, divergence: 'Attached' });
  f.run('story.fact.set', { projectId: child, branchId: branch.sceneId, key: 'attached', expectedRevision: 0, scope: 'branch', valueType: 'boolean', value: true });
  const pack = buildStoryPack(f.db, { projectId: child });
  assert.deepEqual(pack.world.parentChain.map(item => item.projectId), [root, parent]);
  assert.equal(pack.entities.items.length, 55);
  assert.equal(pack.story.facts.length, 56);
  assert.deepEqual(pack.story.branches.map(item => item.branchId), [branch.sceneId]);
});

function command(args: string[], dataDirectory: string) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true,
    env: { ...process.env, STH_DATA_DIR: dataDirectory }, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
}
function successful(result: ReturnType<typeof command>) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
function filesAt(directory: string): Record<string, Buffer> {
  return Object.fromEntries(readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => { const full = join(entry.parentPath, entry.name); return [full.slice(directory.length + 1).replaceAll('\\', '/'), readFileSync(full)]; }));
}
function savedFixture(t: TestContext) {
  const f = fixture(t);
  f.db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE');
  f.db.close();
  const dbPath = join(f.directory, 'sth.sqlite');
  const destination = temporaryDirectory(t);
  return { ...f, dbPath, destination, exportTo: (out: string, flags: string[] = []) => command(['--project', f.projectId, '--out', out, '--db', dbPath, ...flags], f.directory) };
}

test('CLI extracts PNG/WAV from a read-only DB, preserves bytes and mtime, and emits byte-identical deterministic directories', t => {
  const f = savedFixture(t);
  const before = filesAt(f.directory);
  const modified = statSync(f.dbPath).mtimeMs;
  chmodSync(f.dbPath, 0o444);
  t.after(() => { if (existsSync(f.dbPath)) chmodSync(f.dbPath, 0o600); });
  const first = join(f.destination, 'first');
  const second = join(f.destination, 'second');
  successful(f.exportTo(first, ['--deterministic']));
  // Exercise default database resolution only with the explicitly isolated STH_DATA_DIR.
  successful(command(['--project', f.projectId, '--out', second, '--deterministic'], f.directory));
  assert.deepEqual(filesAt(first), filesAt(second));
  assert.deepEqual(filesAt(f.directory), before);
  assert.equal(statSync(f.dbPath).mtimeMs, modified);
  const manifest: PackManifest = JSON.parse(readFileSync(join(first, 'manifest.json'), 'utf8'));
  assert.equal(manifest.exportedAt, undefined);
  assert.equal(manifest.files.length, 6);
  assert.deepEqual(readFileSync(join(first, `assets/${digest(png)}.png`)), png);
  assert.deepEqual(readFileSync(join(first, `assets/${digest(wav)}.wav`)), wav);
  for (const [name, bytes] of Object.entries(filesAt(first))) if (name.endsWith('.json')) assert.equal(bytes.toString(), serializeJson(JSON.parse(bytes.toString()), true) + '\n');
  const absentDB = join(f.destination, 'no-database');
  assert.equal(successful(command(['--verify', first], absentDB)).verified, true);
  assert.equal(existsSync(absentDB), false);
  using readonly = new DatabaseSync(f.dbPath, { readOnly: true });
  assert.deepEqual(buildStoryPack(readonly, { projectId: f.projectId }).assets, manifest.assets);
});

test('CLI safely replaces existing exports and empty directories, and includes timestamp only when requested', t => {
  const f = savedFixture(t);
  const out = join(f.destination, 'replace');
  mkdirSync(out);
  successful(f.exportTo(out, ['--deterministic']));
  const first = filesAt(out);
  successful(f.exportTo(out, ['--deterministic']));
  assert.deepEqual(filesAt(out), first);
  successful(f.exportTo(out));
  const manifest: PackManifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.equal(new Date(manifest.exportedAt!).toISOString(), manifest.exportedAt);
  assert.deepEqual(readdirSync(f.destination), ['replace']);
});

test('strict errors do not create output or change an existing export; output safety and binary corruption retain the previous pack', t => {
  const f = savedFixture(t);
  const out = join(f.destination, 'pack');
  const missing = join(f.destination, 'must-not-create', 'pack');
  const strict = f.exportTo(missing, ['--strict', '--require-slugs']);
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stderr).error, 'export_validation_failed');
  assert.equal(existsSync(join(f.destination, 'must-not-create')), false);
  successful(f.exportTo(out, ['--deterministic']));
  const before = filesAt(out);
  assert.equal(f.exportTo(out, ['--strict', '--require-slugs']).status, 1);
  assert.deepEqual(filesAt(out), before);
  const unrelated = join(f.destination, 'unrelated');
  mkdirSync(unrelated); writeFileSync(join(unrelated, 'keep.txt'), 'Keep');
  assert.equal(f.exportTo(unrelated).status, 1);
  assert.equal(readFileSync(join(unrelated, 'keep.txt'), 'utf8'), 'Keep');
  assert.equal(f.exportTo(parse(f.destination).root).status, 1);
  assert.equal(f.exportTo(f.directory).status, 1);
  using corrupt = new DatabaseSync(f.dbPath);
  corrupt.prepare('UPDATE workspace_assets SET bytes = ? WHERE asset_id = ?').run(Buffer.alloc(png.length), f.imageId);
  const failed = f.exportTo(out);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Asset bytes do not match/);
  assert.deepEqual(filesAt(out), before);
  assert.deepEqual(readdirSync(f.destination).sort(), ['pack', 'unrelated']);
});

test('offline verification rejects modified JSON, binary, missing files, stray files and manifest/content tampering', t => {
  const f = savedFixture(t);
  const clean = join(f.destination, 'clean');
  successful(f.exportTo(clean, ['--deterministic']));
  const cases: [string, (path: string) => void][] = [
    ['json', path => writeFileSync(join(path, 'world.json'), '{}\n')],
    ['binary', path => writeFileSync(join(path, `assets/${digest(png)}.png`), Buffer.alloc(png.length))],
    ['missing', path => unlinkSync(join(path, 'characters.json'))],
    ['stray', path => writeFileSync(join(path, 'stray.txt'), 'Extra')],
    ['stray-nested', path => writeFileSync(join(path, 'assets', 'stray.txt'), 'Extra')],
    ['schema', path => changeManifest(path, manifest => { manifest.schemaVersion = 'sth-story-pack/2' as 'sth-story-pack/1'; })],
    ['duplicate', path => changeManifest(path, manifest => { manifest.files.push(manifest.files[0]); })],
    ['traversal', path => changeManifest(path, manifest => { manifest.files[0].path = '../outside'; })],
    ['content-digest', path => {
      const file = join(path, 'world.json');
      const world = JSON.parse(readFileSync(file, 'utf8')); world.project.title = 'Tampered';
      const bytes = Buffer.from(JSON.stringify(world)); writeFileSync(file, bytes);
      changeManifest(path, manifest => {
        const entry = manifest.files.find(item => item.path === 'world.json')!;
        entry.sha256 = digest(bytes); entry.byteLength = bytes.length;
      });
    }],
    ['asset-metadata', path => changeManifest(path, manifest => { manifest.assets[0].name = 'Tampered metadata'; })],
    ['counts', path => changeManifest(path, manifest => { manifest.counts.assets++; })],
  ];
  for (const [name, corrupt] of cases) {
    const directory = join(f.destination, name);
    cpSync(clean, directory, { recursive: true });
    corrupt(directory);
    const result = command(['--verify', directory], join(f.destination, 'no-db'));
    assert.equal(result.status, 1, `${name}: ${result.stdout} ${result.stderr}`);
    assert.match(result.stderr, /export_pack_failed/);
  }
  successful(command(['--verify', clean], join(f.destination, 'no-db')));
});

function changeManifest(path: string, change: (manifest: PackManifest) => void) {
  const file = join(path, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  change(manifest);
  writeFileSync(file, JSON.stringify(manifest));
}

test('CLI rejects directory links without reading through them and verifies strict errors with missing assets', t => {
  const f = savedFixture(t);
  const out = join(f.destination, 'clean');
  successful(f.exportTo(out));
  const alias = join(f.destination, 'alias');
  symlinkSync(out, alias, 'junction');
  try {
    assert.equal(command(['--verify', alias], f.directory).status, 1);
    assert.equal(f.exportTo(alias).status, 1);
    assert.equal(f.exportTo(join(alias, 'nested')).status, 1);
  } finally { unlinkSync(alias); }
  using db = new DatabaseSync(f.dbPath);
  db.prepare('DELETE FROM workspace_assets WHERE asset_id = ?').run(f.imageId);
  const missing = join(f.destination, 'missing');
  assert.equal(f.exportTo(missing, ['--strict']).status, 1);
  assert.equal(existsSync(missing), false);
  successful(f.exportTo(missing));
  successful(command(['--verify', missing], f.directory));
});
