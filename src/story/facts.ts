import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { validateSourcePins } from '../sources/pins.ts';
import { defaultLimit, id, itemList, revision, strict } from './contracts.ts';
import { requireDecisionScope, readDecision, sameDecisionScope } from './decision-storage.ts';
import type { DecisionScope } from './decision-contracts.ts';
import {
  fact, factText, listFactsInput, setFactInput,
  type FactBasis, type FactContent, type ListFactsInput, type SetFactInput, type StoryFact,
} from './fact-contracts.ts';
import { sceneBranchId } from './branches.ts';
import { assertText, readSceneSummary } from './storage.ts';

type FactRow = {
  fact_id: string; project_id: string; branch_id: string | null; key: string; revision: number;
  status: StoryFact['status']; scope: StoryFact['scope']; value_type: StoryFact['valueType']; value_json: string;
  character_id: string | null; entity_id: string | null; scene_id: string | null; scene_revision: number | null;
  note: string | null; basis_json: string | null; created_at: string;
};
const factRows = `SELECT f.project_id, f.branch_id, f.key, r.* FROM story_facts f
  JOIN story_fact_revisions r USING (fact_id)`;
const currentFact = 'r.revision = (SELECT MAX(revision) FROM story_fact_revisions WHERE fact_id = f.fact_id)';

function toFact(row: FactRow): StoryFact {
  return {
    factId: row.fact_id, projectId: row.project_id, branchId: row.branch_id, key: row.key,
    revision: row.revision, status: row.status, scope: row.scope, valueType: row.value_type,
    value: JSON.parse(row.value_json) as StoryFact['value'], createdAt: row.created_at,
    ...(row.character_id === null ? {} : { characterId: row.character_id }),
    ...(row.entity_id === null ? {} : { entityId: row.entity_id }),
    ...(row.scene_id === null ? {} : { scene: { sceneId: row.scene_id, revision: row.scene_revision! } }),
    ...(row.note === null ? {} : { note: row.note }),
    ...(row.basis_json === null ? {} : { basis: JSON.parse(row.basis_json) as FactBasis }),
  };
}

export function readStoryFact(db: DatabaseSync, factId: string, revision?: number): StoryFact {
  const row = db.prepare(`${factRows} WHERE f.fact_id = ? AND (? IS NULL OR r.revision = ?)
    ORDER BY r.revision DESC LIMIT 1`).get(factId, revision ?? null, revision ?? null) as FactRow | undefined;
  if (!row) throw new OperationError(404, revision === undefined ? 'story_fact_not_found' : 'story_fact_revision_not_found',
    'The requested story fact version was not found.');
  return toFact(row);
}

function requireFactRevision(actual: number, expected: number) {
  if (actual !== expected) throw new OperationError(409, 'story_fact_revision_conflict',
    `The story fact is at revision ${actual}. Read it before retrying.`);
}

function requireTarget(db: DatabaseSync, projectId: string, kind: 'character' | 'entity', targetId?: string) {
  if (targetId === undefined) return;
  const table = kind === 'character' ? 'library_characters' : 'entities';
  const row = db.prepare(`SELECT project_id FROM ${table} WHERE ${kind}_id = ?`).get(targetId);
  if (!row) throw new OperationError(404, `${kind}_not_found`, `The referenced ${kind} was not found.`);
  if (row.project_id !== null && row.project_id !== projectId) {
    throw new OperationError(409, 'story_fact_project_mismatch', `The referenced ${kind} belongs to another project.`);
  }
}

function prepareContent(db: DatabaseSync, owner: DecisionScope, input: SetFactInput): FactContent {
  const { scope, valueType, value, characterId, entityId, scene, note, basis } = input;
  const matches = valueType === 'integer' ? Number.isSafeInteger(value) : typeof value === valueType;
  if (!matches) throw new OperationError(400, 'story_fact_value_type_mismatch', 'The fact value must match valueType.');
  assertText(typeof value === 'string' ? value : undefined, note);
  if ((scope === 'character' && characterId === undefined) || (scope === 'entity' && entityId === undefined)
    || (scope === 'branch' && owner.branchId === null)) {
    throw new OperationError(400, 'story_fact_target_required', 'Provide the character, entity or branch required by the fact scope.');
  }
  requireTarget(db, owner.projectId, 'character', characterId);
  requireTarget(db, owner.projectId, 'entity', entityId);
  if (scene) {
    const pinned = readSceneSummary(db, scene.sceneId, scene.revision);
    if (sceneBranchId(db, scene.sceneId, pinned.branchFrom !== undefined) !== owner.branchId) {
      throw new OperationError(409, 'story_basis_branch_mismatch', 'Pin a scene in the fact branch.');
    }
    if (pinned.placement && pinned.placement.projectId !== owner.projectId) {
      throw new OperationError(409, 'story_project_mismatch', 'The pinned scene is placed in another project.');
    }
  }
  if (basis?.decision) {
    const decision = readDecision(db, basis.decision.decisionId, basis.decision.revision);
    sameDecisionScope(decision, owner);
    if (decision.status !== 'confirmed') {
      throw new OperationError(409, 'story_fact_confirmed_decision_required', 'Pin an exact confirmed decision version.');
    }
  }
  const sources = validateSourcePins(db, basis?.sources ?? []).map(({ href: _, ...pin }) => pin);
  const preparedBasis = {
    ...(basis?.decision === undefined ? {} : { decision: basis.decision }), ...(sources.length ? { sources } : {}),
  };
  return {
    scope, valueType, value, ...(characterId === undefined ? {} : { characterId }), ...(entityId === undefined ? {} : { entityId }),
    ...(scene === undefined ? {} : { scene }), ...(note === undefined ? {} : { note }),
    ...(Object.keys(preparedBasis).length ? { basis: preparedBasis } : {}),
  };
}

function contentOf({ factId, projectId, branchId, key, revision, status, createdAt, ...content }: StoryFact): FactContent {
  return content;
}

function writeFact(db: DatabaseSync, factId: string, revision: number, status: StoryFact['status'], content: FactContent) {
  if (!db.isTransaction) throw new Error('Story fact writes require the operation transaction.');
  if (!Number.isSafeInteger(revision)) throw new OperationError(409, 'story_revision_exhausted', 'The revision limit was reached.');
  db.prepare(`INSERT INTO story_fact_revisions
    (fact_id, revision, status, scope, value_type, value_json, character_id, entity_id, scene_id, scene_revision, note, basis_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(factId, revision, status, content.scope, content.valueType,
      JSON.stringify(content.value), content.characterId ?? null, content.entityId ?? null,
      content.scene?.sceneId ?? null, content.scene?.revision ?? null, content.note ?? null,
      content.basis === undefined ? null : JSON.stringify(content.basis), new Date().toISOString());
  return readStoryFact(db, factId, revision);
}

export function listStoryFacts(db: DatabaseSync, input: ListFactsInput) {
  const { projectId, branchId = null, includeBaseline = false, includeDeleted = false, limit = defaultLimit, offset = 0 } = input;
  requireDecisionScope(db, { projectId, branchId });
  assertText(input.keyPrefix);
  const merged = branchId !== null && includeBaseline;
  const conditions = ['f.project_id = ?', currentFact];
  const parameters: SQLInputValue[] = [projectId];
  if (merged) {
    // Resolve overrides before filters/pagination, including tombstones and changed scopes or scenes.
    conditions.push(`(f.branch_key = ? OR (f.branch_key = '' AND NOT EXISTS (
      SELECT 1 FROM story_facts override WHERE override.project_id = f.project_id AND override.branch_key = ? AND override.key = f.key)))`);
    parameters.push(branchId, branchId);
  } else {
    conditions.push('f.branch_key = ?');
    parameters.push(branchId ?? '');
  }
  if (!includeDeleted) conditions.push("r.status = 'active'");
  for (const [column, value] of [
    ['r.scene_id', input.sceneId], ['r.scope', input.scope], ['r.character_id', input.characterId], ['r.entity_id', input.entityId],
  ] as const) {
    if (value !== undefined) { conditions.push(`${column} = ?`); parameters.push(value); }
  }
  if (input.keyPrefix !== undefined) {
    conditions.push('substr(f.key, 1, length(?)) = ?');
    parameters.push(input.keyPrefix, input.keyPrefix);
  }
  return (db.prepare(`${factRows} WHERE ${conditions.join(' AND ')} ORDER BY f.key, f.fact_id LIMIT ? OFFSET ?`)
    .all(...parameters, limit, offset) as FactRow[]).map(toFact);
}

export const storyFactOperations = [
  defineOperation({
    id: 'story.fact.set', effect: 'write',
    description: 'Set a complete fact in one project and optional branch. expectedRevision 0 creates a new key; otherwise supply the current revision to replace or revive it. Omitted optional content fields are cleared. Values must match valueType. Identical active content is a no-op. Basis pins exact confirmed decisions in the same scope and exact source excerpts.',
    inputSchema: setFactInput, outputSchema: fact,
    run(input, { db }) {
      const owner = { projectId: input.projectId, branchId: input.branchId ?? null };
      requireDecisionScope(db, owner);
      const identity = db.prepare('SELECT fact_id FROM story_facts WHERE project_id = ? AND branch_key = ? AND key = ?')
        .get(owner.projectId, owner.branchId ?? '', input.key);
      const current = identity ? readStoryFact(db, String(identity.fact_id)) : undefined;
      requireFactRevision(current?.revision ?? 0, input.expectedRevision);
      const content = prepareContent(db, owner, input);
      if (current?.status === 'active' && isDeepStrictEqual(contentOf(current), content)) return current;
      const factId = current?.factId ?? randomUUID();
      if (!current) {
        // Claim legacy unassigned branches by the existing context ownership rule, without advancing decision context.
        db.prepare(`INSERT INTO story_context_scopes (project_id, branch_key, branch_id) VALUES (?, ?, ?)
          ON CONFLICT (project_id, branch_key) DO NOTHING`).run(owner.projectId, owner.branchId ?? '', owner.branchId);
        db.prepare('INSERT INTO story_facts (fact_id, project_id, branch_key, branch_id, key) VALUES (?, ?, ?, ?, ?)')
          .run(factId, owner.projectId, owner.branchId ?? '', owner.branchId, input.key);
      }
      return writeFact(db, factId, (current?.revision ?? 0) + 1, 'active', content);
    },
  }),
  defineOperation({
    id: 'story.fact.read', effect: 'read', description: 'Read the latest or an exact historical fact revision, including tombstones and immutable basis pins.',
    inputSchema: Type.Object({ factId: id, revision: Type.Optional(revision) }, strict), outputSchema: fact,
    run: ({ factId, revision }, { db }) => readStoryFact(db, factId, revision),
  }),
  defineOperation({
    id: 'story.fact.list', effect: 'read',
    description: 'List current facts ordered by key and factId. Omitted or null branchId selects the project baseline. includeBaseline merges baseline keys into a selected branch; branch entries, including tombstones, override baseline before filtering and pagination. includeDeleted defaults to false. keyPrefix is a literal, case-sensitive prefix.',
    inputSchema: listFactsInput, outputSchema: itemList(fact),
    run: (input, { db }) => ({ items: listStoryFacts(db, input) }),
  }),
  defineOperation({
    id: 'story.fact.delete', effect: 'write', description: 'Append a deleted revision while preserving the fact identity and history. Supply its current expectedRevision; deleting an already deleted head is a no-op. Omitted note keeps the previous note.',
    inputSchema: Type.Object({ factId: id, expectedRevision: revision, note: Type.Optional(factText) }, strict), outputSchema: fact,
    run({ factId, expectedRevision, note }, { db }) {
      assertText(note);
      const current = readStoryFact(db, factId);
      requireFactRevision(current.revision, expectedRevision);
      if (current.status === 'deleted') return current;
      return writeFact(db, factId, current.revision + 1, 'deleted', { ...contentOf(current), ...(note === undefined ? {} : { note }) });
    },
  }),
];
