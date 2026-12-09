import { networkInterfaces } from 'node:os';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { isLanAddress } from '../src/network.ts';

export function lanAddress() {
  return Object.values(networkInterfaces()).flat().find(item => item && !item.internal && item.family === 'IPv4' && isLanAddress(item.address))?.address;
}

export async function freeLanPort() {
  const server = createServer();
  server.listen(0, '0.0.0.0');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
