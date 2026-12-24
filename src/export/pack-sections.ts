import type { DatabaseSync } from 'node:sqlite';
import { readAssetMetadata } from '../assets/index.ts';
import { OperationError } from '../core/index.ts';
import { readEntity, toRelation, type RelationRow } from '../entities/storage.ts';
import { readProjectProfile, resolveProfile, type ProjectProfile } from '../library/project-profile.ts';
import { readCharacter, readDiary } from '../library/storage.ts';
import { listProjectBranches } from '../story/branches.ts';
import { listDecisions, listQuestions, readContextRevision, readDecision } from '../story/decision-storage.ts';
import { readStoryFact } from '../story/facts.ts';
import { readEvent, readNarrative } from '../story/narrative-storage.ts';
import type { Branch, Narrative } from '../story/narrative-contracts.ts';
import { readDraft, readScene } from '../story/storage.ts';
import { assetExtensions, type Diagnostic, type PackContent, type PackOptions } from './contracts.ts';

export type PackDiagnostics = {
  warnings: Diagnostic[];
  errors: Diagnostic[];
  warn: (code: string, message: string, resourceKind: string, resourceId: string) => void;
  error: (code: string, message: string, resourceKind: string, resourceId: string) => void;
};

// Code-unit ordering is independent of the host locale and ICU version.
export function compareKeys(a: readonly (string | number)[], b: readonly (string | number)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

export function createPackDiagnostics(): PackDiagnostics {
  const warnings: Diagnostic[] = [];
  const errors: Diagnostic[] = [];
  return {
    warnings,
    errors,
    warn: (code, message, resourceKind, resourceId) => { warnings.push({ code, message, resourceKind, resourceId }); },
    error: (code, message, resourceKind, resourceId) => { errors.push({ code, message, resourceKind, resourceId }); },
  };
}

function projectSummary({ projectId, title, revision, kind, slug, parentProjectId, summary }: ProjectProfile) {
  return {
    projectId, title, revision, kind, summary,
    ...(slug === undefined ? {} : { slug }),
    ...(parentProjectId === undefined ? {} : { parentProjectId }),
  };
}

export function confirmedDecisions(db: DatabaseSync, projectId: string, branchId: string | null = null) {
  const scope = { projectId, branchId };
  return listDecisions(db, scope, readContextRevision(db, scope), -1, 0, 'confirmed')
    .map(pin => readDecision(db, pin.decisionId, pin.revision))
    .filter(item => item.status === 'confirmed')
    .sort((a, b) => compareKeys([a.projectId, a.decisionId, a.revision], [b.projectId, b.decisionId, b.revision]));
}

export function buildWorldSection(db: DatabaseSync, options: PackOptions, diagnostics: PackDiagnostics) {
  const { projectId, includeParent, requireSlugs } = options;
  const own = readProjectProfile(db, projectId);
  const profile = includeParent ? resolveProfile(db, own) : own;
  const parentChain = profile.parentChain ?? [];
  const projects = new Set([...parentChain.map(parent => parent.projectId), projectId]);
  const effectiveBible = includeParent ? profile.resolvedStyleBible : profile.styleBible;
  // resolveProfile returns {} even when no ancestor or child has configured a bible.
  const hasBible = [...projects].some(id => readProjectProfile(db, id).styleBible !== undefined);
  if (!hasBible) diagnostics.warn('missing_style_bible', 'The project has no effective style bible.', 'project', projectId);
  if (requireSlugs && !own.slug) {
    diagnostics.error('missing_project_slug', 'The target project needs a slug.', 'project', projectId);
  }
  const openQuestionsCount = [...projects].reduce((n, id) => {
    const scope = { projectId: id, branchId: null };
    return n + listQuestions(db, scope, readContextRevision(db, scope), -1, 0, 'open').length;
  }, 0);
  if (openQuestionsCount) {
    diagnostics.warn('unresolved_open_questions', `${openQuestionsCount} baseline questions remain open.`, 'project', projectId);
  }
  const world: PackContent['world'] = {
    project: projectSummary(own),
    parentChain,
    ...(hasBible && effectiveBible !== undefined ? { styleBible: effectiveBible } : {}),
    ...(includeParent && parentChain.length && profile.styleBibleSources ? { styleBibleSources: profile.styleBibleSources } : {}),
    confirmedDecisions: [...projects].flatMap(id => confirmedDecisions(db, id))
      .sort((a, b) => compareKeys([a.projectId, a.decisionId, a.revision], [b.projectId, b.decisionId, b.revision])),
    openQuestionsCount,
  };
  return { projects, world };
}

function collectNarratives(db: DatabaseSync, sceneIds: Set<string>, branches: Branch[]) {
  const narratives = new Map<string, Narrative>();
  const addNarrative = (id: string, revision?: number) => {
    const item = readNarrative(db, id, revision);
    narratives.set(`${item.narrativeId}:${item.revision}`, item);
  };
  for (const row of db.prepare('SELECT narrative_id, scene_id FROM story_narratives ORDER BY narrative_id').all()) {
    if (sceneIds.has(String(row.scene_id))) addNarrative(String(row.narrative_id));
  }
  for (const branch of branches) {
    for (const pin of [branch.originNarrative, branch.checkpoint.narrative]) {
      if (pin) addNarrative(pin.narrativeId, pin.revision);
    }
  }
  return narratives;
}

function collectEvents(
  db: DatabaseSync,
  sceneIds: Set<string>,
  branchIds: Set<string>,
  narratives: Map<string, Narrative>,
  branches: Branch[],
) {
  const events = new Map<string, ReturnType<typeof readEvent>>();
  const addEvent = (eventId: string, revision?: number) => {
    const event = readEvent(db, eventId, revision);
    events.set(`${eventId}:${event.revision}`, event);
  };
  for (const telling of narratives.values()) {
    for (const pin of [...telling.eventOrder, ...telling.knownEvents]) addEvent(pin.eventId, pin.revision);
  }
  for (const branch of branches) {
    for (const pin of branch.sharedEvents) addEvent(pin.eventId, pin.revision);
  }
  for (const row of db.prepare('SELECT event_id, branch_id FROM story_events ORDER BY event_id').all()) {
    if (row.branch_id !== null && !branchIds.has(String(row.branch_id))) continue;
    const event = readEvent(db, String(row.event_id));
    const matchesScene = row.branch_id !== null
      || event.evidence.some(pin => pin.kind === 'draft' && sceneIds.has(readDraft(db, pin.draftId, pin.revision).sceneId));
    // A narrative's exact version takes precedence over an unrelated current head.
    if (matchesScene && ![...events.values()].some(item => item.eventId === event.eventId)) {
      addEvent(event.eventId, event.revision);
    }
  }
  return events;
}

function collectEventOrder(db: DatabaseSync, branchIds: Set<string>, eventIds: Set<string>) {
  return db.prepare('SELECT scope_id, before_event_id, after_event_id FROM story_event_order ORDER BY scope_id, before_event_id, after_event_id').all()
    .filter(row => (row.scope_id === '' || branchIds.has(String(row.scope_id)))
      && eventIds.has(String(row.before_event_id)) && eventIds.has(String(row.after_event_id)))
    .map(row => ({
      branchId: row.scope_id === '' ? null : String(row.scope_id),
      beforeEventId: String(row.before_event_id),
      afterEventId: String(row.after_event_id),
    }));
}

function collectStoryContext(db: DatabaseSync, sceneIds: Set<string>, branches: Branch[]) {
  const branchIds = new Set(branches.map(branch => branch.branchId));
  const narratives = collectNarratives(db, sceneIds, branches);
  const events = collectEvents(db, sceneIds, branchIds, narratives, branches);
  const eventIds = new Set([...events.values()].map(item => item.eventId));
  return {
    events: [...events.values()].sort((a, b) => compareKeys([a.eventId, a.revision], [b.eventId, b.revision])),
    eventOrder: collectEventOrder(db, branchIds, eventIds),
    narratives: [...narratives.values()].sort((a, b) => compareKeys([a.narrativeId, a.revision], [b.narrativeId, b.revision])),
  };
}

function draftContent({ draftId, revision, title, body, records }: ReturnType<typeof readDraft>) {
  return { draftId, revision, title, body, ...(records === undefined ? {} : { records }) };
}

function buildChapterScene(
  db: DatabaseSync,
  sceneIdValue: string,
  includeUnadoptedScenes: boolean,
  sceneIds: Set<string>,
  collectScene: (scene: ReturnType<typeof readScene>) => void,
  diagnostics: PackDiagnostics,
) {
  const scene = readScene(db, sceneIdValue);
  sceneIds.add(scene.sceneId);
  collectScene(scene);
  const { sceneId, revision, title, time, place, characters, entities, sources, records, adopted } = scene;
  if (!adopted) diagnostics.warn('scene_missing_adopted_draft', 'The chapter scene has no adopted draft.', 'scene', sceneId);
  const draftPayload = adopted
    ? { adoptedDraft: draftContent(adopted) }
    : includeUnadoptedScenes
      ? {
          unadoptedDrafts: db.prepare('SELECT draft_id FROM story_drafts WHERE scene_id = ? ORDER BY draft_id').all(sceneId)
            .map(row => draftContent(readDraft(db, String(row.draft_id)))),
        }
      : {};
  return {
    sceneId, revision, title, characters, sources,
    ...(time === undefined ? {} : { time }),
    ...(place === undefined ? {} : { place }),
    ...(entities === undefined ? {} : { entities }),
    ...(records === undefined ? {} : { records }),
    ...draftPayload,
  };
}

export function buildChaptersAndReferences(
  db: DatabaseSync,
  options: PackOptions,
  projects: Set<string>,
  diagnostics: PackDiagnostics,
) {
  const { projectId, includeBranches, includeUnadoptedScenes } = options;
  const branches = includeBranches ? listProjectBranches(db, projectId) : [];
  const sceneIds = new Set<string>();
  const characterIds = new Set<string>();
  const entityIds = new Set<string>();
  const collectScene = (scene: ReturnType<typeof readScene>) => {
    for (const pin of scene.characters) characterIds.add(pin.characterId);
    for (const pin of scene.entities ?? []) entityIds.add(pin.entityId);
  };
  const chapters = db.prepare('SELECT * FROM story_chapters WHERE project_id = ? ORDER BY position, chapter_id').all(projectId).map(row => ({
    chapterId: String(row.chapter_id),
    projectId,
    title: String(row.title),
    position: Number(row.position),
    revision: Number(row.revision),
    scenes: db.prepare('SELECT scene_id FROM story_chapter_scenes WHERE chapter_id = ? ORDER BY position, scene_id').all(row.chapter_id)
      .map(pin => buildChapterScene(db, String(pin.scene_id), Boolean(includeUnadoptedScenes), sceneIds, collectScene, diagnostics)),
  }));
  for (const branch of branches) {
    for (const state of branch.checkpoint.characterStates) characterIds.add(state.characterId);
    collectScene(readScene(db, branch.originSceneId, branch.originSceneRevision));
    collectScene(readScene(db, branch.latestSceneId, branch.latestSceneRevision));
    sceneIds.add(branch.branchId);
    for (const row of db.prepare('SELECT scene_id FROM story_branch_scenes WHERE branch_id = ? ORDER BY scene_id').all(branch.branchId)) {
      sceneIds.add(String(row.scene_id));
    }
  }
  for (const id of sceneIds) collectScene(readScene(db, id));
  const context = collectStoryContext(db, sceneIds, branches);
  for (const telling of context.narratives) {
    if (telling.viewpoint.kind === 'character') characterIds.add(telling.viewpoint.characterId);
    collectScene(readScene(db, telling.sceneId, telling.sceneRevision));
  }
  const facts = db.prepare('SELECT fact_id, project_id, branch_id FROM story_facts ORDER BY project_id, branch_key, key, fact_id').all()
    .filter(row => (row.project_id === projectId && (includeBranches || row.branch_id === null))
      || (row.branch_id === null && projects.has(String(row.project_id))))
    .map(row => readStoryFact(db, String(row.fact_id)))
    .filter((item): item is typeof item & { status: 'active' } => item.status === 'active');
  for (const fact of facts) {
    if (fact.characterId) characterIds.add(fact.characterId);
    if (fact.entityId) entityIds.add(fact.entityId);
  }
  return { chapters, branches, context, facts, characterIds, entityIds };
}

function closePersonalNeighbors(
  entityIds: Set<string>,
  entityOwners: Map<string, unknown>,
  allRelations: ReturnType<typeof toRelation>[],
) {
  // Close the graph over personal neighbors only; other projects never leak into a pack.
  let added: boolean;
  do {
    added = false;
    for (const relation of allRelations) {
      const pairs: readonly [string, string][] = [
        [relation.fromEntityId, relation.toEntityId],
        [relation.toEntityId, relation.fromEntityId],
      ];
      for (const [a, b] of pairs) {
        if (entityIds.has(a) && !entityIds.has(b) && entityOwners.get(b) === null) {
          entityIds.add(b);
          added = true;
        }
      }
    }
  } while (added);
}

export function buildEntitiesAndCharacters(
  db: DatabaseSync,
  options: PackOptions,
  projects: Set<string>,
  characterIds: Set<string>,
  entityIds: Set<string>,
  diagnostics: PackDiagnostics,
) {
  const { includeWipEntries, requireSlugs } = options;
  const entityOwners = new Map(db.prepare('SELECT entity_id, project_id FROM entities').all().map(row => [String(row.entity_id), row.project_id]));
  for (const [id, owner] of entityOwners) {
    if (owner !== null && projects.has(String(owner))) entityIds.add(id);
    else if (owner !== null) entityIds.delete(id);
  }
  const allRelations = (db.prepare('SELECT * FROM entity_relations ORDER BY from_entity_id, relation, to_entity_id, relation_id').all() as RelationRow[]).map(toRelation);
  closePersonalNeighbors(entityIds, entityOwners, allRelations);
  const keepEntry = (entry: { role?: string; exportPolicy?: string }) => includeWipEntries
    || (entry.exportPolicy !== 'exclude' && (entry.exportPolicy !== undefined || entry.role !== 'wip'));
  const items = [...entityIds].map(id => {
    const entity = readEntity(db, id);
    if (requireSlugs && !entity.slug) {
      diagnostics.error('missing_entity_slug', 'The included entity needs a slug.', 'entity', id);
    }
    return { ...entity, entries: entity.entries.filter(keepEntry) };
  }).sort((a, b) => compareKeys([a.projectId ?? '', a.kind, a.slug ?? '', a.entityId], [b.projectId ?? '', b.kind, b.slug ?? '', b.entityId]));
  const relations = allRelations.filter(item => entityIds.has(item.fromEntityId) && entityIds.has(item.toEntityId));
  const characters = db.prepare('SELECT character_id, project_id FROM library_characters').all()
    .filter(row => row.project_id === null ? characterIds.has(String(row.character_id)) : projects.has(String(row.project_id)))
    .map(row => {
      const character = readCharacter(db, String(row.character_id));
      const entries = character.entries.filter(keepEntry);
      if (!entries.some(entry => entry.role === 'visual_ref' && entry.blocks.some(block => block.type === 'image'))) {
        diagnostics.warn('character_missing_visual_ref', 'The character has no included visual reference image.', 'character', character.characterId);
      }
      if (!entries.some(entry => entry.role === 'appearance_spec')) {
        diagnostics.warn('character_missing_appearance_spec', 'The character has no included appearance specification.', 'character', character.characterId);
      }
      return { ...character, entries };
    }).sort((a, b) => compareKeys([a.projectId ?? '', a.name, a.characterId], [b.projectId ?? '', b.name, b.characterId]));
  return { entities: { items, relations }, characters };
}

export function buildPackAssets(
  db: DatabaseSync,
  world: PackContent['world'],
  items: PackContent['entities']['items'],
  characters: PackContent['characters'],
  diagnostics: PackDiagnostics,
): PackContent['assets'] {
  const masters = new Set(world.styleBible?.masterAssetIds ?? []);
  const assetIds = new Set(masters);
  for (const card of [...items, ...characters]) {
    for (const entry of card.entries) {
      for (const block of entry.blocks) {
        if (block.type === 'image' || block.type === 'audio') assetIds.add(block.assetId);
      }
    }
  }
  const assets: PackContent['assets'] = [];
  for (const assetId of [...assetIds].sort()) {
    try {
      const asset = readAssetMetadata(db, assetId);
      if (masters.has(assetId) && asset.kind !== 'image') {
        diagnostics.error('invalid_master_asset_kind', 'A style bible master asset must be an image.', 'asset', assetId);
      }
      const ext = assetExtensions[asset.contentType];
      if (!ext) throw new Error(`Unsupported asset content type: ${asset.contentType}`);
      assets.push({ ...asset, filePath: `assets/${asset.sha256}${ext}` });
    } catch (error) {
      if (!(error instanceof OperationError) || error.code !== 'asset_not_found') throw error;
      diagnostics.error('missing_asset', 'A referenced asset does not exist.', 'asset', assetId);
    }
  }
  return assets;
}

export function buildPackRecords(
  db: DatabaseSync,
  projects: Set<string>,
  chapters: PackContent['story']['chapters'],
  items: PackContent['entities']['items'],
  characters: PackContent['characters'],
) {
  // 编入作品的记录：包内场景、候选稿和设定卡片引用的确切修订，加上归属本作品（含上级设定）的记录的当前修订。
  const recordRefs = new Map<string, { noteId: string; revision?: number }>();
  const cite = (noteId: string, revision?: number) => {
    recordRefs.set(`${noteId}:${revision ?? 'current'}`, { noteId, revision });
  };
  for (const chapter of chapters) {
    for (const scene of chapter.scenes) {
      type Citing = { records?: { noteId: string; revision: number }[] };
      const packed = scene as Citing & { adoptedDraft?: Citing; unadoptedDrafts?: Citing[] };
      const owners: Citing[] = [packed, ...(packed.adoptedDraft ? [packed.adoptedDraft] : []), ...(packed.unadoptedDrafts ?? [])];
      for (const owner of owners) {
        for (const pin of owner.records ?? []) cite(pin.noteId, pin.revision);
      }
    }
  }
  for (const card of [...items, ...characters]) {
    for (const entry of card.entries) {
      for (const block of entry.blocks as unknown as { type: string; kind?: string; id?: string; revision?: number }[]) {
        if (block.type === 'reference' && block.kind === 'diary' && block.id && block.revision) cite(block.id, block.revision);
      }
    }
  }
  for (const row of db.prepare('SELECT note_id, project_id FROM library_diaries ORDER BY note_id').all()) {
    if (row.project_id !== null && projects.has(String(row.project_id))) cite(String(row.note_id));
  }
  const seenRecords = new Set<string>();
  return [...recordRefs.values()].map(({ noteId, revision }) => readDiary(db, noteId, revision))
    .filter(item => {
      const key = `${item.noteId}:${item.revision}`;
      if (seenRecords.has(key)) return false;
      seenRecords.add(key);
      return true;
    })
    .map(({ noteId, revision, title, untitled, body, diaryDate, projectId: owner }) => ({
      noteId, revision, title, ...(untitled ? { untitled } : {}), body,
      ...(diaryDate === undefined ? {} : { diaryDate }),
      ...(owner === undefined ? {} : { projectId: owner }),
    }))
    .sort((a, b) => compareKeys([a.noteId, a.revision], [b.noteId, b.revision]));
}

export function buildPackBranches(db: DatabaseSync, projectId: string, branches: Branch[]) {
  return branches.map(({
    branchId, revision, name, divergence, originSceneId, originSceneRevision, latestSceneId, latestSceneRevision, checkpoint,
  }) => ({
    branchId, revision, name, divergence, originSceneId, originSceneRevision, latestSceneId, latestSceneRevision, checkpoint,
    confirmedDecisions: confirmedDecisions(db, projectId, branchId),
  }));
}
