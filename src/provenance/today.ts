import type { DatabaseSync } from 'node:sqlite';
import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { diaryDetails, diaryRecencyOrder, diaryUsedSql, toDiary, type DiaryRow } from '../library/storage.ts';
import { listProvenanceActivity } from './recorder.ts';
import { provenanceStateSchema, strict } from './schema.ts';

const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });

const todayRecordSchema = Type.Object({
  noteId: Type.String(),
  title: Type.String(),
  untitled: Type.Optional(Type.Literal(true)),
  body: Type.String(),
  diaryDate: Type.Optional(Type.String()),
  revision: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  href: Type.String(),
  projectId: Type.Optional(Type.String()),
}, strict);

const todayProjectSchema = Type.Object({
  projectId: Type.String(),
  title: Type.String(),
  summary: Type.String(),
  counts: Type.Object({
    scenes: count,
    adoptedScenes: count,
    pendingDecisions: count,
    openQuestions: count,
  }, strict),
}, strict);

function aggregateProjectCounts(db: DatabaseSync, projectIds: string[]) {
  const countsMap = new Map<string, { scenes: number; adoptedScenes: number; pendingDecisions: number; openQuestions: number }>();
  if (!projectIds.length) return countsMap;

  const ensure = (projectId: string) => {
    let entry = countsMap.get(projectId);
    if (!entry) {
      entry = { scenes: 0, adoptedScenes: 0, pendingDecisions: 0, openQuestions: 0 };
      countsMap.set(projectId, entry);
    }
    return entry;
  };
  for (const id of projectIds) ensure(id);

  const placeholders = projectIds.map(() => '?').join(',');

  const sceneRows = db.prepare(`SELECT c.project_id,
      COUNT(*) AS scenes,
      COALESCE(SUM(CASE WHEN r.adopted_draft_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS adopted_scenes
    FROM story_scenes s
    JOIN story_scene_revisions r ON r.scene_id = s.scene_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_scene_revisions v WHERE v.scene_id = s.scene_id)
    JOIN story_chapter_scenes m ON m.scene_id = s.scene_id
    JOIN story_chapters c ON c.chapter_id = m.chapter_id
    WHERE c.project_id IN (${placeholders}) AND s.origin_scene_id IS NULL
    GROUP BY c.project_id`).all(...projectIds) as { project_id: string; scenes: number; adopted_scenes: number }[];
  for (const row of sceneRows) {
    const target = ensure(row.project_id);
    target.scenes = row.scenes;
    target.adoptedScenes = row.adopted_scenes;
  }

  const decisionRows = db.prepare(`SELECT d.project_id, COUNT(*) AS n
    FROM story_decisions d
    JOIN story_decision_revisions r ON r.decision_id = d.decision_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_decision_revisions v WHERE v.decision_id = d.decision_id)
    WHERE d.project_id IN (${placeholders}) AND r.status = 'proposed'
    GROUP BY d.project_id`).all(...projectIds) as { project_id: string; n: number }[];
  for (const row of decisionRows) ensure(row.project_id).pendingDecisions = row.n;

  const questionRows = db.prepare(`SELECT q.project_id, COUNT(*) AS n
    FROM story_questions q
    JOIN story_question_revisions r ON r.question_id = q.question_id
      AND r.revision = (SELECT MAX(v.revision) FROM story_question_revisions v WHERE v.question_id = q.question_id)
    WHERE q.project_id IN (${placeholders}) AND r.status = 'open'
    GROUP BY q.project_id`).all(...projectIds) as { project_id: string; n: number }[];
  for (const row of questionRows) ensure(row.project_id).openQuestions = row.n;

  return countsMap;
}

export const todayOperation = defineOperation({
  id: 'workspace.today',
  effect: 'read',
  description: 'Read Today overview in one query: newest unseen AI/discuss review items, unused records, and projects with profile summaries and aggregated scene/canon progress counts.',
  inputSchema: Type.Object({
    reviewLimit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 12 })),
    recordLimit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 10 })),
    projectLimit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 12 })),
  }, strict),
  outputSchema: Type.Object({
    reviewItems: Type.Array(provenanceStateSchema),
    unusedRecords: Type.Array(todayRecordSchema),
    projects: Type.Array(todayProjectSchema),
    totalProjects: count,
  }, strict),
  run({ reviewLimit = 12, recordLimit = 10, projectLimit = 12 }, { db }) {
    const unseen = listProvenanceActivity(db, { reviewStatus: 'unseen_ai', limit: reviewLimit }).states;
    const discuss = listProvenanceActivity(db, { reviewStatus: 'discuss', limit: reviewLimit }).states;
    const reviewItems = [...unseen, ...discuss]
      .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt))
      .slice(0, reviewLimit);

    const diaryRows = db.prepare(`${diaryDetails} AND NOT ${diaryUsedSql} ORDER BY ${diaryRecencyOrder} LIMIT ?`)
      .all(recordLimit) as DiaryRow[];
    const unusedRecords = diaryRows.map(row => {
      const diary = toDiary(db, row);
      return {
        noteId: diary.noteId,
        title: diary.title,
        ...(diary.untitled ? { untitled: true as const } : {}),
        body: diary.body,
        ...(diary.diaryDate ? { diaryDate: diary.diaryDate } : {}),
        revision: diary.revision,
        href: diary.href,
        ...(diary.projectId ? { projectId: diary.projectId } : {}),
      };
    });

    const totalProjects = (db.prepare('SELECT COUNT(*) AS n FROM library_projects').get() as { n: number }).n;
    const projectRows = db.prepare(`SELECT lp.project_id, lp.title, COALESCE(pp.summary, '') AS summary
      FROM library_projects lp
      LEFT JOIN library_project_profiles pp ON pp.project_id = lp.project_id
      ORDER BY lp.project_id
      LIMIT ?`).all(projectLimit) as { project_id: string; title: string; summary: string }[];

    const countsMap = aggregateProjectCounts(db, projectRows.map(row => row.project_id));
    const projects = projectRows.map(row => ({
      projectId: row.project_id,
      title: row.title,
      summary: row.summary,
      counts: countsMap.get(row.project_id) ?? { scenes: 0, adoptedScenes: 0, pendingDecisions: 0, openQuestions: 0 },
    }));

    return { reviewItems, unusedRecords, projects, totalProjects };
  },
});
