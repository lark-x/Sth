import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { readAssetMetadata, readAssetRange } from '../assets/index.ts';
import { readMediaBinary, readMediaContentInfo } from '../jobs/index.ts';
import { matchesIfNoneMatch } from './utils.ts';

export const IMMUTABLE_PRIVATE_CACHE = 'private, max-age=31536000, immutable';

export function serveAsset(db: DatabaseSync, assetId: string, req: IncomingMessage, res: ServerResponse) {
  const { contentType, byteLength, sha256 } = readAssetMetadata(db, assetId);
  const etag = `"${sha256}"`;
  res.setHeader('Cache-Control', IMMUTABLE_PRIVATE_CACHE);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', etag);
  res.setHeader('Content-Type', contentType);
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304);
    return res.end();
  }
  let start = 0;
  let end = byteLength - 1;
  const requestedRange = req.headers.range;
  if (requestedRange) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(requestedRange);
    if (match && (match[1] || match[2])) {
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else start = Math.max(0, byteLength - Number(match[2]));
    } else start = byteLength;
    if (start > end || start >= byteLength) {
      res.writeHead(416, { 'Content-Range': `bytes */${byteLength}` });
      return res.end();
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${byteLength}`);
  }
  const length = end - start + 1;
  const bytes = req.method === 'HEAD' ? undefined : readAssetRange(db, assetId, start, length);
  res.writeHead(requestedRange ? 206 : 200, { 'Content-Length': length });
  res.end(bytes);
}

export function serveMedia(db: DatabaseSync, mediaId: string, req: IncomingMessage, res: ServerResponse) {
  const info = readMediaContentInfo(db, mediaId);
  const etag = `"${info.sha256}"`;
  res.setHeader('Cache-Control', IMMUTABLE_PRIVATE_CACHE);
  res.setHeader('ETag', etag);
  res.setHeader('Content-Type', info.contentType);
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304);
    return res.end();
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Length': info.byteLength });
    return res.end();
  }
  const image = readMediaBinary(db, mediaId);
  res.writeHead(200, { 'Content-Length': image.byteLength });
  return res.end(image.bytes);
}
