import type { DatabaseSync } from 'node:sqlite';
import { readDiary } from '../library/storage.ts';
import { readJudgment } from '../sources/judgments.ts';
import { readSource } from '../sources/storage.ts';
import { readSourcePins } from '../sources/pins.ts';
import type { SourcePin } from '../sources/contracts.ts';
import { readDraft } from '../story/storage.ts';
import { document, section, text, type Block, type ReadableDocument, type ReadableOptions } from './readable-model.ts';

export function sourceQuote(db: DatabaseSync, pin: SourcePin, direction = '来源摘录'): Block {
  const source = readSource(db, pin.sourceId, pin.revision);
  // Slice the original revision in UTF-16 code units BEFORE either renderer escapes it.
  const excerpt = pin.range ? source.body.slice(pin.range.start, pin.range.end) : pin.excerpt;
  return { type: 'quote', text: excerpt, citation: `${direction} · ${source.title} · 修订 ${source.revision} · ${source.sourceId}` };
}
export function collectDocument(db: DatabaseSync, options: Extract<ReadableOptions, { target: 'document' }>): ReadableDocument {
  const { kind, id, revision } = options;
  const item = kind === 'draft' ? readDraft(db, id, revision) : kind === 'diary' ? readDiary(db, id, revision)
    : kind === 'source' ? readSource(db, id, revision) : readJudgment(db, id, revision);
  const doc = document(item.title);
  doc.versions.push(`${kind}:${id}:${item.revision}`);
  doc.metadata.push(`修订 ${item.revision}`, `${kind}:${id}`);
  if ('diaryDate' in item && item.diaryDate) doc.metadata.push(item.diaryDate);
  if ('origin' in item && item.origin) doc.metadata.push(`出处：${item.origin}`);
  if ('scope' in item && item.scope) doc.metadata.push(`适用范围：${item.scope}`);
  section(doc, `${kind}:${id}`, '正文', 2, [text('body' in item ? item.body : item.statement)]);
  const quotes: Block[] = [];
  if (kind === 'draft' || kind === 'diary') for (const pin of readSourcePins(db, { kind, id, revision: item.revision })) quotes.push(sourceQuote(db, pin));
  if ('evidence' in item) for (const evidence of item.evidence) quotes.push(sourceQuote(db, evidence.pin, evidence.stance === 'support' ? '支持依据' : '反证依据'));
  if (quotes.length) section(doc, 'sources', '来源与摘录', 2, quotes);
  doc.counts.documents = 1;
  return doc;
}
