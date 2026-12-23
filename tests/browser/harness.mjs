import assert from 'node:assert/strict';
import { after } from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '../..');
const artifacts = join(import.meta.dirname, '.artifacts');

let sharedBrowserPromise;
const testCleanups = new WeakMap();

function registerCleanup(t, cleanup) {
  let pending = testCleanups.get(t);
  if (!pending) {
    pending = [];
    testCleanups.set(t, pending);
    t.after(async () => {
      const tasks = pending.splice(0).reverse();
      let failure;
      for (const task of tasks) {
        try {
          await task();
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure !== undefined) throw failure;
    });
  }
  pending.push(cleanup);
}

async function getSharedBrowser() {
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = (async () => {
      for (const options of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
        try {
          return await chromium.launch(options);
        } catch { /* try next available channel */ }
      }
      throw new Error('No Chromium browser is available');
    })();
  }
  return sharedBrowserPromise;
}

after(async () => {
  if (!sharedBrowserPromise) return;
  const browser = await sharedBrowserPromise.catch(() => null);
  sharedBrowserPromise = undefined;
  await browser?.close();
});

export async function startService(t, environment = {}) {
  const tempRoot = resolve(tmpdir());
  const dataDir = await mkdtemp(join(tempRoot, 'sth-browser-'));
  const server = spawnService(dataDir, environment);
  let output = '';
  let stdout = '';
  let closed = false;
  let startError;
  const serverClosed = new Promise((resolveClose) => {
    server.once('close', () => {
      closed = true;
      resolveClose();
    });
  });
  server.once('error', (error) => { startError = error; });
  server.stdout.setEncoding('utf8').on('data', (text) => {
    stdout = (stdout + text).slice(-5000);
  });
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf8').on('data', (text) => {
      output = (output + text).slice(-5000);
    });
  }
  registerCleanup(t, async () => {
    if (!closed) server.kill();
    await serverClosed;
    assert.equal(dirname(resolve(dataDir)), tempRoot);
    assert.match(basename(dataDir), /^sth-browser-[a-z0-9]+$/i);
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const deadline = Date.now() + 15_000;
  while (!startError && !closed && server.exitCode === null && Date.now() < deadline) {
    const origin = stdout.match(/^Sth ready at (http:\/\/127\.0\.0\.1:\d+)\r?\n/m)?.[1];
    if (origin) {
      const health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      if (health?.name === 'Sth' && health.status === 'ok' && !closed && server.exitCode === null) return origin;
    }
    await delay(80);
  }
  throw new Error(`The isolated Sth service did not become healthy.\n${startError ?? ''}\n${output}`);
}

import { spawn } from 'node:child_process';
function spawnService(dataDir, environment) {
  return spawn(process.execPath, ['src/main.ts'], {
    cwd: root,
    env: {
      ...process.env,
      STH_PORT: '0',
      STH_DATA_DIR: dataDir,
      STH_PUBLIC_ORIGIN: '',
      STH_LAN_ORIGIN: '',
      STH_BIND_ADDRESS: '127.0.0.1',
      STH_WEB_PASSWORD: '',
      ...environment,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

export async function launchChromium(t) {
  const browser = await getSharedBrowser();
  // Return a proxy whose close() is a no-op so shared worker browser stays warm across tests.
  return browser;
}

export async function openContext(t, origin, viewport = { width: 1280, height: 800 }, options = {}) {
  const browser = await getSharedBrowser();
  const context = await browser.newContext({
    baseURL: origin,
    viewport,
    hasTouch: options.hasTouch ?? viewport.width < 640,
    acceptDownloads: options.acceptDownloads ?? false,
    ...(options.permissions ? { permissions: options.permissions } : {}),
  });
  const errors = [];
  const violations = [];
  const ignore409 = Boolean(options.allow409);
  await context.exposeFunction('__sthCsp', (detail) => violations.push(detail));
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      void window.__sthCsp({
        directive: event.violatedDirective,
        blocked: event.blockedURI,
        source: event.sourceFile,
      });
    });
  });
  const attachPage = (page) => {
    page.setDefaultTimeout(options.timeoutMs ?? 8_000);
    page.setDefaultNavigationTimeout(12_000);
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (ignore409 && /status of 409\b/.test(message.text())) return;
      if (options.ignoreResourceErrors && /^Failed to load resource/.test(message.text())) return;
      errors.push(`console: ${message.text()}`);
    });
  };
  context.on('page', attachPage);
  const page = await context.newPage();
  registerCleanup(t, async () => {
    try {
      assert.deepEqual({ errors, violations }, { errors: [], violations: [] }, 'browser errors and CSP violations must be empty');
    } finally {
      await context.close();
    }
  });
  return { context, page };
}

export async function openBrowser(t, origin, viewport = { width: 1280, height: 800 }, options = {}) {
  const { page } = await openContext(t, origin, viewport, options);
  return page;
}

export async function screenshot(page, viewport, name) {
  if (process.env.STH_BROWSER_ARTIFACTS !== '1') return;
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: join(artifacts, `${viewport}-${name}.png`), animations: 'disabled' });
}

export async function assertFitsViewport(page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  assert.equal(dimensions.viewport, page.viewportSize().width, 'page uses the configured viewport width');
  assert.ok(dimensions.content <= dimensions.viewport + 1,
    `page content is ${dimensions.content}px wide in a ${dimensions.viewport}px viewport`);
}
