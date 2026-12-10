// 读写页测试数据：经网页接口造一部作品，结构与原型示例一致。
// 第二章「雾港」1 幕；第三章「渡口」栈桥（1 稿）、渡口（3 稿，采用候选 1）、售票亭（空场景）；另有两份资料、两篇日记、两条判断。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export function webInvoke(origin, extraHeaders = {}) {
  return async function invoke(operationId, input) {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify({ operationId, stepId: `fixture:${randomUUID()}`, input }),
    });
    const value = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${value.code} ${value.message}`);
    return value.result;
  };
}

const P = (...lines) => lines.join('\n\n');

export async function seedWriting(origin, extraHeaders = {}) {
  const invoke = webInvoke(origin, extraHeaders);
  const project = await invoke('project.create', { title: '第三声以后' });
  const projectId = project.projectId;
  const ferry = await invoke('source.create', { kind: 'setting', title: '北港渡船', projectIds: [projectId],
    body: P('北港末班渡船是晚上十点。冬天雾大的时候，船常常晚到二三十分钟，但从来没有人见过它提前。', '码头上的人都说，赶不上就是赶不上，船不会为谁多停一刻。', '渡船漆成白色，船头有一道褪了色的红线。镇上的孩子管它叫白船，大人们则很少直呼它的名字。') });
  const timetable = await invoke('source.create', { kind: 'excerpt', title: '渡轮时刻表 1987', projectIds: [projectId], body: '末班，二十二时。逢大雾停航，另行通知。' });
  const zhou = await invoke('character.create', { name: '阿舟', projectId, description: '在北港长大，说话很少。船靠岸的时候，你再叫我的名字。' });

  const ch2 = await invoke('chapter.create', { projectId, title: '雾港' });
  const ch3 = await invoke('chapter.create', { projectId, title: '渡口' });
  await invoke('chapter.create', { projectId, title: '回声' });

  const fog = await invoke('scene.create', { title: '雾起' });
  const pier = await invoke('scene.create', { title: '栈桥' });
  const ferryScene = await invoke('scene.create', { title: '渡口',
    characters: [{ characterId: zhou.characterId, revision: zhou.revision }],
    sources: [{ sourceId: ferry.sourceId, revision: ferry.revision, excerpt: '北港末班渡船是晚上十点。' }] });
  const booth = await invoke('scene.create', { title: '售票亭' });
  let c2 = await invoke('chapter.arrange', { chapterId: ch2.chapterId, expectedRevision: ch2.revision, sceneIds: [fog.sceneId] });
  let c3 = await invoke('chapter.arrange', { chapterId: ch3.chapterId, expectedRevision: ch3.revision, sceneIds: [pier.sceneId, ferryScene.sceneId, booth.sceneId] });
  void c2; void c3;

  const scene = id => invoke('scene.read', { sceneId: id });
  const draft = async (s, title, body) => invoke('draft.create', { sceneId: s.sceneId, sceneRevision: (await scene(s.sceneId)).revision, title, body });
  const adopt = async (s, d) => invoke('scene.adopt', { sceneId: s.sceneId, expectedRevision: (await scene(s.sceneId)).revision, draftId: d.draftId, draftRevision: d.revision });

  const f1 = await draft(fog, '候选 1', '雾是从后半夜起的。港口的灯一盏接一盏地被吞掉，最后只剩灯塔，一下一下地扫过水面。');
  await adopt(fog, f1);
  const p1 = await draft(pier, '候选 1', P('栈桥是新修的，木板还带着桐油味。阿舟第一次来的时候，觉得它太长了，长得像是故意要让人走很久。', '她后来才知道，旧栈桥在一场风暴里断成了三截，最远那截至今还泡在水里，退潮时能看见黑色的桩头。'));
  await adopt(pier, p1);
  const d1 = await draft(ferryScene, '候选 1', P('阿舟站在栈桥边，看着最后一盏渔灯熄掉。她数着浪，一下、两下，数到第七下时，听见了汽笛。', '汽笛声很远，被雾削得很薄。她没有动，只是把票根换到另一只手里。'));
  const d2 = await draft(ferryScene, '候选 2', P('末班船要到十点才靠岸。阿舟站在栈桥边，手里攥着那张被海风吹得发潮的票根，一直没有松开。', '渔灯一盏一盏地暗下去，码头的轮廓渐渐只剩一道黑线。她知道再等下去也不会有别的结果，但还是等着。',
    '北港的人都说，赶不上就是赶不上，船不会为谁多停一刻。可她记得小时候，父亲总在最后一班船上，隔着雾朝她挥手。那时候船好像总会等。', '风从水面上推过来，带着柴油和鱼腥混在一起的味道。售票亭的灯还亮着，老人缩在里面，收音机里断断续续地放着一段越剧。',
    '远处有一点白慢慢浮出来。镇上的孩子管它叫白船，她小时候也这么叫，后来就不叫了。'));
  const d3 = await draft(ferryScene, '候选 3 · 克制版', P('十点。船没来。', '她没有看表，只是把票根折成了更小的一块。售票亭的老人看了她一眼，又低下头去调收音机。'));
  await adopt(ferryScene, d1);

  await invoke('judgment.create', { projectId, title: '“十点”是心理时限，不是航运时刻。', scope: '第三章', statement: '与第二章“赶不上就是赶不上”的态度呼应，写的是紧迫感，不需要考证真实班次。',
    evidence: [{ stance: 'support', pin: { sourceId: ferry.sourceId, revision: ferry.revision, excerpt: '北港末班渡船是晚上十点。', range: { start: 0, end: 12 } } },
      { stance: 'counter', pin: { sourceId: timetable.sourceId, revision: timetable.revision, excerpt: '末班，二十二时。', range: { start: 0, end: 8 } } }] });
  await invoke('judgment.create', { projectId, title: '“白船”指向离开的渴望与不敢说出口。', scope: '全书', statement: '三次出现都伴随人物犹豫。保留不直呼其名的禁忌感。' });

  await invoke('diary.create', { title: '11 月 26 日', diaryDate: '2026-11-26', body: '去看了老码头的照片。售票亭的窗是绿色的，比我想的要小。' });
  await invoke('diary.create', { title: '11 月 28 日', diaryDate: '2026-11-28', body: '今天把第三章的第二稿写完了。还是不确定父亲那段要不要留，留着太满，删了又空。' });

  return { invoke, projectId, chapters: { fog: ch2.chapterId, ferry: ch3.chapterId }, scenes: { fog: fog.sceneId, pier: pier.sceneId, ferry: ferryScene.sceneId, booth: booth.sceneId },
    drafts: { f1, p1, d1, d2, d3 }, sources: { ferry, timetable } };
}
