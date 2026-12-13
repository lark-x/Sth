import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OperationCommitEvent } from './core/index.ts';

export type WebLiveEvent =
  | {
      type: 'write';
      operationId: string;
      source: 'web' | 'harness';
      projectId?: string;
      ts: number;
    }
  | {
      type: 'preferences';
      ts: number;
    };

function extractProjectId(event: OperationCommitEvent): string | undefined {
  const result = event.result as Record<string, unknown> | null | undefined;
  const placement = result?.placement as Record<string, unknown> | null | undefined;
  const candidates = [result?.projectId, placement?.projectId, event.input?.projectId];
  for (const value of candidates) {
    if (typeof value === 'string' && value) return value;
  }
  return undefined;
}

export function createWebEvents(options?: { maxClients?: number; heartbeatMs?: number }) {
  const maxClients = options?.maxClients ?? 64;
  const heartbeatMs = options?.heartbeatMs ?? 25_000;
  const clients = new Set<ServerResponse>();
  const cleanups = new Map<ServerResponse, () => void>();
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

  function removeClient(res: ServerResponse) {
    cleanups.get(res)?.();
  }

  function ensureHeartbeat() {
    if (heartbeatTimer || clients.size === 0) return;
    heartbeatTimer = setInterval(() => {
      for (const client of [...clients]) {
        if (client.destroyed || client.writableEnded) {
          removeClient(client);
          continue;
        }
        try {
          client.write(': ping\n\n');
        } catch {
          removeClient(client);
        }
      }
    }, heartbeatMs);
    heartbeatTimer.unref();
  }

  function stopHeartbeatIfEmpty() {
    if (clients.size === 0 && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
  }

  function broadcast(payload: WebLiveEvent) {
    if (clients.size === 0) return;
    const frame = `event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of [...clients]) {
      if (client.destroyed || client.writableEnded) {
        removeClient(client);
        continue;
      }
      try {
        client.write(frame);
      } catch {
        removeClient(client);
      }
    }
  }

  function subscribe(req: IncomingMessage, res: ServerResponse) {
    if (clients.size >= maxClients) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: 'too_many_event_streams',
          code: 'too_many_event_streams',
          message: '实时连接数量已达上限。',
        }),
      );
      return;
    }

    req.setTimeout(0);
    res.setTimeout(0);
    req.socket?.setTimeout(0);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    clients.add(res);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      req.off('close', cleanup);
      res.off('close', cleanup);
      res.off('error', cleanup);
      cleanups.delete(res);
      clients.delete(res);
      stopHeartbeatIfEmpty();
    };
    cleanups.set(res, cleanup);
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    ensureHeartbeat();
  }

  function broadcastWrite(event: OperationCommitEvent) {
    const projectId = extractProjectId(event);
    broadcast({
      type: 'write',
      operationId: event.operationId,
      source: event.namespace === 'web:owner' ? 'web' : 'harness',
      ...(projectId ? { projectId } : {}),
      ts: Date.now(),
    });
  }

  function broadcastPreferences() {
    broadcast({
      type: 'preferences',
      ts: Date.now(),
    });
  }

  function closeAll() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
    for (const client of [...clients]) {
      cleanups.get(client)?.();
      try {
        const socket = client.socket;
        if (!client.destroyed && !client.writableEnded) {
          const timer = setTimeout(() => {
            if (socket && !socket.destroyed) socket.destroy();
          }, 100);
          timer.unref();
          client.end(() => {
            clearTimeout(timer);
            if (socket && !socket.destroyed) socket.destroy();
          });
        } else if (socket && !socket.destroyed) {
          socket.destroy();
        }
      } catch {
        /* Ignore closed socket errors during shutdown. */
      }
    }
    clients.clear();
    cleanups.clear();
  }

  return {
    subscribe,
    broadcastWrite,
    broadcastPreferences,
    closeAll,
    clientCount: () => clients.size,
  };
}
