import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Static } from '@sinclair/typebox';
import { openDatabase } from '../src/database.ts';
import { authorEntries as entityEntries } from '../src/entities/contracts.ts';
import { authorEntries, character, entryRole } from '../src/library/character-contracts.ts';
import { assertPreserved, backupTo, client, invalid, legacyDatabase, problem, setup, snapshot, temporaryDirectory } from './m2-fixture.ts';

type Character = Static<typeof character>;
const plain = { entryId: 'appearance', label: 'Appearance', blocks: [{ type: 'text' as const, text: 'Blue coat' }] };

test('character metadata create, role-only and policy-only revisions, clears, no-op, history and list preserve entry identity', t => {
  const { db, run } = setup(t);
  const first = run<Character>('character.create', { name: 'Lin', entries: [{ ...plain, role: 'visual_ref', exportPolicy: 'include' }] });
  const revise = (current: Character, fields: object) => run<Character>('character.revise', {
    characterId: first.characterId, expectedRevision: current.revision, ...fields,
  });
  assert.deepEqual(first.entries[0], { ...plain, role: 'visual_ref', exportPolicy: 'include' });
  assert.deepEqual(revise(first, { entries: first.entries }), first);
  const second = revise(first, { entries: [{ ...first.entries[0], role: 'wip' }] });
  assert.equal(second.revision, 2);
  const third = revise(second, { entries: [{ ...second.entries[0], exportPolicy: 'exclude' }] });
  assert.equal(third.revision, 3);
  const fourth = revise(third, { entries: [{ ...plain, exportPolicy: 'exclude' }] });
  assert.equal(fourth.revision, 4);
  assert.equal(Object.hasOwn(fourth.entries[0], 'role'), false);
  const fifth = revise(fourth, { entries: [plain] });
  assert.equal(fifth.revision, 5);
  assert.deepEqual(fifth.entries, [plain]);
  assert.deepEqual(revise(fifth, { entries: [plain] }), fifth);
  const carried = revise(fifth, { entries: [{ ...plain, role: 'canon_rule' }], name: 'Renamed' });
  const renamed = revise(carried, { name: 'Again' });
  assert.deepEqual(renamed.entries, carried.entries);
  assert.throws(() => revise(first, { entries: [plain] }), problem(409, 'character_revision_conflict'));
  for (const version of [first, second, third, fourth, fifth, carried, renamed]) {
    assert.deepEqual(run('character.read', { characterId: first.characterId, revision: version.revision }),
      { ...version, href: `${version.href}?revision=${version.revision}` });
  }
  assert.deepEqual(run('character.list', {}), { items: [renamed] });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('legacy character payloads omit unset and SQL-null metadata and share exact entity enums', t => {
  const { db, run } = setup(t);
  assert.deepEqual(authorEntries.items.properties.role, entityEntries.items.properties.role);
  assert.deepEqual(authorEntries.items.properties.exportPolicy, entityEntries.items.properties.exportPolicy);
  const first = run<Character>('character.create', { entries: [plain] });
  assert.deepEqual(first.entries, [plain]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM library_character_entry_meta').get()?.n, 0);
  db.prepare('INSERT INTO library_character_entry_meta VALUES (?, 1, ?, NULL, NULL)').run(first.characterId, plain.entryId);
  assert.deepEqual(run('character.read', { characterId: first.characterId }), first);
  assert.deepEqual(run('character.list', {}), { items: [first] });
  for (const role of entryRole.anyOf.map(item => item.const)) {
    const saved = run<Character>('character.create', { entries: [{ ...plain, role }] });
    assert.equal(saved.entries[0].role, role);
    assert.equal(Object.hasOwn(saved.entries[0], 'exportPolicy'), false);
  }
  for (const fields of [{ role: 'invalid' }, { exportPolicy: 'default' }, { role: null }, { exportPolicy: null }]) {
    assert.throws(() => run('character.create', { entries: [{ ...plain, ...fields }] }), invalid);
  }
  assert.throws(() => db.prepare('INSERT INTO library_character_entry_meta VALUES (?, 1, ?, ?, NULL)')
    .run(first.characterId, 'missing', 'note'), /FOREIGN KEY/);
});

test('character adoption deduplicates by content, role and export policy and carries semantic entries across later edits', t => {
  const { run } = setup(t);
  const source = run<{ sourceId: string }>('source.create', { title: 'Coat', kind: 'setting', body: 'A blue coat.' });
  const initial = run<Character>('character.create', {});
  const entry = { label: ' Coat ', text: 'Blue', references: [{ kind: 'source', id: source.sourceId, revision: 1, excerpt: 'blue coat' }] };
  const adopt = (version: Character, entries: object[]) => run<Character>('character.adopt-entries', {
    characterId: initial.characterId, expectedRevision: version.revision, entries,
  });
  const plainAdoption = adopt(initial, [entry]);
  assert.deepEqual(adopt(plainAdoption, [entry]), plainAdoption);
  const tagged = { ...entry, role: 'appearance_spec', exportPolicy: 'include' };
  const semantic = adopt(plainAdoption, [tagged, tagged]);
  assert.equal(semantic.entries.length, 2);
  assert.equal(semantic.entries[1].role, 'appearance_spec');
  assert.equal(semantic.entries[1].exportPolicy, 'include');
  assert.deepEqual(adopt(semantic, [tagged]), semantic);
  const excluded = adopt(semantic, [{ ...tagged, exportPolicy: 'exclude' }, { ...tagged, role: 'wip' }]);
  assert.equal(excluded.entries.length, 4);
  assert.deepEqual(excluded.entries.slice(0, 2), semantic.entries);
  assert.throws(() => adopt(initial, [{ ...tagged, role: 'note' }]), problem(409, 'character_revision_conflict'));
  const revised = run<Character>('character.revise', { characterId: initial.characterId, expectedRevision: excluded.revision, name: 'Lin' });
  assert.deepEqual(revised.entries, excluded.entries);
  assert.deepEqual(run<Character>('character.read', { characterId: initial.characterId, revision: semantic.revision }).entries, semantic.entries);
});

test('metadata writes and adoption roll back on receipt failure and exact step replay preserves old semantic output', t => {
  const { db, invoke, core, run } = setup(t);
  const input = { entries: [{ ...plain, role: 'wip', exportPolicy: 'exclude' }] };
  db.exec(`CREATE TRIGGER reject_meta_receipt BEFORE INSERT ON operation_receipts WHEN NEW.step_id = 'meta-retry'
    BEGIN SELECT RAISE(ABORT, 'metadata receipt failure'); END`);
  assert.throws(() => invoke('character.create', input, 'meta-retry'), /metadata receipt failure/);
  for (const table of ['library_characters', 'library_character_revisions', 'library_character_entries', 'library_character_entry_meta']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n, 0);
  }
  assert.throws(() => core.receipt('m2-test', { operationId: 'character.create', stepId: 'meta-retry' }), problem(404, 'operation_receipt_not_found'));
  db.exec('DROP TRIGGER reject_meta_receipt');
  const saved = invoke('character.create', input, 'meta-retry');
  const current = saved.result as Character;
  run('character.revise', { characterId: current.characterId, expectedRevision: 1, entries: [plain] });
  assert.deepEqual(invoke('character.create', input, 'meta-retry'), { ...saved, replayed: true });
  const source = run<{ sourceId: string }>('source.create', { title: 'Source', kind: 'setting', body: 'coat' });
  const adoption = { characterId: current.characterId, entries: [{ label: 'coat', role: 'visual_ref',
    references: [{ kind: 'source', id: source.sourceId, revision: 1, excerpt: 'coat' }] }] };
  db.exec(`CREATE TRIGGER reject_adoption BEFORE INSERT ON operation_receipts WHEN NEW.operation_id = 'character.adopt-entries'
    BEGIN SELECT RAISE(ABORT, 'adoption receipt failure'); END`);
  assert.throws(() => invoke('character.adopt-entries', adoption, 'adopt-retry'), /adoption receipt failure/);
  assert.equal(run<Character>('character.read', { characterId: current.characterId }).revision, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM library_character_entry_meta').get()?.n, 1);
});

for (const preM1 of [true, false]) test(`${preM1 ? 'pre-M1' : 'M1'} v4 characters upgrade additively and metadata survives backup, restore and historical reads`, async t => {
  const root = temporaryDirectory(t);
  const legacyDir = join(root, 'legacy');
  const restored = join(root, 'restored');
  const old = legacyDatabase(legacyDir, preM1);
  old.exec(`INSERT INTO library_characters VALUES ('legacy-character', NULL);
    INSERT INTO library_character_revisions VALUES ('legacy-character', 1, 'Lin', 'lin', 'Legacy');
    INSERT INTO library_character_entries VALUES ('legacy-character', 1, 0, 'appearance', 'Appearance');
    INSERT INTO library_character_entry_blocks (character_id, character_revision, entry_position, position, block_json)
      VALUES ('legacy-character', 1, 0, 0, '{"type":"text","text":"Blue coat"}');
    CREATE TABLE custom_extension (id TEXT PRIMARY KEY, payload BLOB) STRICT;
    INSERT INTO custom_extension VALUES ('keep', x'00ff');`);
  const receipt = client(old).invoke('project.create', { title: 'Legacy' }, 'legacy-receipt');
  const before = snapshot(old);
  try { await backupTo(legacyDir, restored); } finally { old.close(); }
  for (let pass = 0; pass < 2; pass++) {
    const db = openDatabase(restored);
    try {
      assertPreserved(db, before);
      assert.equal(db.prepare('SELECT version FROM library_character_entry_meta_schema').get()?.version, 1);
      assert.deepEqual(client(db).invoke('project.create', { title: 'Legacy' }, 'legacy-receipt'), { ...receipt, replayed: true });
    } finally { db.close(); }
  }
  const db = openDatabase(restored);
  let saved;
  try {
    const caller = client(db);
    assert.deepEqual(caller.run<Character>('character.read', { characterId: 'legacy-character' }).entries, [plain]);
    saved = caller.invoke('character.revise', { characterId: 'legacy-character', expectedRevision: 1,
      entries: [{ ...plain, role: 'appearance_spec', exportPolicy: 'include' }] }, 'new-meta');
    await backupTo(restored, join(root, 'm2-backup'));
  } finally { db.close(); }
  const backup = openDatabase(join(root, 'm2-backup'));
  try {
    const caller = client(backup);
    assert.deepEqual(caller.run('character.read', { characterId: 'legacy-character' }), saved.result);
    assert.deepEqual(caller.run<Character>('character.read', { characterId: 'legacy-character', revision: 1 }).entries, [plain]);
    assert.deepEqual(caller.core.receipt('m2-test', { operationId: 'character.revise', stepId: 'new-meta' }), { ...saved, replayed: true });
    assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { backup.close(); }
});
