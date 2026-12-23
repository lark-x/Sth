import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { OperationError, type OperationWriteEvent } from '../core/index.ts';
import { actorScope, projectScope, readResource, resourceQueries, toProvenanceState } from './search.ts';
import type { ActorFilter, ProvenanceAction, ProvenanceEvent, ProvenanceState, ResourceKind, ReviewStatus } from './schema.ts';

export function resolveActor(db: DatabaseSync, namespace: string): { actorKind: 'human' | 'harness'; actorLabel: string } {
  if (namespace === 'web:owner') return { actorKind: 'human', actorLabel: '我' };
  if (namespace.startsWith('connection:')) {
    const row = db.prepare('SELECT client_name FROM connections WHERE id = ?').get(namespace.slice('connection:'.length));
    return { actorKind: 'harness', actorLabel: String(row?.client_name || 'AI 助手') };
  }
  return { actorKind: 'harness', actorLabel: namespace };
}
export function readProvenanceState(db: DatabaseSync, kind: ResourceKind, id: string): ProvenanceState | undefined {
  const row = db.prepare('SELECT * FROM resource_review_states WHERE resource_kind = ? AND resource_id = ?').get(kind, id);
  return row && toProvenanceState(row);
}
function nextTime(db: DatabaseSync, kind: ResourceKind, id: string) {
  const row = db.prepare(`SELECT MAX(stamp) AS stamp FROM (
    SELECT last_edited_at AS stamp FROM resource_review_states WHERE resource_kind = ? AND resource_id = ?
    UNION ALL SELECT review_updated_at FROM resource_review_states WHERE resource_kind = ? AND resource_id = ?
    UNION ALL SELECT MAX(created_at) FROM resource_provenance_events WHERE resource_kind = ? AND resource_id = ?)`)
    .get(kind, id, kind, id, kind, id);
  return new Date(Math.max(Date.now(), row?.stamp ? Date.parse(String(row.stamp)) + 1 : 0)).toISOString();
}
function insertEvent(db: DatabaseSync, event: Omit<ProvenanceEvent, 'eventId'>) {
  db.prepare(`INSERT INTO resource_provenance_events
    (event_id, resource_kind, resource_id, project_id, revision, operation_id, action, actor_kind, actor_label, namespace, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), event.resourceKind, event.resourceId, event.projectId ?? null,
      event.revision ?? null, event.operationId, event.action, event.actorKind, event.actorLabel, event.namespace, event.summary, event.createdAt);
}
type Descriptor = { kind: ResourceKind; id: string; action: ProvenanceAction; summary?: string };
const names: Record<ResourceKind, string> = { project: '作品', character: '人物', entity: '设定', chapter: '章节', scene: '场景',
  draft: '候选稿', decision: '决定', question: '问题', fact: '事实', asset: '素材', source: '资料', diary: '日记' };
function affected(event: OperationWriteEvent): Descriptor[] {
  const { operationId: op, input } = event;
  const result = event.result as Record<string, unknown>;
  const value = op.startsWith('entity.relation.') ? result.entity as Record<string, unknown> : result;
  // An unchanged revision is a domain no-op, not a new human/AI contribution.
  if (input.expectedRevision !== undefined && input.expectedRevision === value.revision) return [];
  let kind: ResourceKind;
  let id: unknown;
  let action: ProvenanceAction = 'updated';
  if (['project.create', 'project.profile.revise'].includes(op)) { kind = 'project'; id = value.projectId; }
  else if (['character.create', 'character.revise', 'character.adopt-entries'].includes(op)) { kind = 'character'; id = value.characterId; }
  else if (['entity.create', 'entity.revise', 'entity.relation.add', 'entity.relation.remove'].includes(op)) { kind = 'entity'; id = value.entityId; }
  else if (['chapter.create', 'chapter.revise', 'chapter.arrange'].includes(op)) { kind = 'chapter'; id = value.chapterId; }
  else if (['chapter.scene.create', 'scene.create', 'scene.revise', 'scene.adopt', 'scene.branch'].includes(op)) { kind = 'scene'; id = value.sceneId; }
  else if (['draft.create', 'draft.revise'].includes(op)) {
    const scene = readResource(event.db, 'scene', String(value.sceneId));
    return [{ kind: 'draft', id: String(value.draftId), action: op === 'draft.create' ? 'created' : 'updated' },
      { kind: 'scene', id: String(value.sceneId), action: 'updated',
        summary: `${op === 'draft.create' ? '新增场景候选稿' : '修订场景正文'}「${scene?.title ?? '未命名场景'}」` }];
  }
  else if (['decision.propose', 'decision.confirm'].includes(op)) { kind = 'decision'; id = value.decisionId; }
  else if (['question.save', 'question.resolve', 'question.reopen'].includes(op)) { kind = 'question'; id = value.questionId; }
  else if (['story.fact.set', 'story.fact.delete'].includes(op)) { kind = 'fact'; id = value.factId; }
  else if (op === 'asset.import') { kind = 'asset'; id = value.assetId; action = 'imported'; }
  else if (['source.create', 'source.revise'].includes(op)) { kind = 'source'; id = value.sourceId; }
  else if (['diary.create', 'diary.revise', 'diary.save', 'diary.annotations.change', 'research.reflection.create'].includes(op)) { kind = 'diary'; id = value.noteId ?? value.diaryId; }
  else return [];
  if (typeof id !== 'string') throw new Error(`Missing provenance resource identity for ${op}.`);
  if (op.endsWith('.create') || op === 'scene.branch' || (op === 'decision.propose' && !input.decisionId)
    || (op === 'question.save' && !input.questionId) || (op === 'story.fact.set' && input.expectedRevision === 0)) action = 'created';
  if (op === 'decision.confirm') action = 'confirmed';
  if (op === 'scene.adopt' || op === 'character.adopt-entries') action = 'adopted';
  return [{ kind, id, action, ...(op === 'project.profile.revise' ? { summary: '更新世界观与视觉设定' } : {}) }];
}

/** Called after a new write receipt, inside the registry transaction. */
export function recordProvenanceWrite(event: OperationWriteEvent) {
  if (event.operationId.startsWith('provenance.')) return;
  if (!event.db.isTransaction) throw new Error('Provenance writes require the operation transaction.');
  const { db, namespace, operationId } = event;
  const actor = resolveActor(db, namespace);
  for (const descriptor of affected(event)) {
    const { kind, id, action } = descriptor;
    const resource = readResource(db, kind, id);
    if (!resource) throw new Error(`Missing ${kind} ${id} after ${operationId}.`);
    const current = readProvenanceState(db, kind, id);
    const stamp = nextTime(db, kind, id);
    const title = String(resource.title);
    const projectId = resource.project_id == null ? current?.projectId : String(resource.project_id);
    const revision = resource.revision == null ? undefined : Number(resource.revision);
    const human = actor.actorKind === 'human';
    const reviewStatus: ReviewStatus = !human ? 'unseen_ai' : action === 'confirmed' || action === 'adopted' ? 'reviewed'
      : current?.reviewStatus === 'discuss' ? 'discuss' : 'human_draft';
    db.prepare(`INSERT INTO resource_review_states
      (resource_kind, resource_id, project_id, title, created_by_kind, created_by_label, created_at,
       last_edited_by_kind, last_edited_by_label, last_edited_at, last_revision, has_human_edit, has_harness_edit, review_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(resource_kind, resource_id) DO UPDATE SET project_id=COALESCE(excluded.project_id, resource_review_states.project_id),
        title=excluded.title, last_edited_by_kind=excluded.last_edited_by_kind, last_edited_by_label=excluded.last_edited_by_label,
        last_edited_at=excluded.last_edited_at, last_revision=excluded.last_revision,
        has_human_edit=resource_review_states.has_human_edit | excluded.has_human_edit,
        has_harness_edit=resource_review_states.has_harness_edit | excluded.has_harness_edit, review_status=excluded.review_status`)
      .run(kind, id, projectId ?? null, title, actor.actorKind, actor.actorLabel, stamp, actor.actorKind, actor.actorLabel,
        stamp, revision ?? null, Number(human), Number(!human), reviewStatus);
    const verb = { created: '创建', updated: '更新', adopted: '采用', confirmed: '确认', imported: '导入', reviewed: '审阅' }[action];
    const label = kind === 'asset' ? ((event.result as { kind: string }).kind === 'audio' ? '音频' : '图片') : names[kind];
    insertEvent(db, { resourceKind: kind, resourceId: id, projectId, revision, operationId, action, ...actor, namespace,
      summary: descriptor.summary ?? `${verb}${label}「${title}」`, createdAt: stamp });
  }
}

export interface ActivityInput {
  projectId?: string; resourceKind?: ResourceKind; resourceId?: string; reviewStatus?: ReviewStatus;
  actorKind?: ActorFilter; limit?: number; offset?: number;
}
export interface ActivityResult {
  states: ProvenanceState[]; events: ProvenanceEvent[];
  counts: { unseenAi: number; discuss: number; humanDraft: number; reviewed: number; coAuthored: number };
}
function toEvent(row: Record<string, unknown>): ProvenanceEvent {
  return { eventId: String(row.event_id), resourceKind: row.resource_kind as ResourceKind, resourceId: String(row.resource_id),
    ...(row.project_id == null ? {} : { projectId: String(row.project_id) }),
    ...(row.revision == null ? {} : { revision: Number(row.revision) }), operationId: String(row.operation_id),
    action: row.action as ProvenanceAction, actorKind: row.actor_kind as 'human' | 'harness', actorLabel: String(row.actor_label),
    namespace: String(row.namespace), summary: String(row.summary), createdAt: String(row.created_at) };
}
export function listProvenanceActivity(db: DatabaseSync, input: ActivityInput): ActivityResult {
  const parameters: SQLInputValue[] = [];
  const conditions: string[] = [];
  if (input.projectId !== undefined) { conditions.push(projectScope('p')); parameters.push(input.projectId, input.projectId); }
  const scoped = conditions.length ? conditions.join(' AND ') : '1';
  const counts = db.prepare(`SELECT COALESCE(SUM(review_status='unseen_ai'), 0) AS unseenAi,
    COALESCE(SUM(review_status='discuss'), 0) AS discuss, COALESCE(SUM(review_status='human_draft'), 0) AS humanDraft,
    COALESCE(SUM(review_status='reviewed'), 0) AS reviewed, COALESCE(SUM(has_human_edit=1 AND has_harness_edit=1), 0) AS coAuthored
    FROM resource_review_states p WHERE ${scoped}`).get(...parameters) as ActivityResult['counts'];
  for (const [column, value] of [['resource_kind', input.resourceKind], ['resource_id', input.resourceId], ['review_status', input.reviewStatus]] as const) {
    if (value !== undefined) { conditions.push(`p.${column} = ?`); parameters.push(value); }
  }
  if (input.actorKind) conditions.push(actorScope('p', input.actorKind));
  const where = conditions.length ? conditions.join(' AND ') : '1';
  const page = [...parameters, input.limit ?? 50, input.offset ?? 0];
  const states = db.prepare(`SELECT p.* FROM resource_review_states p WHERE ${where}
    ORDER BY p.last_edited_at DESC, p.resource_kind, p.resource_id LIMIT ? OFFSET ?`).all(...page).map(toProvenanceState);
  // Event pagination is independent of state pagination; filtering a resource still returns its full trail.
  const events = db.prepare(`SELECT e.* FROM resource_provenance_events e JOIN resource_review_states p USING (resource_kind, resource_id)
    WHERE ${where} ORDER BY e.created_at DESC, e.event_id LIMIT ? OFFSET ?`).all(...page).map(toEvent);
  return { states, events, counts };
}

export interface ReviewInput { resourceKind: ResourceKind; resourceId: string; projectId?: string; status: ReviewStatus; note?: string; expectedRevision?: number }
export function setProvenanceReview(db: DatabaseSync, namespace: string, input: ReviewInput): ProvenanceState {
  if (!db.isTransaction) throw new Error('Provenance reviews require the operation transaction.');
  const { resourceKind: kind, resourceId: id, status, note } = input;
  if (note !== undefined && /[\0\p{Surrogate}]/u.test(note)) throw new OperationError(400, 'provenance_invalid_text', 'Provide well-formed review text.');
  const resource = readResource(db, kind, id);
  if (!resource) throw new OperationError(404, 'provenance_resource_not_found', 'The resource to review does not exist.');
  if (input.projectId !== undefined && !db.prepare(`SELECT 1 FROM (${resourceQueries[kind]}) p WHERE p.resource_id = ? AND ${projectScope('p')}`)
    .get(id, input.projectId, input.projectId)) {
    throw new OperationError(409, 'provenance_project_mismatch', 'The resource does not belong to this project.');
  }
  if (input.expectedRevision !== undefined && resource.revision !== input.expectedRevision) {
    throw new OperationError(409, 'provenance_revision_conflict', 'Read the latest revision before reviewing this resource.');
  }
  const actor = resolveActor(db, namespace);
  const stamp = nextTime(db, kind, id);
  db.prepare(`INSERT INTO resource_review_states
    (resource_kind, resource_id, project_id, title, created_by_kind, created_by_label, created_at,
     last_edited_by_kind, last_edited_by_label, last_edited_at, last_revision, has_human_edit, has_harness_edit, review_status)
    VALUES (?, ?, ?, ?, 'legacy', '历史留存', ?, 'legacy', '历史留存', ?, ?, 0, 0, ?)
    ON CONFLICT(resource_kind, resource_id) DO NOTHING`).run(kind, id, resource.project_id ?? null, resource.title, stamp, stamp, resource.revision ?? null, status);
  db.prepare(`UPDATE resource_review_states SET review_status = ?, review_note = ?, review_updated_at = ?, review_updated_by_label = ?
    WHERE resource_kind = ? AND resource_id = ?`).run(status, note ?? null, stamp, actor.actorLabel, kind, id);
  const state = readProvenanceState(db, kind, id)!;
  if (status === 'discuss' || status === 'reviewed') {
    insertEvent(db, { resourceKind: kind, resourceId: id, projectId: state.projectId, revision: state.lastRevision,
      operationId: 'provenance.review.set', action: 'reviewed', ...actor, namespace, createdAt: stamp,
      summary: `${status === 'discuss' ? '标记待讨论' : '标记已审阅'}「${state.title}」${note ? `：${note}` : ''}` });
  }
  return state;
}
