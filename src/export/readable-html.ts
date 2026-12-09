import type { Block, ReadableDocument } from './readable-model.ts';

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
// Offline links deliberately allow only generated local anchors, never network/file/javascript URLs.
export const safeOfflineHref = (value: string) => /^#s-[a-f0-9]{24}$/.test(value) ? value : undefined;
const paragraphs = (value: string) => value.replace(/\r\n?/g, '\n').split(/\n\n/).map(part => `<p>${escapeHtml(part).replaceAll('\n', '<br>')}</p>`).join('\n');
const css = `:root{color-scheme:light;--paper:#fcfbf8;--side:#f3f2ee;--ink:#1f1e1c;--muted:#57554f;--line:#e8e6e0}
*{box-sizing:border-box}html{background:var(--side);color:var(--ink);font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif}
body{margin:0 auto;max-width:52rem;padding:3rem 2rem;background:var(--paper);font-size:17px;line-height:1.9;overflow-wrap:anywhere}
header{padding:2rem 0;border-bottom:1px solid var(--line)}h1{font-size:2rem;line-height:1.4}h2{font-size:1.5rem}h3{font-size:1.2rem}h4{font-size:1.05rem}h2,h3,h4{margin:2.5em 0 1em;line-height:1.5;break-after:avoid}
p{white-space:pre-wrap;margin:0 0 1.1em;min-height:1em;orphans:3;widows:3}section{max-width:36em;margin:auto}a{color:inherit;text-underline-offset:.2em}a:focus-visible{outline:2px solid var(--muted);outline-offset:3px}
nav{padding:1.5rem 0;border-bottom:1px solid var(--line)}nav ul{padding-left:1.4em}nav li{margin:.3em 0}.sub{margin-left:1em}.deep{margin-left:2em}
.meta,.citation,.media{color:var(--muted);font-size:.875rem}blockquote{margin:1.5em 0;padding:1.2em;background:var(--side);border:1px solid var(--line)}.media{padding:1em;border:1px dashed var(--muted);white-space:pre-wrap}
table{width:100%;border-collapse:collapse;margin:1.5em 0;font-size:.875rem;table-layout:fixed}th,td{border:1px solid var(--line);text-align:left;padding:.6em;vertical-align:top;white-space:pre-wrap}th{background:var(--side)}thead{display:table-header-group}tr{break-inside:avoid}hr{border:0;text-align:center;margin:2.5em 0}hr:after{content:"• • •";letter-spacing:1em;color:var(--muted)}
@media(max-width:40rem){body{padding:1.5rem 1rem}h1{font-size:1.7rem}}
@page{size:auto;margin:20mm 18mm 22mm}
@media print{html,body{background:white;color:black}body{max-width:none;padding:0;font-size:11pt}header{break-after:page}nav{break-after:page}section{max-width:none}.chapter{break-before:page}h1,h2,h3,h4{break-after:avoid-page}blockquote,.media{background:transparent}a{text-decoration:none}table{font-size:9pt}p{orphans:3;widows:3}}
`;
function block(value: Block): string {
  switch (value.type) {
    case 'text': return paragraphs(value.text);
    case 'divider': return '<hr>';
    case 'media': return `<p class="media" data-asset-id="${escapeHtml(value.assetId)}" data-kind="${value.kind}">${escapeHtml(`${value.kind === 'image' ? '图片' : '音频'}：${value.name ?? value.assetId}（${value.assetId}）· 本次未包含文件`)}</p>`;
    case 'quote': {
      const href = safeOfflineHref('#' + value.targetAnchor);
      const citation = href ? `<a href="${escapeHtml(href)}">${escapeHtml(value.citation)}</a>` : escapeHtml(value.citation);
      return `<blockquote>${paragraphs(value.text)}<footer class="citation">${citation}</footer></blockquote>`;
    }
    case 'table': return `<table><thead><tr>${value.headers.map(cell => `<th scope="col">${escapeHtml(cell)}</th>`).join('')}</tr></thead><tbody>${value.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
}
export function renderHtml(doc: ReadableDocument): string {
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(doc.title)}</title><style>${css}</style></head>
<body><header><h1>${escapeHtml(doc.title)}</h1>${doc.metadata.map(value => `<p class="meta">${escapeHtml(value)}</p>`).join('\n')}</header>
<nav aria-label="目录"><h2>目录</h2><ul>${doc.sections.map(part => `<li class="${part.level > 3 ? 'deep' : part.level > 2 ? 'sub' : ''}"><a href="${safeOfflineHref('#' + part.anchor) ?? '#'}">${escapeHtml(part.title)}</a></li>`).join('\n')}</ul></nav>
<main>${doc.sections.map(part => `<section id="${escapeHtml(part.anchor)}"${part.chapter ? ' class="chapter"' : ''}><h${part.level}>${escapeHtml(part.title)}</h${part.level}>\n${part.blocks.map(block).join('\n')}</section>`).join('\n')}</main></body></html>\n`.replace(/\r\n?/g, '\n');
}
