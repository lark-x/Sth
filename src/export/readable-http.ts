import type { ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError } from '../core/index.ts';
import { attachmentDisposition } from './readable-model.ts';
import { buildReadable, renderReadable } from './readable.ts';

export function serveReadable(db: DatabaseSync, url: URL, res: ServerResponse) {
  const project = /^\/api\/web\/exports\/project\/([^/]+)$/.exec(url.pathname);
  const single = /^\/api\/web\/exports\/document\/(draft|diary|source|judgment)\/([^/]+)$/.exec(url.pathname);
  const invalid = () => { throw new OperationError(400, 'readable_invalid_options', '导出地址或选项无效。'); };
  if (!project && !single) return invalid();
  const allowed = new Set(project ? ['preset', 'format', 'includeMissingList', 'expected'] : ['revision', 'format', 'expected']);
  for (const name of url.searchParams.keys()) if (!allowed.has(name) || url.searchParams.getAll(name).length !== 1) invalid();
  const param = (name: string) => url.searchParams.get(name) ?? undefined;
  const expected = param('expected');
  if (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected)) invalid();
  const revision = param('revision'), missing = param('includeMissingList');
  if (revision !== undefined && (!/^[1-9]\d*$/.test(revision) || !Number.isSafeInteger(Number(revision)))) invalid();
  if (missing !== undefined && missing !== '0' && missing !== '1') invalid();
  let id: string;
  try { id = decodeURIComponent(project ? project[1] : single![2]); } catch { return invalid(); }
  const snapshot = buildReadable(db, project
    ? { target: 'project', projectId: id, ...(param('preset') !== undefined ? { preset: param('preset') } : {}),
      ...(param('format') !== undefined ? { format: param('format') } : {}), ...(missing !== undefined ? { includeMissingList: missing === '1' } : {}) }
    : { target: 'document', kind: single![1], id, ...(revision !== undefined ? { revision: Number(revision) } : {}),
      ...(param('format') !== undefined ? { format: param('format') } : {}) });
  // Fully render and size-check before headers; no JSON can be appended to a partial download.
  const bytes = renderReadable(snapshot, expected);
  res.writeHead(200, { 'Content-Type': snapshot.options.format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8',
    'Content-Disposition': attachmentDisposition(snapshot.prepared.filename), 'Content-Length': bytes.byteLength });
  res.end(bytes);
}
