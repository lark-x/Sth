import { asJsonObject, parseHttpBaseUrl, readBounded } from '../ai/index.ts';

export type ArtServiceId = 'comfyui' | 'gpt-image';
export type ArtRouterProtocol = 'auto' | 'images' | 'chat';
export type StoredArtRouter = {
  baseUrl: string;
  model: string;
  protocol: ArtRouterProtocol;
  size: string;
  quality: string;
  apiKey?: string;
};
export type ArtMethod = 'generate' | 'edit' | 'redraw';
export type ArtCapabilities = { generate: boolean; edit: boolean; redraw: boolean; multi: boolean };
export type ArtServiceInfo = {
  id: ArtServiceId;
  label: string;
  available: boolean;
  capabilities: ArtCapabilities;
  message: string;
};
export type ArtProviderParameters = Record<string, string | number | boolean>;
export type ArtReferenceImage = { bytes: Uint8Array; contentType: string; filename?: string };
export type ArtImageRequest = {
  requestId: string;
  method: ArtMethod;
  prompt: string;
  reference?: ArtReferenceImage;
  parameters?: Record<string, unknown>;
  signal: AbortSignal;
  request: typeof fetch;
};
export type ArtImageResult = {
  bytes: Uint8Array;
  contentType: string;
  providerJobId?: string;
  parameters: ArtProviderParameters;
};

export class ArtServiceError extends Error {
  readonly state: 'failed' | 'unknown' | 'unsupported';
  constructor(state: ArtServiceError['state'], message: string) {
    super(message);
    this.state = state;
    this.name = 'ArtServiceError';
  }
}

export type JsonObject = Record<string, unknown>;
export type WorkflowNode = { class_type: string; inputs: JsonObject };
export type WorkflowGraph = Record<string, WorkflowNode>;

export type ComfyRuntime = {
  endpoint: URL;
  workflow: WorkflowGraph;
  editWorkflow?: WorkflowGraph;
  promptNode: string;
  outputNode: string;
  imageNode?: string;
  imageInput: string;
  timeoutMs: number;
  pollMs: number;
  workflowSha256: string;
  editWorkflowSha256?: string;
};

export type GptRuntime = {
  endpoint: URL;
  apiKey: string;
  model: string;
  size: string;
  quality: string;
  protocol: ArtRouterProtocol;
  source: 'router' | 'env';
};

export type ArtRuntime = {
  services: ArtServiceInfo[];
  comfy?: ComfyRuntime;
  gpt?: GptRuntime;
  describe(service: ArtServiceId, parameters?: Record<string, unknown>): ArtProviderParameters;
};

export const maxImageBytes = 8 * 1024 * 1024;
export const maxJsonBytes = 32 * 1024 * 1024;

export function blobPart(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function cleanProviderUrl(raw: string, label: string): URL {
  const url = parseHttpBaseUrl(raw);
  if (!url) {
    throw new Error(`${label} 必须是 HTTP(S) 地址，且不能包含凭据、查询参数或片段。`);
  }
  return url;
}

export function envInt(value: string | undefined, fallback: number, min: number, max: number) {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error('Aborted'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function readProviderJson(response: Response, limit = 4 * 1024 * 1024): Promise<JsonObject> {
  const bytes = await readBounded(response, limit);
  const parsed = asJsonObject(JSON.parse(Buffer.from(bytes).toString('utf8')));
  if (!parsed) throw new Error('服务响应不是 JSON 对象。');
  return parsed;
}

export function extractPrimitiveParameters(parameters: Record<string, unknown> = {}): ArtProviderParameters {
  const result: ArtProviderParameters = {};
  for (const [key, value] of Object.entries(parameters)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') result[key] = value;
  }
  return result;
}

function detectImageType(bytes: Uint8Array): string | undefined {
  const prefix = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (prefix.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (prefix.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) return 'image/gif';
  if (prefix.startsWith('RIFF') && prefix.endsWith('WEBP')) return 'image/webp';
  return undefined;
}

export function validatedArtImage(bytes: Uint8Array): { bytes: Uint8Array; contentType: string } {
  if (!bytes.length || bytes.byteLength > maxImageBytes) {
    throw new ArtServiceError('failed', '生成图片为空或超过 8 MiB 的存储上限。');
  }
  const contentType = detectImageType(bytes);
  if (!contentType) throw new ArtServiceError('failed', '绘图服务没有返回受支持的 PNG、JPEG、GIF 或 WebP 图片。');
  return { bytes, contentType };
}
