import assert from 'node:assert/strict';
import { test } from 'node:test';
import { excerptText, extractTokens, summarizeMatchedTerms } from '../src/library/record-studio-related.ts';

test('excerptText collapses whitespace and truncates cleanly with ellipsis', () => {
  assert.equal(excerptText('  雨后\n  的   渡口  '), '雨后 的 渡口');
  assert.equal(excerptText('一二三四五六', 4), '一二三四…');
  assert.equal(excerptText('一二三四', 4), '一二三四');
});

test('extractTokens skips stop bigrams and short latin tokens', () => {
  const tokens = extractTokens('但是我们来到雾港码头，seeing the old Lantern near the pier.');
  assert.equal(tokens.cjk.has('但是'), false);
  assert.equal(tokens.cjk.has('我们'), false);
  assert.equal(tokens.cjk.has('雾港'), true);
  assert.equal(tokens.cjk.has('码头'), true);
  assert.equal(tokens.latin.has('the'), false);
  assert.equal(tokens.latin.has('lantern'), true);
  assert.equal(tokens.latin.has('pier'), true);
});

test('summarizeMatchedTerms merges overlapping CJK bigrams shared by both texts', () => {
  const selfText = '雾港旧灯塔在雨夜亮起';
  const candText = '他记得雾港旧灯塔的钟声';
  const phrases = summarizeMatchedTerms(['雾港', '港旧', '旧灯', '灯塔'], ['lighthouse'], selfText, candText);
  assert.deepEqual(phrases, ['雾港旧灯塔', 'lighthouse']);
});
