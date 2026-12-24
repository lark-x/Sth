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
type TargetSpec = { kind: ResourceKind; idKeys: readonly string[]; fixedAction?: ProvenanceAction; summary?: string };

const RESOURCE_NAMES: Record<ResourceKind, string> = {
  project: '作品', character: '人物', entity: '设定', chapter: '章节', scene: '场景',
  draft: '候选稿', decision: '决定', question: '问题', fact: '事实', asset: '素材', source: '资料', diary: '日记',
};
const ACTION_VERBS: Record<ProvenanceAction, string> = {
  created: '创建', updated: '更新', adopted: '采用', confirmed: '确认', imported: '导入', reviewed: '审阅',
};
const OPERATION_TARGETS: Record<string, TargetSpec> = {
  'project.create': { kind: 'project', idKeys: ['projectId'] },
  'project.profile.revise': { kind: 'project', idKeys: ['projectId'], summary: '更新世界观与视觉设定' },
  'character.create': { kind: 'character', idKeys: ['characterId'] },
  'character.revise': { kind: 'character', idKeys: ['characterId'] },
  'character.adopt-entries': { kind: 'character', idKeys: ['characterId'], fixedAction: 'adopted' },
  'entity.create': { kind: 'entity', idKeys: ['entityId'] },
  'entity.revise': { kind: 'entity', idKeys: ['entityId'] },
  'entity.relation.add': { kind: 'entity', idKeys: ['entityId'] },
  'entity.relation.remove': { kind: 'entity', idKeys: ['entityId'] },
  'chapter.create': { kind: 'chapter', idKeys: ['chapterId'] },
  'chapter.revise': { kind: 'chapter', idKeys: ['chapterId'] },
  'chapter.arrange': { kind: 'chapter', idKeys: ['chapterId'] },
  'chapter.scene.create': { kind: 'scene', idKeys: ['sceneId'] },
  'scene.create': { kind: 'scene', idKeys: ['sceneId'] },
  'scene.revise': { kind: 'scene', idKeys: ['sceneId'] },
  'scene.adopt': { kind: 'scene', idKeys: ['sceneId'], fixedAction: 'adopted' },
  'scene.branch': { kind: 'scene', idKeys: ['sceneId'], fixedAction: 'created' },
  'decision.propose': { kind: 'decision', idKeys: ['decisionId'] },
  'decision.confirm': { kind: 'decision', idKeys: ['decisionId'], fixedAction: 'confirmed' },
  'question.save': { kind: 'question', idKeys: ['questionId'] },
  'question.resolve': { kind: 'question', idKeys: ['questionId'] },
  'question.reopen': { kind: 'question', idKeys: ['questionId'] },
  'story.fact.set': { kind: 'fact', idKeys: ['factId'] },
  'story.fact.delete': { kind: 'fact', idKeys: ['factId'] },
  'asset.import': { kind: 'asset', idKeys: ['assetId'], fixedAction: 'imported' },
  'source.create': { kind: 'source', idKeys: ['sourceId'] },
  'source.revise': { kind: 'source', idKeys: ['sourceId'] },
  'diary.create': { kind: 'diary', idKeys: ['noteId', 'diaryId'] },
  'diary.revise': { kind: 'diary', idKeys: ['noteId', 'diaryId'] },
  'diary.save': { kind: 'diary', idKeys: ['noteId', 'diaryId'] },
  'diary.annotations.change': { kind: 'diary', idKeys: ['noteId', 'diaryId'] },
  'research.reflection.create': { kind: 'diary', idKeys: ['noteId', 'diaryId'] },
};

function draftDescriptors(db: DatabaseSync, op: string, value: Record<string, unknown>): Descriptor[] {
  const scene = readResource(db, 'scene', String(value.sceneId));
  const isCreate = op === 'draft.create';
  return [
    { kind: 'draft', id: String(value.draftId), action: isCreate ? 'created' : 'updated' },
    {
      kind: 'scene',
      id: String(value.sceneId),
      action: 'updated',
      summary: `${isCreate ? '新增场景候选稿' : '修订场景正文'}「${scene?.title ?? '未命名场景'}」`,
    },
  ];
}

function resolveTargetId(value: Record<string, unknown>, idKeys: readonly string[]): unknown {
  for (const key of idKeys) {
    if (value[key] != null) return value[key];
  }
  return undefined;
}

function resolveAction(op: string, input: Record<string, unknown>, fixedAction?: ProvenanceAction): ProvenanceAction {
  if (fixedAction) return fixedAction;
  const createdByDefault = op.endsWith('.create')
    || (op === 'decision.propose' && !input.decisionId)
    || (op === 'question.save' && !input.questionId)
    || (op === 'story.fact.set' && input.expectedRevision === 0);
  return createdByDefault ? 'created' : 'updated';
}

export function affected(event: OperationWriteEvent): Descriptor[] {
  const { operationId: op, input } = event;
  const result = event.result as Record<string, unknown>;
  const value = op.startsWith('entity.relation.') ? result.entity as Record<string, unknown> : result;
  // An unchanged revision is a domain no-op, not a new human/AI contribution.
  if (input.expectedRevision !== undefined && input.expectedRevision === value.revision) return [];
  if (op === 'draft.create' || op === 'draft.revise') return draftDescriptors(event.db, op, value);
  const spec = OPERATION_TARGETS[op];
  if (!spec) return [];
  const id = resolveTargetId(value, spec.idKeys);
  if (typeof id !== 'string') throw new Error(`Missing provenance resource identity for ${op}.`);
  const action = resolveAction(op, input, spec.fixedAction);
  return [{ kind: spec.kind, id, action, ...(spec.summary === undefined ? {} : { summary: spec.summary }) }];
}

function nextWriteReviewStatus(human: boolean, action: ProvenanceAction, current?: ProvenanceState): ReviewStatus {
  if (!human) return 'unseen_ai';
  if (action === 'confirmed' || action === 'adopted') return 'reviewed';
  return current?.reviewStatus === 'discuss' ? 'discuss' : 'human_draft';
}

function writeEventSummary(event: OperationWriteEvent, descriptor: Descriptor, title: string): string {
  if (descriptor.summary !== undefined) return descriptor.summary;
  const label = descriptor.kind === 'asset'
    ? ((event.result as { kind: string }).kind === 'audio' ? '音频' : '图片')
    : RESOURCE_NAMES[descriptor.kind];
  return `${ACTION_VERBS[descriptor.action]}${label}「${title}」`;
}

function upsertWriteState(
  db: DatabaseSync,
  params: {
    kind: ResourceKind; id: string; projectId?: string; title: string;
    actor: { actorKind: 'human' | 'harness'; actorLabel: string };
    stamp: string; revision?: number; human: boolean; reviewStatus: ReviewStatus;
  },
) {
  const { kind, id, projectId, title, actor, stamp, revision, human, reviewStatus } = params;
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
}

/** Called after a new write receipt, inside the registry transaction. */
export function recordProvenanceWrite(event: OperationWriteEvent) {
  if (event.operationId.startsWith('provenance.')) return;
  if (!event.db.isTransaction) throw new Error('Provenance writes require the operation transaction.');
  const { db, namespace, operationId } = event;
  const actor = resolveActor(db, namespace);
  const human = actor.actorKind === 'human';
  for (const descriptor of affected(event)) {
    const { kind, id, action } = descriptor;
    const resource = readResource(db, kind, id);
    if (!resource) throw new Error(`Missing ${kind} ${id} after ${operationId}.`);
    const current = readProvenanceState(db, kind, id);
    const stamp = nextTime(db, kind, id);
    const title = String(resource.title);
    const projectId = resource.project_id == null ? current?.projectId : String(resource.project_id);
    const revision = resource.revision == null ? undefined : Number(resource.revision);
    const reviewStatus = nextWriteReviewStatus(human, action, current);
    upsertWriteState(db, { kind, id, projectId, title, actor, stamp, revision, human, reviewStatus });
    insertEvent(db, {
      resourceKind: kind, resourceId: id, projectId, revision, operationId, action, ...actor, namespace,
      summary: writeEventSummary(event, descriptor, title), createdAt: stamp,
    });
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

function assertReviewable(db: DatabaseSync, input: ReviewInput) {
  const { resourceKind: kind, resourceId: id, note } = input;
  if (note !== undefined && /[\0\p{Surrogate}]/u.test(note)) {
    throw new OperationError(400, 'provenance_invalid_text', 'Provide well-formed review text.');
  }
  const resource = readResource(db, kind, id);
  if (!resource) throw new OperationError(404, 'provenance_resource_not_found', 'The resource to review does not exist.');
  if (input.projectId !== undefined && !db.prepare(`SELECT 1 FROM (${resourceQueries[kind]}) p WHERE p.resource_id = ? AND ${projectScope('p')}`)
    .get(id, input.projectId, input.projectId)) {
    throw new OperationError(409, 'provenance_project_mismatch', 'The resource does not belong to this project.');
  }
  if (input.expectedRevision !== undefined && resource.revision !== input.expectedRevision) {
    throw new OperationError(409, 'provenance_revision_conflict', 'Read the latest revision before reviewing this resource.');
  }
  return resource;
}

export function setProvenanceReview(db: DatabaseSync, namespace: string, input: ReviewInput): ProvenanceState {
  if (!db.isTransaction) throw new Error('Provenance reviews require the operation transaction.');
  const { resourceKind: kind, resourceId: id, status, note } = input;
  const resource = assertReviewable(db, input);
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
