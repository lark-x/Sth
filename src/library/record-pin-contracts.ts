import { Type, type Static } from '@sinclair/typebox';

// 记录（日记与随手记）被场景、候选稿引用时的结构。只依赖 typebox，供 story 与 library 两侧共用。
const strict = { additionalProperties: false };
const id = Type.String({ minLength: 1, maxLength: 128 });
const revision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

export const RecordPinSchema = Type.Object({
  noteId: id, revision, excerpt: Type.Optional(Type.String({ maxLength: 4_000, pattern: '\\S' })),
}, {
  ...strict,
  description: 'A record (diary entry or quick note) this content is based on: its noteId, the exact revision read with diary.read, and optionally a verbatim excerpt from that revision.',
});
export const RecordPinsSchema = Type.Array(RecordPinSchema, { maxItems: 20 });
export const LinkedRecordPinSchema = Type.Object({
  ...RecordPinSchema.properties, title: Type.String({ maxLength: 300 }), href: Type.String(),
}, strict);
export const LinkedRecordPinsSchema = Type.Array(LinkedRecordPinSchema, { maxItems: 20 });

export type RecordPin = Static<typeof RecordPinSchema>;
export type LinkedRecordPin = Static<typeof LinkedRecordPinSchema>;
