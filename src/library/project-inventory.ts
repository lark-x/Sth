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
    Type.Literal('scene_unadopted'), Type.Literal('scene_newer_draft'),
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
  code: 'scene_unadopted' | 'scene_newer_draft' | 'open_question' | 'pending_decision';
  kind: 'scene' | 'question' | 'decision'; id: string; title: string; detail: string; href: string;
};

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
        const placeholders = sceneIds.map(() => '?').join(',');
        for (const row of db.prepare(`SELECT d.scene_id, COUNT(*) AS n FROM story_drafts d
          WHERE d.scene_id IN (${placeholders}) GROUP BY d.scene_id`).all(...sceneIds) as { scene_id: string; n: number }[]) {
          candidateCounts.set(row.scene_id, row.n);
        }
        for (const row of db.prepare(`SELECT scene_id, MAX(revision) AS latest FROM story_draft_revisions
          WHERE scene_id IN (${placeholders}) GROUP BY scene_id`).all(...sceneIds) as { scene_id: string; latest: number }[]) {
          latestDraftRevisions.set(row.scene_id, row.latest);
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
          } else {
            item.status = 'unadopted';
            countsAcc.unadoptedScenes++;
            gaps.push({ code: 'scene_unadopted', kind: 'scene', id: row.scene_id, title: row.title,
              detail: `已有 ${candidateCount} 份候选稿，尚未定稿采用`, href: sceneHref(row.scene_id) });
          }
        } else {
          const adoptedRevision = row.adopted_draft_revision!;
          item.adoptedRevision = adoptedRevision;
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
        const placeholders = sceneIds.map(() => '?').join(',');
        for (const row of db.prepare(`SELECT DISTINCT p.character_id FROM story_scene_characters p
          WHERE (p.scene_id, p.scene_revision) IN (
            SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)
          .all(...sceneIds) as { character_id: string }[]) {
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
      for (const row of characters) {
        if (row.project_id === projectId) countsAcc.charactersOwned++;
        else if (row.project_id !== null && ancestorSet.has(row.project_id)) countsAcc.charactersInherited++;
        else countsAcc.charactersReferenced++;
      }

      // ---- Entities -------------------------------------------------------------
      const referencedEntityIds = new Set<string>();
      if (sceneIds.length) {
        const placeholders = sceneIds.map(() => '?').join(',');
        for (const row of db.prepare(`SELECT DISTINCT p.entity_id FROM story_scene_entity_pins p
          WHERE (p.scene_id, p.scene_revision) IN (
            SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)
          .all(...sceneIds) as { entity_id: string }[]) {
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
      const entities = allEntities.filter(row =>
        row.project_id === projectId || (row.project_id !== null && ancestorSet.has(row.project_id)) || referencedEntityIds.has(row.entity_id));
      const entityIdSet = new Set(entities.map(row => row.entity_id));
      for (const row of entities) {
        if (row.project_id === projectId) countsAcc.entitiesOwned++;
        else if (row.project_id !== null && ancestorSet.has(row.project_id)) countsAcc.entitiesInherited++;
        else countsAcc.entitiesReferenced++;
      }
      countsAcc.relations = entityIdSet.size ? (db.prepare(`SELECT COUNT(*) AS n FROM entity_relations
        WHERE from_entity_id IN (${[...entityIdSet].map(() => '?').join(',')})`).get(...entityIdSet) as { n: number }).n : 0;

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

      const diaryRows = db.prepare(`SELECT d.note_id, v.title, v.revision, v.diary_date, d.character_id,
          (SELECT name FROM library_character_revisions c WHERE c.character_id = d.character_id AND c.revision = d.character_revision) AS character_name
        FROM library_diaries d JOIN library_diary_revisions v ON v.note_id = d.note_id
          AND v.revision = (SELECT MAX(x.revision) FROM library_diary_revisions x WHERE x.note_id = d.note_id)
        WHERE d.project_id = ? ORDER BY v.diary_date DESC, d.note_id`).all(projectId) as
        { note_id: string; title: string; revision: number; diary_date: string; character_id: string | null; character_name: string | null }[];
      const diaries = diaryRows.map(row => ({
        noteId: row.note_id, revision: row.revision, title: row.title, diaryDate: row.diary_date,
        href: `/diaries/${encodeURIComponent(row.note_id)}`,
        ...(row.character_id === null ? {} : { characterId: row.character_id, characterName: row.character_name ?? '' }),
      }));
      countsAcc.diaries = diaries.length;

      // ---- Branches, events, narratives ------------------------------------------
      const branchRows = db.prepare(`SELECT s.scene_id AS branch_id, s.divergence,
          COALESCE(d.name, r.title) AS name, COALESCE(p.revision, 1) AS revision
        FROM story_scenes s
        JOIN story_scene_revisions r ON r.scene_id = s.scene_id AND r.revision = 1
        LEFT JOIN story_branch_details d ON d.branch_id = s.scene_id
        LEFT JOIN story_branch_checkpoints p ON p.branch_id = s.scene_id
          AND p.revision = (SELECT MAX(v.revision) FROM story_branch_checkpoints v WHERE v.branch_id = s.scene_id)
        WHERE s.origin_scene_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM story_chapter_scenes m JOIN story_chapters c ON c.chapter_id = m.chapter_id
          WHERE m.scene_id = s.origin_scene_id AND c.project_id = ?)
        ORDER BY s.rowid`).all(projectId) as
        { branch_id: string; divergence: string; name: string; revision: number }[];
      const branches = branchRows.map(row => ({
        branchId: row.branch_id, name: row.name, divergence: row.divergence, href: branchHref(row.branch_id, row.revision),
      }));
      countsAcc.branches = branches.length;

      const branchIds = branchRows.map(row => row.branch_id);
      countsAcc.events = branchIds.length
        ? (db.prepare(`SELECT COUNT(*) AS n FROM story_events WHERE branch_id IS NULL OR branch_id IN (${branchIds.map(() => '?').join(',')})`)
          .get(...branchIds) as { n: number }).n
        : (db.prepare(`SELECT COUNT(*) AS n FROM story_events WHERE branch_id IS NULL`).get() as { n: number }).n;
      countsAcc.narratives = (db.prepare(`SELECT COUNT(*) AS n FROM story_narratives n
        WHERE EXISTS (SELECT 1 FROM story_chapter_scenes m JOIN story_chapters c ON c.chapter_id = m.chapter_id
          WHERE m.scene_id = n.scene_id AND c.project_id = ?)`).get(projectId) as { n: number }).n;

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
            detail: 'AI 提案待作者确认生效', href: `/projects/${encodeURIComponent(projectId)}?step=canon` });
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
            detail: '待解决的开放问题', href: `/projects/${encodeURIComponent(projectId)}?step=canon` });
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
      for (const assetId of profile.styleBible?.masterAssetIds ?? []) {
        addAssetOwner(assetId, { kind: 'world', id: projectId, label: '本作品画风母图' });
      }
      const assetOwnerSources = [
        ...characters.map(row => ({ table: 'library_character_entry_blocks', idColumn: 'character_id', revisionColumn: 'character_revision',
          id: row.character_id, revision: row.revision, label: row.name, kind: 'character' })),
        ...entities.map(row => ({ table: 'entity_entry_blocks', idColumn: 'entity_id', revisionColumn: 'entity_revision',
          id: row.entity_id, revision: row.revision, label: row.name, kind: 'entity' })),
      ];
      for (const owner of assetOwnerSources) {
        const rows = db.prepare(`SELECT DISTINCT json_extract(block_json, '$.assetId') AS asset_id FROM ${owner.table}
          WHERE ${owner.idColumn} = ? AND ${owner.revisionColumn} = ? AND json_extract(block_json, '$.assetId') IS NOT NULL`)
          .all(owner.id, owner.revision) as { asset_id: string }[];
        for (const row of rows) addAssetOwner(row.asset_id, { kind: owner.kind, id: owner.id, label: owner.label });
      }
      const assetMeta = db.prepare('SELECT asset_id, kind, name, content_type FROM workspace_assets WHERE asset_id = ?');
      const assets = [...assetOwners.keys()].sort().flatMap(assetId => {
        const row = assetMeta.get(assetId) as { asset_id: string; kind: string; name: string | null; content_type: string } | undefined;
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
