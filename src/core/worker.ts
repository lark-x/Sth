export interface PollingWorker {
  stop(): Promise<void>;
}

export interface PollingWorkerOptions {
  pollIntervalMs: number;
  unref?: boolean;
  onError: (error: unknown) => void;
  run: (signal: AbortSignal) => Promise<boolean>;
}

const maxTimerMs = 0x7fffffff;

/** Start a single-flight background polling loop with cooperative abort and clean shutdown. */
export function createPollingWorker(options: PollingWorkerOptions): PollingWorker {
  const { pollIntervalMs, unref = true, onError, run } = options;
  if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 1 || pollIntervalMs > maxTimerMs) {
    throw new RangeError('pollIntervalMs must be a positive integer within timer bounds.');
  }

  const shutdown = new AbortController();
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let active: Promise<void> | undefined;

  function schedule(delay: number) {
    if (stopped || shutdown.signal.aborted) return;
    timer = setTimeout(() => {
      active = tick();
    }, delay);
    if (unref) timer.unref();
  }

  async function tick() {
    let worked = false;
    try {
      worked = await run(shutdown.signal);
    } catch (error) {
      onError(error);
    } finally {
      if (!stopped && !shutdown.signal.aborted) {
        schedule(worked ? 0 : pollIntervalMs);
      }
    }
  }

  schedule(0);
  return {
    async stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      shutdown.abort();
      await active;
    },
  };
}
