import { diaryTitleSql } from '../library/storage.ts';
import { currentAnnotations, entriesAt } from '../annotations/storage.ts';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { ActorFilter, ProvenanceState, ResourceKind, ReviewStatus } from './schema.ts';

export interface SearchInput {
  projectId?: string; query?: string; kinds?: ResourceKind[]; actorKind?: ActorFilter; reviewStatus?: ReviewStatus; limit?: number;
}
export interface SearchItem {
  resourceKind: ResourceKind; resourceId: string; projectId?: string; title: string; summary: string; excerpt: string;
  revision?: number; href: string; thumbnailAssetId?: string; provenance: ProvenanceState | null; updatedAt?: string;
  meta?: Record<string, string | number | boolean>;
}
type Row = Record<string, unknown>;

// Every projection reads the current domain head. The provenance table is metadata, never the asset index.
const sceneProject = `COALESCE(c.project_id,
  (SELECT project_id FROM story_context_scopes WHERE branch_id = s.scene_id),
  (SELECT cs.project_id FROM story_branch_scenes bs JOIN story_context_scopes cs ON cs.branch_id = bs.branch_id WHERE bs.scene_id = s.scene_id),
  (SELECT oc.project_id FROM story_chapter_scenes om JOIN story_chapters oc USING (chapter_id) WHERE om.scene_id = s.origin_scene_id))`;
const sceneFrom = `story_scenes s JOIN story_scene_revisions v ON v.scene_id = s.scene_id
  AND v.revision = (SELECT MAX(revision) FROM story_scene_revisions WHERE scene_id = s.scene_id)
  LEFT JOIN story_chapter_scenes m ON m.scene_id = s.scene_id LEFT JOIN story_chapters c ON c.chapter_id = m.chapter_id`;
function projection(kind: ResourceKind, from: string, id: string, title: string, project = 'NULL', revision = 'NULL',
  summary = "''", text = summary, thumbnail = 'NULL', href?: string, order = id) {
  const paths: Record<ResourceKind, string> = { project: 'projects', character: 'characters', entity: 'entities', chapter: 'chapters',
    scene: 'scenes', draft: 'drafts', decision: 'decisions', question: 'questions', fact: 'facts', asset: 'assets', source: 'sources', diary: 'diaries' };
  return `SELECT '${kind}' AS resource_kind, ${id} AS resource_id, ${project} AS project_id, ${title} AS title,
    ${revision} AS revision, COALESCE(${summary}, '') AS summary, COALESCE(${text}, '') AS search_text,
    ${thumbnail} AS thumbnail_asset_id, ${href ?? `'/${paths[kind]}/' || ${id}`} AS href,
    ${order} AS domain_order FROM ${from}`;
}
function entryText(kind: 'character' | 'entity') {
  const prefix = kind === 'character' ? 'library_character' : 'entity';
  return `(SELECT group_concat(e.label || ' ' || COALESCE(json_extract(b.block_json, '$.text'), '') || ' ' ||
    COALESCE(json_extract(b.block_json, '$.excerpt'), ''), ' ') FROM ${prefix}_entries e
    LEFT JOIN ${prefix}_entry_blocks b ON b.${kind}_id = e.${kind}_id AND b.${kind}_revision = e.${kind}_revision AND b.entry_position = e.position
    WHERE e.${kind}_id = a.${kind}_id AND e.${kind}_revision = v.revision)`;
}
function entryThumbnail(kind: 'character' | 'entity') {
  const prefix = kind === 'character' ? 'library_character' : 'entity';
  const meta = kind === 'character' ? `JOIN library_character_entry_meta em ON em.character_id = e.character_id
    AND em.character_revision = e.character_revision AND em.entry_id = e.entry_id` : '';
  return `(SELECT json_extract(b.block_json, '$.assetId') FROM ${prefix}_entries e ${meta}
    JOIN ${prefix}_entry_blocks b ON b.${kind}_id = e.${kind}_id AND b.${kind}_revision = e.${kind}_revision AND b.entry_position = e.position
    WHERE e.${kind}_id = a.${kind}_id AND e.${kind}_revision = v.revision AND ${kind === 'character' ? 'em' : 'e'}.role = 'visual_ref'
      AND json_extract(b.block_json, '$.type') = 'image' ORDER BY e.position, b.position LIMIT 1)`;
}
const latest = (table: string, id: string) => `${table} a JOIN ${table === 'library_characters' ? 'library_character_revisions' : 'entity_revisions'} v
  ON v.${id} = a.${id} AND v.revision = (SELECT MAX(revision) FROM ${table === 'library_characters' ? 'library_character_revisions' : 'entity_revisions'} WHERE ${id} = a.${id})`;
const prose = `(SELECT group_concat(dr.title || ' ' || dr.body, ' ') FROM story_drafts d JOIN story_draft_revisions dr USING (draft_id)
  WHERE d.scene_id = s.scene_id AND (dr.revision = (SELECT MAX(revision) FROM story_draft_revisions WHERE draft_id = d.draft_id)
    OR (dr.draft_id = v.adopted_draft_id AND dr.revision = v.adopted_draft_revision)))`;
function diaryProjection(annotations = false) {
  return projection('diary', `library_diaries a JOIN library_diary_revisions v USING (note_id)
    WHERE v.revision = (SELECT MAX(revision) FROM library_diary_revisions WHERE note_id = a.note_id)`,
    'a.note_id', diaryTitleSql('v'), 'a.project_id', 'v.revision', 'v.body',
    annotations ? `v.body || ' ' || COALESCE((SELECT group_concat(av.search_text, ' ') FROM ${currentAnnotations}), '')` : 'v.body');
}

export const resourceQueries: Record<ResourceKind, string> = {
  project: projection('project', 'library_projects p LEFT JOIN library_project_profiles v USING (project_id)', 'p.project_id', 'p.title',
    'p.project_id', 'COALESCE(v.revision, 0)', 'v.summary', "COALESCE(v.summary, '') || ' ' || COALESCE(v.style_bible_json, '')",
    "json_extract(v.style_bible_json, '$.masterAssetIds[0]')"),
  character: projection('character', latest('library_characters', 'character_id'), 'a.character_id', "COALESCE(NULLIF(v.name, ''), '未命名角色')",
    'a.project_id', 'v.revision', 'v.persona', `v.persona || ' ' || COALESCE(${entryText('character')}, '')`, entryThumbnail('character')),
  entity: projection('entity', latest('entities', 'entity_id'), 'a.entity_id', 'v.name', 'a.project_id', 'v.revision', 'v.summary',
    `v.summary || ' ' || COALESCE(v.attributes_json, '') || ' ' || COALESCE(${entryText('entity')}, '')`, entryThumbnail('entity')),
  chapter: projection('chapter', 'story_chapters c', 'c.chapter_id', 'c.title', 'c.project_id', 'c.revision', "''", "''", 'NULL', undefined,
    "c.project_id || ':' || printf('%012d', c.position)"),
  scene: projection('scene', sceneFrom, 's.scene_id', 'v.title', sceneProject, 'v.revision', prose,
    `COALESCE(v.time, '') || ' ' || COALESCE(v.place, '') || ' ' || COALESCE(${prose}, '')`, 'NULL', undefined,
    "COALESCE(c.project_id, '') || ':' || printf('%012d:%012d', c.position, m.position) || ':' || s.scene_id"),
  draft: projection('draft', `${sceneFrom} JOIN story_drafts d ON d.scene_id = s.scene_id JOIN story_draft_revisions dr ON dr.draft_id = d.draft_id
    AND dr.revision = (SELECT MAX(revision) FROM story_draft_revisions WHERE draft_id = d.draft_id)`,
    'd.draft_id', 'dr.title', sceneProject, 'dr.revision', 'dr.body', 'dr.body', 'NULL', undefined, "printf('%012d', d.rowid)"),
  decision: projection('decision', `story_decisions a JOIN story_decision_revisions v USING (decision_id)
    WHERE v.revision = (SELECT MAX(revision) FROM story_decision_revisions WHERE decision_id = a.decision_id)`,
    'a.decision_id', 'v.title', 'a.project_id', 'v.revision', 'v.body'),
  question: projection('question', `story_questions a JOIN story_question_revisions v USING (question_id)
    WHERE v.revision = (SELECT MAX(revision) FROM story_question_revisions WHERE question_id = a.question_id)`,
    'a.question_id', 'v.title', 'a.project_id', 'v.revision', 'v.body'),
  fact: projection('fact', `story_facts a JOIN story_fact_revisions v USING (fact_id)
    WHERE v.revision = (SELECT MAX(revision) FROM story_fact_revisions WHERE fact_id = a.fact_id)`,
    'a.fact_id', "COALESCE(NULLIF(v.note, ''), a.key)", 'a.project_id', 'v.revision', 'v.value_json',
    "a.key || ' ' || COALESCE(v.note, '') || ' ' || v.value_json"),
  asset: projection('asset', 'workspace_assets a', 'a.asset_id', "COALESCE(a.name, '未命名素材')", 'NULL', 'NULL', 'a.kind',
    'a.kind', "CASE WHEN a.kind = 'image' THEN a.asset_id END", "'/api/web/assets/' || a.asset_id || '/content'", "printf('%012d', a.rowid)"),
  source: projection('source', `sources a JOIN source_revisions v USING (source_id)
    WHERE v.revision = (SELECT MAX(revision) FROM source_revisions WHERE source_id = a.source_id)`,
    'a.source_id', 'v.title', '(SELECT MIN(project_id) FROM source_revision_projects WHERE source_id = a.source_id AND revision = v.revision)',
    'v.revision', 'v.body', "v.body || ' ' || COALESCE(v.origin, '')"),
  diary: diaryProjection(),
};

export function toProvenanceState(row: Row): ProvenanceState {
  return {
    resourceKind: row.resource_kind as ResourceKind, resourceId: String(row.resource_id), title: String(row.title),
    ...(row.project_id == null ? {} : { projectId: String(row.project_id) }),
    createdByKind: row.created_by_kind as ProvenanceState['createdByKind'], createdByLabel: String(row.created_by_label), createdAt: String(row.created_at),
    lastEditedByKind: row.last_edited_by_kind as ProvenanceState['lastEditedByKind'], lastEditedByLabel: String(row.last_edited_by_label), lastEditedAt: String(row.last_edited_at),
    ...(row.last_revision == null ? {} : { lastRevision: Number(row.last_revision) }),
    hasHumanEdit: row.has_human_edit === 1, hasHarnessEdit: row.has_harness_edit === 1,
    coAuthored: row.has_human_edit === 1 && row.has_harness_edit === 1, reviewStatus: row.review_status as ReviewStatus,
    ...(row.review_note == null ? {} : { reviewNote: String(row.review_note) }),
    ...(row.review_updated_at == null ? {} : { reviewUpdatedAt: String(row.review_updated_at) }),
    ...(row.review_updated_by_label == null ? {} : { reviewUpdatedByLabel: String(row.review_updated_by_label) }),
  };
}

export function readResource(db: DatabaseSync, kind: ResourceKind, resourceId: string) {
  // Base-DDL consumers may not have installed the optional profile migration yet.
  if (kind === 'project' && !db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'library_project_profiles'").get()) {
    return db.prepare("SELECT 'project' AS resource_kind, project_id AS resource_id, project_id, title, 0 AS revision FROM library_projects WHERE project_id = ?")
      .get(resourceId);
  }
  return db.prepare(`SELECT resource_kind, resource_id, project_id, title, revision FROM (${resourceQueries[kind]}) WHERE resource_id = ?`).get(resourceId);
}

/** Sources can belong to several projects; unattached assets remain visible in each project inbox. */
export function projectScope(alias: string) {
  return `(${alias}.project_id = ? OR (${alias}.resource_kind = 'asset' AND ${alias}.project_id IS NULL)
    OR (${alias}.resource_kind = 'source' AND EXISTS (SELECT 1 FROM source_revision_projects sp
      WHERE sp.source_id = ${alias}.resource_id AND sp.revision = (SELECT MAX(revision) FROM source_revisions WHERE source_id = sp.source_id)
        AND sp.project_id = ?)))`;
}
export function actorScope(alias: string, actor: ActorFilter) {
  return actor === 'co_authored' ? `(${alias}.has_human_edit = 1 AND ${alias}.has_harness_edit = 1)`
    : `${alias}.${actor === 'human' ? 'has_human_edit' : 'has_harness_edit'} = 1`;
}

function annotationHit(db: DatabaseSync, row: Row, tokens: string[]) {
  if (row.resource_kind !== 'diary' || !tokens.length) return {};
  const match = entriesAt(db, String(row.resource_id), Number(row.revision)).find(item => {
    if (item.deleted) return false;
    const text = [item.title, item.note, item.quote, item.source, item.url].join(' ').normalize().toLowerCase();
    const context = `${row.title} ${row.summary}`.normalize().toLowerCase();
    return tokens.some(token => text.includes(token)) && tokens.every(token => text.includes(token) || context.includes(token));
  });
  if (!match) return {};
  return { excerpt: `注释 · ${match.title}　${match.quote ?? match.note}`.slice(0, 400),
    href: `${row.href}?annotation=${encodeURIComponent(match.annotationId)}`,
    meta: { revision: Number(row.revision), annotationId: match.annotationId } };
}

export function searchWorkspace(db: DatabaseSync, input: SearchInput): { items: SearchItem[]; total: number } {
  const kinds = input.kinds ?? Object.keys(resourceQueries) as ResourceKind[];
  if (!kinds.length) return { items: [], total: 0 };
  db.function('provenance_lower', { deterministic: true }, value => String(value ?? '').normalize().toLowerCase());
  const parameters: SQLInputValue[] = [];
  const conditions: string[] = [];
  if (input.projectId !== undefined) { conditions.push(projectScope('r')); parameters.push(input.projectId, input.projectId); }
  if (input.actorKind) conditions.push(actorScope('p', input.actorKind));
  if (input.reviewStatus) { conditions.push('p.review_status = ?'); parameters.push(input.reviewStatus); }
  const tokens = input.query?.trim().normalize().toLowerCase().split(/\s+/u).filter(Boolean) ?? [];
  for (const token of tokens) {
    conditions.push("instr(provenance_lower(r.title || ' ' || r.search_text), ?) > 0"); parameters.push(token);
  }
  const projections = [...new Set(kinds)].map(kind => kind === 'diary' && tokens.length ? diaryProjection(true) : resourceQueries[kind]);
  const query = `WITH resources AS (${projections.join(' UNION ALL ')})
    SELECT r.*, p.created_by_kind, p.created_by_label, p.created_at, p.last_edited_by_kind, p.last_edited_by_label, p.last_edited_at,
      p.last_revision, p.has_human_edit, p.has_harness_edit, p.review_status, p.review_note, p.review_updated_at, p.review_updated_by_label
    FROM resources r LEFT JOIN resource_review_states p ON p.resource_kind = r.resource_kind AND p.resource_id = r.resource_id
    ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}`;
  const total = Number(db.prepare(`SELECT COUNT(*) AS total FROM (${query})`).get(...parameters)!.total);
  const rows = db.prepare(`${query} ORDER BY p.last_edited_at DESC NULLS LAST, r.resource_kind, r.domain_order, r.resource_id LIMIT ?`)
    .all(...parameters, input.limit ?? 50);
  return { total, items: rows.map(row => ({
    resourceKind: row.resource_kind as ResourceKind, resourceId: String(row.resource_id), title: String(row.title),
    summary: String(row.summary).slice(0, 400), excerpt: String(row.summary).slice(0, 400), href: String(row.href),
    ...(row.project_id == null ? {} : { projectId: String(row.project_id) }),
    ...(row.revision == null ? {} : { revision: Number(row.revision), meta: { revision: Number(row.revision) } }),
    ...(row.thumbnail_asset_id == null ? {} : { thumbnailAssetId: String(row.thumbnail_asset_id) }),
    provenance: row.created_by_kind == null ? null : toProvenanceState(row),
    ...(row.last_edited_at == null ? {} : { updatedAt: String(row.last_edited_at) }),
    ...annotationHit(db, row, tokens),
  })) };
}
