import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { serializeJson } from '../core/json.ts';
import { collectBook } from './readable-book.ts';
import { collectDocument } from './readable-document.ts';
import { collectManuscript } from './readable-manuscript.ts';
import { renderHtml } from './readable-html.ts';
import { renderMarkdown } from './readable-markdown.ts';
import { maxReadableBytes, normalizeReadableOptions, safeFilename, section, sha256, templateVersion, text, type PreparedReadable } from './readable-model.ts';

/** Synchronous snapshot: no network, promises or binary asset reads while holding a transaction. */
export function buildReadable(db: DatabaseSync, input: unknown) {
  const options = normalizeReadableOptions(input);
  const ownsTransaction = !db.isTransaction;
  if (ownsTransaction) db.exec('BEGIN');
  try {
    const doc = options.target === 'document' ? collectDocument(db, options)
      : options.preset === 'manuscript' ? collectManuscript(db, options.projectId) : collectBook(db, options.projectId);
    if (options.target === 'project' && options.includeMissingList && doc.missing.length) {
      section(doc, 'missing', '未采用场景清单', 2, doc.missing.map(item => text(item.message)));
    }
    const fingerprint = sha256(serializeJson({ templateVersion, options, doc }, true));
    const identity = options.target === 'project' ? `project:${options.projectId}:${options.preset}` : `${options.kind}:${options.id}`;
    const prepared: PreparedReadable = { options, title: doc.title, filename: safeFilename(doc.title, identity, options.format), fingerprint, templateVersion,
      counts: doc.counts, missing: doc.missing, attachments: doc.attachments, attachmentNotice: '图片与音频本次未包含文件，以名称或稳定 ID 提供文字说明。' };
    if (ownsTransaction) db.exec('COMMIT');
    return { doc, options, prepared };
  } catch (error) { if (ownsTransaction && db.isTransaction) db.exec('ROLLBACK'); throw error; }
}
export function renderReadable(snapshot: ReturnType<typeof buildReadable>, expected?: string): Buffer {
  if (expected !== undefined && expected !== snapshot.prepared.fingerprint) {
    throw new OperationError(409, 'readable_changed', '内容已更新，请刷新导出预览后重新下载。');
  }
  const bytes = Buffer.from(snapshot.options.format === 'md' ? renderMarkdown(snapshot.doc) : renderHtml(snapshot.doc), 'utf8');
  if (bytes.byteLength > maxReadableBytes) throw new OperationError(413, 'readable_too_large', '导出超过 32 MiB，请按单篇导出。');
  return bytes;
}
