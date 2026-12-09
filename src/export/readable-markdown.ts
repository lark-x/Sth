import type { Block, ReadableDocument } from './readable-model.ts';

/** Escape author's plain text, never the markup emitted by this renderer. */
export function escapeMarkdownInline(value: string): string {
  return value.replace(/\\(?=[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]|$)/gm, '\\\\')
    .replace(/[*`[|<]/g, '\\$&')
    .replace(/&(?=(?:#[xX][0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);)/g, '\\&')
    .replace(/~~/g, '\\~\\~')
    .replace(/_+/g, (match, offset: number, original: string) => {
      const before = original[offset - 1] ?? '', after = original[offset + match.length] ?? '';
      return /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after) ? match : match.replaceAll('_', '\\_');
    });
}
function line(value: string): string {
  const escaped = escapeMarkdownInline(value);
  // Entity-encode indentation to stop indented code blocks, without deleting indentation.
  if (/^(?: {4}| {0,3}\t)/.test(value)) return escaped.replace(/^[ \t]+/, indent => indent.replace(/ /g, '&#32;').replace(/\t/g, '&#9;'));
  return escaped.replace(/^( {0,3})(#{1,6})(?=\s|$)/, '$1\\$2')
    .replace(/^( {0,3})([>+\-])(?=\s|$)/, '$1\\$2')
    .replace(/^( {0,3})(\d{1,9})([.)])(?=\s|$)/, '$1$2\\$3')
    .replace(/^( {0,3})([-=])(?=[-= \t]*$)/, '$1\\$2');
}
export function markdownText(value: string): string {
  return value.replace(/\r\n?/g, '\n').split('\n').map((value, index, lines) => line(value)
    + (value.length && index < lines.length - 1 && lines[index + 1].length ? '  ' : '')).join('\n');
}
const heading = (value: string) => escapeMarkdownInline(value.replace(/[\r\n]+/g, ' ')).replace(/(?<=\s|^)#+(?=\s*$)/g, hashes => hashes.replaceAll('#', '\\#'));
const linkLabel = (value: string) => heading(value).replaceAll(']', '\\]');
function block(value: Block): string {
  switch (value.type) {
    case 'text': return markdownText(value.text);
    case 'divider': return '* * *';
    case 'media': return markdownText(`${value.kind === 'image' ? '图片' : '音频'}：${value.name ?? value.assetId}（${value.assetId}）· 本次未包含文件`);
    case 'quote': return markdownText(value.text).split('\n').map(line => '> ' + line).join('\n') + '\n>\n> '
      + (value.targetAnchor ? `[${linkLabel(value.citation)}](#${value.targetAnchor})` : heading(value.citation));
    case 'table': {
      const cell = (value: string) => escapeMarkdownInline(value.replace(/\r\n?/g, '\n')).replaceAll('\n', '<br>');
      return ['| ' + value.headers.map(cell).join(' | ') + ' |', '| ' + value.headers.map(() => '---').join(' | ') + ' |',
        ...value.rows.map(row => '| ' + row.map(cell).join(' | ') + ' |')].join('\n');
    }
  }
}
export function renderMarkdown(doc: ReadableDocument): string {
  return [`# ${heading(doc.title)}`, ...doc.metadata.map(markdownText), '## 目录',
    doc.sections.map(part => `${'  '.repeat(Math.max(0, part.level - 2))}- [${linkLabel(part.title)}](#${part.anchor})`).join('\n'),
    ...doc.sections.flatMap(part => [`<a id="${part.anchor}"></a>\n\n${'#'.repeat(part.level)} ${heading(part.title)}`, ...part.blocks.map(block)]),
  ].join('\n\n').replace(/\r\n?/g, '\n') + '\n';
}
