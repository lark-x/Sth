import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { Type, type Static } from '@sinclair/typebox';
import { readAssetMetadata } from '../assets/index.ts';
import { defineOperation, OperationError } from '../core/index.ts';
import { id, revision, strict, title } from '../sources/contracts.ts';
import { assertStorableText, requireProject } from './storage.ts';

const text = Type.String({ maxLength: 100_000 });
const keywords = Type.Array(Type.String({ maxLength: 1_000 }), { maxItems: 16 });
export const projectSlug = Type.String({ pattern: '^[a-z][a-z0-9_-]{0,63}$' });
const kind = Type.Union([Type.Literal('standalone'), Type.Literal('universe'), Type.Literal('world')]);
const profileRevision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const styleBible = Type.Object({
  aesthetic: Type.Optional(text), eraAndCulture: Type.Optional(text), paletteKeywords: Type.Optional(keywords),
  lightingMood: Type.Optional(text), architectureMaterials: Type.Optional(keywords), framingRules: Type.Optional(text),
  negativeConstraints: Type.Optional(keywords), masterAssetIds: Type.Optional(Type.Array(id, { maxItems: 16 })),
  notes: Type.Optional(text),
}, strict);
export type StyleBible = Static<typeof styleBible>;
const profileFields = {
  projectId: id, title, revision: profileRevision, kind, slug: Type.Optional(projectSlug),
  parentProjectId: Type.Optional(id), summary: text,
};
const styleSource = Type.Object({ inheritedFromProjectId: id, revision }, strict);
const styleBibleSources = Type.Object({
  aesthetic: Type.Optional(styleSource), eraAndCulture: Type.Optional(styleSource), paletteKeywords: Type.Optional(styleSource),
  lightingMood: Type.Optional(styleSource), architectureMaterials: Type.Optional(styleSource), framingRules: Type.Optional(styleSource),
  negativeConstraints: Type.Optional(styleSource), masterAssetIds: Type.Optional(styleSource), notes: Type.Optional(styleSource),
}, strict);
export const projectProfile = Type.Object({
  ...profileFields, styleBible: Type.Optional(styleBible), updatedAt: Type.Optional(Type.String()),
  parentChain: Type.Optional(Type.Array(Type.Object(profileFields, strict), { maxItems: 4 })),
  resolvedStyleBible: Type.Optional(styleBible), styleBibleSources: Type.Optional(styleBibleSources),
}, strict);
export type ProjectProfile = Static<typeof projectProfile>;

export const projectProfileSchemaVersion = 1;
export const projectProfileDDL = `
CREATE TABLE IF NOT EXISTS library_project_profile_schema (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  version INTEGER NOT NULL CHECK (version >= 1)
) STRICT;
CREATE TABLE IF NOT EXISTS library_project_profiles (
  project_id TEXT PRIMARY KEY REFERENCES library_projects(project_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  kind TEXT NOT NULL DEFAULT 'standalone' CHECK (kind IN ('standalone', 'universe', 'world')),
  slug TEXT UNIQUE,
  parent_project_id TEXT REFERENCES library_projects(project_id),
  summary TEXT NOT NULL DEFAULT '',
  style_bible_json TEXT CHECK (style_bible_json IS NULL OR (json_valid(style_bible_json) AND json_type(style_bible_json) = 'object')),
  updated_at TEXT NOT NULL,
  CHECK (project_id <> parent_project_id)
) STRICT;
CREATE TABLE IF NOT EXISTS library_project_profile_revisions (
  project_id TEXT NOT NULL REFERENCES library_projects(project_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  kind TEXT NOT NULL CHECK (kind IN ('standalone', 'universe', 'world')),
  slug TEXT,
  parent_project_id TEXT REFERENCES library_projects(project_id),
  summary TEXT NOT NULL,
  style_bible_json TEXT CHECK (style_bible_json IS NULL OR (json_valid(style_bible_json) AND json_type(style_bible_json) = 'object')),
  updated_at TEXT NOT NULL,
  CHECK (project_id <> parent_project_id),
  PRIMARY KEY (project_id, revision)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS library_project_profiles_by_parent ON library_project_profiles(parent_project_id);
`;

/** Additive format-4 migration; never rewrites an existing workspace table. */
export function migrateProjectProfiles(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Project profile migrations require the database startup transaction.');
  const installed = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'library_project_profile_schema'").get();
  const row = installed ? db.prepare('SELECT version FROM library_project_profile_schema WHERE singleton = 1').get() : undefined;
  if (row && row.version !== projectProfileSchemaVersion) throw new Error(`Unsupported project profile schema ${row.version}.`);
  if (row) return;
  db.exec(projectProfileDDL);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Foreign key check failed during project profile migration.');
  db.prepare('INSERT INTO library_project_profile_schema (singleton, version) VALUES (1, ?)').run(projectProfileSchemaVersion);
}

type ProfileRow = {
  project_id: string; revision: number; kind: ProjectProfile['kind']; slug: string | null;
  parent_project_id: string | null; summary: string; style_bible_json: string | null; updated_at: string;
};

export function readProjectProfile(db: DatabaseSync, projectId: string, revision?: number): ProjectProfile {
  assertStorableText(projectId);
  requireProject(db, projectId);
  const title = String(db.prepare('SELECT title FROM library_projects WHERE project_id = ?').get(projectId)!.title);
  const row = (revision === undefined
    ? db.prepare('SELECT * FROM library_project_profiles WHERE project_id = ?').get(projectId)
    : db.prepare('SELECT * FROM library_project_profile_revisions WHERE project_id = ? AND revision = ?').get(projectId, revision)) as ProfileRow | undefined;
  if (!row) {
    if (revision !== undefined) throw new OperationError(404, 'project_profile_revision_not_found', `Project ${projectId} has no profile revision ${revision}.`);
    return { projectId, title, revision: 0, kind: 'standalone', summary: '' };
  }
  return {
    projectId, title, revision: row.revision, kind: row.kind, summary: row.summary, updatedAt: row.updated_at,
    ...(row.slug === null ? {} : { slug: row.slug }),
    ...(row.parent_project_id === null ? {} : { parentProjectId: row.parent_project_id }),
    ...(row.style_bible_json === null ? {} : { styleBible: JSON.parse(row.style_bible_json) as StyleBible }),
  };
}

export function resolveProfile(db: DatabaseSync, profile: ProjectProfile): ProjectProfile {
  const ancestors: ProjectProfile[] = [];
  const seen = new Set([profile.projectId]);
  let parentId = profile.parentProjectId;
  while (parentId !== undefined) {
    if (seen.has(parentId) || ancestors.length === 4) {
      throw new OperationError(409, 'project_profile_invalid_hierarchy', 'The profile hierarchy has a cycle or exceeds four ancestors.');
    }
    seen.add(parentId);
    const parent = readProjectProfile(db, parentId);
    ancestors.unshift(parent);
    parentId = parent.parentProjectId;
  }
  const parentChain = ancestors.map(({ styleBible, updatedAt, ...summary }) => summary);
  if (profile.revision === 0) return { ...profile, parentChain };
  const resolvedStyleBible: StyleBible = {};
  const sources: Static<typeof styleBibleSources> = {};
  for (const item of [...ancestors, profile]) {
    Object.assign(resolvedStyleBible, item.styleBible);
    for (const field of Object.keys(item.styleBible ?? {}) as (keyof StyleBible)[]) {
      sources[field] = { inheritedFromProjectId: item.projectId, revision: item.revision };
    }
  }
  return { ...profile, parentChain, resolvedStyleBible, styleBibleSources: sources };
}

function validateHierarchy(db: DatabaseSync, projectId: string, parentProjectId?: string) {
  if (parentProjectId !== undefined) requireProject(db, parentProjectId);
  const rows = db.prepare('SELECT project_id, parent_project_id FROM library_project_profiles').all() as
    { project_id: string; parent_project_id: string | null }[];
  const parents = new Map(rows.map(row => [row.project_id, row.parent_project_id]));
  parents.set(projectId, parentProjectId ?? null);
  // Check descendants too: moving an ancestor can over-deepen an otherwise valid subtree.
  for (const start of parents.keys()) {
    const seen = new Set([start]);
    let parent = parents.get(start);
    while (parent != null) {
      if (seen.has(parent)) throw new OperationError(400, 'project_profile_parent_cycle', 'A project cannot inherit from itself or its descendants.');
      if (seen.size > 4) throw new OperationError(400, 'project_profile_depth_exceeded', 'A project can inherit through at most four ancestors.');
      seen.add(parent);
      parent = parents.get(parent);
    }
  }
}

function validateStyleBible(db: DatabaseSync, bible?: StyleBible) {
  for (const value of Object.values(bible ?? {})) {
    assertStorableText(...(Array.isArray(value) ? value : [value]));
  }
  for (const assetId of bible?.masterAssetIds ?? []) {
    if (readAssetMetadata(db, assetId).kind !== 'image') {
      throw new OperationError(400, 'project_profile_asset_kind_mismatch', `Master asset ${assetId} must be an image.`);
    }
  }
}

export const projectProfileOperations = [
  defineOperation({
    id: 'project.profile.read', effect: 'read',
    description: 'Read a current or historical project profile. An unsaved profile has revision 0. resolveInheritance merges fields from up to four current ancestors, root first; arrays replace inherited arrays. styleBibleSources records each field origin and its revision. Historical reads pin the child profile; ancestor profiles are current.',
    inputSchema: Type.Object({ projectId: id, revision: Type.Optional(revision), resolveInheritance: Type.Optional(Type.Boolean()) }, strict),
    outputSchema: projectProfile,
    run({ projectId, revision, resolveInheritance }, { db }) {
      const profile = readProjectProfile(db, projectId, revision);
      return resolveInheritance ? resolveProfile(db, profile) : profile;
    },
  }),
  defineOperation({
    id: 'project.profile.revise', effect: 'write',
    description: 'Revise a project profile using expectedRevision (0 before the first save). Omitted fields are preserved. Null clears slug, parentProjectId, or styleBible. Unchanged content does not create a revision. The hierarchy may have at most four ancestors, including for descendants of a moved project.',
    inputSchema: Type.Object({
      projectId: id, expectedRevision: profileRevision, kind: Type.Optional(kind),
      slug: Type.Optional(Type.Union([projectSlug, Type.Null()])), parentProjectId: Type.Optional(Type.Union([id, Type.Null()])),
      summary: Type.Optional(text), styleBible: Type.Optional(Type.Union([styleBible, Type.Null()])),
    }, strict), outputSchema: projectProfile,
    run(input, { db }) {
      const current = readProjectProfile(db, input.projectId);
      if (input.expectedRevision !== current.revision) {
        throw new OperationError(409, 'project_profile_revision_conflict', `Project profile is at revision ${current.revision}. Read it before revising.`);
      }
      const kind = input.kind ?? current.kind;
      const slug = input.slug === undefined ? current.slug : input.slug ?? undefined;
      const parentProjectId = input.parentProjectId === undefined ? current.parentProjectId : input.parentProjectId ?? undefined;
      const summary = input.summary ?? current.summary;
      const bible = input.styleBible === undefined ? current.styleBible : input.styleBible ?? undefined;
      assertStorableText(summary, parentProjectId);
      validateHierarchy(db, input.projectId, parentProjectId);
      validateStyleBible(db, bible);
      if (slug !== undefined && db.prepare('SELECT 1 FROM library_project_profiles WHERE slug = ? AND project_id <> ?').get(slug, input.projectId)) {
        throw new OperationError(409, 'project_profile_slug_conflict', `Project slug ${slug} is already in use.`);
      }
      if (kind === current.kind && slug === current.slug && parentProjectId === current.parentProjectId && summary === current.summary
        && isDeepStrictEqual(bible, current.styleBible)) return current;
      const values = [input.projectId, current.revision + 1, kind, slug ?? null, parentProjectId ?? null, summary,
        bible === undefined ? null : JSON.stringify(bible), new Date().toISOString()];
      db.prepare(`INSERT INTO library_project_profile_revisions
        (project_id, revision, kind, slug, parent_project_id, summary, style_bible_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(...values);
      db.prepare(`INSERT INTO library_project_profiles
        (project_id, revision, kind, slug, parent_project_id, summary, style_bible_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision, kind=excluded.kind, slug=excluded.slug,
          parent_project_id=excluded.parent_project_id, summary=excluded.summary, style_bible_json=excluded.style_bible_json, updated_at=excluded.updated_at`).run(...values);
      return readProjectProfile(db, input.projectId);
    },
  }),
];
