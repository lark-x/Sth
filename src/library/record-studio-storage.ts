import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';

export const recordStudioDDL = `
CREATE TABLE IF NOT EXISTS library_diary_tags (
  note_id TEXT NOT NULL REFERENCES library_diaries(note_id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  tag_key TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (note_id, tag_key)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS library_diary_tags_by_key ON library_diary_tags(tag_key, note_id);

CREATE TABLE IF NOT EXISTS record_links (
  link_id TEXT PRIMARY KEY,
  note_a_id TEXT NOT NULL REFERENCES library_diaries(note_id) ON DELETE CASCADE,
  note_b_id TEXT NOT NULL REFERENCES library_diaries(note_id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'suggested', 'dismissed')),
  reason TEXT NOT NULL DEFAULT '',
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'harness')),
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (note_a_id < note_b_id),
  UNIQUE (note_a_id, note_b_id)
) STRICT;
CREATE INDEX IF NOT EXISTS record_links_by_a ON record_links(note_a_id, status);
CREATE INDEX IF NOT EXISTS record_links_by_b ON record_links(note_b_id, status);

CREATE TABLE IF NOT EXISTS record_clusters (
  cluster_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  project_id TEXT REFERENCES library_projects(project_id),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'harness')),
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS record_clusters_by_project ON record_clusters(project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS record_cluster_items (
  cluster_id TEXT NOT NULL REFERENCES record_clusters(cluster_id) ON DELETE CASCADE,
  note_id TEXT NOT NULL REFERENCES library_diaries(note_id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  note TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL,
  PRIMARY KEY (cluster_id, note_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS record_cluster_items_by_note ON record_cluster_items(note_id, cluster_id);
`;

export function tableExists(db: DatabaseSync, name: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

export function normalizeTagKey(tag: string): string {
  return tag.trim().normalize().toLowerCase();
}

export function normalizeTags(rawTags: readonly string[]): { tag: string; key: string }[] {
  const seen = new Set<string>();
  const normalized: { tag: string; key: string }[] = [];
  for (const raw of rawTags) {
    if (/[\0\p{Surrogate}]/u.test(raw)) {
      throw new OperationError(400, 'diary_invalid_tag', 'Provide well-formed tag text without NUL characters.');
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 40) {
      throw new OperationError(400, 'diary_invalid_tag', 'Each tag must be between 1 and 40 characters.');
    }
    const key = normalizeTagKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ tag: trimmed, key });
    if (normalized.length > 20) {
      throw new OperationError(400, 'diary_too_many_tags', 'A record may have at most 20 tags.');
    }
  }
  return normalized;
}

export function readDiaryTags(db: DatabaseSync, noteId: string): string[] {
  if (!tableExists(db, 'library_diary_tags')) return [];
  const rows = db.prepare('SELECT tag FROM library_diary_tags WHERE note_id = ? ORDER BY position ASC').all(noteId) as {
    tag: string;
  }[];
  return rows.map(row => row.tag);
}

export function writeDiaryTags(db: DatabaseSync, noteId: string, rawTags: readonly string[]): string[] {
  const normalized = normalizeTags(rawTags);
  db.prepare('DELETE FROM library_diary_tags WHERE note_id = ?').run(noteId);
  const insert = db.prepare('INSERT INTO library_diary_tags (note_id, tag, tag_key, position) VALUES (?, ?, ?, ?)');
  normalized.forEach(({ tag, key }, position) => {
    insert.run(noteId, tag, key, position);
  });
  return normalized.map(entry => entry.tag);
}

export function resolveRecordActor(
  db: DatabaseSync,
  namespace?: string,
): { actorKind: 'human' | 'harness'; actorLabel: string } {
  if (!namespace || namespace === 'web:owner') return { actorKind: 'human', actorLabel: '我' };
  if (namespace.startsWith('connection:')) {
    if (tableExists(db, 'connections')) {
      const row = db.prepare('SELECT client_name FROM connections WHERE id = ?').get(namespace.slice('connection:'.length)) as
        | { client_name?: string }
        | undefined;
      if (row?.client_name) return { actorKind: 'harness', actorLabel: String(row.client_name) };
    }
    return { actorKind: 'harness', actorLabel: 'AI 助手' };
  }
  return { actorKind: 'harness', actorLabel: namespace };
}
