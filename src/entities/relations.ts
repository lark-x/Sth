import { randomUUID } from 'node:crypto';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import { assertStorableText } from '../library/storage.ts';
import { id, itemList, pagination, revision, strict } from '../sources/contracts.ts';
import { entity, relation, relationIdentity, relationKind, summary } from './contracts.ts';
import { readEntity, readEntityRow, requireEntityRevision, toRelation, writeEntityRevision, type RelationRow } from './storage.ts';

const identity = Type.Object({ ...relationIdentity, expectedRevision: revision }, strict);
const interaction = { resultLink: { hrefField: 'entity.href', labelField: 'entity.name', revisionField: 'entity.revision' } };

export const relationOperations = [
  defineOperation({
    id: 'entity.relation.add', effect: 'write',
    description: 'Add a directed relation using the from entity current revision as expectedRevision. A new relation advances that entity revision. An existing triple is reused without change; a differing note conflicts. Remove then add to change the note.',
    interaction, inputSchema: Type.Object({ ...identity.properties, note: Type.Optional(summary) }, strict),
    outputSchema: Type.Object({ entity, relation }, strict),
    run({ fromEntityId, toEntityId, relation, expectedRevision, note }, { db }) {
      const current = readEntity(db, fromEntityId);
      requireEntityRevision(current, expectedRevision);
      readEntityRow(db, toEntityId);
      assertStorableText(note);
      if (fromEntityId === toEntityId) throw new OperationError(400, 'entity_self_relation', 'An entity cannot relate to itself.');
      const existing = db.prepare('SELECT * FROM entity_relations WHERE from_entity_id = ? AND to_entity_id = ? AND relation = ?')
        .get(fromEntityId, toEntityId, relation) as RelationRow | undefined;
      if (existing) {
        if (note !== undefined && note !== existing.note) throw new OperationError(409, 'entity_relation_conflict', 'This relation already exists with a different note.');
        return { entity: current, relation: toRelation(existing) };
      }
      const created = { relationId: randomUUID(), fromEntityId, toEntityId, relation, createdAt: new Date().toISOString(),
        ...(note === undefined ? {} : { note }) };
      db.prepare('INSERT INTO entity_relations (relation_id, from_entity_id, to_entity_id, relation, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(created.relationId, fromEntityId, toEntityId, relation, note ?? null, created.createdAt);
      writeEntityRevision(db, { ...current, revision: current.revision + 1 });
      return { entity: readEntity(db, fromEntityId), relation: created };
    },
  }),
  defineOperation({
    id: 'entity.relation.remove', effect: 'write',
    description: 'Remove a directed relation triple using the from entity current expectedRevision. Removal advances its revision; an already absent relation returns removed false. stepId replays the original result.',
    interaction, inputSchema: identity, outputSchema: Type.Object({ entity, removed: Type.Boolean() }, strict),
    run({ fromEntityId, toEntityId, relation, expectedRevision }, { db }) {
      const current = readEntity(db, fromEntityId);
      requireEntityRevision(current, expectedRevision);
      readEntityRow(db, toEntityId);
      const removed = db.prepare('DELETE FROM entity_relations WHERE from_entity_id = ? AND to_entity_id = ? AND relation = ?')
        .run(fromEntityId, toEntityId, relation).changes > 0;
      if (removed) writeEntityRevision(db, { ...current, revision: current.revision + 1 });
      return { entity: removed ? readEntity(db, fromEntityId) : current, removed };
    },
  }),
  defineOperation({
    id: 'entity.relation.list', effect: 'read', description: 'List current incoming, outgoing or both directions of relations for an entity, ordered by relation ID. Relations are current graph edges; entity.read revision selects content history only.',
    inputSchema: Type.Object({ entityId: id, direction: Type.Optional(Type.Union([Type.Literal('outgoing'), Type.Literal('incoming'), Type.Literal('both')])),
      relation: Type.Optional(relationKind), ...pagination }, strict), outputSchema: itemList(relation),
    run({ entityId, direction = 'both', relation, limit = 20, offset = 0 }, { db }) {
      readEntityRow(db, entityId);
      const where = direction === 'outgoing' ? 'from_entity_id = ?' : direction === 'incoming' ? 'to_entity_id = ?' : '(from_entity_id = ? OR to_entity_id = ?)';
      const parameters = direction === 'both' ? [entityId, entityId] : [entityId];
      if (relation !== undefined) parameters.push(relation);
      return { items: (db.prepare(`SELECT * FROM entity_relations WHERE ${where}${relation === undefined ? '' : ' AND relation = ?'} ORDER BY relation_id LIMIT ? OFFSET ?`)
        .all(...parameters, limit, offset) as RelationRow[]).map(toRelation) };
    },
  }),
];
