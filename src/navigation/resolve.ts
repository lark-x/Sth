import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';

export type CanonicalStep = 'world' | 'cast' | 'story' | 'canon' | 'gallery' | 'export';

export interface CanonicalTarget {
  targetUrl: string;
  projectId: string;
  step: CanonicalStep;
  focusKind?: string;
  focusId?: string;
  sceneId?: string;
}

const WRITING_HEADS = new Set(['recent', 'diaries', 'chapters', 'drafts', 'scenes']);
const SINGLE_SEGMENT_ONLY = new Set(['recent', 'home']);

const COLLECTION_STEP_MAP: Record<string, CanonicalStep> = {
  characters: 'cast',
  entities: 'cast',
  chapters: 'story',
  scenes: 'story',
  drafts: 'story',
  events: 'story',
  narratives: 'story',
  branches: 'story',
  judgments: 'canon',
  media: 'gallery',
  compositions: 'gallery',
  sources: 'world',
  templates: 'world',
  'writing-requirements': 'world',
  'generation-plans': 'world',
};

const LEGACY_REDIRECT_KIND_MAP: Record<string, string> = {
  chapters: 'chapter',
  scenes: 'scene',
  drafts: 'draft',
  characters: 'character',
  entities: 'entity',
  judgments: 'judgment',
  media: 'media',
  compositions: 'composition',
};

function safeDecode(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

function buildWorkbenchUrl(
  projectId: string,
  step: CanonicalStep = 'world',
  target?: { focusKind?: string; focusId?: string; sceneId?: string },
): string {
  const params = new URLSearchParams({ step });
  if (target?.focusKind) params.set('focusKind', target.focusKind);
  if (target?.focusId) params.set('focusId', target.focusId);
  if (target?.sceneId && step === 'story') params.set('sceneId', target.sceneId);
  return `/projects/${encodeURIComponent(projectId)}?${params}`;
}

interface ParsedSyncPath {
  segments: string[];
  head: string;
  id: string | undefined;
  search: string;
  invalid: boolean;
}

function parseSyncPath(path: string): ParsedSyncPath {
  const [pathname, search = ''] = path.split('?');
  const rawSegments = pathname.split('/').filter(Boolean);
  const segments: string[] = [];
  let invalid = rawSegments.length > 3;
  for (const raw of rawSegments) {
    const decoded = safeDecode(raw);
    if (decoded === undefined) invalid = true;
    else segments.push(decoded);
  }
  const head = segments[0] ?? '';
  if (WRITING_HEADS.has(head) && segments.length > 2) invalid = true;
  if (SINGLE_SEGMENT_ONLY.has(head) && segments.length !== 1) invalid = true;
  if (head === 'entities' && segments.length > 2) invalid = true;
  if (head === 'projects' && segments.length !== 2) invalid = true;
  if (head === 'vault' && segments.length !== 2) invalid = true;

  const params = new URLSearchParams(search);
  const revisionRaw = params.get('revision');
  let revision: number | undefined;
  if (revisionRaw !== null) {
    const n = Number(revisionRaw);
    revision = Number.isInteger(n) && n >= 1 ? n : undefined;
    if (revision === undefined) invalid = true;
  }
  if (head === 'entities' && revision !== undefined && (!segments[1] || segments[1] === 'new')) invalid = true;
  if (head === 'projects' && revision !== undefined) invalid = true;
  if ((!head || head === 'vault' || head === 'home') && revision !== undefined) invalid = true;
  return { segments, head, id: segments[1], search, invalid };
}

/**
 * Resolve synchronous path aliases (without hitting SQLite) into canonical workbench or top-level routes.
 * Mirrors `frontend/router.ts#resolveSyncRedirect` verbatim so server 302 and client SPA agree.
 */
export function resolveSyncRedirectPath(rawPath: string): string | null {
  const hashIndex = rawPath.indexOf('#');
  const withoutHash = hashIndex < 0 ? rawPath : rawPath.slice(0, hashIndex);
  const parsed = parseSyncPath(withoutHash);
  if (parsed.invalid) return null;
  const params = new URLSearchParams(parsed.search);
  const projectId = params.get('projectId');

  if (!parsed.head && projectId) return buildWorkbenchUrl(projectId, 'world');
  if (parsed.head === 'vault' && parsed.id && parsed.segments.length === 2) return buildWorkbenchUrl(parsed.id, 'world');
  if ((parsed.head === 'home' || parsed.head === 'recent') && parsed.segments.length === 1) return '/';
  if (parsed.head === 'settings' && parsed.segments[1] === 'projects' && parsed.segments.length === 2) {
    return projectId ? buildWorkbenchUrl(projectId, 'world') : '/';
  }
  if (parsed.segments.length === 1 && (parsed.head === 'generations' || parsed.head === 'generation-batches')) {
    return '/jobs';
  }
  if (parsed.segments.length === 1 && Object.hasOwn(COLLECTION_STEP_MAP, parsed.head)) {
    return projectId ? buildWorkbenchUrl(projectId, COLLECTION_STEP_MAP[parsed.head]!) : '/';
  }
  return null;
}

/**
 * Parse single-resource legacy URLs eligible for canonical project-workbench resolution.
 * Revision-pinned URLs intentionally return `hasRevision: true` so they remain read-only archives.
 */
export function parseLegacyResourcePath(rawPath: string): { kind: string; id: string; hasRevision: boolean } | null {
  const hashIndex = rawPath.indexOf('#');
  const withoutHash = hashIndex < 0 ? rawPath : rawPath.slice(0, hashIndex);
  const [pathname, search = ''] = withoutHash.split('?');
  const rawSegments = pathname.split('/').filter(Boolean);
  if (rawSegments.length !== 2) return null;
  const head = safeDecode(rawSegments[0]!);
  const id = safeDecode(rawSegments[1]!);
  if (!head || !id || !Object.hasOwn(LEGACY_REDIRECT_KIND_MAP, head)) return null;
  const params = new URLSearchParams(search);
  return {
    kind: LEGACY_REDIRECT_KIND_MAP[head]!,
    id,
    hasRevision: params.has('revision'),
  };
}

/**
 * Resolve a single resource into its canonical workbench target in one synchronous SQLite lookup.
 * Returns null if the resource does not exist or is not attached to any project.
 */
export function resolveCanonicalResourceTarget(db: DatabaseSync, kind: string, id: string): CanonicalTarget | null {
  switch (kind) {
    case 'chapter': {
      const ch = db.prepare('SELECT project_id FROM story_chapters WHERE chapter_id = ?').get(id) as
        | { project_id: string }
        | undefined;
      if (!ch?.project_id) return null;
      const firstScene = db
        .prepare('SELECT scene_id FROM story_chapter_scenes WHERE chapter_id = ? ORDER BY position LIMIT 1')
        .get(id) as { scene_id: string } | undefined;
      const sceneId = firstScene?.scene_id;
      return {
        targetUrl: buildWorkbenchUrl(ch.project_id, 'story', { focusKind: 'chapter', focusId: id, ...(sceneId ? { sceneId } : {}) }),
        projectId: ch.project_id,
        step: 'story',
        focusKind: 'chapter',
        focusId: id,
        ...(sceneId ? { sceneId } : {}),
      };
    }
    case 'scene': {
      const row = db
        .prepare(
          `SELECT c.project_id FROM story_chapter_scenes m
           JOIN story_chapters c ON c.chapter_id = m.chapter_id
           WHERE m.scene_id = ?`,
        )
        .get(id) as { project_id: string } | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'story', { focusKind: 'scene', focusId: id, sceneId: id }),
        projectId: row.project_id,
        step: 'story',
        focusKind: 'scene',
        focusId: id,
        sceneId: id,
      };
    }
    case 'draft': {
      const row = db
        .prepare(
          `SELECT d.scene_id, c.project_id FROM story_drafts d
           JOIN story_chapter_scenes m ON m.scene_id = d.scene_id
           JOIN story_chapters c ON c.chapter_id = m.chapter_id
           WHERE d.draft_id = ?`,
        )
        .get(id) as { scene_id: string; project_id: string } | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'story', { focusKind: 'draft', focusId: id, sceneId: row.scene_id }),
        projectId: row.project_id,
        step: 'story',
        focusKind: 'draft',
        focusId: id,
        sceneId: row.scene_id,
      };
    }
    case 'character': {
      const row = db.prepare('SELECT project_id FROM library_characters WHERE character_id = ?').get(id) as
        | { project_id: string | null }
        | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'cast', { focusKind: 'character', focusId: id }),
        projectId: row.project_id,
        step: 'cast',
        focusKind: 'character',
        focusId: id,
      };
    }
    case 'entity': {
      const row = db.prepare('SELECT project_id FROM entities WHERE entity_id = ?').get(id) as
        | { project_id: string | null }
        | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'cast', { focusKind: 'entity', focusId: id }),
        projectId: row.project_id,
        step: 'cast',
        focusKind: 'entity',
        focusId: id,
      };
    }
    case 'judgment': {
      const row = db
        .prepare(
          `SELECT project_id FROM research_judgment_revisions
           WHERE judgment_id = ?
           ORDER BY revision DESC LIMIT 1`,
        )
        .get(id) as { project_id: string | null } | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'canon', { focusKind: 'judgment', focusId: id }),
        projectId: row.project_id,
        step: 'canon',
        focusKind: 'judgment',
        focusId: id,
      };
    }
    case 'media': {
      const row = db
        .prepare(
          `SELECT c.project_id FROM media_images m
           JOIN media_job_items i ON i.item_id = m.item_id
           JOIN media_compositions c ON c.composition_id = i.composition_id
           WHERE m.media_id = ?`,
        )
        .get(id) as { project_id: string } | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'gallery'),
        projectId: row.project_id,
        step: 'gallery',
      };
    }
    case 'composition': {
      const row = db
        .prepare('SELECT project_id, scene_id FROM media_compositions WHERE composition_id = ?')
        .get(id) as { project_id: string; scene_id: string } | undefined;
      if (!row?.project_id) return null;
      return {
        targetUrl: buildWorkbenchUrl(row.project_id, 'story', { focusKind: 'scene', focusId: row.scene_id, sceneId: row.scene_id }),
        projectId: row.project_id,
        step: 'story',
        focusKind: 'scene',
        focusId: row.scene_id,
        sceneId: row.scene_id,
      };
    }
    default:
      return null;
  }
}

const canonicalStepSchema = Type.Union([
  Type.Literal('world'),
  Type.Literal('cast'),
  Type.Literal('story'),
  Type.Literal('canon'),
  Type.Literal('gallery'),
  Type.Literal('export'),
]);

const validSteps = new Set<CanonicalStep>(['world', 'cast', 'story', 'canon', 'gallery', 'export']);

function projectAndStepFromUrl(targetUrl: string): { projectId: string; step: CanonicalStep } | null {
  const [pathname, search = ''] = targetUrl.split('?');
  const segs = pathname.split('/').filter(Boolean);
  if (segs[0] !== 'projects' || segs.length !== 2) return null;
  const projectId = safeDecode(segs[1]!);
  if (!projectId) return null;
  const stepRaw = new URLSearchParams(search).get('step') as CanonicalStep | null;
  const step = stepRaw && validSteps.has(stepRaw) ? stepRaw : 'world';
  return { projectId, step };
}

export const navigationOperations = [
  defineOperation({
    id: 'navigation.resolve',
    effect: 'read',
    description:
      'Resolve a legacy or resource URL into its canonical project workbench URL and focus scene in a single hop. Historical ?revision= URLs intentionally remain unresolved so clients can render read-only archives.',
    inputSchema: Type.Object(
      {
        path: Type.String({ minLength: 1, maxLength: 2048 }),
      },
      { additionalProperties: false },
    ),
    outputSchema: Type.Object(
      {
        resolved: Type.Boolean(),
        targetUrl: Type.Optional(Type.String()),
        projectId: Type.Optional(Type.String()),
        step: Type.Optional(canonicalStepSchema),
        focusKind: Type.Optional(Type.String()),
        focusId: Type.Optional(Type.String()),
        sceneId: Type.Optional(Type.String()),
      },
      { additionalProperties: false },
    ),
    run({ path }, { db }) {
      if (!path.startsWith('/') || path.startsWith('//') || /[\0\r\n]/u.test(path)) {
        throw new OperationError(400, 'invalid_path', 'Provide an application-relative path starting with /.');
      }
      const hashIndex = path.indexOf('#');
      const cleanPath = hashIndex < 0 ? path : path.slice(0, hashIndex);
      const hash = hashIndex < 0 ? '' : path.slice(hashIndex);

      const syncTarget = resolveSyncRedirectPath(cleanPath);
      if (syncTarget) {
        const parsed = projectAndStepFromUrl(syncTarget);
        return {
          resolved: true,
          targetUrl: syncTarget + hash,
          ...(parsed ? parsed : {}),
        };
      }

      const legacy = parseLegacyResourcePath(cleanPath);
      if (legacy && !legacy.hasRevision) {
        const target = resolveCanonicalResourceTarget(db, legacy.kind, legacy.id);
        if (target) {
          return {
            resolved: true,
            targetUrl: target.targetUrl + hash,
            projectId: target.projectId,
            step: target.step,
            ...(target.focusKind ? { focusKind: target.focusKind } : {}),
            ...(target.focusId ? { focusId: target.focusId } : {}),
            ...(target.sceneId ? { sceneId: target.sceneId } : {}),
          };
        }
      }

      return { resolved: false };
    },
  }),
];
