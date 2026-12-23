import type { Operation } from './core/index.ts';
import { libraryDDL, libraryOperations } from './library/index.ts';
import { entitiesDDL, entityOperations } from './entities/index.ts';
import { sourcesDDL, sourceOperations } from './sources/index.ts';
import { externalDDL, externalOperations } from './sources/external.ts';
import { storyDDL, storyOperations } from './story/index.ts';
import { generationDDL, generationOperations } from './generation/index.ts';
import { jobsDDL, jobsOperations } from './jobs/index.ts';
import { assetsDDL, assetOperations } from './assets/index.ts';
import { taskActivity } from './jobs/activity.ts';
import { manuscriptDDL, recentManuscripts } from './manuscripts.ts';
import { exportOperations } from './export/index.ts';
import { provenanceDDL, provenanceOperations } from './provenance/index.ts';
import { navigationOperations } from './navigation/resolve.ts';
import { researchDDL, researchOperations } from './research/index.ts';
import { modelOperations } from './annotations/models.ts';
import { labDDL, labOperations } from './lab/index.ts';
import { artDDL, artOperations } from './art/index.ts';
import { galleryDDL, galleryOperations } from './gallery/index.ts';

interface WorkspaceModule {
  ddl: string;
  operations: readonly Operation[];
  resourcePaths: readonly string[];
}

// Dependencies precede consumers. Transport adapters use this directory for internal links.
const modules: WorkspaceModule[] = [
  { ddl: assetsDDL, operations: assetOperations, resourcePaths: [] },
  { ddl: libraryDDL, operations: libraryOperations, resourcePaths: ['diaries', 'characters'] },
  { ddl: sourcesDDL + externalDDL, operations: [...sourceOperations, ...externalOperations], resourcePaths: ['sources', 'judgments', 'research'] },
  { ddl: researchDDL, operations: researchOperations, resourcePaths: [] },
  { ddl: entitiesDDL, operations: entityOperations, resourcePaths: ['entities'] },
  { ddl: storyDDL, operations: storyOperations, resourcePaths: ['scenes', 'drafts', 'chapters', 'events', 'narratives', 'branches'] },
  { ddl: '', operations: exportOperations, resourcePaths: [] },
  { ddl: generationDDL, operations: [...generationOperations, ...modelOperations], resourcePaths: ['templates', 'writing-requirements', 'generation-plans', 'generation-batches', 'generations'] },
  { ddl: jobsDDL, operations: [...jobsOperations, taskActivity], resourcePaths: ['jobs', 'media', 'compositions'] },
  { ddl: manuscriptDDL, operations: [recentManuscripts], resourcePaths: [] },
  { ddl: provenanceDDL, operations: provenanceOperations, resourcePaths: [] },
  { ddl: galleryDDL, operations: galleryOperations, resourcePaths: [] },
  { ddl: artDDL, operations: artOperations, resourcePaths: [] },
  { ddl: labDDL, operations: labOperations, resourcePaths: [] },
  { ddl: '', operations: navigationOperations, resourcePaths: [] },
];

// A gallery group spans the whole concept, including older generations and sibling branches.
const galleryBindingDDL = `
CREATE TRIGGER IF NOT EXISTS gallery_art_created AFTER INSERT ON art_image_metadata
BEGIN
  INSERT INTO gallery_images(image_key, parent_key, prompt, service, method, group_id, parameters_json,
    source_text, created_at, updated_at)
  VALUES (NEW.image_key, NEW.parent_key, NEW.prompt, NEW.service, NEW.method, NEW.concept_id, NEW.parameters_json,
    COALESCE((SELECT NULLIF(thought, NEW.prompt) FROM art_generation_inputs WHERE group_id=NEW.group_id),
      (SELECT source_text FROM art_concepts WHERE concept_id=NEW.concept_id)),
    strftime('%Y-%m-%dT%H:%M:%fZ', NEW.created_at / 1000.0, 'unixepoch'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ON CONFLICT(image_key) DO UPDATE SET
    group_id=excluded.group_id, source_text=COALESCE(excluded.source_text, gallery_images.source_text),
    parent_key=COALESCE(excluded.parent_key, gallery_images.parent_key),
    prompt=COALESCE(excluded.prompt, gallery_images.prompt), service=COALESCE(excluded.service, gallery_images.service),
    method=COALESCE(gallery_images.method, excluded.method),
    parameters_json=COALESCE(gallery_images.parameters_json, excluded.parameters_json),
    created_at=CASE WHEN NEW.method='import' THEN gallery_images.created_at ELSE excluded.created_at END,
    revision=gallery_images.revision+1, updated_at=excluded.updated_at;
END;`;

export const creativeWorkspaceDDL = [galleryDDL, artDDL, labDDL, galleryBindingDDL].join('\n');
export const workspaceSchemaVersion = 4;
export const workspaceDDL = modules.map(module => module.ddl).join('\n') + galleryBindingDDL;
export const workspaceOperations = modules.flatMap(module => module.operations);
export const workspaceResourcePaths = modules.flatMap(module => module.resourcePaths);
