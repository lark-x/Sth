import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createPollingWorker } from '../src/core/worker.ts';

test('createPollingWorker validates pollIntervalMs bounds', () => {
  for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 0x80000000]) {
    assert.throws(() => createPollingWorker({
      pollIntervalMs: invalid,
      onError: () => {},
      run: async () => false,
    }), RangeError);
  }
});

test('createPollingWorker runs immediately after work and waits when idle', async () => {
  const timestamps: number[] = [];
  let calls = 0;
  const worker = createPollingWorker({
    pollIntervalMs: 80,
    onError: () => { assert.fail('unexpected error'); },
    run: async () => {
      timestamps.push(Date.now());
      calls += 1;
      return calls <= 2;
    },
  });
  await delay(140);
  await worker.stop();
  assert.ok(calls >= 3, `expected at least 3 calls, got ${calls}`);
  const immediateGap = timestamps[1]! - timestamps[0]!;
  const idleGap = timestamps[3] !== undefined ? timestamps[3] - timestamps[2]! : 80;
  assert.ok(immediateGap < 40, `expected immediate follow-up tick, got ${immediateGap}ms`);
  assert.ok(idleGap >= 50, `expected idle delay before next poll, got ${idleGap}ms`);
});

test('createPollingWorker isolates errors and continues polling', async () => {
  const seen: unknown[] = [];
  let calls = 0;
  const worker = createPollingWorker({
    pollIntervalMs: 25,
    onError: error => seen.push(error),
    run: async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return false;
    },
  });
  await delay(90);
  await worker.stop();
  assert.equal(seen.length, 1);
  assert.equal((seen[0] as Error).message, 'boom');
  assert.ok(calls >= 2, `expected worker to keep polling after error, got ${calls}`);
});

test('createPollingWorker aborts in-flight work, waits for completion, and stop is idempotent', async () => {
  let aborted = false;
  let finished = false;
  let startedResolve!: () => void;
  const started = new Promise<void>(resolve => { startedResolve = resolve; });

  const worker = createPollingWorker({
    pollIntervalMs: 50,
    onError: () => { assert.fail('unexpected error'); },
    run: async signal => {
      startedResolve();
      await new Promise<void>(resolve => {
        signal.addEventListener('abort', () => {
          aborted = true;
          setTimeout(() => {
            finished = true;
            resolve();
          }, 25);
        }, { once: true });
      });
      return false;
    },
  });

  await started;
  await worker.stop();
  assert.equal(aborted, true);
  assert.equal(finished, true);
  await worker.stop();
});
