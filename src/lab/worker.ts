import type { DatabaseSync } from 'node:sqlite';
import { processNextLabJob } from './runner.ts';

export function startLabWorker(db: DatabaseSync, request: typeof fetch = fetch): () => Promise<void> {
  const shutdown = new AbortController();
  let active: Promise<void> | undefined;
  let timer: NodeJS.Timeout;

  function schedule(delay: number) {
    timer = setTimeout(() => {
      active = tick();
    }, delay);
    timer.unref();
  }

  async function tick() {
    let worked = false;
    try {
      worked = await processNextLabJob(db, shutdown.signal, request);
    } catch {
      console.error('Could not process the next AI lab job.');
    } finally {
      if (!shutdown.signal.aborted) schedule(worked ? 0 : 600);
    }
  }

  schedule(0);
  return async () => {
    clearTimeout(timer);
    shutdown.abort();
    await active;
  };
}
