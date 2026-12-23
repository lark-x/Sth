import { Type } from '@sinclair/typebox';
import { defineOperation } from '../core/index.ts';
import { assertStorableText } from '../library/storage.ts';
import { pagination, storyBaseSelect, storyListItem, storyListValue, strict, type StoryRow } from './model.ts';

const result = Type.Object({
  story: storyListItem,
  matchKind: Type.Union([Type.Literal('exact'), Type.Literal('related')]),
  matchReason: Type.String(),
}, strict);

const words = new Intl.Segmenter('zh', { granularity: 'word' });
const instruments = /弹琴|鼓琴|抚琴|琴声|琴弦|听琴|绝弦|絕弦|琴/;
const silence = /不(?:再|复|復)?(?:弹|彈|鼓|抚|撫)琴|绝弦|絕弦|破琴/;
const performance = /(?:弹|彈|鼓|抚|撫)琴|作数曲|作數曲/;
const loss = /去世|离世|过世|逝世|死|亡|灵前|丧|喪|往哭|既葬|吊唁/;
const farewell = /送别|告别|送行|送之|悼念|送葬/;
const sound = /声音|声|聲|鸣|鳴|叫|唱|歌/;

function clues(term: string) {
  const excluded: string[] = [];
  const wanted = term.replace(/(?:不涉及|不包含|不提|排除|不要)([^、，。？！,!?\s]+)/gu, (_, part: string) => {
    excluded.push(part);
    return '';
  });
  const tokens = [...words.segment(wanted)].filter(part => part.isWordLike && part.segment.length > 1)
    .map(part => part.segment).filter(token => !/^(?:什么|为什么|怎么|如何|是否|可以|有人|还是|故事|一个|没有|有关|从此|不再|还会)$/.test(token));
  return { term, excluded, tokens: [...new Set(tokens)], music: instruments.test(wanted), stop: silence.test(wanted),
    loss: loss.test(wanted), farewell: farewell.test(wanted), sound: sound.test(wanted) };
}

type Passage = { story_id: string; telling_title: string; body: string; source_title: string | null;
  excerpt: string | null; status: string | null; location: string | null };

function explain(input: ReturnType<typeof clues>, passage: Passage, discover: boolean) {
  const { term, tokens } = input;
  const quote = passage.excerpt ?? '';
  const cited = passage.status === 'checked' && !!quote.trim();
  const body = passage.body.toLowerCase();
  function match(text: string) {
    const direct = text.includes(term);
    const matched = tokens.filter(token => text.includes(token));
    const stopped = silence.test(text);
    const played = !stopped && performance.test(text);
    const scene = input.music && instruments.test(text) && (input.stop || input.loss)
      && (stopped || played) && (!input.loss || loss.test(text));
    const sending = input.farewell && farewell.test(text) && (!input.sound || sound.test(text));
    const related = !discover && matched.length >= Math.max(2, Math.ceil(tokens.length * 0.6));
    if (!direct && !scene && !sending && !related) return;
    const opposite = scene && input.stop && played;
    const angle = scene ? (stopped ? '不再弹琴' : '仍然弹琴') : sending ? '以送别的方式回应' : `提到“${direct ? term : matched.join('、')}”`;
    const label = discover ? '回应角度' : opposite ? '关键动作相反' : direct || scene ? '情节吻合' : '部分吻合，其他细节待查';
    return { score: opposite ? 1 : direct ? 7 : 4, reason: `${label}：${angle}` };
  }
  const original = match(quote.toLowerCase());
  const normalized = quote.toLowerCase().replace(/[“”‘’「」『』"\s]/gu, '');
  const contextBody = !original && cited && normalized.length >= 6 ? body.replace(/[“”‘’「」『』"\s]/gu, '') : '';
  const position = contextBody.indexOf(normalized);
  const context = !!contextBody && position !== -1
    ? match(contextBody.slice(Math.max(0, position - 120), position + normalized.length + 120)) : undefined;
  const hit = original ?? context ?? match(body);
  if (hit && cited && (original || context)) {
    const index = Math.max(0, quote.toLowerCase().indexOf(term) - 30);
    const snippet = Array.from(quote.slice(index)).slice(0, 110).join('');
    const basis = `${passage.source_title} ${passage.location ?? ''}：“${index ? '…' : ''}${snippet}${quote.length > index + snippet.length ? '…' : ''}”`;
    const qualifier = context ? '（据讲述上下文，摘录未直接说明全部情节）' : '';
    return { score: hit.score + (original ? 4 : 2), reason: `${hit.reason}${qualifier}。依据：${basis}` };
  }
  if (discover) return;
  if (hit) return { score: hit.score, reason: `${hit.reason}。讲述「${passage.telling_title}」，相关出处待查。` };
  if ([passage.telling_title, passage.source_title, passage.location].some(value => value?.toLowerCase().includes(term))) {
    return { score: 3, reason: `讲述「${passage.telling_title}」或其出处名称、位置吻合，情节待核对。` };
  }
}

export const researchSearch = defineOperation({
  id: 'research.search', effect: 'read', description: 'Recall saved stories or discover contrasting accounts with cited evidence. Local only.',
  inputSchema: Type.Object({ query: Type.String({ maxLength: 500, pattern: '\\S' }),
    mode: Type.Union([Type.Literal('recall'), Type.Literal('discover')]), ...pagination }, strict),
  outputSchema: Type.Object({ items: Type.Array(result, { maxItems: 50 }) }, strict),
  run({ query, mode, limit = 20, offset = 0 }, { db }) {
    assertStorableText(query);
    const input = clues(query.trim().toLowerCase());
    const discover = mode === 'discover';
    const matches = new Map<string, { score: number; reason: string }>();
    const excluded = new Set<string>();
    const passages = db.prepare(`SELECT t.story_id, r.title AS telling_title, r.body, src.title AS source_title,
        src.excerpt, src.status, src.location FROM research_tellings t
      JOIN research_telling_revisions r ON r.telling_id = t.telling_id AND r.revision = t.current_revision
      LEFT JOIN research_telling_sources ts ON ts.telling_id = r.telling_id AND ts.revision = r.revision
      LEFT JOIN research_sources src ON src.source_id = ts.source_id ORDER BY t.story_id, t.created_at, ts.position`).iterate();
    for (const raw of passages) {
      const passage = raw as Passage;
      if (input.excluded.some(term => `${passage.body} ${passage.excerpt ?? ''}`.toLowerCase().includes(term))) excluded.add(passage.story_id);
      const hit = explain(input, passage, discover);
      if (hit && hit.score > (matches.get(passage.story_id)?.score ?? 0)) matches.set(passage.story_id, hit);
    }
    if (!discover) {
      const notes = db.prepare(`SELECT DISTINCT n.target_id FROM research_note_links n
        JOIN library_diary_revisions v ON v.note_id = n.note_id
        WHERE n.target_kind = 'story' AND v.revision = (SELECT MAX(revision) FROM library_diary_revisions WHERE note_id = n.note_id)
          AND (instr(lower(v.title), ?) OR instr(lower(v.body), ?))`).iterate(input.term, input.term);
      for (const { target_id } of notes) {
        if (!matches.has(String(target_id))) matches.set(String(target_id), { score: 3, reason: '关联记录含查询原文，记录中的说法仍需核对。' });
      }
    }
    const ranked = [];
    for (const row of db.prepare(`${storyBaseSelect} ORDER BY s.updated_at DESC, s.story_id`).iterate()) {
      const story = storyListValue(row as StoryRow);
      const names = [story.title, ...story.aliases].map(value => value.toLowerCase());
      const exact = names.some(name => name.includes(input.term));
      if (excluded.has(story.storyId) || input.excluded.some(term => [...names, story.summary.toLowerCase()].some(value => value.includes(term)))) continue;
      let hit = matches.get(story.storyId);
      if (!hit && !discover && (exact || story.summary.toLowerCase().includes(input.term))) {
        hit = { score: 3, reason: exact ? '标题或别名吻合，具体情节请核对讲述。' : '摘要含查询原文，出处请核对讲述。' };
      }
      if (hit) ranked.push({ score: hit.score + (exact ? 10 : 0), item: { story,
        matchKind: exact ? 'exact' as const : 'related' as const, matchReason: hit.reason } });
    }
    ranked.sort((first, second) => second.score - first.score);
    return { items: ranked.slice(offset, offset + limit).map(match => match.item) };
  },
});
