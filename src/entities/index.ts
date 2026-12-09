import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { assertStorableText, nameKey, requireProject } from '../library/storage.ts';
import { id, itemList, pagination, revision, strict, title } from '../sources/contracts.ts';
import { attributes, authorEntries, entity, entityBacklink, entityKind, resourceKind, resultLink, slug, summary, type Entity } from './contracts.ts';
import { prepareEntityEntries, readEntityBacklinks } from './entries.ts';
import { relationOperations } from './relations.ts';
import {
  currentEntity, entityHref, entityRows, readEntity, requireEntityRevision, toEntity, validateEntityIdentity, validateEntityText,
  writeEntityRevision, type EntityRow,
} from './storage.ts';

export { entitiesDDL } from './schema.ts';

const nullableId = Type.Union([id, Type.Null()]);
const authorFields = { name: title, summary: Type.Optional(summary), attributes: Type.Optional(attributes), entries: Type.Optional(authorEntries) };
const interaction = { resultLink };

export const entityOperations = [
  defineOperation({
    id: 'entity.create', effect: 'write', description: 'Create a canon entity with a name, kind, optional project, slug, parent, flat attributes and ordered entries. Project assignment is immutable; a personal entity can be reused across projects.',
    interaction,
    inputSchema: Type.Object({ ...authorFields, kind: entityKind, projectId: Type.Optional(id), slug: Type.Optional(slug), parentEntityId: Type.Optional(id) }, strict),
    outputSchema: entity,
    run(input, { db }) {
      if (input.projectId !== undefined) requireProject(db, input.projectId);
      const entityId = randomUUID();
      const next: Entity = { ...input, entityId, name: input.name.trim(), summary: input.summary ?? '', revision: 1,
        href: entityHref(entityId), entries: prepareEntityEntries(db, input.entries ?? []) };
      validateEntityText(next);
      validateEntityIdentity(db, next);
      db.prepare('INSERT INTO entities (entity_id, project_id, kind, slug, parent_entity_id) VALUES (?, ?, ?, ?, ?)')
        .run(entityId, input.projectId ?? null, input.kind, input.slug ?? null, input.parentEntityId ?? null);
      writeEntityRevision(db, next);
      return readEntity(db, entityId);
    },
  }),
  defineOperation({
    id: 'entity.read', effect: 'read', description: 'Read an entity and ordered entries at its current or exact historical revision. Historical kind, slug and parent are preserved.',
    interaction, inputSchema: Type.Object({ entityId: id, revision: Type.Optional(revision) }, strict), outputSchema: entity,
    run: ({ entityId, revision }, { db }) => readEntity(db, entityId, revision),
  }),
  defineOperation({
    id: 'entity.list', effect: 'read',
    description: 'List entities in ID order. Omit projectId or parentEntityId for all assignments; null selects personal or root entities. name is a case-insensitive exact match; query is a literal case-insensitive name substring. Combine kind, slug and pagination as needed.',
    inputSchema: Type.Object({ projectId: Type.Optional(nullableId), kind: Type.Optional(entityKind), parentEntityId: Type.Optional(nullableId),
      slug: Type.Optional(slug), name: Type.Optional(title), query: Type.Optional(title), ...pagination }, strict), outputSchema: itemList(entity),
    run({ projectId, kind, parentEntityId, slug, name, query, limit = 20, offset = 0 }, { db }) {
      assertStorableText(projectId ?? undefined, parentEntityId ?? undefined, name, query);
      const conditions = [currentEntity];
      const parameters: (string | null)[] = [];
      for (const [column, value] of [['e.project_id', projectId], ['r.kind', kind], ['r.parent_entity_id', parentEntityId],
        ['r.slug', slug], ['r.name_key', name === undefined ? undefined : nameKey(name)]] as const) {
        if (value !== undefined) { conditions.push(`${column} IS ?`); parameters.push(value); }
      }
      if (query !== undefined) { conditions.push('instr(r.name_key, ?) > 0'); parameters.push(nameKey(query)); }
      const rows = db.prepare(`${entityRows} WHERE ${conditions.join(' AND ')} ORDER BY e.entity_id LIMIT ? OFFSET ?`)
        .all(...parameters, limit, offset) as EntityRow[];
      return { items: rows.map(row => toEntity(db, row)) };
    },
  }),
  defineOperation({
    id: 'entity.revise', effect: 'write',
    description: 'Revise using the current expectedRevision. Omitted fields carry forward. Null clears slug, parentEntityId or attributes; [] clears entries. Entry IDs preserve identity. An unchanged request creates no revision.',
    interaction,
    inputSchema: Type.Object({ entityId: id, expectedRevision: revision, name: Type.Optional(title), kind: Type.Optional(entityKind),
      summary: Type.Optional(summary), slug: Type.Optional(Type.Union([slug, Type.Null()])), parentEntityId: Type.Optional(nullableId),
      attributes: Type.Optional(Type.Union([attributes, Type.Null()])), entries: Type.Optional(authorEntries) }, strict), outputSchema: entity,
    run(input, { db }) {
      const current = readEntity(db, input.entityId);
      requireEntityRevision(current, input.expectedRevision);
      const { slug, parentEntityId, attributes, ...base } = current;
      const nextSlug = input.slug === undefined ? slug : input.slug ?? undefined;
      const nextParent = input.parentEntityId === undefined ? parentEntityId : input.parentEntityId ?? undefined;
      const nextAttributes = input.attributes === undefined ? attributes : input.attributes ?? undefined;
      const next: Entity = { ...base, name: input.name?.trim() ?? current.name, kind: input.kind ?? current.kind,
        summary: input.summary ?? current.summary, entries: input.entries === undefined ? current.entries : prepareEntityEntries(db, input.entries),
        ...(nextSlug === undefined ? {} : { slug: nextSlug }), ...(nextParent === undefined ? {} : { parentEntityId: nextParent }),
        ...(nextAttributes === undefined ? {} : { attributes: nextAttributes }) };
      validateEntityText(next);
      validateEntityIdentity(db, next);
      if (isDeepStrictEqual(current, next)) return current;
      writeEntityRevision(db, { ...next, revision: current.revision + 1 });
      return readEntity(db, input.entityId);
    },
  }),
  ...relationOperations,
  defineOperation({
    id: 'entity.backlinks', effect: 'read', description: 'List entity entry blocks referencing an exact resource ID, optionally an exact target revision. currentOnly restricts owners to current versions; otherwise history is included. Page in entity ID, newest owner revision, entry and block order.',
    inputSchema: Type.Object({ kind: resourceKind, id, revision: Type.Optional(revision), currentOnly: Type.Optional(Type.Boolean()), ...pagination }, strict),
    outputSchema: itemList(entityBacklink), run: (input, { db }) => ({ items: readEntityBacklinks(db, input) }),
  }),
];
