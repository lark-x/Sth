import { openDatabase } from './database.ts';
import { createApp } from './server.ts';
import { createMediaProviderFromEnv, startJobsWorker } from './jobs/index.ts';
import { startGenerationWorker } from './generation/index.ts';
import { startExternalWorker } from './sources/external.ts';
import { startArtWorker } from './art/worker.ts';
import { startLabWorker } from './lab/worker.ts';
import { startAnnotationWorker } from './annotations/worker.ts';
import { listenHost, networkFromEnv } from './network.ts';

const port = Number(process.env.STH_PORT || 9321);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid STH_PORT');
const network = networkFromEnv();
if (network.lanOrigin && Number(new URL(network.lanOrigin).port || 80) !== port) {
  throw new Error('STH_PORT must match the port in STH_LAN_ORIGIN.');
}
const db = openDatabase();
let media: ReturnType<typeof createMediaProviderFromEnv>;
let invalidMediaConfig = false;
try { media = createMediaProviderFromEnv(); }
catch {
  invalidMediaConfig = true;
  console.error('Sth media configuration is invalid. Check the ComfyUI URL, workflow file and node IDs.');
}
const server = createApp(db, { ...network,
  mediaProvider: media, invalidMediaConfig });
const workers = [
  startGenerationWorker(db), startExternalWorker(db), startAnnotationWorker(db),
  { stop: startArtWorker(db) }, { stop: startLabWorker(db) },
];
if (media) workers.push(startJobsWorker(db, { provider: media }));
server.once('close', async () => {
  try { await Promise.all(workers.map(worker => worker.stop())); }
  finally { db.close(); }
});
const host = listenHost(network, process.env.STH_CONTAINER === '1');
server.listen(port, host, () => {
  const address = server.address();
  if (address && typeof address !== 'string') console.log(`Sth ready at http://127.0.0.1:${address.port}`);
  if (network.lanOrigin) console.log(`Sth LAN at ${network.lanOrigin} (web user: sth)`);
});
function shutdown() {
  server.close();
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 500).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
