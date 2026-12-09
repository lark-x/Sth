import { createHash } from 'node:crypto';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { OperationError } from '../core/index.ts';
import { id, revision, strict } from '../sources/contracts.ts';

export const templateVersion = 'sth-readable/1';
export const maxReadableBytes = 32 * 1024 * 1024;
const format = Type.Union([Type.Literal('md'), Type.Literal('html')]);
const preset = Type.Union([Type.Literal('manuscript'), Type.Literal('book-text')]);
export const documentKind = Type.Union([Type.Literal('draft'), Type.Literal('diary'), Type.Literal('source'), Type.Literal('judgment')]);
export const readableOptions = Type.Union([
  Type.Object({ target: Type.Literal('project'), projectId: id, preset: Type.Optional(preset),
    format: Type.Optional(format), includeMissingList: Type.Optional(Type.Boolean()) }, strict),
  Type.Object({ target: Type.Literal('document'), kind: documentKind, id, revision: Type.Optional(revision),
    format: Type.Optional(format) }, strict),
]);
export type ReadableInput = Static<typeof readableOptions>;
export type ReadableOptions = (Extract<ReadableInput, { target: 'project' }> & { preset: 'manuscript' | 'book-text'; includeMissingList: boolean; format: 'md' | 'html' })
  | (Extract<ReadableInput, { target: 'document' }> & { format: 'md' | 'html' });
export function normalizeReadableOptions(input: unknown): ReadableOptions {
  if (!Value.Check(readableOptions, input)) throw new OperationError(400, 'readable_invalid_options', '导出选项无效。');
  return input.target === 'project'
    ? { ...input, preset: input.preset ?? 'book-text', format: input.format ?? 'md', includeMissingList: input.includeMissingList ?? false }
    : { ...input, format: input.format ?? 'md' };
}
const mediaSchema = Type.Object({ assetId: id, kind: Type.Union([Type.Literal('image'), Type.Literal('audio')]), name: Type.Optional(Type.String()) }, strict);
const missingSchema = Type.Object({ code: Type.String(), id: Type.String(), title: Type.String(), message: Type.String() }, strict);
const count = Type.Integer({ minimum: 0 });
const countsSchema = Type.Object({ chapters: count, scenes: count, adoptedScenes: count, characters: count,
  entities: count, relations: count, decisions: count, facts: count, branches: count, documents: count, attachments: count }, strict);
export const preparedReadable = Type.Object({ options: readableOptions, title: Type.String(), filename: Type.String(),
  fingerprint: Type.String({ pattern: '^[a-f0-9]{64}$' }), templateVersion: Type.Literal(templateVersion),
  counts: countsSchema, missing: Type.Array(missingSchema), attachments: Type.Array(mediaSchema), attachmentNotice: Type.String() }, strict);
export type PreparedReadable = Static<typeof preparedReadable>;
export type Media = Static<typeof mediaSchema>;
export type Missing = Static<typeof missingSchema>;
export type Block = { type: 'text'; text: string } | { type: 'quote'; text: string; citation: string; targetAnchor?: string }
  | ({ type: 'media' } & Media) | { type: 'table'; headers: string[]; rows: string[][] } | { type: 'divider' };
export type Section = { anchor: string; title: string; level: number; chapter?: boolean; blocks: Block[] };
/** Presentation only. Versions and stable identities survive a future ZIP projection. */
export type ReadableDocument = { title: string; metadata: string[]; sections: Section[]; versions: string[];
  counts: PreparedReadable['counts']; missing: Missing[]; attachments: Media[] };
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const anchor = (identity: string) => 's-' + sha256(identity).slice(0, 24);
export const text = (value: string): Block => ({ type: 'text', text: value });
export function document(title: string): ReadableDocument {
  return { title, metadata: [], sections: [], versions: [], missing: [], attachments: [], counts: {
    chapters: 0, scenes: 0, adoptedScenes: 0, characters: 0, entities: 0, relations: 0, decisions: 0, facts: 0, branches: 0, documents: 0, attachments: 0,
  } };
}
export function section(doc: ReadableDocument, identity: string, title: string, level = 2, blocks: Block[] = []): Section {
  const result = { anchor: anchor(identity), title, level, blocks };
  doc.sections.push(result);
  return result;
}
export function safeFilename(title: string, identity: string, format: 'md' | 'html'): string {
  let stem = title.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (!stem) stem = 'Sth';
  if (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(stem)) stem = '_' + stem;
  // Bound UTF-16 length too; never split a surrogate pair.
  stem = Array.from(stem).reduce((out, char) => out.length + char.length <= 100 ? out + char : out, '').replace(/[. ]+$/g, '');
  return `${stem}-${sha256(identity).slice(0, 12)}.${format}`;
}
export function attachmentDisposition(filename: string) {
  const ext = filename.endsWith('.html') ? 'html' : 'md';
  const encoded = encodeURIComponent(filename).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="sth-${sha256(filename).slice(0, 12)}.${ext}"; filename*=UTF-8''${encoded}`;
}
