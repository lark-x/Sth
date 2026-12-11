import { diaryRecencyOrder, diaryTitleSql } from './storage.ts';
import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { requireProject } from './storage.ts';
import { readProjectProfile } from './project-profile.ts';
import { currentSources, toSourceSummary, type SourceRow } from '../sources/storage.ts';
import { judgmentHref } from '../sources/judgments.ts';
import { branchHref } from '../story/branches.ts';
import { sceneHref } from '../story/storage.ts';
import { entityHref } from '../entities/storage.ts';
import { readBranch } from '../story/branches.ts';
import { readEvent, readNarrative } from '../story/narrative-storage.ts';
import { readScene, readSceneSummary } from '../story/storage.ts';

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

type ProjectChainRow = { project_id: string; title: string };

function parentChainOf(db: DatabaseSync, projectId: string): ProjectChainRow[] {
  const chain: ProjectChainRow[] = [];
  const seen = new Set([projectId]);
  let cursor = projectId;
  while (chain.length < 4) {
    const row = db.prepare('SELECT parent_project_id FROM library_project_profiles WHERE project_id = ?')
      .get(cursor) as { parent_project_id: string | null } | undefined;
    const parentId = row?.parent_project_id;
    if (parentId == null || seen.has(parentId)) break;
    seen.add(parentId);
    const parent = db.prepare('SELECT project_id, title FROM library_projects WHERE project_id = ?')
      .get(parentId) as ProjectChainRow | undefined;
    if (!parent) break;
    chain.unshift(parent);
    cursor = parentId;
  }
  return chain;
}

type SceneItem = {
  sceneId: string; revision: number; title: string;
  status: 'adopted' | 'adopted_newer_draft' | 'unadopted' | 'empty';
  candidateCount: number; href: string;
  adoptedRevision?: number; latestDraftRevision?: number;
};
type GapItem = {
  code: 'scene_unadopted' | 'scene_newer_draft' | 'scene_empty' | 'open_question' | 'pending_decision';
  kind: 'scene' | 'question' | 'decision'; id: string; title: string; detail: string; href: string;
};

function chunked<T>(values: T[], size = 400): T[][] {
  const chunks: T[][] = [];
  for (let offset = 0; offset < values.length; offset += size) chunks.push(values.slice(offset, offset + size));
  return chunks;
}

function inChunks<T>(db: DatabaseSync, ids: string[], query: (placeholders: string) => string): T[] {
  return chunked(ids).flatMap(chunk => db.prepare(query(chunk.map(() => '?').join(','))).all(...chunk) as T[]);
}

/** One consistent read of every resource owned by, inherited by, or referenced from a project. */
export const projectInventoryOperations = [
  defineOperation({
    id: 'project.inventory', effect: 'read',
    description: 'Inventory every resource of one project in a single consistent read: chapter and scene adoption progress with actionable gaps, characters and entities split by ownership (owned / inherited from ancestors / referenced shared), linked sources, judgments, diaries, IF branches, and assets actually referenced by this project counted apart from the whole workspace asset pool.',
    inputSchema: Type.Object({ projectId: id }, strict),
    outputSchema: projectInventory,
    run({ projectId }, { db }) {
      requireProject(db, projectId);
      const profile = readProjectProfile(db, projectId);
      const chain = parentChainOf(db, projectId);
      const ancestorSet = new Set(chain.map(row => row.project_id));

      // ---- Chapters and scenes ------------------------------------------------
      const chapterRows = db.prepare(`SELECT chapter_id, title, position, revision FROM story_chapters
        WHERE project_id = ? ORDER BY position, chapter_id`).all(projectId) as
        { chapter_id: string; title: string; position: number; revision: number }[];
      const sceneRows = db.prepare(`SELECT r.scene_id, r.revision, r.title, r.adopted_draft_id, r.adopted_draft_revision,
          m.chapter_id, m.position
        FROM story_scenes s
        JOIN story_scene_revisions r ON r.scene_id = s.scene_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_scene_revisions v WHERE v.scene_id = s.scene_id)
        JOIN story_chapter_scenes m ON m.scene_id = s.scene_id
        JOIN story_chapters c ON c.chapter_id = m.chapter_id
        WHERE c.project_id = ? AND s.origin_scene_id IS NULL
        ORDER BY m.chapter_id, m.position, r.scene_id`).all(projectId) as {
        scene_id: string; revision: number; title: string;
        adopted_draft_id: string | null; adopted_draft_revision: number | null;
        chapter_id: string; position: number;
      }[];
      const sceneIds = sceneRows.map(row => row.scene_id);
      const candidateCounts = new Map<string, number>();
      const latestDraftRevisions = new Map<string, number>();
      if (sceneIds.length) {
        for (const row of inChunks<{ scene_id: string; n: number }>(db, sceneIds, placeholders => `SELECT d.scene_id, COUNT(*) AS n FROM story_drafts d
          WHERE d.scene_id IN (${placeholders}) GROUP BY d.scene_id`)) {
          candidateCounts.set(row.scene_id, row.n);
        }
        for (const row of inChunks<{ scene_id: string; draft_id: string; latest: number }>(db, sceneIds, placeholders =>
          `SELECT d.scene_id, d.draft_id, MAX(r.revision) AS latest FROM story_drafts d
          JOIN story_draft_revisions r ON r.draft_id = d.draft_id
          WHERE d.scene_id IN (${placeholders}) GROUP BY d.draft_id`)) {
          latestDraftRevisions.set(row.draft_id, row.latest);
        }
      }

      const gaps: GapItem[] = [];
      const countsAcc = {
        chapters: chapterRows.length, scenes: 0, adoptedScenes: 0, adoptedWithNewerDraft: 0, unadoptedScenes: 0,
        emptyScenes: 0, multiCandidateScenes: 0,
        charactersOwned: 0, charactersInherited: 0, charactersReferenced: 0,
        entitiesOwned: 0, entitiesInherited: 0, entitiesReferenced: 0, relations: 0,
        sources: 0, judgments: 0, diaries: 0,
        branches: 0, events: 0, narratives: 0,
        pendingDecisions: 0, confirmedDecisions: 0, openQuestions: 0, facts: 0,
        projectAssets: 0, workspaceAssets: 0,
      };

      const chaptersById = new Map(chapterRows.map(row => [row.chapter_id, {
        chapterId: row.chapter_id, title: row.title, position: row.position, revision: row.revision,
        href: `/chapters/${row.chapter_id}`, scenes: [] as SceneItem[],
      }]));

      for (const row of sceneRows) {
        countsAcc.scenes++;
        const candidateCount = candidateCounts.get(row.scene_id) ?? 0;
        if (candidateCount > 1) countsAcc.multiCandidateScenes++;
        const latest = latestDraftRevisions.get(row.scene_id);
        const item: SceneItem = {
          sceneId: row.scene_id, revision: row.revision, title: row.title,
          status: 'empty', candidateCount, href: sceneHref(row.scene_id),
        };
        if (row.adopted_draft_id === null) {
          if (candidateCount === 0) {
            countsAcc.emptyScenes++;
            gaps.push({ code: 'scene_empty', kind: 'scene', id: row.scene_id, title: row.title,
              detail: '还没有候选稿，可以开始写第一稿', href: sceneHref(row.scene_id) });
          } else {
            item.status = 'unadopted';
            countsAcc.unadoptedScenes++;
            gaps.push({ code: 'scene_unadopted', kind: 'scene', id: row.scene_id, title: row.title,
              detail: `已有 ${candidateCount} 份候选稿，尚未定稿采用`, href: sceneHref(row.scene_id) });
          }
        } else {
          const adoptedRevision = row.adopted_draft_revision!;
          item.adoptedRevision = adoptedRevision;
          const latest = latestDraftRevisions.get(row.adopted_draft_id);
          if (latest !== undefined && latest > adoptedRevision) {
            item.status = 'adopted_newer_draft';
            countsAcc.adoptedScenes++;
            countsAcc.adoptedWithNewerDraft++;
            item.latestDraftRevision = latest;
            gaps.push({ code: 'scene_newer_draft', kind: 'scene', id: row.scene_id, title: row.title,
              detail: `采用第 ${adoptedRevision} 版后又有新编辑（最新第 ${latest} 版）`, href: sceneHref(row.scene_id) });
          } else {
            item.status = 'adopted';
            countsAcc.adoptedScenes++;
          }
        }
        chaptersById.get(row.chapter_id)?.scenes.push(item);
      }

      // ---- Characters ----------------------------------------------------------
      const referencedCharacterIds = new Set<string>();
      if (sceneIds.length) {
        for (const row of inChunks<{ character_id: string }>(db, sceneIds, placeholders => `SELECT DISTINCT p.character_id FROM story_scene_characters p
          WHERE (p.scene_id, p.scene_revision) IN (
            SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)) {
          referencedCharacterIds.add(row.character_id);
        }
      }
      for (const row of db.prepare(`SELECT DISTINCT r.character_id AS id FROM story_facts f
        JOIN story_fact_revisions r ON r.fact_id = f.fact_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
        WHERE f.project_id = ? AND r.status = 'active' AND r.character_id IS NOT NULL`).all(projectId) as { id: string }[]) {
        referencedCharacterIds.add(row.id);
      }
      const allCharacters = db.prepare(`SELECT c.character_id, c.project_id, r.name, r.revision
        FROM library_characters c JOIN library_character_revisions r ON r.character_id = c.character_id
          AND r.revision = (SELECT MAX(v.revision) FROM library_character_revisions v WHERE v.character_id = c.character_id)`)
        .all() as { character_id: string; project_id: string | null; name: string; revision: number }[];
      const characters = allCharacters.filter(row =>
        row.project_id === projectId || (row.project_id !== null && ancestorSet.has(row.project_id)) || referencedCharacterIds.has(row.character_id));
      const characterIds = new Set(referencedCharacterIds);
      // ---- Entities -------------------------------------------------------------
      const referencedEntityIds = new Set<string>();
      if (sceneIds.length) {
        for (const row of inChunks<{ entity_id: string }>(db, sceneIds, placeholders => `SELECT DISTINCT p.entity_id FROM story_scene_entity_pins p
          WHERE (p.scene_id, p.scene_revision) IN (
            SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)) {
          referencedEntityIds.add(row.entity_id);
        }
      }
      for (const row of db.prepare(`SELECT DISTINCT r.entity_id AS id FROM story_facts f
        JOIN story_fact_revisions r ON r.fact_id = f.fact_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
        WHERE f.project_id = ? AND r.status = 'active' AND r.entity_id IS NOT NULL`).all(projectId) as { id: string }[]) {
        referencedEntityIds.add(row.id);
      }
      const allEntities = db.prepare(`SELECT e.entity_id, e.project_id, r.name, r.kind, r.revision
        FROM entities e JOIN entity_revisions r ON r.entity_id = e.entity_id
          AND r.revision = (SELECT MAX(v.revision) FROM entity_revisions v WHERE v.entity_id = e.entity_id)`)
        .all() as { entity_id: string; project_id: string | null; name: string; kind: string; revision: number }[];
      const entityIds = new Set(referencedEntityIds);
      const entities = allEntities.filter(row =>
        row.project_id === projectId || (row.project_id !== null && ancestorSet.has(row.project_id)) || referencedEntityIds.has(row.entity_id));
      let entityIdSet = new Set(entities.map(row => row.entity_id));
      // Final relation count includes personal entities discovered through IF tellings.

      // ---- Sources, judgments, diaries ------------------------------------------
      const sourceRows = db.prepare(`${currentSources}
        AND EXISTS (SELECT 1 FROM source_revision_projects p
          WHERE p.source_id = r.source_id AND p.revision = r.revision AND p.project_id = ?)
        ORDER BY r.source_id`).all(projectId) as SourceRow[];
      const sources = sourceRows.map(row => {
        const summary = toSourceSummary(row);
        return { sourceId: summary.sourceId, revision: summary.revision, kind: summary.kind, title: summary.title,
          href: summary.href, ...(summary.origin === undefined ? {} : { origin: summary.origin }) };
      });
      countsAcc.sources = sources.length;

      const judgmentRows = db.prepare(`SELECT r.judgment_id, r.revision, r.title, r.scope
        FROM research_judgment_revisions r
        WHERE r.project_id = ? AND r.revision = (SELECT MAX(v.revision) FROM research_judgment_revisions v WHERE v.judgment_id = r.judgment_id)
        ORDER BY r.judgment_id`).all(projectId) as
        { judgment_id: string; revision: number; title: string; scope: string | null }[];
      const judgments = judgmentRows.map(row => ({
        judgmentId: row.judgment_id, revision: row.revision, title: row.title,
        href: judgmentHref(row.judgment_id, row.revision),
        ...(row.scope === null ? {} : { scope: row.scope }),
      }));
      countsAcc.judgments = judgments.length;

      const diaryRows = db.prepare(`SELECT d.note_id, ${diaryTitleSql('v')} AS title, v.revision, v.diary_date, d.character_id,
          (SELECT name FROM library_character_revisions c WHERE c.character_id = d.character_id AND c.revision = d.character_revision) AS character_name
        FROM library_diaries d JOIN library_diary_revisions v ON v.note_id = d.note_id
          AND v.revision = (SELECT MAX(x.revision) FROM library_diary_revisions x WHERE x.note_id = d.note_id)
        WHERE d.project_id = ? ORDER BY ${diaryRecencyOrder}`).all(projectId) as
        { note_id: string; title: string; revision: number; diary_date: string; character_id: string | null; character_name: string | null }[];
      const diaries = diaryRows.map(row => ({
        noteId: row.note_id, revision: row.revision, title: row.title, diaryDate: row.diary_date,
        href: `/diaries/${encodeURIComponent(row.note_id)}`,
        ...(row.character_id === null ? {} : { characterId: row.character_id, characterName: row.character_name ?? '' }),
      }));
      countsAcc.diaries = diaries.length;

      // ---- Branches, events, narratives ------------------------------------------
      const branchDetails = db.prepare('SELECT scene_id FROM story_scenes WHERE origin_scene_id IS NOT NULL ORDER BY scene_id').all()
        .map(row => readBranch(db, String(row.scene_id))).filter(branch => {
          const owner = db.prepare('SELECT project_id FROM story_context_scopes WHERE branch_id = ?').get(branch.branchId);
          if (owner) return owner.project_id === projectId;
          let origin = readSceneSummary(db, branch.branchId);
          const seen = new Set<string>();
          while (true) {
            if (seen.has(origin.sceneId)) throw new Error('Cyclic branch origin.');
            seen.add(origin.sceneId);
            if (origin.placement?.projectId === projectId) return true;
            if (!origin.branchFrom) return false;
            origin = readSceneSummary(db, origin.branchFrom.sceneId, origin.branchFrom.revision);
          }
        });
      const branches = branchDetails.map(branch => ({
        branchId: branch.branchId, name: branch.name, divergence: branch.divergence, href: branchHref(branch.branchId, branch.revision),
      }));
      countsAcc.branches = branches.length;

      const contextSceneIds = new Set(sceneIds);
      for (const branch of branchDetails) {
        for (const state of branch.checkpoint.characterStates) referencedCharacterIds.add(state.characterId);
        for (const [id, revision] of [[branch.originSceneId, branch.originSceneRevision], [branch.latestSceneId, branch.latestSceneRevision]] as const) {
          const scene = readScene(db, id, revision);
          for (const pin of scene.characters) referencedCharacterIds.add(pin.characterId);
          for (const pin of scene.entities ?? []) referencedEntityIds.add(pin.entityId);
        }
        contextSceneIds.add(branch.branchId);
        for (const row of db.prepare('SELECT scene_id FROM story_branch_scenes WHERE branch_id = ?').all(branch.branchId)) {
          contextSceneIds.add(String(row.scene_id));
        }
      }
      const narrativeIds = new Set<string>();
      const narrativePins: { narrativeId: string; revision?: number }[] = [];
      for (const row of db.prepare('SELECT narrative_id, scene_id FROM story_narratives ORDER BY narrative_id').all()) {
        if (contextSceneIds.has(String(row.scene_id))) narrativePins.push({ narrativeId: String(row.narrative_id) });
      }
      for (const branch of branchDetails) {
        for (const pin of [branch.originNarrative, branch.checkpoint.narrative]) if (pin) narrativePins.push(pin);
      }
      const eventIds = new Set<string>();
      for (const pin of narrativePins) {
        const telling = readNarrative(db, pin.narrativeId, pin.revision);
        narrativeIds.add(telling.narrativeId);
        if (telling.viewpoint.kind === 'character') characterIds.add(telling.viewpoint.characterId);
        for (const event of [...telling.eventOrder, ...telling.knownEvents]) eventIds.add(event.eventId);
      }
      for (const branch of branchDetails) for (const event of branch.sharedEvents) eventIds.add(event.eventId);
      for (const row of db.prepare('SELECT event_id, branch_id FROM story_events ORDER BY event_id').all()) {
        if (row.branch_id !== null && branchDetails.some(branch => branch.branchId === String(row.branch_id))) eventIds.add(String(row.event_id));
        if (row.branch_id === null) {
          const evidence = db.prepare(`SELECT evidence_json FROM story_event_revisions WHERE event_id = ?
            ORDER BY revision DESC LIMIT 1`).get(String(row.event_id)) as { evidence_json: string } | undefined;
          for (const pin of JSON.parse(evidence?.evidence_json ?? '[]') as { kind?: string; draftId?: string }[]) {
            if (pin.kind === 'draft' && pin.draftId) {
              const owner = db.prepare('SELECT scene_id FROM story_drafts WHERE draft_id = ?').get(pin.draftId);
              if (owner && contextSceneIds.has(String(owner.scene_id))) eventIds.add(String(row.event_id));
            }
          }
        }
      }
      for (const row of allCharacters) {
        const included = row.project_id === projectId || (row.project_id !== null && ancestorSet.has(row.project_id)) || characterIds.has(row.character_id);
        if (!included) continue;
        if (!characters.some(item => item.character_id === row.character_id)) characters.push(row);
        if (row.project_id === projectId) countsAcc.charactersOwned++;
        else if (row.project_id !== null && ancestorSet.has(row.project_id)) countsAcc.charactersInherited++;
        else countsAcc.charactersReferenced++;
      }
      for (const row of allEntities) {
        const included = row.project_id === projectId || (row.project_id !== null && ancestorSet.has(row.project_id)) || entityIds.has(row.entity_id);
        if (!included) continue;
        if (!entities.some(item => item.entity_id === row.entity_id)) entities.push(row);
        if (row.project_id === projectId) countsAcc.entitiesOwned++;
        else if (row.project_id !== null && ancestorSet.has(row.project_id)) countsAcc.entitiesInherited++;
        else countsAcc.entitiesReferenced++;
      }
      entityIdSet = new Set([...entityIdSet, ...entityIds]);
      const relationIds = new Set<string>();
      for (const chunk of chunked([...entityIdSet])) {
        const placeholders = chunk.map(() => '?').join(',');
        const rows = db.prepare(`SELECT DISTINCT relation_id FROM entity_relations WHERE from_entity_id IN (${placeholders})
          OR to_entity_id IN (${placeholders})`).all(...chunk, ...chunk) as { relation_id: string }[];
        for (const row of rows) relationIds.add(row.relation_id);
      }
      countsAcc.relations = relationIds.size;
      countsAcc.events = eventIds.size;
      countsAcc.narratives = narrativeIds.size;

      // ---- Decisions, questions, facts -------------------------------------------
      const decisionRows = db.prepare(`SELECT d.decision_id, r.revision, r.title, r.status FROM story_decisions d
        JOIN story_decision_revisions r ON r.decision_id = d.decision_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_decision_revisions v WHERE v.decision_id = d.decision_id)
        WHERE d.project_id = ? ORDER BY d.decision_id`).all(projectId) as
        { decision_id: string; revision: number; title: string; status: 'proposed' | 'confirmed' }[];
      for (const row of decisionRows) {
        if (row.status === 'proposed') {
          countsAcc.pendingDecisions++;
          gaps.push({ code: 'pending_decision', kind: 'decision', id: row.decision_id, title: row.title,
            detail: 'AI 提案待作者确认生效', href: `/projects/${encodeURIComponent(projectId)}?step=canon&proposal=${encodeURIComponent(row.decision_id)}` });
        } else countsAcc.confirmedDecisions++;
      }
      const questionRows = db.prepare(`SELECT q.question_id, r.revision, r.title, r.status FROM story_questions q
        JOIN story_question_revisions r ON r.question_id = q.question_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_question_revisions v WHERE v.question_id = q.question_id)
        WHERE q.project_id = ? ORDER BY q.question_id`).all(projectId) as
        { question_id: string; revision: number; title: string; status: 'open' | 'resolved' }[];
      for (const row of questionRows) {
        if (row.status === 'open') {
          countsAcc.openQuestions++;
          gaps.push({ code: 'open_question', kind: 'question', id: row.question_id, title: row.title,
            detail: '待解决的开放问题', href: `/projects/${encodeURIComponent(projectId)}?step=canon&question=${encodeURIComponent(row.question_id)}` });
        }
      }
      countsAcc.facts = (db.prepare(`SELECT COUNT(*) AS n FROM story_facts f
        JOIN story_fact_revisions r ON r.fact_id = f.fact_id
          AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
        WHERE f.project_id = ? AND r.status = 'active'`).get(projectId) as { n: number }).n;

      // ---- Assets actually referenced by this project ------------------------------
      const assetOwners = new Map<string, { kind: string; id?: string; label: string }[]>();
      const addAssetOwner = (assetId: string | null | undefined, owner: { kind: string; id?: string; label: string }) => {
        if (!assetId) return;
        const owners = assetOwners.get(assetId) ?? [];
        if (!owners.some(existing => existing.kind === owner.kind && existing.id === owner.id)) owners.push(owner);
        assetOwners.set(assetId, owners);
      };
      for (const assetId of profile.resolvedStyleBible?.masterAssetIds ?? profile.styleBible?.masterAssetIds ?? []) {
        addAssetOwner(assetId, { kind: 'world', id: projectId, label: '本作品画风母图' });
      }
      const assetBlocks = [
        ...inChunks<{ owner_id: string; owner_revision: number; asset_id: string }>(db, characters.map(row => row.character_id), placeholders =>
          `SELECT character_id AS owner_id, character_revision AS owner_revision, json_extract(block_json, '$.assetId') AS asset_id
            FROM library_character_entry_blocks WHERE character_id IN (${placeholders}) AND json_extract(block_json, '$.assetId') IS NOT NULL`),
        ...inChunks<{ owner_id: string; owner_revision: number; asset_id: string }>(db, entities.map(row => row.entity_id), placeholders =>
          `SELECT entity_id AS owner_id, entity_revision AS owner_revision, json_extract(block_json, '$.assetId') AS asset_id
            FROM entity_entry_blocks WHERE entity_id IN (${placeholders}) AND json_extract(block_json, '$.assetId') IS NOT NULL`),
      ];
      for (const row of assetBlocks) {
        const owner = [...characters, ...entities].find(item =>
          ('character_id' in item ? item.character_id : item.entity_id) === row.owner_id && item.revision === row.owner_revision);
        if (owner) addAssetOwner(row.asset_id, { kind: 'character_id' in owner ? 'character' : 'entity', id: row.owner_id, label: owner.name });
      }
      const assetMetadata = new Map(inChunks<{ asset_id: string; kind: string; name: string | null; content_type: string }>(db, [...assetOwners.keys()], placeholders =>
        `SELECT asset_id, kind, name, content_type FROM workspace_assets WHERE asset_id IN (${placeholders})`).map(row => [row.asset_id, row]));
      const assets = [...assetOwners.keys()].sort().flatMap(assetId => {
        const row = assetMetadata.get(assetId);
        if (!row) return [];
        return [{
          assetId, kind: row.kind, contentType: row.content_type,
          href: `/api/web/assets/${assetId}/content`,
          ...(row.name === null ? {} : { name: row.name }),
          owners: assetOwners.get(assetId)!,
        }];
      });
      countsAcc.projectAssets = assets.length;
      countsAcc.workspaceAssets = (db.prepare('SELECT COUNT(*) AS n FROM workspace_assets').get() as { n: number }).n;

      return {
        project: { projectId, title: profile.title },
        parentChain: chain.map(row => ({ projectId: row.project_id, title: row.title })),
        counts: countsAcc,
        chapters: [...chaptersById.values()],
        characters: characters.map(row => ({
          characterId: row.character_id, name: row.name, revision: row.revision,
          ownership: row.project_id === projectId ? 'owned' as const
            : row.project_id !== null && ancestorSet.has(row.project_id) ? 'inherited' as const : 'referenced' as const,
          href: `/characters/${encodeURIComponent(row.character_id)}`,
          ...(row.project_id === null ? {} : { projectId: row.project_id }),
        })),
        entities: entities.map(row => ({
          entityId: row.entity_id, name: row.name, kind: row.kind, revision: row.revision,
          ownership: row.project_id === projectId ? 'owned' as const
            : row.project_id !== null && ancestorSet.has(row.project_id) ? 'inherited' as const : 'referenced' as const,
          href: entityHref(row.entity_id),
          ...(row.project_id === null ? {} : { projectId: row.project_id }),
        })),
        sources, judgments, diaries, branches, gaps, assets,
      };
    },
  }),
];
