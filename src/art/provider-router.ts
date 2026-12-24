import { asJsonObject, isValidApiKey, readBounded } from '../ai/index.ts';
import {
  ArtServiceError,
  blobPart,
  cleanProviderUrl,
  extractPrimitiveParameters,
  maxImageBytes,
  maxJsonBytes,
  readProviderJson,
  validatedArtImage,
  type ArtImageRequest,
  type ArtImageResult,
  type ArtProviderParameters,
  type ArtRouterProtocol,
  type GptRuntime,
  type StoredArtRouter,
} from './provider-types.ts';

export function gptRuntime(env: NodeJS.ProcessEnv): { runtime?: GptRuntime; message: string } {
  const apiKey = (env.STH_GPT_IMAGE_API_KEY || env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      message: '未配置 GPT Image。设置 STH_GPT_IMAGE_API_KEY（或 OPENAI_API_KEY）后即可生成和编辑图片。',
    };
  }
  if (/[\r\n\0]/.test(apiKey)) return { message: 'GPT Image 密钥格式无效。' };
  try {
    const raw = env.STH_GPT_IMAGE_BASE_URL || env.STH_OPENAI_BASE_URL || 'https://api.openai.com/v1';
    const endpoint = cleanProviderUrl(raw, 'GPT Image 地址');
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
    const model = env.STH_GPT_IMAGE_MODEL?.trim() || 'gpt-image-1';
    const size = env.STH_GPT_IMAGE_SIZE?.trim() || '1024x1024';
    const quality = env.STH_GPT_IMAGE_QUALITY?.trim() || 'auto';
    if (!/^[\w./:-]{1,200}$/.test(model)) return { message: 'GPT Image 模型名格式无效。' };
    if (!/^\d{2,5}x\d{2,5}$/.test(size)) return { message: 'GPT Image 尺寸格式应为宽x高。' };
    return { message: 'GPT Image 已配置。', runtime: { endpoint, apiKey, model, size, quality, protocol: 'images', source: 'env' } };
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'GPT Image 配置无效。' };
  }
}

export function routerGptRuntime(router: StoredArtRouter): { runtime?: GptRuntime; message: string } {
  try {
    const endpoint = cleanProviderUrl(router.baseUrl, '模型路由地址');
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
    const model = router.model.trim();
    const size = router.size?.trim() || '1024x1024';
    const quality = router.quality?.trim() || 'auto';
    const apiKey = router.apiKey?.trim() || '';
    if (!/^[^\s\p{Cc}\p{Surrogate}]{1,200}$/u.test(model)) return { message: '绘图模型名格式无效。' };
    if (!/^\d{2,5}x\d{2,5}$/.test(size)) return { message: '尺寸格式应为宽x高。' };
    if (apiKey && !isValidApiKey(apiKey)) return { message: '模型路由密钥格式无效。' };
    const protocol: ArtRouterProtocol = router.protocol === 'images' || router.protocol === 'chat' ? router.protocol : 'auto';
    return {
      message: `已连接模型路由（${model}）。`,
      runtime: { endpoint, apiKey, model, size, quality, protocol, source: 'router' },
    };
  } catch (error) {
    return { message: error instanceof Error ? error.message : '模型路由配置无效。' };
  }
}

export function describeGptParameters(runtime: GptRuntime, parameters?: Record<string, unknown>): ArtProviderParameters {
  const result = extractPrimitiveParameters(parameters);
  result.model = runtime.model;
  result.size ??= runtime.size;
  result.quality ??= runtime.quality;
  return result;
}

function gptUrl(runtime: GptRuntime, path: string) {
  const base = runtime.endpoint.href.replace(/\/+$/, '');
  return new URL(`${base}/${path}`);
}

function gptHeaders(runtime: GptRuntime): Record<string, string> {
  return runtime.apiKey ? { Authorization: `Bearer ${runtime.apiKey}` } : {};
}

class UnsupportedProtocolError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function decodeImageSource(
  source: string,
  request: typeof fetch,
  signal: AbortSignal,
  label: string,
): Promise<Uint8Array | undefined> {
  const dataMatch = /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(source.trim());
  if (dataMatch) {
    return Buffer.from(dataMatch[1]!.replace(/\s+/g, ''), 'base64');
  }
  const url = URL.parse(source.trim());
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new ArtServiceError('failed', `${label} 返回了无效的图片下载地址。`);
  }
  const download = await request(url, { redirect: 'error', signal });
  if (!download.ok) {
    await download.body?.cancel().catch(() => {});
    throw new ArtServiceError('unknown', `${label} 图片下载失败（HTTP ${download.status}）。`);
  }
  return readBounded(download, maxImageBytes);
}

async function parseGptImage(
  response: Response,
  request: typeof fetch,
  signal: AbortSignal,
  label: string,
  allowProtocolFallback: boolean,
  providerJobId?: string,
) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (allowProtocolFallback && [404, 405, 501].includes(response.status)) {
      throw new UnsupportedProtocolError(response.status);
    }
    if (response.status === 401 || response.status === 403) {
      throw new ArtServiceError('failed', `${label} 连接被拒绝，请检查密钥和模型权限。`);
    }
    if (response.status === 429 || response.status === 402) {
      throw new ArtServiceError('failed', `${label} 额度暂时用完，请稍后重试。`);
    }
    if (response.status === 400 || response.status === 413) {
      throw new ArtServiceError('failed', `${label} 拒绝了本次请求，请检查提示词、尺寸或参考图。`);
    }
    throw new ArtServiceError(response.status >= 500 ? 'unknown' : 'failed', `${label} 返回 HTTP ${response.status}。`);
  }
  const data = await readProviderJson(response, maxJsonBytes);
  const first = Array.isArray(data.data) ? asJsonObject(data.data[0]) : undefined;
  let bytes: Uint8Array | undefined;
  if (typeof first?.b64_json === 'string' && first.b64_json.length > 0) {
    bytes = Buffer.from(first.b64_json, 'base64');
  } else if (typeof first?.url === 'string') {
    bytes = await decodeImageSource(first.url, request, signal, label);
  }
  if (!bytes) throw new ArtServiceError('failed', `${label} 响应中没有图片数据。`);
  const checked = validatedArtImage(bytes);
  return { ...checked, ...(providerJobId ? { providerJobId } : {}) };
}

async function runGptImages(
  runtime: GptRuntime,
  input: ArtImageRequest,
  parameters: ArtProviderParameters,
  size: string,
  quality: string,
  label: string,
  allowProtocolFallback: boolean,
): Promise<ArtImageResult> {
  const headers = gptHeaders(runtime);
  if (input.method === 'edit') {
    if (!input.reference) throw new ArtServiceError('failed', '原图修改缺少参考图片。');
    const form = new FormData();
    form.append('model', runtime.model);
    form.append('prompt', input.prompt);
    form.append('n', '1');
    form.append('size', size);
    form.append('quality', quality);
    const extension = input.reference.contentType === 'image/jpeg' ? 'jpg'
      : input.reference.contentType === 'image/webp' ? 'webp' : 'png';
    form.append('image', new Blob([blobPart(input.reference.bytes)], { type: input.reference.contentType }),
      input.reference.filename || `reference-${input.requestId}.${extension}`);
    const response = await input.request(gptUrl(runtime, 'images/edits'), {
      method: 'POST', headers, body: form, redirect: 'error', signal: input.signal,
    });
    const image = await parseGptImage(response, input.request, input.signal, label, allowProtocolFallback);
    return { ...image, parameters: { ...parameters, size, quality, protocol: 'images' } };
  }
  const response = await input.request(gptUrl(runtime, 'images/generations'), {
    method: 'POST', redirect: 'error', signal: input.signal,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: runtime.model, prompt: input.prompt, n: 1, size, quality }),
  });
  const image = await parseGptImage(response, input.request, input.signal, label, allowProtocolFallback);
  return { ...image, parameters: { ...parameters, size, quality, protocol: 'images' } };
}

async function parseChatImage(
  response: Response,
  request: typeof fetch,
  signal: AbortSignal,
  label: string,
) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      throw new ArtServiceError('failed', `${label} 连接被拒绝，请检查密钥和模型权限。`);
    }
    if (response.status === 429 || response.status === 402) {
      throw new ArtServiceError('failed', `${label} 额度暂时用完，请稍后重试。`);
    }
    if (response.status === 400 || response.status === 413) {
      throw new ArtServiceError('failed', `${label} 拒绝了本次请求，请检查提示词或参考图。`);
    }
    throw new ArtServiceError(response.status >= 500 ? 'unknown' : 'failed', `${label} 返回 HTTP ${response.status}。`);
  }
  const data = await readProviderJson(response, maxJsonBytes);
  const choice = asJsonObject(Array.isArray(data.choices) ? data.choices[0] : undefined);
  const message = asJsonObject(choice?.message);
  let bytes: Uint8Array | undefined;

  if (Array.isArray(message?.images)) {
    for (const rawItem of message.images) {
      const item = asJsonObject(rawItem);
      const imageUrl = asJsonObject(item?.image_url);
      if (typeof imageUrl?.url === 'string' && imageUrl.url) {
        bytes = await decodeImageSource(imageUrl.url, request, signal, label);
        break;
      }
      if (typeof item?.url === 'string' && item.url) {
        bytes = await decodeImageSource(item.url, request, signal, label);
        break;
      }
      if (typeof item?.b64_json === 'string' && item.b64_json) {
        bytes = Buffer.from(item.b64_json, 'base64');
        break;
      }
    }
  }

  if (!bytes && Array.isArray(message?.content)) {
    for (const rawPart of message.content) {
      const part = asJsonObject(rawPart);
      if (part?.type === 'image_url') {
        const imageUrl = asJsonObject(part.image_url);
        if (typeof imageUrl?.url === 'string' && imageUrl.url) {
          bytes = await decodeImageSource(imageUrl.url, request, signal, label);
          break;
        }
      }
      if (part?.type === 'image') {
        const source = asJsonObject(part.source);
        if (typeof source?.data === 'string' && source.data) {
          bytes = Buffer.from(source.data, 'base64');
          break;
        }
        if (typeof part.b64_json === 'string' && part.b64_json) {
          bytes = Buffer.from(part.b64_json, 'base64');
          break;
        }
      }
    }
  }

  if (!bytes && typeof message?.content === 'string') {
    const dataUri = /data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)/i.exec(message.content);
    if (dataUri) {
      bytes = Buffer.from(dataUri[1]!, 'base64');
    } else {
      const mdImage = /!\[[^\]]*]\((https?:\/\/[^\s)]+)\)/i.exec(message.content);
      if (mdImage) bytes = await decodeImageSource(mdImage[1]!, request, signal, label);
    }
  }

  if (!bytes) throw new ArtServiceError('failed', `${label} 的 Chat 响应中没有找到图片数据。`);
  return validatedArtImage(bytes);
}

async function runGptChat(
  runtime: GptRuntime,
  input: ArtImageRequest,
  parameters: ArtProviderParameters,
  size: string,
  quality: string,
  label: string,
): Promise<ArtImageResult> {
  const headers = { ...gptHeaders(runtime), 'Content-Type': 'application/json' };
  const messages = input.method === 'edit' && input.reference
    ? [{
        role: 'user',
        content: [
          { type: 'text', text: input.prompt },
          {
            type: 'image_url',
            image_url: {
              url: `data:${input.reference.contentType};base64,${Buffer.from(input.reference.bytes).toString('base64')}`,
            },
          },
        ],
      }]
    : [{ role: 'user', content: input.prompt }];
  if (input.method === 'edit' && !input.reference) {
    throw new ArtServiceError('failed', '原图修改缺少参考图片。');
  }
  const response = await input.request(gptUrl(runtime, 'chat/completions'), {
    method: 'POST', redirect: 'error', signal: input.signal, headers,
    body: JSON.stringify({ model: runtime.model, stream: false, messages }),
  });
  const image = await parseChatImage(response, input.request, input.signal, label);
  return { ...image, parameters: { ...parameters, size, quality, protocol: 'chat' } };
}

export async function runGpt(runtime: GptRuntime, input: ArtImageRequest): Promise<ArtImageResult> {
  if (input.parameters?.model && input.parameters.model !== runtime.model) {
    throw new ArtServiceError('failed', '排队期间绘图模型已更改，请确认当前设置后重新生成。');
  }
  const label = runtime.source === 'router' ? '模型路由' : 'GPT Image';
  const parameters = describeGptParameters(runtime, input.parameters);
  const size = typeof input.parameters?.size === 'string' ? input.parameters.size : runtime.size;
  const quality = typeof input.parameters?.quality === 'string' ? input.parameters.quality : runtime.quality;
  if (runtime.protocol === 'chat') {
    return runGptChat(runtime, input, parameters, size, quality, label);
  }
  if (runtime.protocol === 'images') {
    return runGptImages(runtime, input, parameters, size, quality, label, false);
  }
  try {
    return await runGptImages(runtime, input, parameters, size, quality, label, true);
  } catch (error) {
    if (error instanceof UnsupportedProtocolError) {
      return runGptChat(runtime, input, parameters, size, quality, label);
    }
    throw error;
  }
}
