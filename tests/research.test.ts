import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { migrateResearch } from '../src/research/index.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(operationsDDL + workspaceDDL);
  t.after(() => db.close());
  const core = new Operations(db, workspaceOperations);
  let step = 0;
  const run = <T>(operationId: string, input: object) => core.invoke('research-test', { operationId, stepId: `research-${++step}`, input }).result as T;
  return { db, run };
}

test('research keeps a question before a story and links later reflections', t => {
  const { run } = setup(t);
  const question = run<{ questionId: string; stories: unknown[]; notes: unknown[] }>('research.question.create', { title: '伯牙为什么绝弦？' });
  assert.deepEqual(question.stories, []);
  const note = run<{ noteId: string }>('diary.create', { body: '先记下我对这个问题的直觉。' });
  const linkedQuestion = run<{ links: unknown[] }>('research.note.link', {
    noteId: note.noteId, targetKind: 'question', targetId: question.questionId, action: 'add', excerpt: '问题页先写下的感想',
  });
  assert.equal(linkedQuestion.links.length, 1);

  const story = run<{ storyId: string; revision: number; relatedQuestions: unknown[] }>('research.story.create', {
    title: '伯牙绝弦', summary: '知音离世后，伯牙断弦不复鼓琴。', body: '俞伯牙善鼓琴，钟子期善听。子期死，伯牙谓世再无知音，乃破琴绝弦。',
    aliases: ['知音绝弦'], origin: '《吕氏春秋》', excerpt: '子期死，伯牙谓世再无知音，乃破琴绝弦。',
  });
  const related = run<{ stories: Array<{ storyId: string }> }>('research.question.relate', { questionId: question.questionId, storyId: story.storyId, action: 'add' });
  assert.deepEqual(related.stories.map(item => item.storyId), [story.storyId]);
  const linkedStory = run<{ links: Array<{ noteId: string; storyRevision?: number }> }>('research.note.link', {
    noteId: note.noteId, targetKind: 'story', targetId: story.storyId, action: 'add', storyRevision: story.revision,
  });
  assert.equal(linkedStory.links[0]?.noteId, note.noteId);
  assert.equal(linkedStory.links[0]?.storyRevision, story.revision);
  const search = run<{ items: Array<{ story: { storyId: string }; matchKind: string }> }>('research.search', { query: '知音', mode: 'recall' });
  assert.equal(search.items[0]?.story.storyId, story.storyId);
  assert.equal(search.items[0]?.matchKind, 'exact');
});

test('research revisions use optimistic concurrency and removal is idempotent', t => {
  const { run } = setup(t);
  const story = run<{ storyId: string; revision: number }>('research.story.create', { title: '人琴俱亡', body: '王子猷、子敬俱病笃。' });
  const revised = run<{ revision: number; title: string }>('research.story.revise', {
    storyId: story.storyId, expectedRevision: story.revision, title: '人琴俱亡（修订）', summary: '兄弟情深的故事。',
  });
  assert.equal(revised.revision, 2);
  assert.throws(() => run('research.story.revise', { storyId: story.storyId, expectedRevision: 1, title: '冲突' }), { code: 'research_story_revision_conflict' });
  const question = run<{ questionId: string }>('research.question.create', { title: '谁真正理解了谁？' });
  run('research.question.relate', { questionId: question.questionId, storyId: story.storyId, action: 'add' });
  run('research.question.relate', { questionId: question.questionId, storyId: story.storyId, action: 'remove' });
  const final = run<{ stories: unknown[] }>('research.question.read', { questionId: question.questionId });
  assert.deepEqual(final.stories, []);
});

test('migrates legacy stories and their original links without manufacturing a precise source anchor', context => {
  const { db, run } = setup(context);
  const note = run<{ noteId: string }>('diary.create', { body: '原来的记录' });
  db.exec(`ALTER TABLE research_note_links DROP COLUMN source_id;
    ALTER TABLE research_note_links DROP COLUMN telling_revision;
    ALTER TABLE research_note_links DROP COLUMN telling_id;
    INSERT INTO research_stories VALUES ('old', 1, 1, 1);
    INSERT INTO research_story_revisions VALUES ('old', 1, '旧故事', '', '当年读到的讲述', '[]', '旧书', ' 旧摘录 ', NULL, 1);`);
  db.prepare(`INSERT INTO research_note_links VALUES (?, 'story', 'old', 1, '当年的批注', 1)`).run(note.noteId);
  migrateResearch(db);
  migrateResearch(db);
  const current = run<{ tellings: { body: string; sources: { status: string; excerpt: string }[] }[];
    notes: { storyRevision: number; sourceId?: string; excerpt: string }[] }>('research.story.read', { storyId: 'old' });
  assert.equal(current.tellings.length, 1);
  assert.equal(current.tellings[0].body, '当年读到的讲述');
  assert.equal(current.tellings[0].sources[0].status, 'pending');
  assert.equal(current.tellings[0].sources[0].excerpt, ' 旧摘录 ');
  assert.equal(current.notes[0].storyRevision, 1);
  assert.equal(current.notes[0].sourceId, undefined);
  assert.equal(current.notes[0].excerpt, '当年的批注');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
