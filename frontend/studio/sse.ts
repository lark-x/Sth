import type { StudioChatEvents, StudioChatPayload } from './types'

type Handler<K extends keyof StudioChatEvents> = (event: StudioChatEvents[K]) => void | Promise<void>
/** Callbacks receive the event's JSON envelope, exactly as sent by the server. */
export interface StudioChatHandlers {
  onMessageSaved?: Handler<'message_saved'>
  onTextDelta?: Handler<'text_delta'>
  onToolStart?: Handler<'tool_start'>
  onToolDone?: Handler<'tool_done'>
  onCanvasUpdated?: Handler<'canvas_updated'>
  onDone?: Handler<'done'>
  onError?: Handler<'error'>
}

export class StudioStreamError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StudioStreamError'
  }
}

export function isStudioAbort(error: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (error instanceof Error && error.name === 'AbortError')
}

export async function studioResponseError(response: Response): Promise<StudioStreamError> {
  let body: { code?: unknown; message?: unknown } | null = null
  try { body = await response.json() } catch { /* Proxies may return HTML or an empty body. */ }
  return new StudioStreamError(
    typeof body?.code === 'string' ? body.code : 'studio_http_error',
    typeof body?.message === 'string' ? body.message : `请求失败（${response.status}）`,
    response.status,
  )
}

/** No automatic replay: a lost response may already have saved the user's message. */
export async function streamStudioChat(payload: StudioChatPayload, handlers: StudioChatHandlers, signal: AbortSignal): Promise<void> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let ended = false
  try {
    signal.throwIfAborted()
    const response = await fetch('/api/web/studio/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload), signal,
    })
    if (response.status !== 200) throw await studioResponseError(response)
    if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
      throw new StudioStreamError('studio_invalid_stream', '服务没有返回对话流，请稍后重试。')
    }
    if (!response.body) throw new StudioStreamError('studio_empty_stream', '没有收到对话内容。')
    reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let buffer = '', event = '', data: string[] = []
    const callbacks = {
      message_saved: handlers.onMessageSaved, text_delta: handlers.onTextDelta,
      tool_start: handlers.onToolStart, tool_done: handlers.onToolDone,
      canvas_updated: handlers.onCanvasUpdated, done: handlers.onDone, error: handlers.onError,
    }

    async function dispatch() {
      const name = event, json = data.join('\n'), hasData = data.length > 0
      event = ''; data = []
      if (!hasData || !Object.hasOwn(callbacks, name)) return
      let value: unknown
      try { value = JSON.parse(json) }
      catch (cause) { throw new StudioStreamError('studio_invalid_event', '对话流中的消息不完整，请重新读取对话。', 0, { cause }) }
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new StudioStreamError('studio_invalid_event', '对话流中的消息格式无效。')
      }
      // The event name selects the corresponding JSON envelope and callback.
      const callback = callbacks[name as keyof StudioChatEvents] as ((event: unknown) => void | Promise<void>) | undefined
      signal.throwIfAborted()
      if (name === 'done' || name === 'error') ended = true
      await callback?.(value)
    }

    async function line(value: string) {
      if (!value) { await dispatch(); return }
      if (value.startsWith(':')) return
      const colon = value.indexOf(':')
      const field = colon < 0 ? value : value.slice(0, colon)
      let content = colon < 0 ? '' : value.slice(colon + 1)
      if (content.startsWith(' ')) content = content.slice(1)
      if (field === 'event') event = content
      else if (field === 'data') data.push(content)
      // id/retry and unknown fields are irrelevant to this non-replaying POST stream.
    }

    async function consume(eof = false) {
      let start = 0
      for (let i = 0; i < buffer.length; i++) {
        const char = buffer[i]
        if (char !== '\r' && char !== '\n') continue
        // Keep a trailing CR until the next chunk, so split CRLF is one delimiter.
        if (char === '\r' && i === buffer.length - 1 && !eof) break
        await line(buffer.slice(start, i))
        if (char === '\r' && buffer[i + 1] === '\n') i++
        start = i + 1
        if (ended) break
      }
      buffer = buffer.slice(start)
      // SSE dispatch requires a blank line; an unterminated final frame is truncated.
    }

    while (!ended) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      signal.throwIfAborted()
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
      await consume(chunk.done)
      if (chunk.done) break
    }
    if (!ended) throw new StudioStreamError('studio_interrupted', '对话连接已中断，已收到的内容仍保留。请重新读取对话后继续。')
  } catch (error) {
    if (!isStudioAbort(error, signal)) throw error
  } finally {
    // Also release a server that sent a terminal event without closing the socket.
    if (reader) {
      try { await reader.cancel() } catch { /* Abort/network teardown can already have closed it. */ }
      reader.releaseLock()
    }
  }
}
