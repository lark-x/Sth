import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { readAssetMetadata } from '../assets/index.ts';
import { OperationError } from '../core/index.ts';
import { normalizeReference, referenceText } from '../library/character-entries.ts';
import { assertStorableText } from '../library/storage.ts';
import type { AuthorEntry, EntityEntry, EntityReference } from './contracts.ts';
import { readEntity, readEntityRow, toEntityLink, type EntityRow } from './storage.ts';

type Resource = Pick<EntityReference, 'kind' | 'id'> & { revision?: number };

function requireResource(db: DatabaseSync, resource: Resource) {
  if (resource.kind === 'entity') readEntityRow(db, resource.id, resource.revision);
  else referenceText(db, { ...resource, kind: resource.kind }, false);
}

function prepareReference(db: DatabaseSync, block: EntityReference): EntityReference {
  if (block.kind !== 'entity') return normalizeReference(db, { ...block, kind: block.kind }, false);
  assertStorableText(block.id, block.excerpt);
  if (block.range !== undefined) {
    throw new OperationError(400, 'entity_reference_range_unsupported', 'Entity references select an exact revision, not a text range.');
  }
  const entity = readEntity(db, block.id, block.revision);
  const texts = [entity.name, entity.summary, ...entity.entries.flatMap(entry => entry.blocks.flatMap(block => block.type === 'text' ? [block.text] : []))];
  if (block.excerpt !== undefined && !texts.some(text => text.includes(block.excerpt!))) {
    throw new OperationError(400, 'entity_reference_excerpt_mismatch', 'The excerpt does not appear in the selected entity revision.');
  }
  return block;
}

export function prepareEntityEntries(db: DatabaseSync, input: readonly AuthorEntry[]): EntityEntry[] {
  const seen = new Set<string>();
  return input.map(({ entryId = randomUUID(), label, role, exportPolicy, blocks }) => {
    assertStorableText(entryId, label);
    if (seen.has(entryId)) throw new OperationError(400, 'entity_duplicate_entry_id', `Entry ID ${entryId} is already in this entity revision.`);
    seen.add(entryId);
    return { entryId, label, ...(role === undefined ? {} : { role }), ...(exportPolicy === undefined ? {} : { exportPolicy }),
      blocks: blocks.map(block => {
        if (block.type === 'reference') return prepareReference(db, block);
        if (block.type === 'text') assertStorableText(block.text);
        else {
          assertStorableText(block.assetId);
          if (readAssetMetadata(db, block.assetId).kind !== block.type) {
            throw new OperationError(400, 'entity_asset_kind_mismatch', `Asset ${block.assetId} is not ${block.type} media.`);
          }
        }
        return block;
      }) };
  });
}

export function readEntityBacklinks(db: DatabaseSync, input: Resource & { currentOnly?: boolean; limit?: number; offset?: number }) {
  assertStorableText(input.id);
  requireResource(db, input);
  const conditions = ['b.resource_kind = ?', 'b.resource_id = ?'];
  const parameters: (string | number)[] = [input.kind, input.id];
  if (input.revision !== undefined) {
    conditions.push('b.resource_revision = ?');
    parameters.push(input.revision);
  }
  if (input.currentOnly) conditions.push('r.revision = (SELECT MAX(revision) FROM entity_revisions WHERE entity_id = r.entity_id)');
  const rows = db.prepare(`SELECT r.*, e.project_id, n.entry_id, n.label, b.position AS block_index, b.block_json
    FROM entity_entry_blocks b JOIN entity_entries n
      ON n.entity_id = b.entity_id AND n.entity_revision = b.entity_revision AND n.position = b.entry_position
    JOIN entity_revisions r ON r.entity_id = b.entity_id AND r.revision = b.entity_revision
    JOIN entities e ON e.entity_id = b.entity_id WHERE ${conditions.join(' AND ')}
    ORDER BY b.entity_id, b.entity_revision DESC, b.entry_position, b.position LIMIT ? OFFSET ?`)
    .all(...parameters, input.limit ?? 20, input.offset ?? 0) as
    (EntityRow & { entry_id: string; label: string; block_index: number; block_json: string })[];
  return rows.map(row => ({ ...toEntityLink(row, true), entryId: row.entry_id, label: row.label, blockIndex: row.block_index,
    reference: JSON.parse(row.block_json) as EntityReference }));
}
