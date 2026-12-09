import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, parse, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../src/database.ts';
import { buildReadable, renderReadable } from '../src/export/readable.ts';

const usage = 'Usage: npm run export:readable -- (--project <id> [--preset book-text|manuscript] [--include-missing-list] | --document <draft|diary|source|judgment>:<id> [--revision <n>]) --format md|html --out <file> [--db <file>]';
function noLinks(path: string) {
  let current = resolve(path);
  while (true) {
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Links are not allowed: ${current}`);
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}
function run(args: string[]) {
  const values = new Map<string, string>();
  const valued = new Set(['--project', '--preset', '--format', '--document', '--revision', '--out', '--db']);
  let includeMissingList = false;
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (name === '--include-missing-list' && !includeMissingList) { includeMissingList = true; continue; }
    if (!valued.has(name) || values.has(name) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(usage);
    values.set(name, args[++i]);
  }
  if (values.has('--project') === values.has('--document') || !values.has('--out')) throw new Error(usage);
  const format = values.get('--format') ?? 'md';
  const single = values.get('--document')?.match(/^(draft|diary|source|judgment):(.+)$/);
  if (values.has('--document') && (!single || values.has('--preset') || includeMissingList)) throw new Error(usage);
  if (values.has('--project') && values.has('--revision')) throw new Error(usage);
  const revision = values.get('--revision');
  if (revision !== undefined && (!/^[1-9]\d*$/.test(revision) || !Number.isSafeInteger(Number(revision)))) throw new Error(usage);
  const source = resolve(values.get('--db') ?? join(dataDir(), 'sth.sqlite'));
  const out = resolve(values.get('--out')!);
  noLinks(source); noLinks(out);
  const leaf = parse(out).base;
  if (out === realpathSync(source) || !['md', 'html'].includes(format) || extname(out) !== `.${format}`
    || /[<>:"|?*\u0000-\u001f]/.test(leaf) || /[. ]$/.test(leaf)
    || /^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(leaf)
    || leaf.length > 180 || !lstatSync(source).isFile() || !lstatSync(dirname(out)).isDirectory()) throw new Error('Unsafe output or database path. Use a new .md/.html file in an existing directory.');
  // Refuse existing files (including hard links), databases, symlinks and special files.
  if (lstatSync(out, { throwIfNoEntry: false })) throw new Error('Output already exists. Choose a new file.');
  const db = new DatabaseSync(source, { readOnly: true });
  let snapshot: ReturnType<typeof buildReadable>;
  try { snapshot = buildReadable(db, single ? { target: 'document', kind: single[1], id: single[2], format,
    ...(revision === undefined ? {} : { revision: Number(revision) }) }
    : { target: 'project', projectId: values.get('--project'), preset: values.get('--preset') ?? 'book-text', format, includeMissingList }); }
  finally { db.close(); }
  const bytes = renderReadable(snapshot);
  noLinks(out);
  const fd = openSync(out, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    if (!fstatSync(fd).isFile()) throw new Error('Output must be a regular file.');
    writeFileSync(fd, bytes);
  } finally { closeSync(fd); }
  console.log(JSON.stringify({ path: out, ...snapshot.prepared }, null, 2));
}
try { run(process.argv.slice(2)); }
catch (error) { console.error(JSON.stringify({ error: 'export_readable_failed', message: error instanceof Error ? error.message : String(error) })); process.exitCode = 1; }
