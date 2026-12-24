import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { connectionsDDL } from '../src/connections.ts';
import { Operations, operationsDDL, type OperationWriteEvent } from '../src/core/index.ts';
import { migrateCharacterEntryMeta } from '../src/library/character-entry-meta.ts';
import { migrateProjectProfiles } from '../src/library/project-profile.ts';
import { migrateEntities } from '../src/entities/schema.ts';
import { migrateDecisions } from '../src/story/decision-schema.ts';
import { migrateSceneEntityPins } from '../src/story/entity-pins.ts';
import { migrateStoryFacts } from '../src/story/fact-schema.ts';
import { migrateProvenance } from '../src/provenance/schema.ts';
import { affected } from '../src/provenance/recorder.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

function fakeEvent(
  db: DatabaseSync,
  operationId: string,
  input: Record<string, unknown>,
  result: unknown,
): OperationWriteEvent {
  return { db, namespace: 'web:owner', operationId, input, result, stepId: 'step-1' };
}

function makeDb() {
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
  } finally {
    db.exec('COMMIT');
  }
  return db;
}

test('affected ignores unchanged revisions and unknown operations', () => {
  const db = new DatabaseSync(':memory:');
  try {
    assert.deepEqual(affected(fakeEvent(db, 'scene.revise', { expectedRevision: 3 }, { sceneId: 's1', revision: 3 })), []);
    assert.deepEqual(affected(fakeEvent(db, 'unknown.op', {}, { id: 'x' })), []);
  } finally {
    db.close();
  }
});

test('affected maps declarative operation targets, actions, and custom summaries', () => {
  const db = new DatabaseSync(':memory:');
  try {
    assert.deepEqual(
      affected(fakeEvent(db, 'entity.relation.add', { expectedRevision: 1 }, { entity: { entityId: 'e1', revision: 2 } })),
      [{ kind: 'entity', id: 'e1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'entity.relation.remove', { expectedRevision: 2 }, { entity: { entityId: 'e1', revision: 3 } })),
      [{ kind: 'entity', id: 'e1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'project.profile.revise', { expectedRevision: 0 }, { projectId: 'p1', revision: 1 })),
      [{ kind: 'project', id: 'p1', action: 'updated', summary: '更新世界观与视觉设定' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'decision.propose', {}, { decisionId: 'd1', revision: 1 })),
      [{ kind: 'decision', id: 'd1', action: 'created' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'decision.propose', { decisionId: 'd1' }, { decisionId: 'd1', revision: 2 })),
      [{ kind: 'decision', id: 'd1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'decision.confirm', {}, { decisionId: 'd1', revision: 3 })),
      [{ kind: 'decision', id: 'd1', action: 'confirmed' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'question.save', {}, { questionId: 'q1', revision: 1 })),
      [{ kind: 'question', id: 'q1', action: 'created' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'question.save', { questionId: 'q1' }, { questionId: 'q1', revision: 2 })),
      [{ kind: 'question', id: 'q1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'story.fact.set', { expectedRevision: 0 }, { factId: 'f1', revision: 1 })),
      [{ kind: 'fact', id: 'f1', action: 'created' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'story.fact.set', { expectedRevision: 1 }, { factId: 'f1', revision: 2 })),
      [{ kind: 'fact', id: 'f1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'scene.adopt', {}, { sceneId: 's1', revision: 2 })),
      [{ kind: 'scene', id: 's1', action: 'adopted' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'character.adopt-entries', {}, { characterId: 'c1', revision: 2 })),
      [{ kind: 'character', id: 'c1', action: 'adopted' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'scene.branch', {}, { sceneId: 's2', revision: 1 })),
      [{ kind: 'scene', id: 's2', action: 'created' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'asset.import', {}, { assetId: 'a1' })),
      [{ kind: 'asset', id: 'a1', action: 'imported' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'diary.save', {}, { diaryId: 'legacy-d1', revision: 1 })),
      [{ kind: 'diary', id: 'legacy-d1', action: 'updated' }],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'research.reflection.create', {}, { noteId: 'n1', revision: 1 })),
      [{ kind: 'diary', id: 'n1', action: 'created' }],
    );
    assert.throws(
      () => affected(fakeEvent(db, 'scene.revise', {}, { revision: 2 })),
      /Missing provenance resource identity for scene\.revise\./,
    );
  } finally {
    db.close();
  }
});

test('affected returns draft and scene descriptors with scene titles for draft writes', () => {
  const db = makeDb();
  try {
    const core = new Operations(db, workspaceOperations);
    const { result: scene } = core.invoke('web:owner', {
      operationId: 'scene.create',
      stepId: 's-1',
      input: { title: '雨夜渡口' },
    }) as { result: { sceneId: string; revision: number } };
    assert.deepEqual(
      affected(fakeEvent(db, 'draft.create', {}, { draftId: 'dr-1', sceneId: scene.sceneId, revision: 1 })),
      [
        { kind: 'draft', id: 'dr-1', action: 'created' },
        { kind: 'scene', id: scene.sceneId, action: 'updated', summary: '新增场景候选稿「雨夜渡口」' },
      ],
    );
    assert.deepEqual(
      affected(fakeEvent(db, 'draft.revise', {}, { draftId: 'dr-1', sceneId: scene.sceneId, revision: 2 })),
      [
        { kind: 'draft', id: 'dr-1', action: 'updated' },
        { kind: 'scene', id: scene.sceneId, action: 'updated', summary: '修订场景正文「雨夜渡口」' },
      ],
    );
  } finally {
    db.close();
  }
});
