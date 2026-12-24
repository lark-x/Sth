import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { buildProjectInventory } from './project-inventory-queries.ts';

const strict = { additionalProperties: false };
const id = Type.String({ minLength: 1, maxLength: 128 });
const revision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const title = Type.String({ maxLength: 300 });
const text = Type.String({ maxLength: 100_000 });
const href = Type.String({ maxLength: 2048 });
const ownership = Type.Union([Type.Literal('owned'), Type.Literal('inherited'), Type.Literal('referenced')]);
const sceneStatus = Type.Union([
  Type.Literal('adopted'), Type.Literal('adopted_newer_draft'), Type.Literal('unadopted'), Type.Literal('empty'),
]);

const projectSummary = Type.Object({ projectId: id, title }, strict);
const counts = Type.Object({
  chapters: count, scenes: count, adoptedScenes: count, adoptedWithNewerDraft: count, unadoptedScenes: count,
  emptyScenes: count, multiCandidateScenes: count,
  charactersOwned: count, charactersInherited: count, charactersReferenced: count,
  entitiesOwned: count, entitiesInherited: count, entitiesReferenced: count, relations: count,
  sources: count, judgments: count, diaries: count,
  branches: count, events: count, narratives: count,
  pendingDecisions: count, confirmedDecisions: count, openQuestions: count, facts: count,
  projectAssets: count, workspaceAssets: count,
}, strict);
const inventoryScene = Type.Object({
  sceneId: id, revision, title, status: sceneStatus, candidateCount: count, href,
  adoptedRevision: Type.Optional(revision), latestDraftRevision: Type.Optional(revision),
  branchId: Type.Optional(id),
}, strict);
const inventoryChapter = Type.Object({
  chapterId: id, title, position: revision, revision, href, scenes: Type.Array(inventoryScene),
}, strict);
const inventoryCharacter = Type.Object({
  characterId: id, name: title, revision, ownership, href, projectId: Type.Optional(id),
}, strict);
const inventoryEntity = Type.Object({
  entityId: id, name: title, kind: Type.String(), revision, ownership, href, projectId: Type.Optional(id),
}, strict);
const inventorySource = Type.Object({
  sourceId: id, revision, kind: Type.String(), title, href, origin: Type.Optional(text),
}, strict);
const inventoryJudgment = Type.Object({
  judgmentId: id, revision, title, href, scope: Type.Optional(text),
}, strict);
const inventoryDiary = Type.Object({
  noteId: id, revision, title, diaryDate: Type.String(), href,
  characterId: Type.Optional(id), characterName: Type.Optional(title),
}, strict);
const inventoryBranch = Type.Object({ branchId: id, name: title, divergence: text, href }, strict);
const gap = Type.Object({
  code: Type.Union([
    Type.Literal('scene_unadopted'), Type.Literal('scene_newer_draft'), Type.Literal('scene_empty'),
    Type.Literal('open_question'), Type.Literal('pending_decision'),
  ]),
  kind: Type.Union([Type.Literal('scene'), Type.Literal('question'), Type.Literal('decision')]),
  id, title, detail: text, href,
}, strict);
const inventoryAsset = Type.Object({
  assetId: id, kind: Type.String(), name: Type.Optional(Type.String()), contentType: Type.String(), href,
  owners: Type.Array(Type.Object({ kind: Type.String(), id: Type.Optional(id), label: Type.String() }, strict)),
}, strict);

export const projectInventory = Type.Object({
  project: projectSummary,
  parentChain: Type.Array(projectSummary, { maxItems: 4 }),
  counts,
  chapters: Type.Array(inventoryChapter),
  characters: Type.Array(inventoryCharacter),
  entities: Type.Array(inventoryEntity),
  sources: Type.Array(inventorySource),
  judgments: Type.Array(inventoryJudgment),
  diaries: Type.Array(inventoryDiary),
  branches: Type.Array(inventoryBranch),
  gaps: Type.Array(gap),
  assets: Type.Array(inventoryAsset),
}, strict);

/** One consistent read of every resource owned by, inherited by, or referenced from a project. */
export const projectInventoryOperations = [
  defineOperation({
    id: 'project.inventory', effect: 'read',
    description: 'Inventory every resource of one project in a single consistent read: chapter and scene adoption progress with actionable gaps, characters and entities split by ownership (owned / inherited from ancestors / referenced shared), linked sources, judgments, diaries, IF branches, and assets actually referenced by this project counted apart from the whole workspace asset pool.',
    inputSchema: Type.Object({ projectId: id }, strict),
    outputSchema: projectInventory,
    run({ projectId }, { db }) {
      return buildProjectInventory(db, projectId);
    },
  }),
];
