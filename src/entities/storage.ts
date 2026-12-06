import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { assertStorableText, nameKey } from '../library/storage.ts';
import type { Entity, EntityBlock, EntityEntry, Relation } from './contracts.ts';

// Keep this module independent of story and entry-reference validation: scenes consume these queries.
export const entityRows = `SELECT r.*, e.project_id FROM entities e JOIN entity_revisions r ON r.entity_id = e.entity_id`;
export const currentEntity = 'r.revision = (SELECT MAX(revision) FROM entity_revisions WHERE entity_id = e.entity_id)';
export type EntityRow = {
  entity_id: string; project_id: string | null; kind: Entity['kind']; slug: string | null; parent_entity_id: string | null;
  revision: number; name: string; summary: string; attributes_json: string | null;
};

export function entityHref(entityId: string, revision?: number) {
  const href = `/entities/${encodeURIComponent(entityId)}`;
  return revision === undefined ? href : `${href}?revision=${revision}`;
}

export function toEntityLink(row: EntityRow, historical = false) {
  return {
    entityId: row.entity_id, kind: row.kind, name: row.name, revision: row.revision,
    href: entityHref(row.entity_id, historical ? row.revision : undefined),
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    ...(row.slug === null ? {} : { slug: row.slug }),
    ...(row.parent_entity_id === null ? {} : { parentEntityId: row.parent_entity_id }),
  };
}

export function readEntityRow(db: DatabaseSync, entityId: string, revision?: number) {
  assertStorableText(entityId);
  const row = (revision === undefined
    ? db.prepare(`${entityRows} WHERE e.entity_id = ? AND ${currentEntity}`).get(entityId)
    : db.prepare(`${entityRows} WHERE e.entity_id = ? AND r.revision = ?`).get(entityId, revision)) as EntityRow | undefined;
  if (row) return row;
  if (revision !== undefined && db.prepare('SELECT 1 FROM entities WHERE entity_id = ?').get(entityId)) {
    throw new OperationError(404, 'entity_revision_not_found', `Entity ${entityId} has no revision ${revision}.`);
  }
  throw new OperationError(404, 'entity_not_found', `Entity ${entityId} was not found.`);
}

export function toEntity(db: DatabaseSync, row: EntityRow, historical = false): Entity {
  const rows = db.prepare(`SELECT e.entry_id, e.label, e.role, e.export_policy, b.block_json FROM entity_entries e
    LEFT JOIN entity_entry_blocks b ON b.entity_id = e.entity_id AND b.entity_revision = e.entity_revision AND b.entry_position = e.position
    WHERE e.entity_id = ? AND e.entity_revision = ? ORDER BY e.position, b.position`).all(row.entity_id, row.revision) as
    { entry_id: string; label: string; role: EntityEntry['role'] | null; export_policy: EntityEntry['exportPolicy'] | null; block_json: string | null }[];
  const entries = new Map<string, EntityEntry>();
  for (const item of rows) {
    let entry = entries.get(item.entry_id);
    if (!entry) {
      entry = { entryId: item.entry_id, label: item.label, blocks: [],
        ...(item.role === null ? {} : { role: item.role }), ...(item.export_policy === null ? {} : { exportPolicy: item.export_policy }) };
      entries.set(item.entry_id, entry);
    }
    if (item.block_json !== null) entry.blocks.push(JSON.parse(item.block_json) as EntityBlock);
  }
  return { ...toEntityLink(row, historical), summary: row.summary, entries: [...entries.values()],
    ...(row.attributes_json === null ? {} : { attributes: JSON.parse(row.attributes_json) as Entity['attributes'] }) };
}

export function readEntity(db: DatabaseSync, entityId: string, revision?: number) {
  return toEntity(db, readEntityRow(db, entityId, revision), revision !== undefined);
}

export function requireEntityRevision(current: Entity, expectedRevision: number) {
  if (current.revision !== expectedRevision) {
    throw new OperationError(409, 'entity_revision_conflict', `Entity is at revision ${current.revision}. Read it before revising.`);
  }
}

export function validateEntityIdentity(db: DatabaseSync, entity: Pick<Entity, 'entityId' | 'projectId' | 'slug' | 'parentEntityId'>) {
  const { entityId, projectId, slug, parentEntityId } = entity;
  assertStorableText(entityId, projectId, parentEntityId);
  if (slug !== undefined && db.prepare('SELECT 1 FROM entities WHERE project_id IS ? AND slug = ? AND entity_id <> ?')
    .get(projectId ?? null, slug, entityId)) {
    throw new OperationError(409, 'entity_slug_conflict', `Entity slug ${slug} is already in use in this assignment.`);
  }
  const seen = new Set([entityId]);
  let parentId = parentEntityId;
  while (parentId !== undefined) {
    if (seen.has(parentId)) throw new OperationError(400, 'entity_parent_cycle', 'An entity cannot be its own ancestor.');
    seen.add(parentId);
    const parent = readEntityRow(db, parentId);
    if (parent.project_id !== null && parent.project_id !== projectId) {
      throw new OperationError(409, 'entity_parent_project_mismatch', 'A parent must be personal or assigned to the same project.');
    }
    parentId = parent.parent_entity_id ?? undefined;
  }
}

export function validateEntityText(entity: Pick<Entity, 'name' | 'summary' | 'attributes'>) {
  assertStorableText(entity.name, entity.summary);
  for (const [key, value] of Object.entries(entity.attributes ?? {})) {
    assertStorableText(key, ...(Array.isArray(value) ? value : typeof value === 'string' ? [value] : []));
  }
}

export function writeEntityRevision(db: DatabaseSync, entity: Entity) {
  const { entityId, revision, name, summary, attributes, kind, slug, parentEntityId, entries } = entity;
  db.prepare(`INSERT INTO entity_revisions (entity_id, revision, name, name_key, summary, attributes_json, kind, slug, parent_entity_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(entityId, revision, name, nameKey(name), summary,
    attributes === undefined ? null : JSON.stringify(attributes), kind, slug ?? null, parentEntityId ?? null);
  db.prepare('UPDATE entities SET kind = ?, slug = ?, parent_entity_id = ? WHERE entity_id = ?').run(kind, slug ?? null, parentEntityId ?? null, entityId);
  if (!entries.length) return;
  const insertEntry = db.prepare(`INSERT INTO entity_entries
    (entity_id, entity_revision, position, entry_id, label, role, export_policy) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const insertBlock = db.prepare(`INSERT INTO entity_entry_blocks
    (entity_id, entity_revision, entry_position, position, block_json) VALUES (?, ?, ?, ?, ?)`);
  entries.forEach(({ entryId, label, role, exportPolicy, blocks }, position) => {
    insertEntry.run(entityId, revision, position, entryId, label, role ?? null, exportPolicy ?? null);
    blocks.forEach((block, index) => insertBlock.run(entityId, revision, position, index, JSON.stringify(block)));
  });
}

export type RelationRow = {
  relation_id: string; from_entity_id: string; to_entity_id: string; relation: Relation['relation']; note: string | null; created_at: string;
};
export function toRelation(row: RelationRow): Relation {
  return { relationId: row.relation_id, fromEntityId: row.from_entity_id, toEntityId: row.to_entity_id,
    relation: row.relation, createdAt: row.created_at, ...(row.note === null ? {} : { note: row.note }) };
}
