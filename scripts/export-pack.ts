import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync, closeSync, openSync, unlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Value } from '@sinclair/typebox/value';
import { readAssetBinary } from '../src/assets/index.ts';
import { serializeJson } from '../src/core/json.ts';
import { dataDir } from '../src/database.ts';
import { assetExtensions, normalizeOptions, packContent, packManifest, schemaVersion, storyPack, type PackManifest, type PackOptions } from '../src/export/contracts.ts';
import { buildStoryPack, compareKeys, contentCounts, contentDigest } from '../src/export/pack-builder.ts';

const usage = 'Usage: node scripts/export-pack.ts --project <id> --out <dir> [--db <sqlitePath>] [--strict] [--deterministic] [--no-parent] [--no-branches] [--include-unadopted] [--include-wip] [--require-slugs]\n       node scripts/export-pack.ts --verify <packDir>';
const dataNames = ['world', 'entities', 'characters', 'story'] as const;
const hash = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = (value: unknown) => Buffer.from(serializeJson(value, true) + '\n');
const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const sameJson = (a: unknown, b: unknown) => serializeJson(a, true) === serializeJson(b, true);

function argumentsOf(args: string[]) {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const valued = new Set(['--project', '--out', '--db', '--verify']);
  const switches = new Set(['--strict', '--deterministic', '--no-parent', '--no-branches', '--include-unadopted', '--include-wip', '--require-slugs']);
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (values.has(arg) || flags.has(arg)) throw new Error(`Duplicate argument ${arg}.\n${usage}`);
    if (valued.has(arg)) {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}.\n${usage}`);
      values.set(arg, value);
    } else if (switches.has(arg)) flags.add(arg);
    else throw new Error(`Unknown argument ${arg}.\n${usage}`);
  }
  if (values.has('--verify')) {
    if (values.size !== 1 || flags.size) throw new Error(`Verify cannot be combined with export arguments.\n${usage}`);
  } else if (!values.has('--project') || !values.has('--out')) throw new Error(usage);
  return { values, flags };
}

/** Refuse junctions/symlinks at every existing component, not just the leaf. */
function noLinks(path: string) {
  let current = resolve(path);
  while (true) {
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) throw new Error(`Links are not allowed: ${current}`);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
function inside(parent: string, target: string) {
  const rel = relative(parent, target);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}
function inventory(directory: string): string[] {
  const files: string[] = [];
  function walk(dir: string, prefix: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isSymbolicLink()) throw new Error(`Links are not allowed in a pack: ${path}`);
      if (entry.isDirectory()) {
        if (path !== 'assets') throw new Error(`Unexpected directory: ${path}`);
        walk(join(dir, entry.name), path + '/');
      } else if (entry.isFile()) files.push(path);
      else throw new Error(`Not a regular pack file: ${path}`);
    }
  }
  walk(directory, '');
  return files.sort();
}
function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { throw new Error(`Cannot read JSON ${path}: ${error instanceof Error ? error.message : String(error)}`); }
}

/** Offline only: no SQLite connection or service is needed. */
function verifyPack(directory: string): PackManifest {
  noLinks(directory);
  if (!lstatSync(directory).isDirectory()) throw new Error('The pack path must be a directory.');
  const actual = inventory(directory);
  if (!actual.includes('manifest.json')) throw new Error('Missing manifest.json.');
  const raw = readJson(join(directory, 'manifest.json'));
  if (!Value.Check(packManifest, raw)) {
    const issue = Value.Errors(packManifest, raw).First();
    throw new Error(`Invalid sth-story-pack/1 manifest: ${issue?.path} ${issue?.message}`);
  }
  const manifest = raw;
  if (manifest.exportedAt !== undefined && (!Number.isFinite(Date.parse(manifest.exportedAt))
    || new Date(manifest.exportedAt).toISOString() !== manifest.exportedAt)) throw new Error('Invalid exportedAt timestamp.');
  const expected = new Map<string, PackManifest['files'][number]>();
  for (const file of manifest.files) {
    const isData = dataNames.some(name => file.path === `${name}.json`);
    const isAsset = /^assets\/[a-f0-9]{64}\.(png|jpg|gif|webp|wav|mp3|ogg|flac)$/.test(file.path);
    if ((!isData && !isAsset) || file.kind !== (isData ? 'data' : 'asset')) throw new Error(`Invalid file path or kind: ${file.path}`);
    if (expected.has(file.path)) throw new Error(`Duplicate manifest path: ${file.path}`);
    expected.set(file.path, file);
  }
  const expectedPaths = [...expected.keys(), 'manifest.json'].sort();
  if (!sameJson(actual, expectedPaths)) throw new Error(`File inventory mismatch: missing [${expectedPaths.filter(path => !actual.includes(path)).join(', ')}]; unexpected [${actual.filter(path => !expectedPaths.includes(path)).join(', ')}].`);
  const bytesByPath = new Map<string, Buffer>();
  for (const file of expected.values()) {
    const bytes = readFileSync(join(directory, file.path));
    if (bytes.length !== file.byteLength) throw new Error(`Byte length mismatch: ${file.path}`);
    if (hash(bytes) !== file.sha256) throw new Error(`SHA-256 mismatch: ${file.path}`);
    bytesByPath.set(file.path, bytes);
  }
  const data: Record<string, unknown> = {};
  for (const name of dataNames) {
    const bytes = bytesByPath.get(`${name}.json`);
    if (!bytes) throw new Error(`Missing required data file: ${name}.json`);
    try { data[name] = JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error(`Invalid JSON: ${name}.json`); }
  }
  const content = { schemaVersion, ...data, assets: manifest.assets };
  if (!Value.Check(packContent, content)) {
    const issue = Value.Errors(packContent, content).First();
    throw new Error(`Invalid pack content: ${issue?.path} ${issue?.message}`);
  }
  const assetPaths = new Set<string>();
  const assetIds = new Set<string>();
  for (const asset of manifest.assets) {
    if (assetIds.has(asset.assetId)) throw new Error(`Duplicate asset ID: ${asset.assetId}`);
    assetIds.add(asset.assetId);
    const ext = assetExtensions[asset.contentType];
    const file = expected.get(asset.filePath);
    if (!ext || asset.filePath !== `assets/${asset.sha256}${ext}` || asset.kind !== asset.contentType.split('/')[0]
      || file?.kind !== 'asset' || file.sha256 !== asset.sha256 || file.byteLength !== asset.byteLength || file.contentType !== asset.contentType) {
      throw new Error(`Asset metadata mismatch: ${asset.assetId}`);
    }
    assetPaths.add(asset.filePath);
  }
  if ([...expected.values()].some(file => file.kind === 'asset' && !assetPaths.has(file.path))) throw new Error('Unreferenced manifest asset file.');
  if (contentDigest(content) !== manifest.contentSha256) throw new Error('contentSha256 mismatch.');
  if (manifest.options.projectId !== content.world.project.projectId || !sameJson(manifest.project, content.world.project)
    || !sameJson(manifest.parentChain, content.world.parentChain) || !sameJson(manifest.counts, contentCounts(content))) {
    throw new Error('Manifest project, parentChain or counts mismatch.');
  }
  return manifest;
}

function validateOutput(out: string, source: string) {
  noLinks(out);
  if (out === parse(out).root || inside(out, process.cwd()) || inside(out, source)) throw new Error(`Unsafe output directory: ${out}`);
  if (!exists(out)) return;
  if (!lstatSync(out).isDirectory()) throw new Error('Output must be a directory.');
  if (readdirSync(out).length) verifyPack(out); // Never replace arbitrary user content or a damaged bundle.
}
function removeStaging(path: string, parent: string, prefix: string) {
  const absolute = resolve(path);
  if (dirname(absolute) !== parent || !relative(parent, absolute).startsWith(prefix)) throw new Error('Unsafe staging cleanup path.');
  if (!exists(absolute)) return;
  noLinks(absolute);
  inventory(absolute);
  rmSync(absolute, { recursive: true, force: true });
}

function exportPack(values: Map<string, string>, flags: Set<string>) {
  const options: PackOptions = normalizeOptions({ projectId: values.get('--project')!, includeParent: !flags.has('--no-parent'),
    includeBranches: !flags.has('--no-branches'), includeUnadoptedScenes: flags.has('--include-unadopted'),
    includeWipEntries: flags.has('--include-wip'), requireSlugs: flags.has('--require-slugs') });
  const source = resolve(values.get('--db') ?? join(dataDir(), 'sth.sqlite'));
  const out = resolve(values.get('--out')!);
  // Resolve the source before checking overlap so a DB alias cannot be replaced with the output.
  const actualSource = realpathSync(source);
  const db = new DatabaseSync(source, { readOnly: true });
  let staging: string | undefined;
  let lock: number | undefined;
  let lockPath: string | undefined;
  const parent = dirname(out);
  try {
    db.exec('BEGIN');
    const pack = buildStoryPack(db, options);
    if (!Value.Check(storyPack, pack)) throw new Error('The database contains invalid story pack metadata.');
    if (flags.has('--strict') && pack.validation.errors.length) {
      console.error(serializeJson({ error: 'export_validation_failed', projectId: options.projectId, validation: pack.validation }, true));
      process.exitCode = 1;
      return;
    }
    validateOutput(out, actualSource);
    mkdirSync(parent, { recursive: true });
    noLinks(parent);
    lockPath = join(parent, `.${parse(out).base}.sth-export.lock`);
    lock = openSync(lockPath, 'wx', 0o600);
    validateOutput(out, actualSource);
    staging = mkdtempSync(join(parent, '.sth-pack-stage-'));
    const files: PackManifest['files'] = [];
    const write = (path: string, bytes: Buffer, kind: 'data' | 'asset', contentType?: string) => {
      writeFileSync(join(staging!, path), bytes, { flag: 'wx' });
      files.push({ path, kind, sha256: hash(bytes), byteLength: bytes.length, ...(contentType === undefined ? {} : { contentType }) });
    };
    for (const name of dataNames) write(`${name}.json`, jsonBytes(pack[name]), 'data', 'application/json');
    if (pack.assets.length) mkdirSync(join(staging, 'assets'));
    const written = new Set<string>();
    for (const asset of pack.assets) {
      const binary = readAssetBinary(db, asset.assetId);
      if (hash(binary.bytes) !== asset.sha256 || binary.bytes.length !== asset.byteLength) throw new Error(`Asset bytes do not match metadata: ${asset.assetId}`);
      if (!written.has(asset.filePath)) write(asset.filePath, binary.bytes, 'asset', asset.contentType);
      written.add(asset.filePath);
    }
    db.exec('COMMIT');
    const manifest: PackManifest = { schemaVersion, ...(flags.has('--deterministic') ? {} : { exportedAt: new Date().toISOString() }),
      contentSha256: pack.contentSha256, options: normalizeOptions(options), project: pack.world.project, parentChain: pack.world.parentChain,
      counts: pack.counts, validation: pack.validation, assets: pack.assets,
      files: files.sort((a, b) => compareKeys([a.path], [b.path])) };
    writeFileSync(join(staging, 'manifest.json'), jsonBytes(manifest), { flag: 'wx' });
    verifyPack(staging);
    validateOutput(out, actualSource);
    let previous: string | undefined;
    if (exists(out)) {
      previous = mkdtempSync(join(parent, '.sth-pack-previous-'));
      rmdirSync(previous);
      renameSync(out, previous);
    }
    try { renameSync(staging, out); }
    catch (error) {
      if (previous) {
        try { renameSync(previous, out); }
        catch { throw new Error(`Swap failed; previous complete export preserved at ${previous}. Original error: ${String(error)}`); }
      }
      throw error;
    }
    staging = undefined;
    if (previous) removeStaging(previous, parent, '.sth-pack-previous-');
    console.log(serializeJson({ directory: out, contentSha256: pack.contentSha256, counts: pack.counts, validation: pack.validation }, true));
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
    try { if (staging) removeStaging(staging, parent, '.sth-pack-stage-'); }
    finally { if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath!); } }
  }
}

try {
  const { values, flags } = argumentsOf(process.argv.slice(2));
  if (values.has('--verify')) {
    const manifest = verifyPack(resolve(values.get('--verify')!));
    console.log(serializeJson({ verified: true, contentSha256: manifest.contentSha256, files: manifest.files.length }, true));
  } else exportPack(values, flags);
} catch (error) {
  console.error(serializeJson({ error: 'export_pack_failed', message: error instanceof Error ? error.message : String(error) }, true));
  process.exitCode = 1;
}
