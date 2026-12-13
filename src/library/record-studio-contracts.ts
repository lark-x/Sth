import { Type, type Static } from '@sinclair/typebox';
import { LinkedSourcePinsSchema } from '../sources/contracts.ts';
import { characterSummary } from './character-contracts.ts';

export const strict = { additionalProperties: false };
export const recordId = Type.String({ minLength: 1, maxLength: 128 });
export const recordRevision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
export const diaryTitle = Type.String({ maxLength: 300, pattern: '\\S' });
export const diaryText = Type.String({ maxLength: 100_000, pattern: '\\S' });
export const diaryDate = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });

export const tagSchema = Type.String({ minLength: 1, maxLength: 40, pattern: '\\S' });
export const diaryTagsSchema = Type.Array(tagSchema, { maxItems: 20 });

export const diarySchema = Type.Object(
  {
    noteId: recordId,
    title: diaryTitle,
    untitled: Type.Optional(Type.Literal(true)),
    body: diaryText,
    diaryDate: Type.Optional(diaryDate),
    revision: recordRevision,
    href: Type.String(),
    projectId: Type.Optional(recordId),
    tags: Type.Optional(diaryTagsSchema),
    character: Type.Optional(Type.Object(characterSummary, strict)),
    sourcePins: Type.Optional(LinkedSourcePinsSchema),
  },
  strict,
);

export const linkStatusSchema = Type.Union([
  Type.Literal('confirmed'),
  Type.Literal('suggested'),
  Type.Literal('dismissed'),
]);
export const actorKindSchema = Type.Union([Type.Literal('human'), Type.Literal('harness')]);

export const recordLinkSchema = Type.Object(
  {
    linkId: recordId,
    noteAId: recordId,
    noteBId: recordId,
    status: linkStatusSchema,
    reason: Type.String({ maxLength: 500 }),
    actorKind: actorKindSchema,
    actorLabel: Type.String({ minLength: 1, maxLength: 120 }),
    createdAt: Type.String(),
    updatedAt: Type.String(),
  },
  strict,
);

export const linkedDiaryItemSchema = Type.Object(
  {
    linkId: recordId,
    noteId: recordId,
    title: diaryTitle,
    untitled: Type.Optional(Type.Literal(true)),
    excerpt: Type.String(),
    diaryDate: Type.Optional(diaryDate),
    projectId: Type.Optional(recordId),
    tags: Type.Optional(diaryTagsSchema),
    revision: recordRevision,
    href: Type.String(),
    status: Type.Union([Type.Literal('confirmed'), Type.Literal('suggested')]),
    reason: Type.String(),
    actorKind: actorKindSchema,
    actorLabel: Type.String(),
    updatedAt: Type.String(),
  },
  strict,
);

export const autoRelatedItemSchema = Type.Object(
  {
    noteId: recordId,
    title: diaryTitle,
    untitled: Type.Optional(Type.Literal(true)),
    excerpt: Type.String(),
    diaryDate: Type.Optional(diaryDate),
    projectId: Type.Optional(recordId),
    tags: Type.Optional(diaryTagsSchema),
    revision: recordRevision,
    href: Type.String(),
    score: Type.Number({ minimum: 0 }),
    reasons: Type.Array(Type.String(), { minItems: 1, maxItems: 12 }),
  },
  strict,
);

export const clusterSummarySchema = Type.Object(
  {
    clusterId: recordId,
    title: diaryTitle,
    summary: Type.String({ maxLength: 4000 }),
    projectId: Type.Optional(recordId),
    revision: recordRevision,
    itemCount: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    actorKind: actorKindSchema,
    actorLabel: Type.String(),
    createdAt: Type.String(),
    updatedAt: Type.String(),
  },
  strict,
);

export const clusterItemSchema = Type.Object(
  {
    noteId: recordId,
    title: diaryTitle,
    untitled: Type.Optional(Type.Literal(true)),
    excerpt: Type.String(),
    diaryDate: Type.Optional(diaryDate),
    projectId: Type.Optional(recordId),
    tags: Type.Optional(diaryTagsSchema),
    revision: recordRevision,
    href: Type.String(),
    position: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    note: Type.String({ maxLength: 1000 }),
    used: Type.Boolean(),
    addedAt: Type.String(),
  },
  strict,
);

export const clusterDetailSchema = Type.Object(
  {
    clusterId: recordId,
    title: diaryTitle,
    summary: Type.String({ maxLength: 4000 }),
    projectId: Type.Optional(recordId),
    revision: recordRevision,
    itemCount: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    actorKind: actorKindSchema,
    actorLabel: Type.String(),
    createdAt: Type.String(),
    updatedAt: Type.String(),
    items: Type.Array(clusterItemSchema),
  },
  strict,
);

export type RecordLink = Static<typeof recordLinkSchema>;
export type LinkedDiaryItem = Static<typeof linkedDiaryItemSchema>;
export type AutoRelatedItem = Static<typeof autoRelatedItemSchema>;
export type ClusterSummary = Static<typeof clusterSummarySchema>;
export type ClusterItem = Static<typeof clusterItemSchema>;
export type ClusterDetail = Static<typeof clusterDetailSchema>;
