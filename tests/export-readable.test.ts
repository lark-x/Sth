import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/server.ts';
import { buildReadable, renderReadable } from '../src/export/readable.ts';
import { escapeMarkdownInline, markdownText, renderMarkdown } from '../src/export/readable-markdown.ts';
import { renderHtml, safeOfflineHref } from '../src/export/readable-html.ts';
import { document, safeFilename, section, type PreparedReadable } from '../src/export/readable-model.ts';
import { buildStoryPack } from '../src/export/pack-builder.ts';
import { writeSourcePins } from '../src/sources/pins.ts';
import type { Scene, Draft } from '../src/story/contracts.ts';
import type { Decision } from '../src/story/decision-contracts.ts';
import { client, problem, setup, snapshot } from './m2-fixture.ts';

function fixture(t: TestContext) {
  const f = setup(t), projectId = f.project('雾港 / 夜航'), { run } = f;
  const chapter = run<{ chapterId: string }>('chapter.create', { projectId, title: '同名章节' });
  run('chapter.create', { projectId, title: '同名章节' });
  let scene = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '不应进入正文的内部标题' });
  let draft = run<Draft>('draft.create', { sceneId: scene.sceneId, sceneRevision: 1, title: '候选', body: '第一版' });
  draft = run<Draft>('draft.revise', { draftId: draft.draftId, expectedRevision: 1, body: '第二版' });
  draft = run<Draft>('draft.revise', { draftId: draft.draftId, expectedRevision: 2, body: '“船来了。”\n“还没呢——再等等。”\n\n第三版采用正文。' });
  scene = run<Scene>('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: draft.draftId, draftRevision: 3 });
  run('draft.revise', { draftId: draft.draftId, expectedRevision: 3, body: '第四版未采用正文。' });
  const missing = run<Scene>('chapter.scene.create', { chapterId: chapter.chapterId, title: '缺少采用稿的场景' });
  run('draft.create', { sceneId: missing.sceneId, sceneRevision: 1, title: '私密候选', body: '未采用的秘密，不得自动补空。' });
  return { ...f, projectId, chapter, scene, draft, missing };
}
test('manuscript pins v3, single document reads v4; missing scenes never substitute candidates', t => {
  const f = fixture(t);
  const before = snapshot(f.db);
  const input = { target: 'project', projectId: f.projectId, preset: 'manuscript', format: 'md' };
  const built = buildReadable(f.db, input), md = renderReadable(built).toString();
  assert.match(md, /第三版采用正文/); assert.doesNotMatch(md, /第四版|秘密|不应进入正文的内部标题|缺少采用稿的场景/);
  assert.match(md, /“船来了。” {2}\n“还没呢——再等等。”/);
  assert.deepEqual(built.prepared.missing.map(item => item.id), [f.missing.sceneId]);
  assert.equal(built.prepared.counts.adoptedScenes, 1);
  assert.equal(built.prepared.counts.scenes, 2);
  assert.match(renderReadable(buildReadable(f.db, { ...input, includeMissingList: true })).toString(), /缺少采用稿的场景/);
  const single = (revision?: number) => buildReadable(f.db, { target: 'document', kind: 'draft', id: f.draft.draftId, ...(revision ? { revision } : {}) });
  assert.match(renderReadable(single()).toString(), /第四版未采用正文/);
  assert.match(renderReadable(single(3)).toString(), /第三版采用正文/);
  assert.throws(() => single(100), problem(404, 'draft_revision_not_found'));
  assert.deepEqual(snapshot(f.db), before, 'collectors are SELECT-only and do not persist a presentation model');
  assert.notEqual(buildStoryPack(f.db, { projectId: f.projectId }).contentSha256, built.prepared.fingerprint);
  const operation = f.run<PreparedReadable>('export.readable.prepare', input);
  assert.deepEqual(operation, built.prepared);
  const receipt = String(f.db.prepare("SELECT result_json FROM operation_receipts WHERE operation_id = 'export.readable.prepare'").get()?.result_json);
  assert.doesNotMatch(receipt, /第三版采用正文|<!doctype|sections/);
});

test('book projection preserves policies, parent inheritance, entity closure and disjoint branch canon', t => {
  const f = fixture(t), { run, projectId } = f;
  const parent = f.project('父世界');
  run('project.profile.revise', { projectId: parent, expectedRevision: 0, summary: '父作品简介', styleBible: { aesthetic: '水彩', notes: '夜港风格' } });
  run('project.profile.revise', { projectId, expectedRevision: 0, parentProjectId: parent, summary: '子作品简介' });
  const branchA = run<Scene>('scene.branch', { sceneId: f.scene.sceneId, revision: f.scene.revision, divergence: '上船', branchName: '甲路线' });
  const branchB = run<Scene>('scene.branch', { sceneId: f.scene.sceneId, revision: f.scene.revision, divergence: '留岸', branchName: '乙路线' });
  const scopes = [{ projectId, branchId: null, label: '主线唯一' }, { projectId: parent, branchId: null, label: '父线唯一' },
    { projectId, branchId: branchA.sceneId, label: '甲线唯一' }, { projectId, branchId: branchB.sceneId, label: '乙线唯一' }];
  for (const { label, ...scope } of scopes) {
    run('story.fact.set', { ...scope, key: 'where', scope: scope.branchId ? 'branch' : 'world', expectedRevision: 0, valueType: 'string', value: label });
    const decision = run<Decision>('decision.propose', { ...scope, title: label + '决定', body: label + '生效' });
    run('decision.confirm', { decisionId: decision.decisionId, expectedRevision: 1, proposalRevision: 1, authorConfirmed: true, confirmedBy: '作者' });
    run('decision.propose', { ...scope, title: '待确认', body: '不应收录的提案' });
  }
  const image = run<{ assetId: string }>('asset.import', { name: '夜港参考', contentType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZ0AAAAASUVORK5CYII=' });
  const wav = Buffer.alloc(46);
  wav.write('RIFF'); wav.writeUInt32LE(38, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2, 40);
  const audio = run<{ assetId: string }>('asset.import', { name: '船笛', contentType: 'audio/wav', data: wav.toString('base64') });
  const source = run<{ sourceId: string }>('source.create', { kind: 'excerpt', title: '未收录原文', body: '保留的引用摘录' });
  const character = run<{ characterId: string }>('character.create', { projectId, name: '舟', description: '青衣', entries: [
    { label: '草稿', role: 'wip', blocks: [{ type: 'text', text: '保密草稿' }] },
    { label: '排除', exportPolicy: 'exclude', blocks: [{ type: 'text', text: '保密排除' }] },
    { label: '明确收录', role: 'wip', exportPolicy: 'include', blocks: [{ type: 'text', text: '允许内容' }] },
    { label: '参考', blocks: [{ type: 'image', assetId: image.assetId }, { type: 'audio', assetId: audio.assetId }, { type: 'reference', kind: 'source', id: source.sourceId, revision: 1, excerpt: '保留的引用摘录' }] },
  ] });
  run('branch.save', { branchId: branchA.sceneId, expectedRevision: 1, sceneId: branchA.sceneId, sceneRevision: 1,
    characterStates: [{ characterId: character.characterId, revision: 1, state: '已经上船' }], note: '甲检查点' });
  const entity = run<{ entityId: string }>('entity.create', { projectId, kind: 'location', name: '港口', attributes: { open: true }, summary: '雾中码头' });
  const neighbor = run<{ entityId: string }>('entity.create', { kind: 'faction', name: '船行' });
  run('entity.relation.add', { fromEntityId: entity.entityId, toEntityId: neighbor.entityId, relation: 'belongs_to', expectedRevision: 1 });
  const event = run<{ eventId: string; revision: number }>('event.save', { title: '主线抵港', summary: '主线中的抵港事件', evidence: [{ kind: 'draft', draftId: f.draft.draftId, revision: 3, excerpt: '第三版采用正文。' }] });
  run('event.save', { branchId: branchA.sceneId, title: '甲线出航', summary: '甲线中的出航事件' });
  const eventPin = { eventId: event.eventId, revision: event.revision };
  run('narrative.save', { sceneId: f.scene.sceneId, sceneRevision: f.scene.revision, title: '主线讲述', eventOrder: [eventPin], knownEvents: [eventPin], viewpoint: { kind: 'omniscient' } });
  const built = buildReadable(f.db, { target: 'project', projectId, preset: 'book-text' });
  const md = renderReadable(built).toString();
  assert.match(md, /父作品链：父世界 → 雾港/); assert.match(md, /水彩/); assert.match(md, /允许内容/);
  assert.doesNotMatch(md, /保密草稿|保密排除|不应收录的提案/);
  assert.match(md, /港口 → 隶属于 → 船行/); assert.match(md, /未收录（仅保留摘录）/);
  assert.match(md, /保留的引用摘录/); assert.match(md, /本次未包含文件/); assert.doesNotMatch(md, /assets\//);
  assert.match(md, /已经上船/); assert.match(md, /甲检查点/);
  assert.match(md, /主线事件与讲述/); assert.match(md, /主线讲述/); assert.match(md, /分支事件与讲述 · 甲路线/);
  assert.doesNotMatch(JSON.stringify(built.doc.sections.find(part => part.title === '主线事件与讲述')), /甲线中的出航事件/);
  for (const [title, label] of [['主线', '主线唯一'], ['父作品继承 · 父世界', '父线唯一'], ['分支决定与事实 · 甲路线', '甲线唯一'], ['分支决定与事实 · 乙路线', '乙线唯一']]) {
    const part = built.doc.sections.find(part => part.title === title)!;
    assert.ok(part, title);
    const body = JSON.stringify(part.blocks);
    assert.ok(body.includes(label));
    for (const other of scopes.filter(scope => scope.label !== label)) assert.ok(!body.includes(other.label), `${title} excludes ${other.label}`);
  }
  assert.equal(built.prepared.attachments.length, 2);
  assert.equal(built.prepared.attachments[0].assetId, image.assetId);
  assert.equal(built.prepared.attachments[1].kind, 'audio');
});

test('UTF-16 source ranges use original exact revision; judgment directions and diary pins survive', t => {
  const f = fixture(t), { run } = f;
  const body = '前😀<甲>&乙后', excerpt = body.slice(1, 9);
  const source = run<{ sourceId: string }>('source.create', { kind: 'excerpt', title: '原文', body });
  const pin = { sourceId: source.sourceId, revision: 1, excerpt, range: { start: 1, end: 9 } };
  const diary = run<{ noteId: string }>('diary.create', { title: '摘录日记', diaryDate: '2026-12-09', body: '日记正文', sourcePins: [pin] });
  const judgment = run<{ judgmentId: string }>('judgment.create', { title: '判断', statement: '有支持，也有反证。', evidence: [{ stance: 'support', pin }, { stance: 'counter', pin }] });
  run('source.revise', { sourceId: source.sourceId, expectedRevision: 1, body: '已改写，不能在此切片' });
  const render = (kind: string, id: string, format = 'md') => renderReadable(buildReadable(f.db, { target: 'document', kind, id, format })).toString();
  assert.ok(render('diary', diary.noteId).includes('😀\\<甲>&乙'));
  // &乙 is not an entity candidate: retain it literally in Markdown.
  assert.match(render('diary', diary.noteId), /修订 1/);
  assert.match(render('judgment', judgment.judgmentId), /支持依据/); assert.match(render('judgment', judgment.judgmentId), /反证依据/);
  assert.ok(render('judgment', judgment.judgmentId, 'html').includes('😀&lt;甲&gt;&amp;乙'));
  assert.doesNotMatch(render('diary', diary.noteId), /已改写/);
  assert.match(render('source', source.sourceId), /已改写/);
  // Draft pins are not part of readDraft's public body response; exercise the shared pin reader.
  f.db.exec('BEGIN');
  writeSourcePins(f.db, { kind: 'draft', id: f.draft.draftId, revision: 4, title: '候选', href: `/drafts/${f.draft.draftId}` }, [pin]);
  f.db.exec('COMMIT');
  assert.match(render('draft', f.draft.draftId), /😀\\<甲>/);
});

test('Markdown protects CommonMark/GFM triggers, preserves indentation and Chinese punctuation', () => {
  const cases: [string, string][] = [['# 标题', '\\# 标题'], ['   > 引用', '   \\> 引用'], ['- 列表', '\\- 列表'],
    ['+ 列表', '\\+ 列表'], ['12. 序号', '12\\. 序号'], ['1) 序号', '1\\) 序号'], ['---', '\\---'], ['===', '\\==='],
    ['    原缩进', '&#32;&#32;&#32;&#32;原缩进'], ['\t原缩进', '&#9;原缩进'], ['  \t缩进', '&#32;&#32;&#9;缩进']];
  for (const [plain, escaped] of cases) assert.equal(markdownText(plain), escaped, plain);
  assert.equal(markdownText('“你好。”\r\n“好——再见！”\r\n\r\n下一段'), '“你好。”  \n“好——再见！”\n\n下一段');
  assert.equal(escapeMarkdownInline('中文，。！？；：“”《》—— foo_bar _强调_'), '中文，。！？；：“”《》—— foo_bar \\_强调\\_');
  assert.equal(escapeMarkdownInline('* ` [ | ~~ < &amp; &正常'), '\\* \\` \\[ \\| \\~\\~ \\< \\&amp; &正常');
  assert.equal(escapeMarkdownInline('C:\\正文\\'), 'C:\\正文\\\\');
  assert.equal(markdownText('a\n\n\n\nb'), 'a\n\n\n\nb');
  const doc = document('title'); section(doc, 'one', 'x](https://evil.test)');
  assert.match(renderMarkdown(doc), /\[x\\\]\(https:\/\/evil.test\)\]\(#s-/);
});

test('deterministic bytes, distinct format/options fingerprints and unique repeated heading anchors', t => {
  const f = fixture(t);
  for (const format of ['md', 'html']) {
    const input = { target: 'project', projectId: f.projectId, format };
    const first = buildReadable(f.db, input), second = buildReadable(f.db, input);
    assert.deepEqual(renderReadable(first), renderReadable(second)); assert.deepEqual(first.prepared, second.prepared);
    const chapters = first.doc.sections.filter(part => part.title === '同名章节');
    assert.equal(new Set(chapters.map(part => part.anchor)).size, 2);
    assert.notEqual(first.prepared.fingerprint, buildReadable(f.db, { ...input, includeMissingList: true }).prepared.fingerprint);
  }
  const md = buildReadable(f.db, { target: 'project', projectId: f.projectId, format: 'md' });
  const html = buildReadable(f.db, { target: 'project', projectId: f.projectId, format: 'html' });
  assert.notEqual(md.prepared.fingerprint, html.prepared.fingerprint);
  assert.throws(() => renderReadable(md, html.prepared.fingerprint), problem(409, 'readable_changed'));
  f.run('project.profile.revise', { projectId: f.projectId, expectedRevision: 0, summary: '更改内容' });
  assert.notEqual(buildReadable(f.db, md.options).prepared.fingerprint, md.prepared.fingerprint);
});

test('collection stays in one SQLite read snapshot and preserves caller transaction ownership', t => {
  const f = fixture(t), writer = new DatabaseSync(join(f.directory, 'sth.sqlite'));
  try {
  f.db.exec('BEGIN');
  f.db.prepare('SELECT title FROM library_projects WHERE project_id = ?').get(f.projectId);
  client(writer).run('project.profile.revise', { projectId: f.projectId, expectedRevision: 0, summary: '并发提交的新简介' });
  const input = { target: 'project', projectId: f.projectId, preset: 'manuscript' };
  const old = buildReadable(f.db, input);
  assert.equal(f.db.isTransaction, true);
  assert.doesNotMatch(renderReadable(old).toString(), /并发提交的新简介/);
  f.db.exec('COMMIT');
  assert.match(renderReadable(buildReadable(f.db, input)).toString(), /并发提交的新简介/);
  assert.equal(f.db.isTransaction, false);
  assert.throws(() => buildReadable(f.db, { target: 'document', kind: 'source', id: 'absent' }));
  assert.equal(f.db.isTransaction, false, 'failed snapshot releases the transaction');
  } finally { writer.close(); }
});

test('render rejects oversized files before response headers are possible', t => {
  const f = fixture(t), built = buildReadable(f.db, { target: 'project', projectId: f.projectId });
  built.doc.sections[0].blocks = [{ type: 'text', text: '字'.repeat(12 * 1024 * 1024) }];
  assert.throws(() => renderReadable(built), problem(413, 'readable_too_large'));
});

test('offline HTML strictly escapes text/attributes and has only local links, print CSS and local fonts', () => {
  const malicious = `</style><script>alert("x")</script><img src="https://evil.test/x" onerror='x'>`;
  const doc = document(malicious);
  doc.metadata.push(malicious);
  section(doc, 'safe', malicious, 2, [{ type: 'text', text: malicious }, { type: 'quote', text: malicious, citation: malicious, targetAnchor: 'javascript:alert(1)' },
    { type: 'table', headers: [malicious], rows: [[malicious]] }, { type: 'media', assetId: 'a" onmouseover="x', name: malicious, kind: 'image' }]);
  const html = renderHtml(doc);
  assert.match(html, /@media print/); assert.match(html, /@page/); assert.match(html, /break-before:page/);
  assert.doesNotMatch(html, /<script|<img|<link|@import|url\(/i);
  assert.match(html, /&lt;script&gt;/); assert.match(html, /data-asset-id="a&quot; onmouseover=&quot;x"/);
  for (const link of html.matchAll(/href="([^"]*)"/g)) assert.match(link[1], /^#s-[a-f0-9]{24}$/);
  for (const href of ['javascript:x', 'data:text/html,x', 'https://x', '//x', 'file:///x']) assert.equal(safeOfflineHref(href), undefined);
});

test('Windows filenames reject reserved names, forbidden characters, trailing dots and collisions', () => {
  for (const title of ['CON', 'prn.txt', 'AUX', 'NUL', 'COM1', 'com9.foo', 'LPT1', 'LPT9', '中文/\\:*?"<>|名称... ', '😀'.repeat(200), '..', ' ']) {
    const name = safeFilename(title, 'identity', 'html');
    assert.ok(name.length <= 120); assert.doesNotMatch(name, /[<>:"/\\|?*\x00-\x1f]/);
    assert.doesNotMatch(name, /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i);
    assert.doesNotMatch(name, /[. ]$/); assert.equal(name, safeFilename(title, 'identity', 'html'));
  }
  assert.notEqual(safeFilename('同名', 'one', 'md'), safeFilename('同名', 'two', 'md'));
});

test('HTTP downloads enforce auth, Origin, Host, fingerprint, attachment disposition and query validation', async t => {
  const f = fixture(t), server = createApp(f.db, { publicOrigin: 'https://example.test', webPassword: 'fixture' });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const port = (server.address() as { port: number }).port, origin = `http://127.0.0.1:${port}`;
  const path = `/api/web/exports/project/${f.projectId}?preset=manuscript&format=md`;
  const authorization = 'Basic ' + Buffer.from('sth:fixture').toString('base64');
  const get = (suffix = '', headers = {}) => fetch(origin + path + suffix, { headers: { authorization, ...headers } });
  const denied = await fetch(origin + path);
  assert.equal(denied.status, 401); assert.match(denied.headers.get('www-authenticate')!, /Basic/);
  assert.equal((await get('', { Origin: 'https://evil.test' })).status, 403);
  const hostStatus = await new Promise<number | undefined>((resolve, reject) => {
    const req = request(origin + path, { headers: { Host: 'evil.test', authorization } }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject); req.end();
  });
  assert.equal(hostStatus, 403);
  const stale = await get('&expected=' + '0'.repeat(64));
  assert.equal(stale.status, 409); assert.equal(stale.headers.get('content-disposition'), null);
  const snapshot = buildReadable(f.db, { target: 'project', projectId: f.projectId, preset: 'manuscript' });
  const response = await get('&expected=' + snapshot.prepared.fingerprint);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-sth-export-sha256'), createHash('sha256').update(renderReadable(snapshot)).digest('hex'));
  assert.match(response.headers.get('content-disposition')!, /^attachment; filename="sth-[a-f0-9]+\.md"; filename\*=UTF-8''/);
  assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), renderReadable(snapshot));
  const htmlSnapshot = buildReadable(f.db, { target: 'project', projectId: f.projectId, preset: 'manuscript', format: 'html' });
  const inlinePath = `/api/web/exports/project/${f.projectId}?preset=manuscript&format=html&expected=${htmlSnapshot.prepared.fingerprint}&disposition=inline`;
  const inline = await fetch(`${origin}${inlinePath}`, { headers: { authorization, Origin: origin } });
  assert.equal(inline.status, 200);
  assert.match(inline.headers.get('content-disposition')!, /^inline;/);
  assert.equal(inline.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  const inlineBytes = Buffer.from(await inline.arrayBuffer());
  assert.equal(inline.headers.get('x-sth-export-sha256'), createHash('sha256').update(inlineBytes).digest('hex'));
  assert.doesNotMatch(inlineBytes.toString('utf8'), /<script\b/i);
  for (const suffix of ['&disposition=inline', '&format=md&disposition=inline']) {
    assert.equal((await fetch(`${origin}/api/web/exports/project/${f.projectId}?preset=manuscript${suffix}`, { headers: { authorization } })).status, 400);
  }
  f.run('project.profile.revise', { projectId: f.projectId, expectedRevision: 0, summary: '准备后发生的真实修改' });
  assert.equal((await get('&expected=' + snapshot.prepared.fingerprint)).status, 409);
  for (const suffix of ['&format=html', '&revision=1', '&includeMissingList=2', '&expected=x']) assert.equal((await get(suffix)).status, 400);
  const single = await fetch(`${origin}/api/web/exports/document/draft/${f.draft.draftId}?revision=3&format=html`, { headers: { authorization } });
  assert.equal(single.status, 200); assert.match(await single.text(), /第三版采用正文/);
});

test('CLI shares renderers, writes deterministic files and refuses existing, link and unsafe outputs', t => {
  const f = fixture(t), dbPath = join(f.directory, 'sth.sqlite');
  // Close the fixture writer; the CLI opens an existing database read-only.
  const expected = renderReadable(buildReadable(f.db, { target: 'project', projectId: f.projectId, preset: 'manuscript', includeMissingList: true }));
  f.db.close();
  const run = (args: string[]) => spawnSync(process.execPath, ['scripts/export-readable.ts', '--db', dbPath, ...args], { encoding: 'utf8', windowsHide: true });
  const out = join(f.directory, 'book.md');
  const args = ['--project', f.projectId, '--preset', 'manuscript', '--include-missing-list', '--format', 'md', '--out', out];
  const result = run(args); assert.equal(result.status, 0, result.stderr); assert.deepEqual(readFileSync(out), expected);
  assert.equal(run(args).status, 1); assert.deepEqual(readFileSync(out), expected);
  const html = join(f.directory, 'draft.html');
  assert.equal(run(['--document', `draft:${f.draft.draftId}`, '--revision', '4', '--format', 'html', '--out', html]).status, 0);
  assert.match(readFileSync(html, 'utf8'), /第四版未采用正文/);
  for (const name of ['CON.md', 'AUX.html', 'bad.txt', 'sth.sqlite']) assert.equal(run(['--project', f.projectId, '--out', join(f.directory, name)]).status, 1);
  const directoryLink = join(f.directory, 'link');
  symlinkSync(f.directory, directoryLink, 'junction');
  assert.equal(run(['--project', f.projectId, '--out', join(directoryLink, 'through-link.md')]).status, 1);
  assert.ok(!existsSync(join(f.directory, 'through-link.md')));
  const db = new DatabaseSync(dbPath, { readOnly: true }); assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok'); db.close();
});
