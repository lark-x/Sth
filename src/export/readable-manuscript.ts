import type { DatabaseSync } from 'node:sqlite';
import { readProjectProfile } from '../library/project-profile.ts';
import { readScene } from '../story/storage.ts';
import { document, section, text, type ReadableDocument } from './readable-model.ts';
import type { PackContent } from './contracts.ts';

export function appendChapters(doc: ReadableDocument, chapters: PackContent['story']['chapters']) {
  doc.counts.chapters = chapters.length;
  for (const chapter of chapters) {
    doc.versions.push(`chapter:${chapter.chapterId}:${chapter.revision}`);
    const part = section(doc, `chapter:${chapter.chapterId}`, chapter.title);
    part.chapter = true;
    for (const scene of chapter.scenes) {
      doc.counts.scenes++;
      doc.versions.push(`scene:${scene.sceneId}:${scene.revision}`);
      if (!scene.adoptedDraft) {
        doc.missing.push({ code: 'scene_missing_adopted_draft', id: scene.sceneId, title: scene.title,
          message: `${chapter.title} / ${scene.title}：尚未采用正文` });
        continue;
      }
      const draft = scene.adoptedDraft;
      doc.versions.push(`draft:${draft.draftId}:${draft.revision}`);
      if (part.blocks.length) part.blocks.push({ type: 'divider' });
      part.blocks.push(text(draft.body));
      doc.counts.adoptedScenes++;
      doc.counts.documents++;
    }
  }
}
export function collectManuscript(db: DatabaseSync, projectId: string) {
  const project = readProjectProfile(db, projectId);
  const doc = document(project.title);
  doc.metadata.push('纯正文书稿 · 仅收录已采用修订');
  doc.versions.push(`project:${projectId}:${project.revision}`);
  section(doc, 'introduction', '作品简介', 2, [text(project.summary)]);
  const chapters = db.prepare('SELECT chapter_id, title, position, revision FROM story_chapters WHERE project_id = ? ORDER BY position, chapter_id').all(projectId).map(row => ({
    chapterId: String(row.chapter_id), projectId, title: String(row.title), position: Number(row.position), revision: Number(row.revision),
    scenes: db.prepare('SELECT scene_id FROM story_chapter_scenes WHERE chapter_id = ? ORDER BY position, scene_id').all(row.chapter_id).map(pin => {
      const { adopted, ...scene } = readScene(db, String(pin.scene_id));
      return { ...scene, ...(adopted ? { adoptedDraft: adopted } : {}) };
    }),
  }));
  appendChapters(doc, chapters);
  return doc;
}
