import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

export function client(origin) {
  return async (operationId, input = {}) => {
    const response = await fetch(`${origin}/api/web/invoke`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId, input, stepId: `ux:${crypto.randomUUID()}` }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `${operationId}: ${JSON.stringify(body)}`);
    return body.result;
  };
}

export async function mediaFiles(t) {
  const root = resolve(tmpdir()), folder = await mkdtemp(join(root, 'sth-ux-media-'));
  t.after(async () => {
    assert.equal(dirname(resolve(folder)), root);
    assert.match(basename(folder), /^sth-ux-media-[a-z0-9]+$/i);
    await rm(folder, { recursive: true, force: true });
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13), width = 96, height = 64;
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = y * (width * 3 + 1) + 1 + x * 3;
    pixels.set(y < 40 ? [191, 204, 208] : [104, 125, 132], offset);
  }
  const png = join(folder, 'harbor-reference.png');
  await writeFile(png, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));
  // A complete little-endian PCM RIFF/WAVE file, including a valid data chunk.
  const samples = 800, wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 220 / 8000) * 1200), 44 + i * 2);
  const audio = join(folder, 'harbor-voice.wav');
  await writeFile(audio, wav);
  return { png, audio };
}

export async function operation(page, id, action) {
  const response = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === id);
  await action();
  const received = await response;
  assert.equal(received.status(), 200, `${id}: ${await received.text()}`);
  return (await received.json()).result;
}

export async function imagesLoaded(locator) {
  await locator.first().waitFor();
  for (const image of await locator.all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img => img.decode());
    assert.equal(await image.evaluate(img => img.naturalWidth), 96);
  }
}

