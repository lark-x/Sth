import { readBounded } from '../jobs/provider.ts';
import { createHash, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';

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

type JsonObject = Record<string, unknown>;
type WorkflowNode = { class_type: string; inputs: JsonObject };
type WorkflowGraph = Record<string, WorkflowNode>;

type ComfyRuntime = {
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

type GptRuntime = {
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

const maxImageBytes = 8 * 1024 * 1024;
const maxJsonBytes = 32 * 1024 * 1024;

function blobPart(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function object(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonObject : undefined;
}

function cleanUrl(raw: string, label: string): URL {
  const url = URL.parse(raw.trim());
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} 必须是 HTTP(S) 地址，且不能包含凭据、查询参数或片段。`);
  }
  return url;
}

function envInt(value: string | undefined, fallback: number, min: number, max: number) {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function readWorkflow(file: string): WorkflowGraph {
  const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const graph = object(parsed);
  if (!graph) throw new Error('工作流文件必须是 ComfyUI API 格式的 JSON 对象。');
  const result: WorkflowGraph = {};
  for (const [id, value] of Object.entries(graph)) {
    const node = object(value);
    const inputs = object(node?.inputs);
    if (typeof node?.class_type !== 'string' || !inputs) {
      throw new Error('工作流文件包含无效的 ComfyUI 节点。');
    }
    if (typeof inputs.batch_size === 'number' && inputs.batch_size !== 1) {
      throw new Error('ComfyUI 工作流必须每次只生成一张图片；候选数量由 Sth 的队列逐张处理。');
    }
    result[id] = { class_type: node.class_type, inputs };
  }
  return result;
}

function validateWorkflow(graph: WorkflowGraph, promptNode: string, outputNode: string) {
  if (typeof graph[promptNode]?.inputs.text !== 'string') {
    throw new Error('提示词节点必须是带文本输入的 ComfyUI API 节点。');
  }
  const outputs = Object.entries(graph).filter(([, node]) => ['SaveImage', 'PreviewImage'].includes(node.class_type));
  if (outputs.length !== 1 || outputs[0][0] !== outputNode) {
    throw new Error('输出节点必须是工作流中唯一的 SaveImage 或 PreviewImage 节点。');
  }
}

function comfyRuntime(env: NodeJS.ProcessEnv): { runtime?: ComfyRuntime; message: string } {
  const rawUrl = env.STH_COMFY_URL?.trim();
  const file = env.STH_COMFY_WORKFLOW?.trim();
  const promptNode = env.STH_COMFY_PROMPT_NODE?.trim();
  const outputNode = env.STH_COMFY_OUTPUT_NODE?.trim();
  if (!rawUrl && !file && !promptNode && !outputNode) {
    return {
      message: '未配置 ComfyUI。设置 STH_COMFY_URL、STH_COMFY_WORKFLOW、STH_COMFY_PROMPT_NODE 和 STH_COMFY_OUTPUT_NODE。',
    };
  }
  if (!rawUrl || !file || !promptNode || !outputNode) {
    return { message: 'ComfyUI 配置不完整，需要同时设置地址、工作流文件、提示词节点和输出节点。' };
  }
  try {
    const endpoint = cleanUrl(rawUrl, 'STH_COMFY_URL');
    endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, '')}/`;
    const workflow = readWorkflow(file);
    validateWorkflow(workflow, promptNode, outputNode);
    const editFile = env.STH_COMFY_EDIT_WORKFLOW?.trim();
    const imageNode = env.STH_COMFY_IMAGE_NODE?.trim();
    let editWorkflow: WorkflowGraph | undefined;
    let editMessage = '';
    if (editFile || imageNode) {
      if (!editFile || !imageNode) {
        editMessage = 'ComfyUI 改图配置不完整，需要同时设置 STH_COMFY_EDIT_WORKFLOW 和 STH_COMFY_IMAGE_NODE。';
      } else {
        try {
          editWorkflow = readWorkflow(editFile);
          validateWorkflow(editWorkflow, promptNode, outputNode);
          const input = env.STH_COMFY_IMAGE_INPUT?.trim() || 'image';
          if (!object(editWorkflow[imageNode]?.inputs) || typeof editWorkflow[imageNode]?.inputs[input] !== 'string') {
            throw new Error('图片节点必须包含可替换的图片文件名输入。');
          }
        } catch {
          editWorkflow = undefined;
          editMessage = 'ComfyUI 改图工作流无法读取或校验失败。';
        }
      }
    } else {
      editMessage = '未配置 ComfyUI 改图工作流，原图修改需切换到支持编辑的服务。';
    }
    const template = JSON.stringify(workflow);
    return {
      message: editMessage || 'ComfyUI 已配置。',
      runtime: {
        endpoint,
        workflow,
        ...(editWorkflow ? { editWorkflow } : {}),
        promptNode,
        outputNode,
        ...(imageNode ? { imageNode } : {}),
        imageInput: env.STH_COMFY_IMAGE_INPUT?.trim() || 'image',
        timeoutMs: envInt(env.STH_ART_IMAGE_TIMEOUT_MS, 180_000, 5_000, 900_000),
        pollMs: envInt(env.STH_ART_POLL_MS, 1_000, 100, 10_000),
        workflowSha256: createHash('sha256').update(template).digest('hex'),
        ...(editWorkflow ? {
          editWorkflowSha256: createHash('sha256').update(JSON.stringify(editWorkflow)).digest('hex'),
        } : {}),
      },
    };
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'ComfyUI 配置无效。' };
  }
}

function gptRuntime(env: NodeJS.ProcessEnv): { runtime?: GptRuntime; message: string } {
  const apiKey = (env.STH_GPT_IMAGE_API_KEY || env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      message: '未配置 GPT Image。设置 STH_GPT_IMAGE_API_KEY（或 OPENAI_API_KEY）后即可生成和编辑图片。',
    };
  }
  if (/[\r\n\0]/.test(apiKey)) return { message: 'GPT Image 密钥格式无效。' };
  try {
    const raw = env.STH_GPT_IMAGE_BASE_URL || env.STH_OPENAI_BASE_URL || 'https://api.openai.com/v1';
    const endpoint = cleanUrl(raw, 'GPT Image 地址');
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

function routerGptRuntime(router: StoredArtRouter): { runtime?: GptRuntime; message: string } {
  try {
    const endpoint = cleanUrl(router.baseUrl, '模型路由地址');
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
    const model = router.model.trim();
    const size = router.size?.trim() || '1024x1024';
    const quality = router.quality?.trim() || 'auto';
    const apiKey = router.apiKey?.trim() || '';
    if (!/^[^\s\p{Cc}\p{Surrogate}]{1,200}$/u.test(model)) return { message: '绘图模型名格式无效。' };
    if (!/^\d{2,5}x\d{2,5}$/.test(size)) return { message: '尺寸格式应为宽x高。' };
    if (apiKey && !/^[\x21-\x7e]+$/.test(apiKey)) return { message: '模型路由密钥格式无效。' };
    const protocol: ArtRouterProtocol = router.protocol === 'images' || router.protocol === 'chat' ? router.protocol : 'auto';
    return {
      message: `已连接模型路由（${model}）。`,
      runtime: { endpoint, apiKey, model, size, quality, protocol, source: 'router' },
    };
  } catch (error) {
    return { message: error instanceof Error ? error.message : '模型路由配置无效。' };
  }
}

export function artRuntime(env: NodeJS.ProcessEnv = process.env, router?: StoredArtRouter): ArtRuntime {
  const comfy = comfyRuntime(env);
  const gpt = router?.baseUrl?.trim() && router?.model?.trim() ? routerGptRuntime(router) : gptRuntime(env);
  const gptLabel = gpt.runtime?.source === 'router' ? '模型路由' : 'GPT Image';
  const services: ArtServiceInfo[] = [
    {
      id: 'comfyui',
      label: 'ComfyUI',
      available: Boolean(comfy.runtime),
      capabilities: {
        generate: Boolean(comfy.runtime),
        edit: Boolean(comfy.runtime?.editWorkflow),
        redraw: Boolean(comfy.runtime),
        multi: Boolean(comfy.runtime),
      },
      message: comfy.message,
    },
    {
      id: 'gpt-image',
      label: gptLabel,
      available: Boolean(gpt.runtime),
      capabilities: { generate: Boolean(gpt.runtime), edit: Boolean(gpt.runtime), redraw: Boolean(gpt.runtime), multi: Boolean(gpt.runtime) },
      message: gpt.message,
    },
  ];
  return {
    services,
    ...(comfy.runtime ? { comfy: comfy.runtime } : {}),
    ...(gpt.runtime ? { gpt: gpt.runtime } : {}),
    describe(service, parameters = {}) {
      const result: ArtProviderParameters = {};
      for (const [key, value] of Object.entries(parameters)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') result[key] = value;
      }
      if (service === 'comfyui' && comfy.runtime) {
        result.workflowSha256 = comfy.runtime.workflowSha256;
        result.promptNode = comfy.runtime.promptNode;
        result.outputNode = comfy.runtime.outputNode;
        if (comfy.runtime.editWorkflowSha256) result.editWorkflowSha256 = comfy.runtime.editWorkflowSha256;
      }
      if (service === 'gpt-image' && gpt.runtime) {
        result.model = gpt.runtime.model;
        result.size ??= gpt.runtime.size;
        result.quality ??= gpt.runtime.quality;
      }
      return result;
    },
  };
}

function sleep(ms: number, signal: AbortSignal) {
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

async function readJson(response: Response, limit = 4 * 1024 * 1024): Promise<JsonObject> {
  const bytes = await readBounded(response, limit);
  const parsed = object(JSON.parse(Buffer.from(bytes).toString('utf8')));
  if (!parsed) throw new Error('服务响应不是 JSON 对象。');
  return parsed;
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

function comfyBase(runtime: ComfyRuntime, path: string) {
  return new URL(path, runtime.endpoint);
}

async function uploadComfyImage(runtime: ComfyRuntime, request: typeof fetch, reference: ArtReferenceImage, requestId: string, signal: AbortSignal) {
  const extension = reference.contentType === 'image/jpeg' ? 'jpg'
    : reference.contentType === 'image/webp' ? 'webp'
      : reference.contentType === 'image/gif' ? 'gif' : 'png';
  const form = new FormData();
  form.append('image', new Blob([blobPart(reference.bytes)], { type: reference.contentType }), `sth-${requestId}.${extension}`);
  form.append('type', 'input');
  form.append('overwrite', 'true');
  const response = await request(comfyBase(runtime, 'upload/image'), { method: 'POST', body: form, redirect: 'error', signal });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new ArtServiceError('failed', `ComfyUI 上传参考图失败（HTTP ${response.status}）。`);
  }
  const data = await readJson(response);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name || /[\\/\0]/.test(name)) throw new ArtServiceError('failed', 'ComfyUI 没有返回可用的参考图文件名。');
  const subfolder = typeof data.subfolder === 'string' ? data.subfolder.trim() : '';
  return subfolder ? `${subfolder.replace(/\/+$/, '')}/${name}` : name;
}

async function runComfy(runtime: ComfyRuntime, input: ArtImageRequest, env: NodeJS.ProcessEnv): Promise<ArtImageResult> {
  if (input.method === 'edit' && !runtime.editWorkflow) {
    throw new ArtServiceError('unsupported', 'ComfyUI 没有配置改图工作流，请切换到 GPT Image 或改用按词重画。');
  }
  if (input.method === 'edit' && !input.reference) {
    throw new ArtServiceError('failed', '原图修改缺少参考图片。');
  }
  const workflowKey = input.method === 'edit' ? 'editWorkflowSha256' : 'workflowSha256';
  if (input.parameters?.[workflowKey] && input.parameters[workflowKey] !== runtime[workflowKey]) {
    throw new ArtServiceError('failed', '排队期间工作流已更改，请确认当前设置后重新生成。');
  }
  const graph = structuredClone(input.method === 'edit' ? runtime.editWorkflow! : runtime.workflow);
  graph[runtime.promptNode]!.inputs.text = input.prompt;
  const parameters = artRuntime(env).describe('comfyui', input.parameters);
  const seed = typeof parameters.seed === 'number' ? parameters.seed : randomInt(2 ** 32);
  const applied = new Set<string>();
  for (const node of Object.values(graph)) {
    const sampler = ['KSampler', 'KSamplerAdvanced', 'RandomNoise'].includes(node.class_type);
    const latent = ['EmptyLatentImage', 'EmptySD3LatentImage'].includes(node.class_type);
    if (!sampler && !latent) continue;
    const keys = sampler ? ['seed', 'noise_seed', 'steps', 'cfg'] : ['width', 'height'];
    for (const key of keys) {
      if (typeof node.inputs[key] !== 'number') continue;
      const name = key === 'noise_seed' ? 'seed' : key;
      const requested = name === 'seed' ? seed : input.parameters?.[name];
      if (typeof requested === 'number') node.inputs[key] = requested;
      parameters[name] = Number(node.inputs[key]);
      applied.add(name);
    }
  }
  for (const key of ['width', 'height', 'steps', 'cfg', 'seed']) {
    if (input.parameters?.[key] !== undefined && !applied.has(key)) {
      throw new ArtServiceError('unsupported', '当前工作流缺少可修改的参数 ' + key);
    }
  }
  if (typeof parameters.negativePrompt === 'string') {
    const negative = graph[env.STH_COMFY_NEGATIVE_NODE?.trim() || ''];
    if (!negative || typeof negative.inputs.text !== 'string' || negative === graph[runtime.promptNode]) {
      throw new ArtServiceError('unsupported', '请在服务端指定工作流的负面提示词节点。');
    }
    negative.inputs.text = parameters.negativePrompt;
  }
  if (input.method === 'edit') {
    const uploaded = await uploadComfyImage(runtime, input.request, input.reference!, input.requestId, input.signal);
    graph[runtime.imageNode!]!.inputs[runtime.imageInput] = uploaded;
  }
  const submit = await input.request(comfyBase(runtime, 'prompt'), {
    method: 'POST', redirect: 'error', signal: input.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: graph, prompt_id: input.requestId, extra_data: { sth_request_id: input.requestId } }),
  });
  let submitted: JsonObject;
  try { submitted = await readJson(submit); }
  catch { submitted = {}; }
  if (!submit.ok) {
    throw new ArtServiceError('failed', `ComfyUI 拒绝了工作流（HTTP ${submit.status}）。`);
  }
  const promptId = typeof submitted.prompt_id === 'string' && /^[\w-]{1,128}$/.test(submitted.prompt_id)
    ? submitted.prompt_id : input.requestId;
  const deadline = Date.now() + runtime.timeoutMs;
  while (Date.now() < deadline) {
    input.signal.throwIfAborted();
    const historyResponse = await input.request(comfyBase(runtime, `history/${encodeURIComponent(promptId)}`), {
      redirect: 'error', signal: input.signal,
    });
    if (!historyResponse.ok) {
      await historyResponse.body?.cancel().catch(() => {});
      throw new ArtServiceError('unknown', `无法读取 ComfyUI 历史结果（HTTP ${historyResponse.status}），本次不会自动重试。`);
    }
    const historyRoot = await readJson(historyResponse);
    const history = object(historyRoot[promptId]);
    if (history) {
      const status = object(history.status);
      if (status?.status_str === 'error') {
        throw new ArtServiceError('failed', 'ComfyUI 记录了工作流执行错误，请检查工作流后再试。');
      }
      if (status?.status_str === 'success' && status.completed === true) {
        const output = object(object(history.outputs)?.[runtime.outputNode]);
        const image = Array.isArray(output?.images) && output.images.length === 1 ? object(output.images[0]) : undefined;
        if (typeof image?.filename !== 'string' || typeof image.subfolder !== 'string'
            || (image.type !== 'output' && image.type !== 'temp')) {
          throw new ArtServiceError('unknown', 'ComfyUI 已完成，但输出节点没有可读的单张图片。');
        }
        const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder, type: image.type });
        const view = await input.request(comfyBase(runtime, `view?${query}`), { redirect: 'error', signal: input.signal });
        if (!view.ok) {
          await view.body?.cancel().catch(() => {});
          throw new ArtServiceError('unknown', `ComfyUI 图片下载失败（HTTP ${view.status}）。`);
        }
        const bytes = await readBounded(view, maxImageBytes);
        const checked = validatedArtImage(bytes);
        return { ...checked, providerJobId: promptId, parameters };
      }
    }
    await sleep(runtime.pollMs, input.signal);
  }
  throw new ArtServiceError('unknown', 'ComfyUI 未在限定时间内返回结果，请到 ComfyUI 检查任务；Sth 不会自动重复派发。');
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
  const data = await readJson(response, maxJsonBytes);
  const first = Array.isArray(data.data) ? object(data.data[0]) : undefined;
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
  const data = await readJson(response, maxJsonBytes);
  const choice = object(Array.isArray(data.choices) ? data.choices[0] : undefined);
  const message = object(choice?.message);
  let bytes: Uint8Array | undefined;

  if (Array.isArray(message?.images)) {
    for (const rawItem of message.images) {
      const item = object(rawItem);
      const imageUrl = object(item?.image_url);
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
      const part = object(rawPart);
      if (part?.type === 'image_url') {
        const imageUrl = object(part.image_url);
        if (typeof imageUrl?.url === 'string' && imageUrl.url) {
          bytes = await decodeImageSource(imageUrl.url, request, signal, label);
          break;
        }
      }
      if (part?.type === 'image') {
        const source = object(part.source);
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

async function runGpt(
  runtime: GptRuntime,
  input: ArtImageRequest,
  env: NodeJS.ProcessEnv,
  router?: StoredArtRouter,
): Promise<ArtImageResult> {
  if (input.parameters?.model && input.parameters.model !== runtime.model) {
    throw new ArtServiceError('failed', '排队期间绘图模型已更改，请确认当前设置后重新生成。');
  }
  const label = runtime.source === 'router' ? '模型路由' : 'GPT Image';
  const parameters = artRuntime(env, router).describe('gpt-image', input.parameters);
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

export async function generateArtImage(service: ArtServiceId, input: ArtImageRequest,
  env: NodeJS.ProcessEnv = process.env, router?: StoredArtRouter): Promise<ArtImageResult> {
  const runtime = artRuntime(env, router);
  if (service === 'comfyui') {
    if (!runtime.comfy) throw new ArtServiceError('unsupported', 'ComfyUI 尚未配置。');
    return runComfy(runtime.comfy, input, env);
  }
  if (!runtime.gpt) throw new ArtServiceError('unsupported', '尚未配置绘图服务或模型路由。');
  return runGpt(runtime.gpt, input, env, router);
}
