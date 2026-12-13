import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { connectionsDDL } from '../src/connections.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { openDatabase } from '../src/database.ts';
import { entitiesDDL, migrateEntities } from '../src/entities/schema.ts';
import { characterEntryMetaDDL } from '../src/library/character-entry-meta.ts';
import { migrateProjectProfiles } from '../src/library/project-profile.ts';
import { migrateDecisions } from '../src/story/decision-schema.ts';
import { migrateSceneEntityPins, sceneEntityPinsDDL } from '../src/story/entity-pins.ts';
import { storyFactsDDL } from '../src/story/fact-schema.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

export const problem = (statusCode: number, code: string) => ({ name: 'OperationError', statusCode, code });
export const invalid = problem(400, 'operation_invalid_input');

export function temporaryDirectory(t: TestContext, close: () => void = () => {}) {
  // macOS exposes /var via a symlink. Use the real temporary root without relaxing CLI link checks.
  const tempRoot = realpathSync(tmpdir());
  const directory = mkdtempSync(join(tempRoot, 'sth-m2-'));
  t.after(() => {
    close();
    assert.equal(dirname(resolve(directory)), tempRoot);
    // tmpdir may intentionally be an isolated .pai directory in an independent worktree.
    assert.match(resolve(directory).slice(tempRoot.length + 1), /^sth-m2-[a-z0-9]+$/i);
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}

export function client(db: DatabaseSync, namespace = 'm2-test') {
  const core = new Operations(db, workspaceOperations);
  const invoke = (operationId: string, input: object, stepId: string = randomUUID()) => core.invoke(namespace, { operationId, input, stepId });
  const run = <T>(operationId: string, input: object, stepId?: string) => invoke(operationId, input, stepId).result as T;
  const project = (title = 'M2') => run<{ projectId: string }>('project.create', { title }).projectId;
  return { core, invoke, run, project };
}

export function setup(t: TestContext) {
  let db: DatabaseSync;
  const directory = temporaryDirectory(t, () => { if (db?.isOpen) db.close(); });
  db = openDatabase(directory);
  return { directory, db, ...client(db) };
}

export function legacyDatabase(directory: string, preM1 = false) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'sth.sqlite'));
  let ddl = workspaceDDL.replace(characterEntryMetaDDL, '').replace(storyFactsDDL, '');
  if (preM1) ddl = ddl.replace(entitiesDDL, '').replace(sceneEntityPinsDDL, '');
  db.exec(operationsDDL + ddl + connectionsDDL);
  db.exec('PRAGMA application_id=0x53746831; PRAGMA user_version=4; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
  migrateDecisions(db);
  if (!preM1) { migrateProjectProfiles(db); migrateEntities(db); migrateSceneEntityPins(db); }
  db.exec('COMMIT');
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('library_character_entry_meta', 'story_facts')").get(), undefined);
  return db;
}

export function snapshot(db: DatabaseSync) {
  const schema = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const rows = schema.filter(item => item.type === 'table').map(item => ({ name: String(item.name),
    rows: db.prepare(`SELECT * FROM "${String(item.name).replaceAll('"', '""')}"`).all() }));
  return { schema, rows };
}

export function assertPreserved(db: DatabaseSync, before: ReturnType<typeof snapshot>) {
  for (const object of before.schema) assert.deepEqual(db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name = ?').get(object.name), object);
  for (const table of before.rows) assert.deepEqual(db.prepare(`SELECT * FROM "${table.name.replaceAll('"', '""')}"`).all(), table.rows);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 4);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
}

export async function backupTo(source: string, destination: string) {
  mkdirSync(destination, { recursive: true });
  await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/backup.ts', import.meta.url)), join(destination, 'sth.sqlite')],
    { env: { ...process.env, STH_DATA_DIR: source }, windowsHide: true });
}
