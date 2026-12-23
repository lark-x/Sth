import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const researchDDL = `
CREATE TABLE IF NOT EXISTS research_stories (
  story_id TEXT PRIMARY KEY,
  current_revision INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS research_story_revisions (
  story_id TEXT NOT NULL REFERENCES research_stories(story_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,
  aliases TEXT NOT NULL CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  origin TEXT,
  excerpt TEXT,
  source_href TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (story_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_tellings (
  telling_id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL REFERENCES research_stories(story_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  current_revision INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS research_telling_revisions (
  telling_id TEXT NOT NULL REFERENCES research_tellings(telling_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (telling_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_sources (
  source_id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL REFERENCES research_stories(story_id) ON DELETE CASCADE,
  telling_id TEXT NOT NULL REFERENCES research_tellings(telling_id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('checked', 'pending')),
  title TEXT NOT NULL,
  provider TEXT,
  location TEXT,
  href TEXT,
  version TEXT,
  read_at TEXT,
  excerpt TEXT,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS research_source_archives (
  source_id TEXT PRIMARY KEY REFERENCES research_sources(source_id) ON DELETE CASCADE,
  archived_source_id TEXT NOT NULL,
  archived_revision INTEGER NOT NULL CHECK (archived_revision >= 1),
  FOREIGN KEY (archived_source_id, archived_revision) REFERENCES source_revisions(source_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_telling_sources (
  telling_id TEXT NOT NULL REFERENCES research_tellings(telling_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  position INTEGER NOT NULL CHECK (position >= 0),
  source_id TEXT NOT NULL REFERENCES research_sources(source_id) ON DELETE CASCADE,
  PRIMARY KEY (telling_id, revision, position),
  UNIQUE (telling_id, revision, source_id),
  FOREIGN KEY (telling_id, revision) REFERENCES research_telling_revisions(telling_id, revision) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_questions (
  question_id TEXT PRIMARY KEY,
  current_revision INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS research_question_revisions (
  question_id TEXT NOT NULL REFERENCES research_questions(question_id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (question_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_question_stories (
  question_id TEXT NOT NULL REFERENCES research_questions(question_id) ON DELETE CASCADE,
  story_id TEXT NOT NULL REFERENCES research_stories(story_id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (question_id, story_id),
  UNIQUE (question_id, position)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS research_note_links (
  note_id TEXT NOT NULL REFERENCES library_diaries(note_id) ON DELETE CASCADE,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('story', 'question')),
  target_id TEXT NOT NULL,
  story_revision INTEGER,
  excerpt TEXT,
  created_at INTEGER NOT NULL,
  telling_id TEXT REFERENCES research_tellings(telling_id) ON DELETE SET NULL,
  telling_revision INTEGER,
  source_id TEXT REFERENCES research_sources(source_id) ON DELETE SET NULL,
  PRIMARY KEY (note_id, target_kind, target_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS research_stories_by_updated ON research_stories(updated_at DESC, story_id);
CREATE INDEX IF NOT EXISTS research_tellings_by_story ON research_tellings(story_id, created_at, telling_id);
CREATE INDEX IF NOT EXISTS research_sources_by_story ON research_sources(story_id, created_at, source_id);
CREATE INDEX IF NOT EXISTS research_sources_by_telling ON research_sources(telling_id, created_at, source_id);
CREATE INDEX IF NOT EXISTS research_telling_sources_by_source ON research_telling_sources(source_id, telling_id, revision);
CREATE INDEX IF NOT EXISTS research_questions_by_updated ON research_questions(updated_at DESC, question_id);
CREATE INDEX IF NOT EXISTS research_question_stories_by_story ON research_question_stories(story_id, question_id);
CREATE INDEX IF NOT EXISTS research_note_links_by_target ON research_note_links(target_kind, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS research_note_links_by_note ON research_note_links(note_id, created_at DESC);
`;

export function migrateResearch(db: DatabaseSync) {
  db.exec(researchDDL);
  const columns = new Set(
    (db.prepare('PRAGMA table_info(research_note_links)').all() as { name: string }[]).map(column => column.name),
  );
  if (!columns.has('telling_id')) {
    db.exec('ALTER TABLE research_note_links ADD COLUMN telling_id TEXT REFERENCES research_tellings(telling_id) ON DELETE SET NULL');
  }
  if (!columns.has('telling_revision')) {
    db.exec('ALTER TABLE research_note_links ADD COLUMN telling_revision INTEGER');
  }
  if (!columns.has('source_id')) {
    db.exec('ALTER TABLE research_note_links ADD COLUMN source_id TEXT REFERENCES research_sources(source_id) ON DELETE SET NULL');
  }

  const legacyStories = db.prepare(`SELECT s.story_id, s.created_at, s.updated_at, r.title, r.body, r.origin, r.excerpt, r.source_href
    FROM research_stories s
    JOIN research_story_revisions r ON r.story_id = s.story_id AND r.revision = s.current_revision
    WHERE NOT EXISTS (SELECT 1 FROM research_tellings t WHERE t.story_id = s.story_id)`).all() as {
      story_id: string; created_at: number; updated_at: number; title: string; body: string;
      origin: string | null; excerpt: string | null; source_href: string | null;
    }[];
  if (legacyStories.length === 0) return;

  const insertTelling = db.prepare(`INSERT INTO research_tellings
    (telling_id, story_id, title, current_revision, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`);
  const insertRevision = db.prepare(`INSERT INTO research_telling_revisions
    (telling_id, revision, title, body, created_at) VALUES (?, 1, ?, ?, ?)`);
  const insertSource = db.prepare(`INSERT INTO research_sources
    (source_id, story_id, telling_id, status, title, provider, location, href, version, read_at, excerpt, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, ?)`);
  const insertMapping = db.prepare(`INSERT INTO research_telling_sources
    (telling_id, revision, position, source_id) VALUES (?, 1, 0, ?)`);
  for (const story of legacyStories) {
    if (!story.body.trim()) continue;
    const tellingId = randomUUID();
    const title = story.title.trim() || '未命名讲述';
    insertTelling.run(tellingId, story.story_id, title, story.created_at, story.updated_at);
    insertRevision.run(tellingId, title, story.body, story.created_at);
    const origin = story.origin?.trim() ?? '';
    const excerpt = story.excerpt?.trim() ? story.excerpt : null;
    const href = story.source_href?.trim() ?? '';
    if (origin || excerpt !== null || href) {
      const sourceId = randomUUID();
      insertSource.run(sourceId, story.story_id, tellingId, href && excerpt !== null ? 'checked' : 'pending',
        origin || title, href || null, excerpt, story.created_at);
      insertMapping.run(tellingId, sourceId);
    }
  }
}
