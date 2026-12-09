import { Type, type Static } from '@sinclair/typebox';
import { entityKind, slug } from '../entities/contracts.ts';
import { id, revision, strict, title } from '../sources/contracts.ts';

const role = Type.Union([Type.Literal('location'), Type.Literal('featured'), Type.Literal('prop'), Type.Literal('faction'), Type.Literal('concept')]);
const pinFields = { entityId: id, revision, role: Type.Optional(role) };
export const entityPins = Type.Array(Type.Object(pinFields, strict), { maxItems: 32 });
export const pinnedEntities = Type.Array(Type.Object({ ...pinFields, name: title, kind: entityKind, slug: Type.Optional(slug), href: Type.String() }, strict), { maxItems: 32 });
export type EntityPin = Static<typeof entityPins>[number];
