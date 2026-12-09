import { defineOperation } from '../core/index.ts';
import { packOptions, storyPack } from './contracts.ts';
import { buildStoryPack } from './pack-builder.ts';
import { readableOptions, preparedReadable } from './readable-model.ts';
import { buildReadable } from './readable.ts';

export const exportOperations = [defineOperation({
  id: 'export.pack.snapshot', effect: 'read',
  description: 'Build a deterministic sth-story-pack/1 snapshot without file I/O. Includes current assigned cards, exact scene and adopted draft pins, effective confirmed decisions, active facts and asset metadata. Parent baselines and project branches default on; unadopted drafts and wip/excluded entries require explicit opt-in. Entities contains items and relations; story events, causal eventOrder and narratives are scoped to included scenes and branches. Run the standalone export:pack CLI to write or verify files.',
  inputSchema: packOptions, outputSchema: storyPack,
  run(input, { db }) { return buildStoryPack(db, input); },
}), defineOperation({
  id: 'export.readable.prepare', effect: 'read',
  description: 'Prepare a deterministic readable Markdown or offline HTML export of a project (book-text or manuscript) or an exact document revision. Returns options, counts, omissions, attachment notices, filename and fingerprint; never file bytes. Download through the owner HTTP export route or export:readable CLI.',
  inputSchema: readableOptions, outputSchema: preparedReadable,
  run(input, { db }) { return buildReadable(db, input).prepared; },
})];
