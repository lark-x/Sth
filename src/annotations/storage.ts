import type { DatabaseSync } from 'node:sqlite';
import { relocateAnchor } from './anchors.ts';
import type { Annotation } from './schema.ts';

export const currentAnnotations = `library_annotation_versions av
  WHERE av.note_id = a.note_id AND av.revision = (
    SELECT MAX(ver.revision) FROM library_annotation_versions ver
    WHERE ver.note_id = av.note_id AND ver.annotation_id = av.annotation_id AND ver.revision <= v.revision
  ) AND av.deleted = 0`;

export function entriesAt(db: DatabaseSync, noteId: string, revision: number, offset = 0, limit = -1): Annotation[] {
  return db.prepare(`SELECT av.data_json FROM library_annotation_versions av
    WHERE av.note_id = ? AND av.revision = (SELECT MAX(ver.revision) FROM library_annotation_versions ver
      WHERE ver.note_id = av.note_id AND ver.annotation_id = av.annotation_id AND ver.revision <= ?)
    ORDER BY av.position, av.annotation_id LIMIT ? OFFSET ?`).all(noteId, revision, limit, offset)
    .map(row => JSON.parse(String(row.data_json)) as Annotation);
}

export function writeEntry(db: DatabaseSync, noteId: string, revision: number, position: number, item: Annotation) {
  const searchable = [item.title, item.quote, item.note, item.source, item.url].filter(Boolean).join(' ');
  db.prepare(`INSERT INTO library_annotation_versions
    (note_id, annotation_id, revision, position, deleted, data_json, search_text) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(noteId, item.annotationId, revision, position, Number(item.deleted), JSON.stringify(item), searchable);
}

// Called inside the same transaction as diary.revise, including changes made by assistants.
export function moveAnnotations(db: DatabaseSync, noteId: string, revision: number, before: string, after: string) {
  if (before === after) return;
  entriesAt(db, noteId, revision - 1).forEach((entry, index) => {
    const range = relocateAnchor(before, after, entry.range);
    if (range?.start === entry.range?.start && range?.end === entry.range?.end) return;
    writeEntry(db, noteId, revision, index, { ...entry, range });
  });
}
