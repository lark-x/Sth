import type { DatabaseSync } from 'node:sqlite';
import type { EntityEntry } from '../entities/contracts.ts';
import type { StyleBible } from '../library/project-profile.ts';
import type { StoryPack } from './contracts.ts';
import { buildStoryPack } from './pack-builder.ts';
import { sourceQuote } from './readable-document.ts';
import { appendChapters } from './readable-manuscript.ts';
import { anchor, document, section, text, type Block, type ReadableDocument } from './readable-model.ts';

const bibleLabels: Record<keyof StyleBible, string> = { aesthetic: '美学与画风', eraAndCulture: '时代与文化', paletteKeywords: '色板关键词',
  lightingMood: '光照与情绪', architectureMaterials: '建筑与材质', framingRules: '构图规则', negativeConstraints: '禁止与限制', masterAssetIds: '视觉母图', notes: '补充设定' };
const relationLabels: Record<string, string> = { located_in: '位于', adjacent_to: '邻接', belongs_to: '隶属于', uses: '使用', produces: '生产', opposes: '对立于', related_to: '关联于' };
const kindLabels: Record<string, string> = { world: '世界', location: '地点', item: '物品', faction: '组织', concept: '概念', creature: '生物', character: '角色', entity: '实体', branch: '分支' };
const valueText = (value: unknown): string => Array.isArray(value) ? value.map(valueText).join('、') : value === true ? '是' : value === false ? '否' : String(value ?? '');

export function collectBook(db: DatabaseSync, projectId: string): ReadableDocument {
  const pack = buildStoryPack(db, { projectId });
  const doc = document(pack.world.project.title);
  doc.metadata.push('作品全册·文字版', '图片与音频以文字说明列出，本次未包含文件。');
  // Include exact selected versions and policy outcomes, not merely the rendered words.
  doc.versions.push(`story-pack:${pack.contentSha256}`);
  const names = new Map([...pack.characters.map(item => [item.characterId, item.name] as const), ...pack.entities.items.map(item => [item.entityId, item.name] as const)]);
  const projectNames = new Map([pack.world.project, ...pack.world.parentChain].map(item => [item.projectId, item.title]));
  const ownerLabel = (id?: string) => id ? `所属作品：${projectNames.get(id) ?? id}` : '个人资料';
  const included = new Set<string>();
  const key = (kind: string, id: string, revision: number) => `${kind}:${id}:${revision}`;
  for (const item of pack.characters) included.add(key('character', item.characterId, item.revision));
  for (const item of pack.entities.items) included.add(key('entity', item.entityId, item.revision));
  // Adopted bodies share the containing chapter anchor; scene context itself is not a full document.
  const bodyAnchors = new Map<string, string>();
  for (const chapter of pack.story.chapters) for (const scene of chapter.scenes) if (scene.adoptedDraft) {
    const draft = scene.adoptedDraft, identity = key('draft', draft.draftId, draft.revision);
    included.add(identity); bodyAnchors.set(identity, anchor(`chapter:${chapter.chapterId}`));
  }
  const media = (assetId: string, kind: 'image' | 'audio'): Block => {
    const asset = pack.assets.find(item => item.assetId === assetId);
    const item = { assetId, kind: asset?.kind ?? kind, ...(asset?.name ? { name: asset.name } : {}) };
    if (!doc.attachments.some(previous => previous.assetId === assetId)) doc.attachments.push(item);
    return { type: 'media', ...item };
  };
  const entries = (items: EntityEntry[]): Block[] => items.flatMap(entry => [text(entry.label), ...entry.blocks.map((block): Block => {
    if (block.type === 'text') return text(block.text);
    if (block.type !== 'reference') return media(block.assetId, block.type);
    const identity = key(block.kind, block.id, block.revision);
    const present = included.has(identity);
    const citation = `引用 · ${names.get(block.id) ?? block.id} · 修订 ${block.revision}${present ? '' : ' · 引用目标未收录（仅保留摘录）'}`;
    const quote = block.kind === 'source' && block.range ? sourceQuote(db, { sourceId: block.id, revision: block.revision, excerpt: block.excerpt ?? '', range: block.range }) : undefined;
    return { type: 'quote', text: quote?.type === 'quote' ? quote.text : block.excerpt ?? '未提供文字摘录', citation,
      ...(present ? { targetAnchor: bodyAnchors.get(identity) ?? anchor(`${block.kind}:${block.id}`) } : {}) };
  })]);
  const intro = section(doc, 'introduction', '作品简介', 2, [text(pack.world.project.summary)]);
  if (pack.world.parentChain.length) {
    intro.blocks.push(text('父作品链：' + [...pack.world.parentChain.map(item => item.title), pack.world.project.title].join(' → ')));
    for (const parent of pack.world.parentChain) intro.blocks.push(text(`${parent.title} · 修订 ${parent.revision}\n${parent.summary}`));
  }
  const bible = section(doc, 'bible', '风格圣经');
  if (!pack.world.styleBible) bible.blocks.push(text('尚未设置风格圣经。'));
  else for (const field of Object.keys(bibleLabels) as (keyof StyleBible)[]) {
    const value = pack.world.styleBible[field];
    if (value === undefined) continue;
    if (field === 'masterAssetIds') { for (const id of pack.world.styleBible.masterAssetIds ?? []) bible.blocks.push(media(id, 'image')); }
    else {
      const from = pack.world.styleBibleSources?.[field];
      const owner = from && pack.world.parentChain.find(parent => parent.projectId === from.inheritedFromProjectId);
      bible.blocks.push(text(`${bibleLabels[field]}${owner ? `（继承自 ${owner.title} · 修订 ${from!.revision}）` : ''}\n${valueText(value)}`));
    }
  }
  section(doc, 'characters', '角色设定');
  for (const item of pack.characters) section(doc, `character:${item.characterId}`, item.name, 3, [text(`修订 ${item.revision} · ${ownerLabel(item.projectId)}`),
    ...[item.description, item.persona].filter((value): value is string => !!value).map(text), ...entries(item.entries)]);
  section(doc, 'entities', '设定实体与有向关系');
  for (const item of pack.entities.items) {
    const blocks = [text(`${kindLabels[item.kind]} · 修订 ${item.revision} · ${ownerLabel(item.projectId)}`), text(item.summary)];
    if (item.parentEntityId) blocks.push(text(`上级实体：${names.get(item.parentEntityId) ?? item.parentEntityId}`));
    if (item.attributes && Object.keys(item.attributes).length) blocks.push({ type: 'table', headers: ['属性', '值'],
      rows: Object.entries(item.attributes).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([label, value]) => [label, valueText(value)]) });
    blocks.push(...entries(item.entries));
    section(doc, `entity:${item.entityId}`, item.name, 3, blocks);
  }
  if (pack.entities.relations.length) section(doc, 'relations', '有向关系', 3, [{ type: 'table', headers: ['关系方向', '说明'], rows: pack.entities.relations.map(item => [
    `${names.get(item.fromEntityId) ?? item.fromEntityId} → ${relationLabels[item.relation] ?? item.relation} → ${names.get(item.toEntityId) ?? item.toEntityId}`, item.note ?? '',
  ]) }]);
  function canon(identity: string, title: string, decisions: StoryPack['world']['confirmedDecisions'], facts: StoryPack['story']['facts'], level = 3) {
    const part = section(doc, identity, title, level);
    for (const decision of decisions) {
      part.blocks.push(text(`已确认决定：${decision.title} · 修订 ${decision.revision}`), text(decision.body));
      for (const pin of decision.basis.sources) part.blocks.push(sourceQuote(db, pin));
    }
    if (facts.length) part.blocks.push({ type: 'table', headers: ['活跃事实', '值', '适用对象', '说明'], rows: facts.map(fact => [
      `${fact.key} · 修订 ${fact.revision}`, valueText(fact.value), [fact.characterId, fact.entityId].filter(Boolean).map(id => names.get(id!) ?? id).join('、') || kindLabels[fact.scope], fact.note ?? '',
    ]) });
    for (const fact of facts) for (const pin of fact.basis?.sources ?? []) part.blocks.push(sourceQuote(db, pin, `事实 ${fact.key} 的依据`));
    if (!part.blocks.length) part.blocks.push(text('暂无已确认决定或活跃事实。'));
  }
  section(doc, 'canon', '已确认决定与活跃故事事实');
  canon('canon:main', '主线', pack.world.confirmedDecisions.filter(item => item.projectId === projectId && item.branchId === null),
    pack.story.facts.filter(item => item.projectId === projectId && item.branchId === null));
  for (const parent of pack.world.parentChain) canon(`canon:parent:${parent.projectId}`, `父作品继承 · ${parent.title}`,
    pack.world.confirmedDecisions.filter(item => item.projectId === parent.projectId && item.branchId === null),
    pack.story.facts.filter(item => item.projectId === parent.projectId && item.branchId === null));
  appendChapters(doc, pack.story.chapters);
  const eventName = (id: string) => pack.story.events.find(item => item.eventId === id)?.title ?? id;
  function storyContext(branchId: string | null, identity: string, title: string, level: number) {
    const events = pack.story.events.filter(item => item.branchId === branchId);
    const narratives = pack.story.narratives.filter(item => item.branchId === branchId);
    const order = pack.story.eventOrder.filter(item => item.branchId === branchId);
    if (!events.length && !narratives.length && !order.length) return;
    const part = section(doc, identity, title, level);
    for (const event of events) {
      part.blocks.push(text(`事件：${event.title} · 修订 ${event.revision}\n${event.summary}`));
      for (const evidence of event.evidence) {
        if (evidence.kind === 'source') part.blocks.push(sourceQuote(db, evidence));
        else if (evidence.kind === 'draft') part.blocks.push({ type: 'quote', text: evidence.excerpt,
          citation: `稿件依据 · ${evidence.draftId} · 修订 ${evidence.revision}${included.has(key('draft', evidence.draftId, evidence.revision)) ? '' : ' · 引用目标未收录'}` });
        else part.blocks.push(text(`判断依据：${evidence.judgmentId} · 修订 ${evidence.revision}（引用目标未收录）`));
      }
    }
    if (order.length) part.blocks.push({ type: 'table', headers: ['已记录的事件先后关系'], rows: order.map(item => [`${eventName(item.beforeEventId)} → ${eventName(item.afterEventId)}`]) });
    for (const narrative of narratives) part.blocks.push(text(`讲述：${narrative.title} · 修订 ${narrative.revision}\n视角：${narrative.viewpoint.kind === 'omniscient' ? '全知' : names.get(narrative.viewpoint.characterId) ?? narrative.viewpoint.characterId}`),
      text(`讲述中的事件顺序：${narrative.eventOrder.map(pin => `${eventName(pin.eventId)}（修订 ${pin.revision}）`).join(' → ') || '未设置'}\n已知事件：${narrative.knownEvents.map(pin => `${eventName(pin.eventId)}（修订 ${pin.revision}）`).join('、') || '无'}`));
  }
  storyContext(null, 'story-context:main', '主线事件与讲述', 2);
  section(doc, 'branches', 'IF 分支概览', 2, [text('以下按分支分别呈现分歧点与检查点，不代表分支场景的阅读顺序。分支决定和事实仅在各自分支内生效。')]);
  for (const branch of pack.story.branches) {
    const part = section(doc, `branch:${branch.branchId}`, `分支概览 · ${branch.name}`, 3, [text(`分歧点：${branch.divergence}`),
      text(`起点：${branch.originSceneId} · 修订 ${branch.originSceneRevision}\n检查点：${branch.checkpoint.sceneId} · 修订 ${branch.checkpoint.sceneRevision}`)]);
    if (branch.checkpoint.note) part.blocks.push(text(branch.checkpoint.note));
    if (branch.checkpoint.draft) part.blocks.push(text(`检查点稿件：${branch.checkpoint.draft.draftId} · 修订 ${branch.checkpoint.draft.revision}`));
    if (branch.checkpoint.narrative) part.blocks.push(text(`检查点讲述：${branch.checkpoint.narrative.narrativeId} · 修订 ${branch.checkpoint.narrative.revision}`));
    if (branch.checkpoint.characterStates.length) part.blocks.push({ type: 'table', headers: ['角色', '修订', '检查点状态'],
      rows: branch.checkpoint.characterStates.map(state => [names.get(state.characterId) ?? state.characterId, String(state.revision), state.state]) });
    canon(`canon:branch:${branch.branchId}`, `分支决定与事实 · ${branch.name}`, branch.confirmedDecisions,
      pack.story.facts.filter(item => item.projectId === projectId && item.branchId === branch.branchId), 4);
    storyContext(branch.branchId, `story-context:branch:${branch.branchId}`, `分支事件与讲述 · ${branch.name}`, 4);
  }
  // Keep facts with a scope that has no exported branch overview separate as well.
  for (const branchId of [...new Set(pack.story.facts.flatMap(item => item.branchId ? [item.branchId] : []))].sort()) {
    if (!pack.story.branches.some(item => item.branchId === branchId)) canon(`canon:branch:${branchId}`, `IF 分支 · ${branchId}（概览未收录）`, [], pack.story.facts.filter(item => item.branchId === branchId));
  }
  Object.assign(doc.counts, { characters: pack.counts.characters, entities: pack.counts.entities, relations: pack.counts.relations,
    decisions: pack.counts.confirmedDecisions, facts: pack.counts.facts, branches: pack.counts.branches, attachments: doc.attachments.length });
  return doc;
}
