import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { OperationError } from '../core/index.ts';
import { entityHref, readEntityRow } from '../entities/storage.ts';
import type { EntityPin } from './entity-pin-contracts.ts';

export const sceneEntityPinsSchemaVersion = 1;
export const sceneEntityPinsDDL = `
CREATE TABLE IF NOT EXISTS story_scene_entity_pins (
  scene_id TEXT NOT NULL,
  scene_revision INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position > 0),
  entity_id TEXT NOT NULL,
  entity_revision INTEGER NOT NULL,
  pin_role TEXT CHECK (pin_role IN ('location', 'featured', 'prop', 'faction', 'concept')),
  PRIMARY KEY (scene_id, scene_revision, position),
  UNIQUE (scene_id, scene_revision, entity_id),
  FOREIGN KEY (scene_id, scene_revision) REFERENCES story_scene_revisions(scene_id, revision),
  FOREIGN KEY (entity_id, entity_revision) REFERENCES entity_revisions(entity_id, revision)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS story_scene_entity_pins_by_entity ON story_scene_entity_pins(entity_id, entity_revision);
`;

export function migrateSceneEntityPins(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Scene entity pin migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'story_scene_entity_pins_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM story_scene_entity_pins_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== sceneEntityPinsSchemaVersion) throw new Error(`Unsupported scene entity pins schema ${row.version}.`);
  if (row) return;
  db.exec(`CREATE TABLE IF NOT EXISTS story_scene_entity_pins_schema (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL CHECK (version >= 1)
  ) STRICT;` + sceneEntityPinsDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during scene entity pin migration.');
  db.prepare('INSERT INTO story_scene_entity_pins_schema (singleton, version) VALUES (1, ?)').run(sceneEntityPinsSchemaVersion);
}

/** Collapse identical pins; reject ambiguous versions or roles for the same entity. */
export function prepareEntityPins(db: DatabaseSync, pins: readonly EntityPin[]): EntityPin[] {
  const seen = new Map<string, EntityPin>();
  for (const pin of pins) {
    const previous = seen.get(pin.entityId);
    if (previous && !isDeepStrictEqual(previous, pin)) {
      throw new OperationError(400, 'scene_duplicate_entity', `Entity ${pin.entityId} has conflicting pins in this scene.`);
    }
    if (!previous) {
      readEntityRow(db, pin.entityId, pin.revision);
      seen.set(pin.entityId, pin);
    }
  }
  return [...seen.values()];
}

export function writeEntityPins(db: DatabaseSync, sceneId: string, sceneRevision: number, pins: readonly EntityPin[]) {
  if (!pins.length) return;
  const insert = db.prepare(`INSERT INTO story_scene_entity_pins
    (scene_id, scene_revision, position, entity_id, entity_revision, pin_role) VALUES (?, ?, ?, ?, ?, ?)`);
  prepareEntityPins(db, pins).forEach(({ entityId, revision, role }, position) => {
    insert.run(sceneId, sceneRevision, position + 1, entityId, revision, role ?? null);
  });
}

export function readEntityPins(db: DatabaseSync, sceneId: string, sceneRevision: number) {
  // Read pins before entity queries so legacy domain-only databases need no entities when unpinned.
  const rows = db.prepare(`SELECT entity_id, entity_revision, pin_role FROM story_scene_entity_pins
    WHERE scene_id = ? AND scene_revision = ? ORDER BY position`).all(sceneId, sceneRevision) as
    { entity_id: string; entity_revision: number; pin_role: EntityPin['role'] | null }[];
  return rows.map(({ entity_id: entityId, entity_revision: revision, pin_role: role }) => {
    const entity = readEntityRow(db, entityId, revision);
    return { entityId, revision, name: entity.name, kind: entity.kind, href: entityHref(entityId, revision),
      ...(entity.slug === null ? {} : { slug: entity.slug }), ...(role === null ? {} : { role }) };
  });
}
