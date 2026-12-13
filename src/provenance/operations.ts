import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { listProvenanceActivity, setProvenanceReview } from './recorder.ts';
import { searchWorkspace } from './search.ts';
import { todayOperation } from './today.ts';
import { provenanceEventSchema, provenanceStateSchema, resourceKindSchema, reviewStatusSchema, strict } from './schema.ts';

const id = Type.String({ minLength: 1, maxLength: 128, pattern: '^[^\\u0000\\uD800-\\uDFFF]+$' });
const projectId = Type.Optional(id);
const actorKind = Type.Optional(Type.Union([Type.Literal('human'), Type.Literal('harness'), Type.Literal('co_authored')]));
const reviewStatus = Type.Optional(reviewStatusSchema);
const limit = Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 50 }));
const count = Type.Integer({ minimum: 0 });
const searchItem = Type.Object({
  resourceKind: resourceKindSchema, resourceId: id, projectId, title: Type.String(), summary: Type.String(), excerpt: Type.String(), href: Type.String(),
  revision: Type.Optional(count), thumbnailAssetId: Type.Optional(id), provenance: Type.Union([provenanceStateSchema, Type.Null()]),
  updatedAt: Type.Optional(Type.String()),
  meta: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number(), Type.Boolean()]))),
}, strict);

export const provenanceOperations = [
  defineOperation({
    id: 'provenance.activity.list', effect: 'read',
    description: 'Read asset authorship, review notes and newest-first activity. human/harness filter by contribution flags; co_authored requires both. Counts cover the whole project (or workspace) before other filters. Unattached assets appear in project inboxes. limit and offset page states and events independently.',
    inputSchema: Type.Object({ projectId, resourceKind: Type.Optional(resourceKindSchema), resourceId: Type.Optional(id),
      reviewStatus, actorKind, limit, offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0 })) }, strict),
    outputSchema: Type.Object({ states: Type.Array(provenanceStateSchema), events: Type.Array(provenanceEventSchema),
      counts: Type.Object({ unseenAi: count, discuss: count, humanDraft: count, reviewed: count, coAuthored: count }, strict) }, strict),
    run: (input, { db }) => listProvenanceActivity(db, input),
  }),
  defineOperation({
    id: 'provenance.review.set', effect: 'write',
    description: 'Set an existing resource review status and optional discussion note (up to 2000 characters). Omitted note clears the old note. Legacy content retains unknown authorship. Review records the authenticated caller without counting a review as a content edit. Subsequent Harness edits reset status to unseen_ai.',
    inputSchema: Type.Object({ resourceKind: resourceKindSchema, resourceId: id, projectId, status: reviewStatusSchema,
      expectedRevision: Type.Optional(Type.Integer({ minimum: 1, description: 'Only review the exact current revision. A newer revision returns 409.' })),
      note: Type.Optional(Type.String({ maxLength: 2000 })) }, strict), outputSchema: provenanceStateSchema,
    run: (input, { db, namespace }) => setProvenanceReview(db, namespace ?? 'unknown', input),
  }),
  defineOperation({
    id: 'workspace.search', effect: 'read',
    description: 'Search current assets across projects, characters, entities, chapters, scenes and drafts, decisions, questions, facts, images/audio, sources and diaries. Case-insensitive literal space-separated tokens must all match. Includes current and adopted scene prose, entry text and thumbnails. Filter by authorship and review status; total is before limit.',
    inputSchema: Type.Object({ projectId, query: Type.Optional(Type.String({ maxLength: 2000 })),
      kinds: Type.Optional(Type.Array(resourceKindSchema, { uniqueItems: true, maxItems: 12 })), actorKind, reviewStatus, limit }, strict),
    outputSchema: Type.Object({ items: Type.Array(searchItem), total: count }, strict),
    run: (input, { db }) => searchWorkspace(db, input),
  }),
  todayOperation,
];
