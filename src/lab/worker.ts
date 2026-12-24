import type { DatabaseSync } from 'node:sqlite';
import { createPollingWorker } from '../core/index.ts';
import { processNextLabJob } from './runner.ts';

export function startLabWorker(db: DatabaseSync, request: typeof fetch = fetch): () => Promise<void> {
  return createPollingWorker({
    pollIntervalMs: 600,
    onError: () => console.error('Could not process the next AI lab job.'),
    run: signal => processNextLabJob(db, signal, request),
  }).stop;
}
