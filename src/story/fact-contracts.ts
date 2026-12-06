import { Type, type Static } from '@sinclair/typebox';
import { SourcePinsSchema } from '../sources/contracts.ts';
import { id, pagination, revision, strict } from './contracts.ts';
import { branchScope } from './narrative-contracts.ts';

export const factKey = Type.String({ pattern: '^[a-z][a-z0-9_.-]{0,63}$' });
export const factScope = Type.Union([
  Type.Literal('world'), Type.Literal('character'), Type.Literal('entity'), Type.Literal('branch'),
]);
export const factText = Type.String({ maxLength: 4_000 });
export const factBasis = Type.Object({
  decision: Type.Optional(Type.Object({ decisionId: id, revision }, strict)),
  sources: Type.Optional(SourcePinsSchema),
}, strict);
const content = {
  scope: factScope,
  valueType: Type.Union([Type.Literal('boolean'), Type.Literal('integer'), Type.Literal('string')]),
  value: Type.Union([Type.Boolean(), Type.Integer({ minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }), factText]),
  characterId: Type.Optional(id), entityId: Type.Optional(id),
  scene: Type.Optional(Type.Object({ sceneId: id, revision }, strict)),
  note: Type.Optional(factText), basis: Type.Optional(factBasis),
};
export const fact = Type.Object({
  factId: id, projectId: id, branchId: branchScope, key: factKey, revision,
  status: Type.Union([Type.Literal('active'), Type.Literal('deleted')]), createdAt: Type.String(), ...content,
}, strict);
export const setFactInput = Type.Object({
  projectId: id, branchId: Type.Optional(branchScope), key: factKey,
  expectedRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }), ...content,
}, strict);
export const listFactsInput = Type.Object({
  projectId: id, branchId: Type.Optional(branchScope), includeBaseline: Type.Optional(Type.Boolean()),
  sceneId: Type.Optional(id), scope: Type.Optional(factScope), characterId: Type.Optional(id), entityId: Type.Optional(id),
  keyPrefix: Type.Optional(Type.String({ maxLength: 64 })), includeDeleted: Type.Optional(Type.Boolean()), ...pagination,
}, strict);

export type StoryFact = Static<typeof fact>;
export type FactBasis = Static<typeof factBasis>;
export type SetFactInput = Static<typeof setFactInput>;
export type ListFactsInput = Static<typeof listFactsInput>;
export type FactContent = Pick<StoryFact, keyof typeof content>;
