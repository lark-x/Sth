import { maxAssetBytes } from '../assets/index.ts';
import { OperationError } from '../core/operations.ts';
import type { StudioConfig } from './llm.ts';
import type { StudioImageGenerator } from './tools.ts';

const imageError = () => new OperationError(502, 'studio_image_failed',
  '生图模型暂未返回有效图片（请在模型网关中为 group/image 绑定生图模型，或直接在右侧画布拖入本地参考图）。');
function contentType(bytes: Buffer) {
  const prefix = bytes.toString('latin1', 0, 12);
  if (prefix.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (prefix.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && prefix.startsWith('RIFF') && prefix.slice(8) === 'WEBP') return 'image/webp';
  throw imageError();
}
async function limitedBytes(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw imageError();
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) return Buffer.concat(parts);
      size += part.value.length;
      if (size > limit) throw imageError();
      parts.push(part.value);
    }
  } finally {
    try { await reader.cancel(); } catch { /* Network teardown may have already closed the body. */ }
    reader.releaseLock();
  }
}
export function createStudioImageGenerator(config: StudioConfig): StudioImageGenerator {
  return async (req, signal) => {
    try {
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
      const headers = { Authorization: `Bearer ${config.apiKey}` };
      let response: Response | undefined;
      if (req.referenceAssets?.length) {
        const form = new FormData();
        form.set('model', config.imageModel); form.set('prompt', req.prompt);
        form.set('n', '1'); form.set('response_format', 'b64_json');
        if (req.size) form.set('size', req.size);
        for (const asset of req.referenceAssets) {
          form.append('image', new Blob([new Uint8Array(asset.bytes)], { type: asset.contentType }), asset.assetId);
        }
        response = await fetch(`${config.baseUrl}/images/edits`, { method: 'POST', headers, body: form, signal: requestSignal });
        if ([404, 405, 501].includes(response.status)) { await response.body?.cancel(); response = undefined; }
      }
      response ??= await fetch(`${config.baseUrl}/images/generations`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, signal: requestSignal,
        body: JSON.stringify({ model: config.imageModel, prompt: req.prompt, n: 1, response_format: 'b64_json', ...(req.size ? { size: req.size } : {}) }),
      });
      const payload = JSON.parse((await limitedBytes(response, 4 * Math.ceil(maxAssetBytes / 3) + 1024 * 1024)).toString('utf8'));
      const image = payload?.data?.[0];
      let bytes: Buffer;
      if (typeof image?.b64_json === 'string') {
        bytes = Buffer.from(image.b64_json, 'base64');
        if (bytes.toString('base64') !== image.b64_json) throw imageError();
      } else if (typeof image?.url === 'string') {
        const url = new URL(image.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw imageError();
        // Asset URLs may belong to a CDN: never forward the gateway credential.
        bytes = await limitedBytes(await fetch(url, { signal: requestSignal }), maxAssetBytes);
      } else throw imageError();
      if (!bytes.length || bytes.length > maxAssetBytes) throw imageError();
      return { bytes, contentType: contentType(bytes), ...(typeof image.revised_prompt === 'string' ? { revisedPrompt: image.revised_prompt } : {}) };
    } catch {
      signal.throwIfAborted();
      throw imageError();
    }
  };
}
