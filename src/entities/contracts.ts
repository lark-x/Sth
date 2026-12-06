import { Type, type Static } from '@sinclair/typebox';
import { resourceKind as characterResourceKind } from '../library/character-contracts.ts';
import { id, revision, SourceRangeSchema, strict, title } from '../sources/contracts.ts';

export const entityKind = Type.Union([
  Type.Literal('world'), Type.Literal('location'), Type.Literal('item'),
  Type.Literal('faction'), Type.Literal('concept'), Type.Literal('creature'),
]);
export const slug = Type.String({ pattern: '^[a-z][a-z0-9_-]{0,63}$' });
export const summary = Type.String({ maxLength: 100_000 });
export const attributes = Type.Record(Type.String({ pattern: '^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$' }), Type.Union([
  summary, Type.Number(), Type.Boolean(), Type.Array(summary, { maxItems: 32 }),
]), { ...strict, maxProperties: 32 });
export const resourceKind = Type.Union([...characterResourceKind.anyOf, Type.Literal('entity')]);
export const referenceBlock = Type.Object({
  type: Type.Literal('reference'), kind: resourceKind, id, revision,
  excerpt: Type.Optional(Type.String({ maxLength: 4_000, pattern: '\\S' })), range: Type.Optional(SourceRangeSchema),
}, strict);
const block = Type.Union([
  Type.Object({ type: Type.Literal('text'), text: summary }, strict),
  Type.Object({ type: Type.Union([Type.Literal('image'), Type.Literal('audio')]), assetId: id }, strict), referenceBlock,
]);
const role = Type.Union([
  Type.Literal('note'), Type.Literal('appearance_spec'), Type.Literal('visual_ref'), Type.Literal('voice_ref'),
  Type.Literal('dialogue_hook'), Type.Literal('behavior_routine'), Type.Literal('canon_rule'), Type.Literal('wip'),
]);
const entryId = Type.String({ maxLength: 128, pattern: '\\S' });
const entryFields = {
  label: Type.String({ maxLength: 300 }), role: Type.Optional(role),
  exportPolicy: Type.Optional(Type.Union([Type.Literal('include'), Type.Literal('exclude')])),
  blocks: Type.Array(block),
};
const entry = Type.Object({ entryId, ...entryFields }, strict);
export const authorEntries = Type.Array(Type.Object({ entryId: Type.Optional(entryId), ...entryFields }, strict));
const entityFields = {
  entityId: id, projectId: Type.Optional(id), kind: entityKind, slug: Type.Optional(slug),
  parentEntityId: Type.Optional(id), revision, name: title, href: Type.String(),
};
export const entity = Type.Object({
  ...entityFields, summary, attributes: Type.Optional(attributes), entries: Type.Array(entry),
}, strict);
export const entityBacklink = Type.Object({
  ...entityFields, entryId, label: entryFields.label, blockIndex: Type.Integer({ minimum: 0 }), reference: referenceBlock,
}, strict);
export const relationKind = Type.Union([
  Type.Literal('located_in'), Type.Literal('adjacent_to'), Type.Literal('belongs_to'), Type.Literal('uses'),
  Type.Literal('produces'), Type.Literal('opposes'), Type.Literal('related_to'),
]);
export const relationIdentity = { fromEntityId: id, toEntityId: id, relation: relationKind };
export const relation = Type.Object({
  relationId: id, ...relationIdentity, note: Type.Optional(summary), createdAt: Type.String(),
}, strict);

export type Entity = Static<typeof entity>;
export type EntityEntry = Static<typeof entry>;
export type AuthorEntry = Static<typeof authorEntries>[number];
export type EntityBlock = Static<typeof block>;
export type EntityReference = Static<typeof referenceBlock>;
export type Relation = Static<typeof relation>;
export const resultLink = { hrefField: 'href', labelField: 'name', revisionField: 'revision' };
