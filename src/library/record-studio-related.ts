import type { DatabaseSync } from 'node:sqlite';
import type { AutoRelatedItem } from './record-studio-contracts.ts';
import { normalizeTagKey, tableExists } from './record-studio-storage.ts';
import { currentCharacters, diaryDetails, diaryRecencyOrder, toDiary, type DiaryRow } from './storage.ts';

type Diary = ReturnType<typeof toDiary>;

const STOP_CHARS = new Set(
  Array.from('的了着过在是和与有没不也很都就又才被把给从向到于对为说想看去来人我你他她它这那哪怎吗呢吧啊嘛个上中下里'),
);
const STOP_BIGRAMS = new Set([
  '的是', '也是', '就是', '不是', '还是', '可是', '但是', '而且', '如果', '因为', '所以', '虽然', '或者', '已经',
  '可以', '能够', '应该', '需要', '必须', '开始', '然后', '不过', '一下', '一些', '一个', '一种', '一样', '一直',
  '这样', '那样', '这么', '那么', '这里', '那里', '自己', '我们', '你们', '他们', '她们', '它们', '时候', '事情',
  '什么', '怎么', '为什么', '哪里', '不知', '知道', '觉得', '感觉', '发现', '看见', '听到', '没有', '起来', '出来',
  '回来', '回去', '过来', '过去', '下来', '下去',
]);
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'was', 'were', 'are', 'but', 'not',
  'you', 'his', 'her', 'she', 'him', 'its', 'they', 'them', 'what', 'when', 'where', 'will', 'would', 'could',
]);

interface CandidateEntry {
  diary: Diary;
  recencyIdx: number;
  candText: string;
  candTextLower: string;
  tokens: { cjk: Set<string>; latin: Set<string> };
}

interface DocumentFrequencies {
  cjkFreq: Map<string, number>;
  latinFreq: Map<string, number>;
  maxDocFreq: number;
}

export function excerptText(body: string, maxChars = 120): string {
  const flat = body.replace(/\s+/gu, ' ').trim();
  const chars = [...flat];
  return chars.length <= maxChars ? flat : `${chars.slice(0, maxChars).join('')}…`;
}

export function extractTokens(text: string): { cjk: Set<string>; latin: Set<string> } {
  const cjk = new Set<string>();
  const latin = new Set<string>();
  for (const match of text.matchAll(/\p{Script=Han}{2,}/gu)) {
    const chars = [...match[0]];
    for (let i = 0; i < chars.length - 1; i++) {
      const a = chars[i]!;
      const b = chars[i + 1]!;
      const bg = a + b;
      if (STOP_BIGRAMS.has(bg) || (STOP_CHARS.has(a) && STOP_CHARS.has(b))) continue;
      cjk.add(bg);
    }
  }
  for (const match of text.matchAll(/[A-Za-z0-9]{3,}/g)) {
    const token = match[0].toLowerCase();
    if (!STOP_WORDS.has(token)) latin.add(token);
  }
  return { cjk, latin };
}

function tryExtendPhrase(
  phrase: string,
  remaining: Set<string>,
  selfText: string,
  candText: string,
): { phrase: string; grew: boolean } {
  for (const candidate of [...remaining]) {
    if (candidate[0] === phrase[phrase.length - 1]) {
      const extended = phrase + candidate.slice(1);
      if (selfText.includes(extended) && candText.includes(extended)) {
        remaining.delete(candidate);
        return { phrase: extended, grew: true };
      }
    }
    if (candidate[candidate.length - 1] === phrase[0]) {
      const extended = candidate.slice(0, -1) + phrase;
      if (selfText.includes(extended) && candText.includes(extended)) {
        remaining.delete(candidate);
        return { phrase: extended, grew: true };
      }
    }
  }
  return { phrase, grew: false };
}

export function summarizeMatchedTerms(
  matchedCjk: string[],
  matchedLatin: string[],
  selfText: string,
  candText: string,
): string[] {
  // Collapse overlapping CJK 2-grams when they form a contiguous phrase shared by both notes.
  const remaining = new Set(matchedCjk);
  const phrases: string[] = [];
  for (const bg of matchedCjk) {
    if (!remaining.has(bg)) continue;
    let phrase = bg;
    remaining.delete(bg);
    let grew = true;
    while (grew) {
      const step = tryExtendPhrase(phrase, remaining, selfText, candText);
      phrase = step.phrase;
      grew = step.grew;
    }
    phrases.push(phrase);
  }
  phrases.sort((a, b) => [...b].length - [...a].length);
  return [...phrases, ...matchedLatin].slice(0, 4);
}

function loadNamedRefsInSelf(db: DatabaseSync, selfTextLower: string): { lower: string; name: string }[] {
  const found = new Map<string, string>();
  const addRow = (rawName: string) => {
    const name = rawName.trim();
    if ([...name].length < 2) return;
    const lower = name.toLowerCase();
    if (selfTextLower.includes(lower) && !found.has(lower)) found.set(lower, name);
  };
  const charRows = db.prepare(`SELECT r.name FROM (${currentCharacters}) r WHERE trim(r.name) <> ''`).all() as {
    name: string;
  }[];
  for (const row of charRows) addRow(row.name);
  if (tableExists(db, 'entity_revisions') && tableExists(db, 'entities')) {
    const entRows = db
      .prepare(
        `SELECT r.name FROM entities e
         JOIN entity_revisions r ON r.entity_id = e.entity_id
           AND r.revision = (SELECT MAX(v.revision) FROM entity_revisions v WHERE v.entity_id = e.entity_id)
         WHERE trim(r.name) <> ''`,
      )
      .all() as { name: string }[];
    for (const row of entRows) addRow(row.name);
  }
  return [...found.entries()].map(([lower, name]) => ({ lower, name }));
}

function loadCandidateDiaries(db: DatabaseSync, noteId: string, excludedIds: ReadonlySet<string>): CandidateEntry[] {
  const candidateRows = db
    .prepare(
      `${diaryDetails}
       AND d.note_id <> ?
       AND NOT EXISTS (
         SELECT 1 FROM record_links l
         WHERE (l.note_a_id = ? AND l.note_b_id = d.note_id)
            OR (l.note_b_id = ? AND l.note_a_id = d.note_id)
       )
       ORDER BY ${diaryRecencyOrder}
       LIMIT 200`,
    )
    .all(noteId, noteId, noteId) as DiaryRow[];

  return candidateRows
    .filter(row => !excludedIds.has(row.note_id))
    .map((row, recencyIdx) => {
      const diary = toDiary(db, row);
      const candText = `${diary.untitled ? '' : diary.title}\n${diary.body}`;
      return {
        diary,
        recencyIdx,
        candText,
        candTextLower: candText.toLowerCase(),
        tokens: extractTokens(candText),
      };
    });
}

function loadCandidateClusterMap(
  db: DatabaseSync,
  candidateIds: readonly string[],
  selfClusterCount: number,
): Map<string, { clusterId: string; title: string }[]> {
  const candidateClusterMap = new Map<string, { clusterId: string; title: string }[]>();
  if (candidateIds.length === 0 || selfClusterCount === 0) return candidateClusterMap;
  const placeholders = candidateIds.map(() => '?').join(',');
  const ciRows = db
    .prepare(
      `SELECT ci.note_id, c.cluster_id, c.title
       FROM record_cluster_items ci
       JOIN record_clusters c ON c.cluster_id = ci.cluster_id
       WHERE ci.note_id IN (${placeholders})`,
    )
    .all(...candidateIds) as { note_id: string; cluster_id: string; title: string }[];
  for (const r of ciRows) {
    let list = candidateClusterMap.get(r.note_id);
    if (!list) {
      list = [];
      candidateClusterMap.set(r.note_id, list);
    }
    list.push({ clusterId: r.cluster_id, title: r.title });
  }
  return candidateClusterMap;
}

function buildDocumentFrequencies(
  selfTokens: { cjk: Set<string>; latin: Set<string> },
  candidates: readonly CandidateEntry[],
): DocumentFrequencies {
  const poolSize = candidates.length + 1;
  const cjkFreq = new Map<string, number>();
  const latinFreq = new Map<string, number>();
  if (poolSize >= 8) {
    for (const t of selfTokens.cjk) cjkFreq.set(t, 1);
    for (const t of selfTokens.latin) latinFreq.set(t, 1);
    for (const cand of candidates) {
      for (const t of cand.tokens.cjk) cjkFreq.set(t, (cjkFreq.get(t) ?? 0) + 1);
      for (const t of cand.tokens.latin) latinFreq.set(t, (latinFreq.get(t) ?? 0) + 1);
    }
  }
  return {
    cjkFreq,
    latinFreq,
    maxDocFreq: poolSize >= 8 ? Math.floor(poolSize * 0.35) : Number.MAX_SAFE_INTEGER,
  };
}

function scoreRelatedCandidate(
  self: Diary,
  selfText: string,
  selfTokens: { cjk: Set<string>; latin: Set<string> },
  selfTagSet: ReadonlySet<string>,
  selfClusterMap: ReadonlyMap<string, string>,
  matchedNamesInSelf: readonly { lower: string; name: string }[],
  candidateClusterMap: ReadonlyMap<string, { clusterId: string; title: string }[]>,
  freqs: DocumentFrequencies,
  cand: CandidateEntry,
): AutoRelatedItem | null {
  let score = 0;
  const reasons: string[] = [];

  for (const tag of cand.diary.tags ?? []) {
    if (selfTagSet.has(normalizeTagKey(tag))) {
      score += 4;
      reasons.push(`同标签：${tag}`);
    }
  }

  for (const cl of candidateClusterMap.get(cand.diary.noteId) ?? []) {
    if (selfClusterMap.has(cl.clusterId)) {
      score += 3;
      reasons.push(`同属故事团：${cl.title}`);
    }
  }

  for (const ref of matchedNamesInSelf) {
    if (cand.candTextLower.includes(ref.lower)) {
      score += 4;
      reasons.push(`共同提到：${ref.name}`);
    }
  }

  const overlapCjk = [...selfTokens.cjk].filter(t => (freqs.cjkFreq.get(t) ?? 0) <= freqs.maxDocFreq && cand.tokens.cjk.has(t));
  const overlapLatin = [...selfTokens.latin].filter(t => (freqs.latinFreq.get(t) ?? 0) <= freqs.maxDocFreq && cand.tokens.latin.has(t));
  const overlapCount = overlapCjk.length + overlapLatin.length;
  if (overlapCount >= 2) {
    score += Math.min(6, overlapCount * 1.5);
    const phrases = summarizeMatchedTerms(overlapCjk, overlapLatin, selfText, cand.candText);
    if (phrases.length) reasons.push(`关键词相近：${phrases.slice(0, 3).join('、')}`);
  }

  if (score > 0 && self.projectId && cand.diary.projectId === self.projectId) {
    score += 1;
  }

  if (score < 3 || reasons.length === 0) return null;
  return {
    noteId: cand.diary.noteId,
    title: cand.diary.title,
    ...(cand.diary.untitled ? { untitled: true as const } : {}),
    excerpt: excerptText(cand.diary.body),
    ...(cand.diary.diaryDate ? { diaryDate: cand.diary.diaryDate } : {}),
    ...(cand.diary.projectId ? { projectId: cand.diary.projectId } : {}),
    ...(cand.diary.tags ? { tags: cand.diary.tags } : {}),
    revision: cand.diary.revision,
    href: cand.diary.href,
    score,
    reasons: reasons.slice(0, 6),
  };
}

export function findAutoRelated(
  db: DatabaseSync,
  self: Diary,
  excludedIds: ReadonlySet<string>,
  selfClusterMap: ReadonlyMap<string, string>,
  limit: number,
): AutoRelatedItem[] {
  const selfTagSet = new Set<string>((self.tags ?? []).map(normalizeTagKey));
  const selfText = `${self.untitled ? '' : self.title}\n${self.body}`;
  const selfTokens = extractTokens(selfText);
  const matchedNamesInSelf = loadNamedRefsInSelf(db, selfText.toLowerCase());
  const candidates = loadCandidateDiaries(db, self.noteId, excludedIds);
  const candidateClusterMap = loadCandidateClusterMap(db, candidates.map(c => c.diary.noteId), selfClusterMap.size);
  const freqs = buildDocumentFrequencies(selfTokens, candidates);

  const scored: { item: AutoRelatedItem; recencyIdx: number }[] = [];
  for (const cand of candidates) {
    const item = scoreRelatedCandidate(
      self, selfText, selfTokens, selfTagSet, selfClusterMap, matchedNamesInSelf, candidateClusterMap, freqs, cand,
    );
    if (item) scored.push({ item, recencyIdx: cand.recencyIdx });
  }
  scored.sort((a, b) => b.item.score - a.item.score || a.recencyIdx - b.recencyIdx);
  return scored.slice(0, limit).map(entry => entry.item);
}
