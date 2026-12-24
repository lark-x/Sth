import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { serializeJson } from '../core/json.ts';
import { normalizeOptions, schemaVersion, type Diagnostic, type PackContent, type PackOptions, type StoryPack } from './contracts.ts';
import {
  buildChaptersAndReferences,
  buildEntitiesAndCharacters,
  buildPackAssets,
  buildPackBranches,
  buildPackRecords,
  buildWorldSection,
  compareKeys,
  createPackDiagnostics,
} from './pack-sections.ts';

export { compareKeys };

export function contentDigest(content: PackContent): string {
  return createHash('sha256').update(serializeJson(content, true)).digest('hex');
}

export function contentCounts(content: PackContent): StoryPack['counts'] {
  const scenes = content.story.chapters.flatMap(chapter => chapter.scenes);
  return {
    chapters: content.story.chapters.length,
    scenes: scenes.length,
    adoptedScenes: scenes.filter(scene => scene.adoptedDraft !== undefined).length,
    branches: content.story.branches.length,
    entities: content.entities.items.length,
    relations: content.entities.relations.length,
    characters: content.characters.length,
    confirmedDecisions: content.world.confirmedDecisions.length + content.story.branches.reduce((n, branch) => n + branch.confirmedDecisions.length, 0),
    facts: content.story.facts.length,
    assets: content.assets.length,
    ...(content.story.records?.length ? { records: content.story.records.length } : {}),
  };
}

/** Synchronous SELECT-only builder. Callers own the read transaction (including binary extraction in the CLI). */
export function buildStoryPack(db: DatabaseSync, input: PackOptions): StoryPack {
  const options = normalizeOptions(input);
  const diagnostics = createPackDiagnostics();
  const { projects, world } = buildWorldSection(db, options, diagnostics);
  const { chapters, branches, context, facts, characterIds, entityIds } =
    buildChaptersAndReferences(db, options, projects, diagnostics);
  const { entities, characters } =
    buildEntitiesAndCharacters(db, options, projects, characterIds, entityIds, diagnostics);
  const assets = buildPackAssets(db, world, entities.items, characters, diagnostics);
  const records = buildPackRecords(db, projects, chapters, entities.items, characters);
  const story: PackContent['story'] = {
    chapters,
    ...context,
    facts,
    branches: buildPackBranches(db, options.projectId, branches),
    ...(records.length ? { records } : {}),
  };
  const content: PackContent = { schemaVersion, world, entities, characters, story, assets };
  const byDiagnostic = (a: Diagnostic, b: Diagnostic) =>
    compareKeys([a.code, a.resourceKind ?? '', a.resourceId ?? '', a.message], [b.code, b.resourceKind ?? '', b.resourceId ?? '', b.message]);
  return {
    ...content,
    contentSha256: contentDigest(content),
    counts: contentCounts(content),
    validation: {
      errors: diagnostics.errors.sort(byDiagnostic),
      warnings: diagnostics.warnings.sort(byDiagnostic),
    },
  };
}
