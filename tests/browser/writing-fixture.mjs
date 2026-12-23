// 读写与工作台公共夹具：提供 webInvoke、seedWriting、媒体样本与 SSE/接口辅助。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

export function webInvoke(origin, extraHeaders = {}) {
  return async function invoke(operationId, input = {}) {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify({ operationId, stepId: `fixture:${randomUUID()}`, input }),
    });
    const value = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${value.code} ${value.message}`);
    return value.result;
  };
}

export async function pairPersonalClient(origin, code, clientName = 'Browser Test Harness') {
  const response = await fetch(`${origin}/api/v1/personal-operations/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, clientName }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, `${response.status}: ${JSON.stringify(body)}`);
  return body.token;
}

export async function pairPersonalAgent(origin, clientName = 'Browser Test Harness') {
  const codeResponse = await fetch(`${origin}/api/web/connections/code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const codeBody = await codeResponse.json();
  assert.equal(codeResponse.status, 200, `pairing code: ${JSON.stringify(codeBody)}`);
  const token = await pairPersonalClient(origin, codeBody.code, clientName);
  return {
    async invoke(operationId, input = {}) {
      const stepId = `fixture:${randomUUID()}`;
      const response = await fetch(`${origin}/api/v1/personal-operations/invoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ operationId, stepId, input }),
      });
      const body = await response.json();
      assert.equal(response.status, 200, `${operationId}: ${body.code} ${body.message}`);
      assert.equal(body.operationId, operationId);
      assert.equal(body.stepId, stepId);
      assert.equal(body.replayed, false);
      return body.result;
    },
  };
}

export async function mediaFiles(t) {
  const root = resolve(tmpdir());
  const folder = await mkdtemp(join(root, 'sth-ux-media-'));
  t.after(async () => {
    assert.equal(dirname(resolve(folder)), root);
    assert.match(basename(folder), /^sth-ux-media-[a-z0-9]+$/i);
    await rm(folder, { recursive: true, force: true });
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  const width = 96;
  const height = 64;
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = y * (width * 3 + 1) + 1 + x * 3;
      pixels.set(y < 40 ? [191, 204, 208] : [104, 125, 132], offset);
    }
  }
  const png = join(folder, 'harbor-reference.png');
  await writeFile(png, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));

  const samples = 800;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / 8000) * 1200), 44 + i * 2);
  const audio = join(folder, 'harbor-voice.wav');
  await writeFile(audio, wav);
  return { png, audio };
}

export async function operation(page, id, action) {
  const response = page.waitForResponse((r) => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === id);
  await action();
  const received = await response;
  assert.equal(received.status(), 200, `${id}: ${await received.text()}`);
  return (await received.json()).result;
}

export async function imagesLoaded(locator) {
  await locator.first().waitFor();
  for (const image of await locator.all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((img) => img.decode());
    assert.equal(await image.evaluate((img) => img.naturalWidth), 96);
  }
}

const P = (...lines) => lines.join('\n\n');

export async function seedWriting(origin, extraHeaders = {}) {
  const invoke = webInvoke(origin, extraHeaders);
  const project = await invoke('project.create', { title: '第三声以后' });
  const projectId = project.projectId;
  const ferry = await invoke('source.create', {
    kind: 'setting',
    title: '北港渡船',
    projectIds: [projectId],
    body: P('北港末班渡船是晚上十点。冬天雾大的时候，船常常晚到二三十分钟，但从来没有人见过它提前。', '码头上的人都说，赶不上就是赶不上，船不会为谁多停一刻。', '渡船漆成白色，船头有一道褪了色的红线。镇上的孩子管它叫白船，大人们则很少直呼它的名字。'),
  });
  const timetable = await invoke('source.create', { kind: 'excerpt', title: '渡轮时刻表 1987', projectIds: [projectId], body: '末班，二十二时。逢大雾停航，另行通知。' });
  const zhou = await invoke('character.create', { name: '阿舟', projectId, description: '在北港长大，说话很少。船靠岸的时候，你再叫我的名字。' });

  const ch2 = await invoke('chapter.create', { projectId, title: '雾港' });
  const ch3 = await invoke('chapter.create', { projectId, title: '渡口' });
  await invoke('chapter.create', { projectId, title: '回声' });

  const fog = await invoke('scene.create', { title: '雾起' });
  const pier = await invoke('scene.create', { title: '栈桥' });
  const ferryScene = await invoke('scene.create', {
    title: '渡口',
    characters: [{ characterId: zhou.characterId, revision: zhou.revision }],
    sources: [{ sourceId: ferry.sourceId, revision: ferry.revision, excerpt: '北港末班渡船是晚上十点。' }],
  });
  const booth = await invoke('scene.create', { title: '售票亭' });
  await invoke('chapter.arrange', { chapterId: ch2.chapterId, expectedRevision: ch2.revision, sceneIds: [fog.sceneId] });
  await invoke('chapter.arrange', { chapterId: ch3.chapterId, expectedRevision: ch3.revision, sceneIds: [pier.sceneId, ferryScene.sceneId, booth.sceneId] });

  const scene = (id) => invoke('scene.read', { sceneId: id });
  const draft = async (s, title, body) => invoke('draft.create', { sceneId: s.sceneId, sceneRevision: (await scene(s.sceneId)).revision, title, body });
  const adopt = async (s, d) => invoke('scene.adopt', { sceneId: s.sceneId, expectedRevision: (await scene(s.sceneId)).revision, draftId: d.draftId, draftRevision: d.revision });

  const f1 = await draft(fog, '候选 1', '雾是从后半夜起的。港口的灯一盏接一盏地被吞掉，最后只剩灯塔，一下一下地扫过水面。');
  await adopt(fog, f1);
  const p1 = await draft(pier, '候选 1', P('栈桥是新修的，木板还带着桐油味。阿舟第一次来的时候，觉得它太长了，长得像是故意要让人走很久。', '她后来才知道，旧栈桥在一场风暴里断成了三截，最远那截至今还泡在水里，退潮时能看见黑色的桩头。'));
  await adopt(pier, p1);
  const d1 = await draft(ferryScene, '候选 1', P('阿舟站在栈桥边，看着最后一盏渔灯熄掉。她数着浪，一下、两下，数到第七下时，听见了汽笛。', '汽笛声很远，被雾削得很薄。她没有动，只是把票根换到另一只手里。'));
  const d2 = await draft(ferryScene, '候选 2', P('末班船要到十点才靠岸。阿舟站在栈桥边，手里攥着那张被海风吹得发潮的票根，一直没有松开。', '渔灯一盏一盏地暗下去，码头的轮廓渐渐只剩一道黑线。她知道再等下去也不会有别的结果，但还是等着。'));
  const d3 = await draft(ferryScene, '候选 3 · 克制版', P('十点。船没来。', '她没有看表，只是把票根折成了更小的一块。'));
  await adopt(ferryScene, d1);

  await invoke('judgment.create', {
    projectId,
    title: '“十点”是心理时限，不是航运时刻。',
    scope: '第三章',
    statement: '与第二章“赶不上就是赶不上”的态度呼应。',
    evidence: [
      { stance: 'support', pin: { sourceId: ferry.sourceId, revision: ferry.revision, excerpt: '北港末班渡船是晚上十点。', range: { start: 0, end: 12 } } },
      { stance: 'counter', pin: { sourceId: timetable.sourceId, revision: timetable.revision, excerpt: '末班，二十二时。', range: { start: 0, end: 8 } } },
    ],
  });

  await invoke('diary.create', { title: '11 月 26 日', diaryDate: '2026-11-26', body: '去看了老码头的照片。售票亭的窗是绿色的，比我想的要小。' });
  await invoke('diary.create', { title: '11 月 28 日', diaryDate: '2026-11-28', body: '今天把第三章的第二稿写完了。还是不确定父亲那段要不要留。' });

  return {
    invoke,
    projectId,
    chapters: { fog: ch2.chapterId, ferry: ch3.chapterId },
    scenes: { fog: fog.sceneId, pier: pier.sceneId, ferry: ferryScene.sceneId, booth: booth.sceneId },
    drafts: { f1, p1, d1, d2, d3 },
    sources: { ferry, timetable },
  };
}
