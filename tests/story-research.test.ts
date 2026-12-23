import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { OperationId, OperationInput, OperationOutput } from '../frontend/api/operations.generated.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { readProvenanceState, recordProvenanceWrite } from '../src/provenance/index.ts';
import { migrateResearch } from '../src/research/index.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

function workspace(context: TestContext) {
  const db = new DatabaseSync(':memory:');
  context.after(() => db.close());
  db.exec(`PRAGMA foreign_keys = ON; ${operationsDDL} ${workspaceDDL}`);
  const operations = new Operations(db, workspaceOperations, { onWrite: recordProvenanceWrite });
  let sequence = 0;
  function run<Kind extends OperationId>(operationId: Kind, input: OperationInput<Kind>, stepId = `step-${++sequence}`) {
    return operations.invoke('web:owner', { operationId, stepId, input }).result as OperationOutput<Kind>;
  }
  return { db, run };
}

const boya = {
  title: '伯牙绝弦', aliases: ['知音绝弦'], body: '钟子期死，伯牙破琴绝弦，终身不复鼓琴，以为世无足复为鼓琴者。',
  tellingTitle: '古籍记载', sources: [{ title: '吕氏春秋·本味', location: '卷十四', version: '初版', excerpt: '钟子期死，伯牙破琴绝弦，终身不复鼓琴。' }],
};
const zhang = {
  title: '张季鹰哭顾彦先', body: '顾彦先平生好琴。张季鹰往哭之，径上床鼓琴，作数曲竟，抚琴曰：“顾彦先颇复赏此不？”因又大恸。',
  sources: [{ title: '世说新语·伤逝', location: '第七则', excerpt: '张季鹰往哭之，径上床鼓琴，作数曲竟' }],
};

test('local recall ranks opposite actions separately; discovery needs evidence and respects exclusions', context => {
  const { run } = workspace(context);
  const first = run('research.story.create', boya);
  const retold = run('research.telling.create', { storyId: first.storyId, title: '转述', body: '一位朋友说他从此不再弹琴。',
    sources: [{ title: '朋友口述', location: '日常谈话', excerpt: '伯牙的知音去世后，他从此不再弹琴。', pending: true }] });
  assert.equal(retold.sources[0].status, 'pending');
  const second = run('research.story.create', zhang);
  const recall = run('research.search', { query: '从此不再弹琴', mode: 'recall' });
  assert.deepEqual(recall.items.map(item => item.story.storyId), [first.storyId, second.storyId]);
  assert.match(recall.items[0].matchReason, /吕氏春秋/);
  assert.match(recall.items[1].matchReason, /相反/);
  assert.equal(run('research.search', { query: '琴、故人去世', mode: 'recall' }).items.length, 2);
  const query = '听琴的人去世了，弹琴的人还会为他弹吗？';
  run('research.story.create', { title: '未核实的说法', body: query });
  const response = run('research.search', { query, mode: 'discover' });
  assert.equal(response.items.length, 2);
  for (const item of response.items) {
    const original = item.story.storyId === first.storyId ? boya : zhang;
    assert.ok(item.matchReason.includes(original.sources[0].excerpt));
    assert.match(item.matchReason, /回应角度/);
  }
  const other = { query: '不涉及琴、也用声音送别', mode: 'discover' as const };
  assert.deepEqual(run('research.search', other).items, []);
  run('research.story.create', { title: '驴鸣送别', body: '王好驴鸣，可各作一声以送之。',
    sources: [{ title: '世说新语·伤逝', location: '第一则', excerpt: '王好驴鸣，可各作一声以送之。' }] });
  assert.deepEqual(run('research.search', other).items.map(item => item.story.title), ['驴鸣送别']);
  run('research.reflection.create', { body: '只有记录中才有的短句', targetKind: 'story', targetId: second.storyId });
  assert.equal(run('research.search', { query: '只有记录中', mode: 'recall' }).items[0].story.storyId, second.storyId);
  assert.deepEqual(run('research.search', { query: '只有记录中', mode: 'discover' }).items, []);
});

test('one reflection is one real diary with independent question and per-story snapshots', context => {
  const { db, run } = workspace(context);
  const { questionId } = run('research.question.create', { title: '要怎样送别？' });
  const input = { title: '留给知音', body: '我想我还是会弹。', targetKind: 'question' as const, targetId: questionId };
  const note = run('research.reflection.create', input, 'reflection-one');
  assert.deepEqual(run('research.reflection.create', input, 'reflection-one'), note);
  assert.equal(run('diary.list', {}).items.length, 1);
  assert.equal(readProvenanceState(db, 'diary', note.noteId)?.createdByLabel, '我');
  assert.equal(run('research.question.read', { questionId }).stories.length, 0);
  const first = run('research.story.create', { ...boya, questionId });
  const second = run('research.story.create', { ...zhang, questionId });
  const other = run('research.telling.create', { storyId: first.storyId, title: '口述', body: '朋友的说法。', sources: [{ title: '同学转述' }] });
  assert.equal(other.sources[0].status, 'pending');
  assert.equal(second.notes.length, 0);
  const [original] = first.tellings;
  const target = { noteId: note.noteId, targetKind: 'story' as const, targetId: first.storyId };
  const anchor = { tellingId: original.tellingId, tellingRevision: 1, sourceId: original.sources[0].sourceId };
  run('research.note.link', { ...target, action: 'add', ...anchor });
  run('research.note.link', { ...target, action: 'add' });
  assert.equal(run('research.story.read', { storyId: second.storyId }).notes.length, 0);
  const newVersion = run('research.telling.revise', { tellingId: original.tellingId, expectedRevision: 1,
    body: '补充了另一条记载。', sources: [{ title: '校注本', excerpt: '改写后的摘录', location: '第十页', version: '二版' }] });
  assert.equal(newVersion.sources.length, 2);
  assert.equal(run('research.story.read', { storyId: first.storyId }).body, newVersion.body);
  assert.throws(() => run('research.telling.revise', { tellingId: original.tellingId, expectedRevision: 1, body: '不应覆盖' }), { statusCode: 409 });
  assert.deepEqual(run('research.telling.read', { tellingId: original.tellingId, revision: 1 }), original);
  assert.deepEqual(run('research.telling.read', { tellingId: other.tellingId }), other);
  assert.throws(() => run('research.note.link', { ...target, action: 'set', ...anchor, sourceId: newVersion.sources[1].sourceId }));
  assert.throws(() => run('research.note.link', { ...target, action: 'set', ...anchor, tellingId: other.tellingId }));
  assert.throws(() => run('research.note.link', { ...target, action: 'set', ...anchor, targetId: second.storyId }));
  assert.throws(() => run('research.note.link', { ...target, action: 'set', sourceId: anchor.sourceId, excerpt: '改写摘录' }), { code: 'research_source_excerpt_mismatch' });
  assert.throws(() => run('research.note.link', { ...target, action: 'set', sourceId: other.sources[0].sourceId }), { code: 'research_source_excerpt_missing' });
  run('research.question.relate', { questionId, storyId: first.storyId, action: 'remove' });
  const links = () => run('research.note.targets', { noteId: note.noteId }).links;
  assert.equal(links().length, 2);
  const fixed = links().find(link => link.targetId === first.storyId)!;
  assert.equal(fixed.tellingRevision, 1);
  assert.equal(fixed.excerpt, boya.sources[0].excerpt);
  assert.equal(fixed.sourceVersion, '初版');
  const [parallel] = second.tellings;
  run('research.note.link', { ...target, targetId: second.storyId, action: 'add', sourceId: parallel.sources[0].sourceId });
  assert.equal(links().find(link => link.targetId === second.storyId)?.tellingId, parallel.tellingId);
  assert.equal(links().length, 3);
  run('research.note.link', { ...target, targetId: second.storyId, action: 'remove' });
  assert.deepEqual(links().find(link => link.targetId === first.storyId), fixed);
  assert.equal(run('research.question.read', { questionId }).notes.length, 1);
  assert.equal(run('diary.read', { noteId: note.noteId }).body, input.body);
  assert.equal(run('diary.read', { noteId: note.noteId }).revision, 1);
  run('research.note.link', { ...target, action: 'set' });
  assert.equal(links().find(link => link.targetId === first.storyId)?.tellingId, undefined);
});

test('failed relationships and failed receipts leave no partial diary; lists continue past 50', context => {
  const { db, run } = workspace(context);
  const { storyId } = run('research.story.create', boya);
  const { questionId } = run('research.question.create', { title: '同一个问题' });
  const reflection = { targetId: storyId, targetKind: 'story' as const, body: '感想' };
  db.exec(`CREATE TRIGGER stop_link BEFORE INSERT ON research_note_links BEGIN SELECT RAISE(ABORT, 'stop link'); END;`);
  assert.throws(() => run('research.reflection.create', reflection, 'try-again'));
  db.exec(`DROP TRIGGER stop_link; CREATE TRIGGER stop_receipt BEFORE INSERT ON operation_receipts
    WHEN NEW.operation_id = 'research.reflection.create' BEGIN SELECT RAISE(ABORT, 'stop receipt'); END;`);
  assert.throws(() => run('research.reflection.create', reflection, 'try-again'));
  db.exec('DROP TRIGGER stop_receipt');
  assert.equal(run('diary.list', {}).items.length, 0);
  for (let index = 0; index <= 50; index++) {
    const entry = run('research.reflection.create', { ...reflection, body: `感想 ${index}` }, index ? `note-${index}` : 'try-again');
    run('research.note.link', { noteId: entry.noteId, targetKind: 'question', targetId: questionId, action: 'add' });
    run('research.story.create', { title: `故事 ${index}`, body: `讲述 ${index}`, questionId });
  }
  const question = run('research.question.read', { questionId });
  assert.equal(question.stories.length, 51);
  assert.equal(question.notes.length, 51);
  assert.equal(run('research.story.read', { storyId }).notes.length, 51);
  const page = (offset: number) => run('research.story.list', { query: '故事', offset, limit: 50 }).items;
  assert.equal(new Set([...page(0), ...page(50)].map(story => story.storyId)).size, 51);
  migrateResearch(db);
  migrateResearch(db);
  assert.equal(run('research.story.read', { storyId }).tellings.length, 1);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('discovery distinguishes a partial quote from an unrelated source and looks up the current telling', context => {
  const { run } = workspace(context);
  const query = '听琴的人去世了，弹琴的人还会为他弹吗？';
  const unrelated = { title: '旁证', location: '卷一', excerpt: '江边传来一声钟响。' };
  const partial = { ...zhang.sources[0], excerpt: '顾彦先颇复赏此不？因又大恸。' };
  const story = run('research.story.create', { ...zhang, sources: [unrelated, partial] });
  run('research.story.create', { ...boya, sources: [unrelated] });
  const results = run('research.search', { mode: 'discover', query });
  assert.equal(results.items.length, 1);
  assert.match(results.items[0].matchReason, /据讲述上下文/);
  assert.ok(results.items[0].matchReason.includes(partial.excerpt));
  const [telling] = story.tellings;
  run('research.telling.revise', { tellingId: telling.tellingId, expectedRevision: 1, body: '另一个角度的讲述' });
  assert.deepEqual(run('research.search', { mode: 'discover', query }).items, []);
  assert.equal(run('research.story.list', { query: '径上床' }).items.length, 0);
  assert.equal(run('research.story.list', { query: '另一个角度' }).items[0].storyId, story.storyId);
  assert.equal(run('research.story.list', { query: '%' }).items.length, 0);
});
