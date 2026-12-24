import { asJsonObject, readModelJson } from './http.ts';

export const FREE_ROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

export function stripMarkdownCodeFence(text: string): string {
  return text.trim().replace(/^\x60{3}(?:[\w-]+)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1').trim();
}

export function isContextLengthError(body: unknown): boolean {
  return /context.length|context.window|too.many.tokens|maximum context/i.test(JSON.stringify(body) ?? '');
}

export type AiChatErrorKind = 'aborted' | 'timeout' | 'network' | 'http' | 'invalid_response';

export class AiChatError extends Error {
  readonly kind: AiChatErrorKind;
  readonly status?: number;
  readonly body?: unknown;
  override readonly cause?: unknown;

  constructor(
    kind: AiChatErrorKind,
    message: string,
    options?: { status?: number; body?: unknown; cause?: unknown },
  ) {
    super(message);
    this.name = 'AiChatError';
    this.kind = kind;
    if (options?.status !== undefined) this.status = options.status;
    if (options?.body !== undefined) this.body = options.body;
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export interface ChatCompletionOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  messages: readonly unknown[];
  signal?: AbortSignal;
  timeoutMs?: number;
  request?: typeof fetch;
  extraHeaders?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  includeFreeRouterCap?: boolean;
  readErrorJsonOn400?: boolean;
  maxResponseBytes?: number;
  onResponse?: () => void;
}

export interface ChatCompletionResult {
  content: string | null;
  finishReason: string | null;
  reportedModel: string | null;
  responseId: string | null;
  usage: unknown;
  raw: Record<string, unknown>;
}

export async function requestChatCompletion(options: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const {
    baseUrl,
    model,
    apiKey,
    messages,
    signal,
    timeoutMs,
    request = fetch,
    extraHeaders,
    extraBody,
    includeFreeRouterCap = true,
    readErrorJsonOn400 = false,
    maxResponseBytes,
    onResponse,
  } = options;

  const normalized = baseUrl.replace(/\/+$/, '');
  const timeoutSignal = timeoutMs !== undefined ? AbortSignal.timeout(timeoutMs) : undefined;
  const combinedSignal = signal && timeoutSignal
    ? AbortSignal.any([signal, timeoutSignal])
    : signal ?? timeoutSignal;

  let response: Response;
  try {
    response = await request(`${normalized}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      ...(combinedSignal ? { signal: combinedSignal } : {}),
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...extraHeaders,
      },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        ...(includeFreeRouterCap && normalized === FREE_ROUTER_BASE_URL
          ? { provider: { max_price: { prompt: 0, completion: 0, request: 0 } } }
          : {}),
        ...extraBody,
      }),
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new AiChatError('aborted', 'Chat request aborted.', { cause: signal.reason ?? error });
    }
    if (timeoutSignal?.aborted) {
      throw new AiChatError('timeout', 'Chat request timed out.', { cause: timeoutSignal.reason ?? error });
    }
    throw new AiChatError('network', 'Could not reach chat model service.', { cause: error });
  }

  onResponse?.();

  if (!response.ok) {
    let body: unknown;
    if (readErrorJsonOn400 && response.status === 400) {
      body = await readModelJson(response, maxResponseBytes).catch(() => null);
    } else {
      void response.body?.cancel().catch(() => {});
    }
    throw new AiChatError('http', `Chat model returned HTTP ${response.status}.`, {
      status: response.status,
      ...(body !== undefined ? { body } : {}),
    });
  }

  let parsed: unknown;
  try {
    parsed = await readModelJson(response, maxResponseBytes);
  } catch (error) {
    if (signal?.aborted) {
      throw new AiChatError('aborted', 'Chat request aborted.', { cause: signal.reason ?? error });
    }
    if (timeoutSignal?.aborted) {
      throw new AiChatError('timeout', 'Chat request timed out.', { cause: timeoutSignal.reason ?? error });
    }
    throw new AiChatError('invalid_response', 'Chat model returned invalid JSON.', { cause: error });
  }

  const raw = asJsonObject(parsed);
  if (!raw) {
    throw new AiChatError('invalid_response', 'Chat model response must be a JSON object.');
  }

  const choice = Array.isArray(raw.choices) ? asJsonObject(raw.choices[0]) : undefined;
  const message = asJsonObject(choice?.message);
  return {
    content: typeof message?.content === 'string' ? message.content : null,
    finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
    reportedModel: typeof raw.model === 'string' ? raw.model : null,
    responseId: typeof raw.id === 'string' ? raw.id : null,
    usage: raw.usage ?? null,
    raw,
  };
}
