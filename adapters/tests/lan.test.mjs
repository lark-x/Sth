import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openDatabase } from '../../src/database.ts';
import { createApp } from '../../src/server.ts';
import { freeLanPort, lanAddress } from '../../tests/lan-fixture.mjs';

const cli = fileURLToPath(new URL('../mcp/cli.mjs', import.meta.url));

test('private-IP HTTP: persisted MCP and Hermes bindings read each other, replay and revoke', { timeout: 30000 }, async t => {
  const ip = lanAddress();
  if (!ip) return t.skip('No private IPv4 interface');
  const directory = await mkdtemp(join(tmpdir(), 'sth-lan-adapters-')), port = await freeLanPort(), origin = `http://${ip}:${port}`;
  const db = openDatabase(join(directory, 'db')), server = createApp(db, { lanOrigin: origin, webPassword: 'fixture' });
  server.listen(port, '0.0.0.0'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); db.close(); });
  const owner = 'Basic ' + Buffer.from('sth:fixture').toString('base64');
  async function web(path, input) {
    const response = await fetch(origin + '/api/web/' + path, { method: input ? 'POST' : 'GET', headers: { authorization: owner, 'content-type': 'application/json', origin }, ...(input ? { body: JSON.stringify(input) } : {}) });
    assert.equal(response.status, 200); return response.json();
  }
  const code = (await web('connections/code', {})).code;
  const paired = await new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [cli, 'pair', join(directory, 'mcp')], { windowsHide: true, env: { ...process.env, STH_PERSONAL_OPERATIONS_ORIGIN: origin } }, (error, stdout) => error ? reject(error) : resolve(JSON.parse(stdout)));
    child.stdin.end(code + '\n');
  });
  const client = new Client({ name: 'lan-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli, 'stdio', paired.file], env: { ...process.env, STH_PERSONAL_OPERATIONS_PORTAL_ORIGIN: '' } });
  await client.connect(transport);
  t.after(() => client.close());
  const input = { operationId: 'source.create', stepId: 'mcp-create', input: { kind: 'setting', title: '另一台电脑', body: 'MCP 经网卡写入。' } };
  const created = (await client.callTool({ name: 'sth_personal_invoke', arguments: input })).structuredContent;
  assert.equal(created.result.body, input.input.body);
  assert.equal(created.result.portalUrl, origin + created.result.href);
  assert.equal((await client.callTool({ name: 'sth_personal_invoke', arguments: input })).structuredContent.replayed, true);
  const sourceId = created.result.sourceId;
  const python = process.env.STH_TEST_HERMES_PYTHON;
  if (python) {
    const home = join(directory, 'hermes'); await mkdir(home);
    async function hermes(operation, code) {
      return new Promise((resolve, reject) => {
        const child = execFile(python, ['-B', fileURLToPath(new URL('./lan-hermes.py', import.meta.url))], { windowsHide: true }, (error, stdout, stderr) => error ? reject(new Error(stderr)) : resolve(JSON.parse(stdout)));
        child.stdin.end(JSON.stringify({ home, origin, code, operation }));
      });
    }
    const updated = await hermes({ operationId: 'source.revise', stepId: 'hermes-edit', input: { sourceId, expectedRevision: 1, body: 'Hermes 从另一客户端修订。' } }, (await web('connections/code', {})).code);
    assert.equal(updated.status, 200);
    const persisted = await hermes({ operationId: 'source.read', stepId: 'hermes-read', input: { sourceId } });
    assert.equal(persisted.value.result.revision, 2);
    const read = (await client.callTool({ name: 'sth_personal_invoke', arguments: { operationId: 'source.read', stepId: 'read-hermes', input: { sourceId } } })).structuredContent;
    assert.equal(read.result.body, updated.value.result.body);
    const stale = await client.callTool({ name: 'sth_personal_invoke', arguments: { operationId: 'source.revise', stepId: 'stale', input: { sourceId, expectedRevision: 1, body: '过期草稿' } } });
    assert.equal(stale.isError, true);
    const connections = (await web('connections')).items;
    const hermesConnection = connections.find(item => item.clientName === 'Sth Hermes Terminal');
    await web(`connections/${hermesConnection.connectionId}/revoke`, {});
    assert.equal((await hermes({ operationId: 'source.read', stepId: 'revoked', input: { sourceId } })).status, 401);
  } else t.diagnostic('Hermes transport not exercised: set STH_TEST_HERMES_PYTHON');
  const connections = (await web('connections')).items;
  const mcpConnection = connections.find(item => item.clientName !== 'Sth Hermes Terminal');
  await web(`connections/${mcpConnection.connectionId}/revoke`, {});
  assert.equal((await client.callTool({ name: 'sth_personal_discover', arguments: {} })).isError, true);
});
