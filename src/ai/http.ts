export function asJsonObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

export function parseHttpBaseUrl(raw: string): URL | undefined {
  const trimmed = raw.trim();
  if (!trimmed || /[?#]/.test(trimmed)) return undefined;
  const url = URL.parse(trimmed);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return undefined;
  }
  return url;
}

export function normalizeBaseUrl(raw: string): string | undefined {
  const url = parseHttpBaseUrl(raw);
  return url ? url.href.replace(/\/+$/, '') : undefined;
}

export function isValidApiKey(key: string): boolean {
  return /^[\x21-\x7e]+$/.test(key);
}

export async function readBounded(response: Response, limit: number): Promise<Buffer> {
  const length = Number(response.headers.get('content-length'));
  if (!response.body) throw new Error('Empty response');
  if (length > limit) {
    await response.body.cancel();
    throw new Error('Response exceeds size limit');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error('Response exceeds size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readModelJson(response: Response, limit = 1_000_000): Promise<unknown> {
  if (!response.body) throw new SyntaxError('Provider returned an empty body.');
  let bytes: Buffer;
  try {
    bytes = await readBounded(response, limit);
  } catch (error) {
    if (error instanceof Error && error.message === 'Response exceeds size limit') {
      throw new SyntaxError(`Provider response exceeded ${limit.toLocaleString('en-US')} bytes.`);
    }
    throw error;
  }
  return JSON.parse(bytes.toString('utf8'));
}
