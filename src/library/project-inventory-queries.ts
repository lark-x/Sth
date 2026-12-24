import type { DatabaseSync } from 'node:sqlite';
import { diaryRecencyOrder, diaryTitleSql, requireProject } from './storage.ts';
import { readProjectProfile, type ProjectProfile } from './project-profile.ts';
import { currentSources, toSourceSummary, type SourceRow } from '../sources/storage.ts';
import { judgmentHref } from '../sources/judgments.ts';
import { branchHref, listProjectBranches } from '../story/branches.ts';
import { readScene, sceneHref } from '../story/storage.ts';
import { entityHref } from '../entities/storage.ts';
import { readNarrative } from '../story/narrative-storage.ts';

export type ProjectChainRow = { project_id: string; title: string };
export type SceneItem = {
  sceneId: string;
  revision: number;
  title: string;
  status: 'adopted' | 'adopted_newer_draft' | 'unadopted' | 'empty';
  candidateCount: number;
  href: string;
  adoptedRevision?: number;
  latestDraftRevision?: number;
};
export type GapItem = {
  code: 'scene_unadopted' | 'scene_newer_draft' | 'scene_empty' | 'open_question' | 'pending_decision';
  kind: 'scene' | 'question' | 'decision';
  id: string;
  title: string;
  detail: string;
  href: string;
};

type CharacterRow = { character_id: string; project_id: string | null; name: string; revision: number };
type EntityRow = { entity_id: string; project_id: string | null; name: string; kind: string; revision: number };
type SceneQueryRow = {
  scene_id: string;
  revision: number;
  title: string;
  adopted_draft_id: string | null;
  adopted_draft_revision: number | null;
  chapter_id: string;
  position: number;
};
type AssetOwner = { kind: string; id?: string; label: string };

function chunked<T>(values: T[], size = 400): T[][] {
  const chunks: T[][] = [];
  for (let offset = 0; offset < values.length; offset += size) chunks.push(values.slice(offset, offset + size));
  return chunks;
}

function inChunks<T>(db: DatabaseSync, ids: string[], query: (placeholders: string) => string): T[] {
  return chunked(ids).flatMap(chunk => db.prepare(query(chunk.map(() => '?').join(','))).all(...chunk) as T[]);
}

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

function classifySceneRow(
  row: SceneQueryRow,
  candidateCount: number,
  latestDraftRevisions: Map<string, number>,
): { item: SceneItem; gap?: GapItem; adopted: boolean; newerDraft: boolean; unadopted: boolean; empty: boolean } {
  const href = sceneHref(row.scene_id);
  const item: SceneItem = {
    sceneId: row.scene_id,
    revision: row.revision,
    title: row.title,
    status: 'empty',
    candidateCount,
    href,
  };
  if (row.adopted_draft_id === null) {
    if (candidateCount === 0) {
      return {
        item,
        gap: { code: 'scene_empty', kind: 'scene', id: row.scene_id, title: row.title,
          detail: '还没有候选稿，可以开始写第一稿', href },
        adopted: false, newerDraft: false, unadopted: false, empty: true,
      };
    }
    item.status = 'unadopted';
    return {
      item,
      gap: { code: 'scene_unadopted', kind: 'scene', id: row.scene_id, title: row.title,
        detail: `已有 ${candidateCount} 份候选稿，尚未定稿采用`, href },
      adopted: false, newerDraft: false, unadopted: true, empty: false,
    };
  }
  const adoptedRevision = row.adopted_draft_revision!;
  item.adoptedRevision = adoptedRevision;
  const latest = latestDraftRevisions.get(row.adopted_draft_id);
  if (latest !== undefined && latest > adoptedRevision) {
    item.status = 'adopted_newer_draft';
    item.latestDraftRevision = latest;
    return {
      item,
      gap: { code: 'scene_newer_draft', kind: 'scene', id: row.scene_id, title: row.title,
        detail: `采用第 ${adoptedRevision} 版后又有新编辑（最新第 ${latest} 版）`, href },
      adopted: true, newerDraft: true, unadopted: false, empty: false,
    };
  }
  item.status = 'adopted';
  return { item, adopted: true, newerDraft: false, unadopted: false, empty: false };
}

function loadDraftStats(db: DatabaseSync, sceneIds: string[]) {
  const candidateCounts = new Map<string, number>();
  const latestDraftRevisions = new Map<string, number>();
  if (!sceneIds.length) return { candidateCounts, latestDraftRevisions };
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
  return { candidateCounts, latestDraftRevisions };
}

function collectChaptersAndScenes(db: DatabaseSync, projectId: string) {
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
    ORDER BY m.chapter_id, m.position, r.scene_id`).all(projectId) as SceneQueryRow[];
  const sceneIds = sceneRows.map(row => row.scene_id);
  const { candidateCounts, latestDraftRevisions } = loadDraftStats(db, sceneIds);
  const chaptersById = new Map(chapterRows.map(row => [row.chapter_id, {
    chapterId: row.chapter_id, title: row.title, position: row.position, revision: row.revision,
    href: `/chapters/${row.chapter_id}`, scenes: [] as SceneItem[],
  }]));
  const sceneGaps: GapItem[] = [];
  const sceneCounts = {
    chapters: chapterRows.length, scenes: 0, adoptedScenes: 0, adoptedWithNewerDraft: 0,
    unadoptedScenes: 0, emptyScenes: 0, multiCandidateScenes: 0,
  };
  for (const row of sceneRows) {
    sceneCounts.scenes++;
    const candidateCount = candidateCounts.get(row.scene_id) ?? 0;
    if (candidateCount > 1) sceneCounts.multiCandidateScenes++;
    const classified = classifySceneRow(row, candidateCount, latestDraftRevisions);
    if (classified.adopted) sceneCounts.adoptedScenes++;
    if (classified.newerDraft) sceneCounts.adoptedWithNewerDraft++;
    if (classified.unadopted) sceneCounts.unadoptedScenes++;
    if (classified.empty) sceneCounts.emptyScenes++;
    if (classified.gap) sceneGaps.push(classified.gap);
    chaptersById.get(row.chapter_id)?.scenes.push(classified.item);
  }
  return { chapters: [...chaptersById.values()], sceneIds, sceneGaps, sceneCounts };
}

function collectInitialReferences(db: DatabaseSync, projectId: string, sceneIds: string[]) {
  const characterIds = new Set<string>();
  const entityIds = new Set<string>();
  if (sceneIds.length) {
    for (const row of inChunks<{ character_id: string }>(db, sceneIds, placeholders => `SELECT DISTINCT p.character_id FROM story_scene_characters p
      WHERE (p.scene_id, p.scene_revision) IN (
        SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)) {
      characterIds.add(row.character_id);
    }
    for (const row of inChunks<{ entity_id: string }>(db, sceneIds, placeholders => `SELECT DISTINCT p.entity_id FROM story_scene_entity_pins p
      WHERE (p.scene_id, p.scene_revision) IN (
        SELECT scene_id, MAX(revision) FROM story_scene_revisions WHERE scene_id IN (${placeholders}) GROUP BY scene_id)`)) {
      entityIds.add(row.entity_id);
    }
  }
  for (const row of db.prepare(`SELECT DISTINCT r.character_id AS id FROM story_facts f
    JOIN story_fact_revisions r ON r.fact_id = f.fact_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
    WHERE f.project_id = ? AND r.status = 'active' AND r.character_id IS NOT NULL`).all(projectId) as { id: string }[]) {
    characterIds.add(row.id);
  }
  for (const row of db.prepare(`SELECT DISTINCT r.entity_id AS id FROM story_facts f
    JOIN story_fact_revisions r ON r.fact_id = f.fact_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
    WHERE f.project_id = ? AND r.status = 'active' AND r.entity_id IS NOT NULL`).all(projectId) as { id: string }[]) {
    entityIds.add(row.id);
  }
  const allCharacters = db.prepare(`SELECT c.character_id, c.project_id, r.name, r.revision
    FROM library_characters c JOIN library_character_revisions r ON r.character_id = c.character_id
      AND r.revision = (SELECT MAX(v.revision) FROM library_character_revisions v WHERE v.character_id = c.character_id)`)
    .all() as CharacterRow[];
  const allEntities = db.prepare(`SELECT e.entity_id, e.project_id, r.name, r.kind, r.revision
    FROM entities e JOIN entity_revisions r ON r.entity_id = e.entity_id
      AND r.revision = (SELECT MAX(v.revision) FROM entity_revisions v WHERE v.entity_id = e.entity_id)`)
    .all() as EntityRow[];
  return { allCharacters, allEntities, characterIds, entityIds };
}

function collectSourcesJudgmentsDiaries(db: DatabaseSync, projectId: string) {
  const sourceRows = db.prepare(`${currentSources}
    AND EXISTS (SELECT 1 FROM source_revision_projects p
      WHERE p.source_id = r.source_id AND p.revision = r.revision AND p.project_id = ?)
    ORDER BY r.source_id`).all(projectId) as SourceRow[];
  const sources = sourceRows.map(row => {
    const summary = toSourceSummary(row);
    return {
      sourceId: summary.sourceId, revision: summary.revision, kind: summary.kind, title: summary.title,
      href: summary.href, ...(summary.origin === undefined ? {} : { origin: summary.origin }),
    };
  });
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
  return { sources, judgments, diaries };
}

function draftEvidenceMatchesScene(db: DatabaseSync, eventId: string, contextSceneIds: Set<string>): boolean {
  const evidence = db.prepare(`SELECT evidence_json FROM story_event_revisions WHERE event_id = ?
    ORDER BY revision DESC LIMIT 1`).get(eventId) as { evidence_json: string } | undefined;
  const pins = JSON.parse(evidence?.evidence_json ?? '[]') as { kind?: string; draftId?: string }[];
  for (const pin of pins) {
    if (pin.kind === 'draft' && pin.draftId) {
      const owner = db.prepare('SELECT scene_id FROM story_drafts WHERE draft_id = ?').get(pin.draftId);
      if (owner && contextSceneIds.has(String(owner.scene_id))) return true;
    }
  }
  return false;
}

function collectBranchesNarrativesEvents(
  db: DatabaseSync,
  projectId: string,
  sceneIds: string[],
  characterIds: Set<string>,
) {
  const branchDetails = listProjectBranches(db, projectId);
  const branches = branchDetails.map(branch => ({
    branchId: branch.branchId, name: branch.name, divergence: branch.divergence,
    href: branchHref(branch.branchId, branch.revision),
  }));
  const branchIdSet = new Set(branchDetails.map(branch => branch.branchId));
  const contextSceneIds = new Set(sceneIds);
  for (const branch of branchDetails) {
    readScene(db, branch.originSceneId, branch.originSceneRevision);
    readScene(db, branch.latestSceneId, branch.latestSceneRevision);
    contextSceneIds.add(branch.branchId);
    for (const row of db.prepare('SELECT scene_id FROM story_branch_scenes WHERE branch_id = ?').all(branch.branchId)) {
      contextSceneIds.add(String(row.scene_id));
    }
  }
  const narrativePins: { narrativeId: string; revision?: number }[] = [];
  for (const row of db.prepare('SELECT narrative_id, scene_id FROM story_narratives ORDER BY narrative_id').all()) {
    if (contextSceneIds.has(String(row.scene_id))) narrativePins.push({ narrativeId: String(row.narrative_id) });
  }
  for (const branch of branchDetails) {
    if (branch.originNarrative) narrativePins.push(branch.originNarrative);
    if (branch.checkpoint.narrative) narrativePins.push(branch.checkpoint.narrative);
  }
  const narrativeIds = new Set<string>();
  const eventIds = new Set<string>();
  for (const pin of narrativePins) {
    const telling = readNarrative(db, pin.narrativeId, pin.revision);
    narrativeIds.add(telling.narrativeId);
    if (telling.viewpoint.kind === 'character') characterIds.add(telling.viewpoint.characterId);
    for (const event of [...telling.eventOrder, ...telling.knownEvents]) eventIds.add(event.eventId);
  }
  for (const branch of branchDetails) {
    for (const event of branch.sharedEvents) eventIds.add(event.eventId);
  }
  for (const row of db.prepare('SELECT event_id, branch_id FROM story_events ORDER BY event_id').all()) {
    const eventId = String(row.event_id);
    if (row.branch_id !== null && branchIdSet.has(String(row.branch_id))) eventIds.add(eventId);
    else if (row.branch_id === null && draftEvidenceMatchesScene(db, eventId, contextSceneIds)) eventIds.add(eventId);
  }
  return { branches, eventsCount: eventIds.size, narrativesCount: narrativeIds.size };
}

function ownershipOf(rowProjectId: string | null, projectId: string, ancestorSet: Set<string>): 'owned' | 'inherited' | 'referenced' {
  if (rowProjectId === projectId) return 'owned';
  if (rowProjectId !== null && ancestorSet.has(rowProjectId)) return 'inherited';
  return 'referenced';
}

function classifyCharactersAndEntities(
  db: DatabaseSync,
  projectId: string,
  ancestorSet: Set<string>,
  allCharacters: CharacterRow[],
  allEntities: EntityRow[],
  characterIds: Set<string>,
  entityIds: Set<string>,
) {
  const charCounts = { owned: 0, inherited: 0, referenced: 0 };
  const matchedCharacters: CharacterRow[] = [];
  for (const row of allCharacters) {
    const ownership = ownershipOf(row.project_id, projectId, ancestorSet);
    if (ownership === 'referenced' && !characterIds.has(row.character_id)) continue;
    matchedCharacters.push(row);
    charCounts[ownership]++;
  }
  const entCounts = { owned: 0, inherited: 0, referenced: 0 };
  const matchedEntities: EntityRow[] = [];
  for (const row of allEntities) {
    const ownership = ownershipOf(row.project_id, projectId, ancestorSet);
    if (ownership === 'referenced' && !entityIds.has(row.entity_id)) continue;
    matchedEntities.push(row);
    entCounts[ownership]++;
  }
  const relationIds = new Set<string>();
  const entityIdList = matchedEntities.map(row => row.entity_id);
  for (const chunk of chunked(entityIdList)) {
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db.prepare(`SELECT DISTINCT relation_id FROM entity_relations WHERE from_entity_id IN (${placeholders})
      OR to_entity_id IN (${placeholders})`).all(...chunk, ...chunk) as { relation_id: string }[];
    for (const row of rows) relationIds.add(row.relation_id);
  }
  return {
    matchedCharacters,
    matchedEntities,
    characters: matchedCharacters.map(row => ({
      characterId: row.character_id, name: row.name, revision: row.revision,
      ownership: ownershipOf(row.project_id, projectId, ancestorSet),
      href: `/characters/${encodeURIComponent(row.character_id)}`,
      ...(row.project_id === null ? {} : { projectId: row.project_id }),
    })),
    entities: matchedEntities.map(row => ({
      entityId: row.entity_id, name: row.name, kind: row.kind, revision: row.revision,
      ownership: ownershipOf(row.project_id, projectId, ancestorSet),
      href: entityHref(row.entity_id),
      ...(row.project_id === null ? {} : { projectId: row.project_id }),
    })),
    ownershipCounts: {
      charactersOwned: charCounts.owned, charactersInherited: charCounts.inherited, charactersReferenced: charCounts.referenced,
      entitiesOwned: entCounts.owned, entitiesInherited: entCounts.inherited, entitiesReferenced: entCounts.referenced,
      relations: relationIds.size,
    },
  };
}

function collectDecisionsQuestionsFacts(db: DatabaseSync, projectId: string) {
  const decisionRows = db.prepare(`SELECT d.decision_id, r.revision, r.title, r.status FROM story_decisions d
    JOIN story_decision_revisions r ON r.decision_id = d.decision_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_decision_revisions v WHERE v.decision_id = d.decision_id)
    WHERE d.project_id = ? ORDER BY d.decision_id`).all(projectId) as
    { decision_id: string; revision: number; title: string; status: 'proposed' | 'confirmed' }[];
  let pendingDecisions = 0;
  let confirmedDecisions = 0;
  const decisionGaps: GapItem[] = [];
  for (const row of decisionRows) {
    if (row.status === 'proposed') {
      pendingDecisions++;
      decisionGaps.push({
        code: 'pending_decision', kind: 'decision', id: row.decision_id, title: row.title,
        detail: 'AI 提案待作者确认生效',
        href: `/projects/${encodeURIComponent(projectId)}?step=canon&proposal=${encodeURIComponent(row.decision_id)}`,
      });
    } else confirmedDecisions++;
  }
  const questionRows = db.prepare(`SELECT q.question_id, r.revision, r.title, r.status FROM story_questions q
    JOIN story_question_revisions r ON r.question_id = q.question_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_question_revisions v WHERE v.question_id = q.question_id)
    WHERE q.project_id = ? ORDER BY q.question_id`).all(projectId) as
    { question_id: string; revision: number; title: string; status: 'open' | 'resolved' }[];
  let openQuestions = 0;
  const questionGaps: GapItem[] = [];
  for (const row of questionRows) {
    if (row.status === 'open') {
      openQuestions++;
      questionGaps.push({
        code: 'open_question', kind: 'question', id: row.question_id, title: row.title,
        detail: '待解决的开放问题',
        href: `/projects/${encodeURIComponent(projectId)}?step=canon&question=${encodeURIComponent(row.question_id)}`,
      });
    }
  }
  const facts = (db.prepare(`SELECT COUNT(*) AS n FROM story_facts f
    JOIN story_fact_revisions r ON r.fact_id = f.fact_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_fact_revisions v WHERE v.fact_id = f.fact_id)
    WHERE f.project_id = ? AND r.status = 'active'`).get(projectId) as { n: number }).n;
  return { pendingDecisions, confirmedDecisions, openQuestions, facts, decisionGaps, questionGaps };
}

function addAssetOwner(assetOwners: Map<string, AssetOwner[]>, assetId: string | null | undefined, owner: AssetOwner) {
  if (!assetId) return;
  const owners = assetOwners.get(assetId) ?? [];
  if (!owners.some(existing => existing.kind === owner.kind && existing.id === owner.id)) owners.push(owner);
  assetOwners.set(assetId, owners);
}

function collectEntryBlockAssets(
  db: DatabaseSync,
  assetOwners: Map<string, AssetOwner[]>,
  kind: 'character' | 'entity',
  items: { id: string; revision: number; name: string }[],
) {
  if (!items.length) return;
  const table = kind === 'character' ? 'library_character_entry_blocks' : 'entity_entry_blocks';
  const idCol = kind === 'character' ? 'character_id' : 'entity_id';
  const revCol = kind === 'character' ? 'character_revision' : 'entity_revision';
  const byKey = new Map(items.map(item => [`${item.id}:${item.revision}`, item.name]));
  const rows = inChunks<{ owner_id: string; owner_revision: number; asset_id: string }>(
    db,
    items.map(item => item.id),
    placeholders => `SELECT ${idCol} AS owner_id, ${revCol} AS owner_revision, json_extract(block_json, '$.assetId') AS asset_id
      FROM ${table} WHERE ${idCol} IN (${placeholders}) AND json_extract(block_json, '$.assetId') IS NOT NULL`,
  );
  for (const row of rows) {
    const label = byKey.get(`${row.owner_id}:${row.owner_revision}`);
    if (label !== undefined) addAssetOwner(assetOwners, row.asset_id, { kind, id: row.owner_id, label });
  }
}

function collectProjectAssets(
  db: DatabaseSync,
  projectId: string,
  profile: ProjectProfile,
  matchedCharacters: CharacterRow[],
  matchedEntities: EntityRow[],
) {
  const assetOwners = new Map<string, AssetOwner[]>();
  for (const assetId of profile.resolvedStyleBible?.masterAssetIds ?? profile.styleBible?.masterAssetIds ?? []) {
    addAssetOwner(assetOwners, assetId, { kind: 'world', id: projectId, label: '本作品画风母图' });
  }
  collectEntryBlockAssets(
    db,
    assetOwners,
    'character',
    matchedCharacters.map(row => ({ id: row.character_id, revision: row.revision, name: row.name })),
  );
  collectEntryBlockAssets(
    db,
    assetOwners,
    'entity',
    matchedEntities.map(row => ({ id: row.entity_id, revision: row.revision, name: row.name })),
  );
  const assetMetadata = new Map(inChunks<{ asset_id: string; kind: string; name: string | null; content_type: string }>(
    db,
    [...assetOwners.keys()],
    placeholders => `SELECT asset_id, kind, name, content_type FROM workspace_assets WHERE asset_id IN (${placeholders})`,
  ).map(row => [row.asset_id, row]));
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
  const workspaceAssets = (db.prepare('SELECT COUNT(*) AS n FROM workspace_assets').get() as { n: number }).n;
  return { assets, projectAssets: assets.length, workspaceAssets };
}

export function buildProjectInventory(db: DatabaseSync, projectId: string) {
  requireProject(db, projectId);
  const profile = readProjectProfile(db, projectId);
  const chain = parentChainOf(db, projectId);
  const ancestorSet = new Set(chain.map(row => row.project_id));
  const { chapters, sceneIds, sceneGaps, sceneCounts } = collectChaptersAndScenes(db, projectId);
  const { allCharacters, allEntities, characterIds, entityIds } = collectInitialReferences(db, projectId, sceneIds);
  const { sources, judgments, diaries } = collectSourcesJudgmentsDiaries(db, projectId);
  const { branches, eventsCount, narrativesCount } = collectBranchesNarrativesEvents(db, projectId, sceneIds, characterIds);
  const { matchedCharacters, matchedEntities, characters, entities, ownershipCounts } = classifyCharactersAndEntities(
    db, projectId, ancestorSet, allCharacters, allEntities, characterIds, entityIds,
  );
  const { pendingDecisions, confirmedDecisions, openQuestions, facts, decisionGaps, questionGaps } =
    collectDecisionsQuestionsFacts(db, projectId);
  const { assets, projectAssets, workspaceAssets } =
    collectProjectAssets(db, projectId, profile, matchedCharacters, matchedEntities);

  return {
    project: { projectId, title: profile.title },
    parentChain: chain.map(row => ({ projectId: row.project_id, title: row.title })),
    counts: {
      ...sceneCounts,
      ...ownershipCounts,
      sources: sources.length,
      judgments: judgments.length,
      diaries: diaries.length,
      branches: branches.length,
      events: eventsCount,
      narratives: narrativesCount,
      pendingDecisions,
      confirmedDecisions,
      openQuestions,
      facts,
      projectAssets,
      workspaceAssets,
    },
    chapters,
    characters,
    entities,
    sources,
    judgments,
    diaries,
    branches,
    gaps: [...sceneGaps, ...decisionGaps, ...questionGaps],
    assets,
  };
}
