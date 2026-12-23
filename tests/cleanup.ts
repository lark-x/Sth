import type { TestContext } from 'node:test';

type Cleanup = () => void | Promise<void>;

const cleanups = new WeakMap<TestContext, Cleanup[]>();

export function registerCleanup(t: TestContext, cleanup: Cleanup) {
  let tasks = cleanups.get(t);
  if (!tasks) {
    const registered: Cleanup[] = [];
    tasks = registered;
    cleanups.set(t, registered);
    t.after(async () => {
      const pending = registered.splice(0).reverse();
      let failure: unknown;
      for (const task of pending) {
        try {
          await task();
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure !== undefined) throw failure;
    });
  }
  tasks.push(cleanup);
}
