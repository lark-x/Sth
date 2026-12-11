import { Type, type Static } from '@sinclair/typebox';
import { entity, relation } from '../entities/contracts.ts';
import { character } from '../library/character-contracts.ts';
import { projectProfile, styleBible } from '../library/project-profile.ts';
import { id, strict } from '../sources/contracts.ts';
import { chapter, draft, scene } from '../story/contracts.ts';
import { decision } from '../story/decision-contracts.ts';
import { fact } from '../story/fact-contracts.ts';
import { branch, event, eventRelation, narrative } from '../story/narrative-contracts.ts';

export const schemaVersion = 'sth-story-pack/1';
export const packOptions = Type.Object({
  projectId: id,
  includeParent: Type.Optional(Type.Boolean({ default: true })),
  includeBranches: Type.Optional(Type.Boolean({ default: true })),
  includeUnadoptedScenes: Type.Optional(Type.Boolean({ default: false })),
  includeWipEntries: Type.Optional(Type.Boolean({ default: false })),
  requireSlugs: Type.Optional(Type.Boolean({ default: false })),
}, strict);
export type PackOptions = Static<typeof packOptions>;
export function normalizeOptions(options: PackOptions): Required<PackOptions> {
  return { projectId: options.projectId, includeParent: options.includeParent ?? true,
    includeBranches: options.includeBranches ?? true, includeUnadoptedScenes: options.includeUnadoptedScenes ?? false,
    includeWipEntries: options.includeWipEntries ?? false, requireSlugs: options.requireSlugs ?? false };
}

const project = Type.Pick(projectProfile, ['projectId', 'title', 'revision', 'kind', 'slug', 'parentProjectId', 'summary']);
const confirmed = decision.anyOf[1];
const diagnostic = Type.Object({ code: Type.String(), message: Type.String(),
  resourceKind: Type.Optional(Type.String()), resourceId: Type.Optional(id) }, strict);
const validation = Type.Object({ errors: Type.Array(diagnostic), warnings: Type.Array(diagnostic) }, strict);
export type Diagnostic = Static<typeof diagnostic>;
const count = Type.Integer({ minimum: 0 });
const counts = Type.Object({ chapters: count, scenes: count, adoptedScenes: count, branches: count,
  entities: count, relations: count, characters: count, confirmedDecisions: count, facts: count, assets: count,
  // 只在包里有记录时出现，没有记录的包与旧版逐字相同
  records: Type.Optional(count) }, strict);
const sha256 = Type.String({ pattern: '^[a-f0-9]{64}$' });
export const packAsset = Type.Object({ assetId: id, kind: Type.Union([Type.Literal('image'), Type.Literal('audio')]),
  name: Type.Optional(Type.String()), contentType: Type.String(), byteLength: Type.Integer({ minimum: 1 }),
  sha256, filePath: Type.String({ pattern: '^assets/[a-f0-9]{64}\\.(png|jpg|gif|webp|wav|mp3|ogg|flac)$' }), href: Type.String() }, strict);
export const assetExtensions: Readonly<Record<string, string>> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'audio/wav': '.wav', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/flac': '.flac',
};
const packedDraft = Type.Pick(draft, ['draftId', 'revision', 'title', 'body', 'records']);
/** 编入作品的记录（日记与随手记）的确切修订。untitled 表示 title 由正文第一行推导。 */
export const packRecord = Type.Object({
  noteId: id, revision: Type.Integer({ minimum: 1 }), title: Type.String(), untitled: Type.Optional(Type.Literal(true)),
  body: Type.String(), diaryDate: Type.Optional(Type.String()), projectId: Type.Optional(id),
}, strict);
const packedScene = Type.Object({
  ...Type.Pick(scene, ['sceneId', 'revision', 'title', 'time', 'place', 'characters', 'entities', 'sources', 'records']).properties,
  adoptedDraft: Type.Optional(packedDraft), unadoptedDrafts: Type.Optional(Type.Array(packedDraft)),
}, strict);
export const packContent = Type.Object({
  schemaVersion: Type.Literal(schemaVersion),
  world: Type.Object({ project, parentChain: Type.Array(project), styleBible: Type.Optional(styleBible),
    styleBibleSources: projectProfile.properties.styleBibleSources,
    confirmedDecisions: Type.Array(confirmed), openQuestionsCount: count }, strict),
  entities: Type.Object({ items: Type.Array(entity), relations: Type.Array(relation) }, strict),
  characters: Type.Array(character),
  story: Type.Object({
    chapters: Type.Array(Type.Object({ ...Type.Pick(chapter, ['chapterId', 'projectId', 'title', 'position', 'revision']).properties,
      scenes: Type.Array(packedScene) }, strict)),
    events: Type.Array(event),
    eventOrder: Type.Array(Type.Object({ ...eventRelation.properties, branchId: Type.Union([id, Type.Null()]) }, strict)),
    narratives: Type.Array(narrative),
    branches: Type.Array(Type.Object({ ...Type.Pick(branch, ['branchId', 'revision', 'name', 'divergence', 'originSceneId',
      'originSceneRevision', 'latestSceneId', 'latestSceneRevision', 'checkpoint']).properties,
      confirmedDecisions: Type.Array(confirmed) }, strict)),
    facts: Type.Array(Type.Object({ ...fact.properties, status: Type.Literal('active') }, strict)),
    records: Type.Optional(Type.Array(packRecord)),
  }, strict),
  assets: Type.Array(packAsset),
}, strict);
export const storyPack = Type.Object({ ...packContent.properties, contentSha256: sha256, counts, validation }, strict);
export type PackContent = Static<typeof packContent>;
export type StoryPack = Static<typeof storyPack>;

export const packManifest = Type.Object({
  schemaVersion: Type.Literal(schemaVersion), exportedAt: Type.Optional(Type.String()), contentSha256: sha256,
  options: Type.Required(packOptions), project, parentChain: Type.Array(project), counts, validation,
  assets: Type.Array(packAsset),
  files: Type.Array(Type.Object({ path: Type.String(), kind: Type.Union([Type.Literal('data'), Type.Literal('asset')]),
    sha256, byteLength: count, contentType: Type.Optional(Type.String()) }, strict)),
}, strict);
export type PackManifest = Static<typeof packManifest>;
