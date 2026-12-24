import { createHash, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { asJsonObject, readBounded } from '../ai/index.ts';
import {
  ArtServiceError,
  blobPart,
  cleanProviderUrl,
  envInt,
  extractPrimitiveParameters,
  maxImageBytes,
  readProviderJson,
  sleep,
  validatedArtImage,
  type ArtImageRequest,
  type ArtImageResult,
  type ArtProviderParameters,
  type ArtReferenceImage,
  type ComfyRuntime,
  type JsonObject,
  type WorkflowGraph,
} from './provider-types.ts';

function readWorkflow(file: string): WorkflowGraph {
  const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const graph = asJsonObject(parsed);
  if (!graph) throw new Error('工作流文件必须是 ComfyUI API 格式的 JSON 对象。');
  const result: WorkflowGraph = {};
  for (const [id, value] of Object.entries(graph)) {
    const node = asJsonObject(value);
    const inputs = asJsonObject(node?.inputs);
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

export function comfyRuntime(env: NodeJS.ProcessEnv): { runtime?: ComfyRuntime; message: string } {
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
    const endpoint = cleanProviderUrl(rawUrl, 'STH_COMFY_URL');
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
          if (!asJsonObject(editWorkflow[imageNode]?.inputs) || typeof editWorkflow[imageNode]?.inputs[input] !== 'string') {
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

export function describeComfyParameters(runtime: ComfyRuntime, parameters?: Record<string, unknown>): ArtProviderParameters {
  const result = extractPrimitiveParameters(parameters);
  result.workflowSha256 = runtime.workflowSha256;
  result.promptNode = runtime.promptNode;
  result.outputNode = runtime.outputNode;
  if (runtime.editWorkflowSha256) result.editWorkflowSha256 = runtime.editWorkflowSha256;
  return result;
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
  const data = await readProviderJson(response);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name || /[\\/\0]/.test(name)) throw new ArtServiceError('failed', 'ComfyUI 没有返回可用的参考图文件名。');
  const subfolder = typeof data.subfolder === 'string' ? data.subfolder.trim() : '';
  return subfolder ? `${subfolder.replace(/\/+$/, '')}/${name}` : name;
}

export async function runComfy(runtime: ComfyRuntime, input: ArtImageRequest, env: NodeJS.ProcessEnv): Promise<ArtImageResult> {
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
  const parameters = describeComfyParameters(runtime, input.parameters);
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
  try { submitted = await readProviderJson(submit); }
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
    const historyRoot = await readProviderJson(historyResponse);
    const history = asJsonObject(historyRoot[promptId]);
    if (history) {
      const status = asJsonObject(history.status);
      if (status?.status_str === 'error') {
        throw new ArtServiceError('failed', 'ComfyUI 记录了工作流执行错误，请检查工作流后再试。');
      }
      if (status?.status_str === 'success' && status.completed === true) {
        const output = asJsonObject(asJsonObject(history.outputs)?.[runtime.outputNode]);
        const image = Array.isArray(output?.images) && output.images.length === 1 ? asJsonObject(output.images[0]) : undefined;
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
