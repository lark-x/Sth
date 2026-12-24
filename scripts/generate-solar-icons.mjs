// Generates offline, CSP-safe Vue icon components from @iconify-json/solar.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(root, 'node_modules/@iconify-json/solar/icons.json');
const outputPath = resolve(root, 'frontend/components/icons/solar.ts');

const MANIFEST = [
  // Linear (outline) icons — 76
  ['AdjustmentsHorizontalIcon', 'tuning-2-linear'],
  ['ArrowDownIcon', 'arrow-down-linear'],
  ['ArrowDownOnSquareIcon', 'import-linear'],
  ['ArrowDownTrayIcon', 'download-minimalistic-linear'],
  ['ArrowLeftIcon', 'arrow-left-linear'],
  ['ArrowPathIcon', 'refresh-linear'],
  ['ArrowRightIcon', 'arrow-right-linear'],
  ['ArrowTopRightOnSquareIcon', 'square-top-down-linear'],
  ['ArrowUpIcon', 'arrow-up-linear'],
  ['ArrowUpOnSquareIcon', 'export-linear'],
  ['ArrowUpTrayIcon', 'upload-minimalistic-linear'],
  ['ArrowUturnLeftIcon', 'undo-left-round-linear'],
  ['ArrowUturnRightIcon', 'undo-right-round-linear'],
  ['ArrowsPointingOutIcon', 'maximize-linear'],
  ['ArrowsRightLeftIcon', 'transfer-horizontal-linear'],
  ['Bars3BottomLeftIcon', 'hamburger-menu-linear'],
  ['BeakerIcon', 'test-tube-minimalistic-linear'],
  ['BookOpenIcon', 'book-bookmark-linear'],
  ['BookmarkIcon', 'bookmark-linear'],
  ['CheckCircleIcon', 'check-circle-linear'],
  ['CheckIcon', 'check-linear'],
  ['ChevronDownIcon', 'alt-arrow-down-linear'],
  ['ChevronLeftIcon', 'alt-arrow-left-linear'],
  ['ChevronRightIcon', 'alt-arrow-right-linear'],
  ['ChevronUpIcon', 'alt-arrow-up-linear'],
  ['ClipboardDocumentCheckIcon', 'checklist-minimalistic-linear'],
  ['ClockIcon', 'clock-circle-linear'],
  ['CodeBracketIcon', 'code-linear'],
  ['Cog6ToothIcon', 'settings-linear'],
  ['DocumentDuplicateIcon', 'copy-linear'],
  ['DocumentPlusIcon', 'document-add-linear'],
  ['DocumentTextIcon', 'document-text-linear'],
  ['EllipsisHorizontalIcon', 'menu-dots-linear'],
  ['EllipsisVerticalIcon', 'menu-dots-vertical-linear'],
  ['ExclamationCircleIcon', 'danger-circle-linear'],
  ['ExclamationTriangleIcon', 'danger-triangle-linear'],
  ['EyeIcon', 'eye-linear'],
  ['FolderIcon', 'folder-2-linear'],
  ['FolderPlusIcon', 'add-folder-linear'],
  ['GlobeAltIcon', 'global-linear'],
  ['HandThumbDownIcon', 'dislike-linear'],
  ['HeartIcon', 'heart-linear'],
  ['HomeIcon', 'home-2-linear'],
  ['InformationCircleIcon', 'info-circle-linear'],
  ['LinkIcon', 'link-minimalistic-2-linear'],
  ['LinkSlashIcon', 'unlink-minimalistic-linear'],
  ['MagnifyingGlassIcon', 'magnifier-linear'],
  ['MapIcon', 'compass-linear'],
  ['MapPinIcon', 'map-point-linear'],
  ['MinusCircleIcon', 'minus-circle-linear'],
  ['MinusIcon', 'minus-linear'],
  ['MusicalNoteIcon', 'music-note-linear'],
  ['PanelLeftCloseIcon', 'panel-left-close-linear'],
  ['PanelLeftOpenIcon', 'panel-left-open-linear'],
  ['PencilIcon', 'pen-2-linear'],
  ['PencilSquareIcon', 'pen-new-square-linear'],
  ['PhotoIcon', 'gallery-linear'],
  ['PlayIcon', 'play-linear'],
  ['PlusIcon', 'add-linear'],
  ['QuestionMarkCircleIcon', 'question-circle-linear'],
  ['ScaleIcon', 'justice-scale-linear'],
  ['ShieldCheckIcon', 'shield-check-linear'],
  ['SparklesIcon', 'stars-minimalistic-linear'],
  ['Square3Stack3DIcon', 'layers-minimalistic-linear'],
  ['Squares2X2Icon', 'widget-2-linear'],
  ['StopIcon', 'stop-linear'],
  ['SwatchIcon', 'palette-linear'],
  ['TagIcon', 'tag-horizontal-linear'],
  ['TrashIcon', 'trash-bin-trash-linear'],
  ['UserIcon', 'user-rounded-linear'],
  ['UsersIcon', 'users-group-rounded-linear'],
  ['ViewColumnsIcon', 'columns-2-linear'],
  ['ViewfinderCircleIcon', 'scanner-linear'],
  ['WifiIcon', 'wi-fi-linear'],
  ['XCircleIcon', 'close-circle-linear'],
  ['XMarkIcon', 'close-linear'],
  // Active Bold-Duotone / Bold icons — 7
  ['BookOpenActiveIcon', 'book-bookmark-bold-duotone'],
  ['ClipboardDocumentCheckActiveIcon', 'checklist-minimalistic-bold-duotone'],
  ['Cog6ToothActiveIcon', 'settings-bold-duotone'],
  ['DocumentTextActiveIcon', 'document-text-bold-duotone'],
  ['HeartSolidIcon', 'heart-bold'],
  ['HomeActiveIcon', 'home-2-bold-duotone'],
  ['PhotoActiveIcon', 'gallery-bold-duotone'],
];

const ALLOWED_TAGS = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);

function parseAttrs(raw, iconId) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  let consumed = 0;
  while ((match = attrRe.exec(raw)) !== null) {
    const gap = raw.slice(consumed, match.index);
    if (gap.trim()) throw new Error(`${iconId}: unexpected attribute syntax "${gap.trim()}"`);
    consumed = attrRe.lastIndex;
    const key = match[1];
    const value = match[2] ?? match[3] ?? '';
    if (key.toLowerCase() === 'style') throw new Error(`${iconId}: forbidden inline style attribute`);
    attrs[key] = value;
  }
  if (raw.slice(consumed).trim()) throw new Error(`${iconId}: trailing attribute syntax "${raw.slice(consumed).trim()}"`);
  return attrs;
}

function parseSvgBody(body, iconId) {
  const rootChildren = [];
  const stack = [rootChildren];
  const tagRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let match;
  while ((match = tagRe.exec(body)) !== null) {
    const between = body.slice(lastIndex, match.index);
    if (between.trim()) throw new Error(`${iconId}: unexpected text content "${between.trim()}"`);
    lastIndex = tagRe.lastIndex;
    const isClose = match[1] === '/';
    const tag = match[2];
    const rawAttrs = match[3] ?? '';
    const isSelfClose = match[4] === '/';
    if (!ALLOWED_TAGS.has(tag)) throw new Error(`${iconId}: unsupported SVG tag <${tag}>`);
    if (isClose) {
      if (rawAttrs.trim() || isSelfClose) throw new Error(`${iconId}: malformed closing tag </${tag}>`);
      if (stack.length <= 1) throw new Error(`${iconId}: unmatched closing tag </${tag}>`);
      stack.pop();
      continue;
    }
    const attrs = parseAttrs(rawAttrs, iconId);
    const node = [tag, attrs];
    stack[stack.length - 1].push(node);
    if (!isSelfClose) {
      const children = [];
      node.push(children);
      stack.push(children);
    }
  }
  if (body.slice(lastIndex).trim()) throw new Error(`${iconId}: trailing content "${body.slice(lastIndex).trim()}"`);
  if (stack.length !== 1) throw new Error(`${iconId}: unclosed SVG tag`);
  return rootChildren;
}

function renderOutput() {
  const dataset = JSON.parse(readFileSync(sourcePath, 'utf8'));
  const lines = [
    '// Generated by scripts/generate-solar-icons.mjs from @iconify-json/solar. Do not edit manually.',
    "import { h, type FunctionalComponent, type SVGAttributes, type VNode } from 'vue'",
    '',
    'type SolarNode = readonly [tag: string, attrs: Record<string, string>, children?: readonly SolarNode[]]',
    '',
    'function renderNodes(nodes: readonly SolarNode[]): VNode[] {',
    '  return nodes.map(([tag, attrs, children]) => h(tag, attrs, children ? renderNodes(children) : undefined))',
    '}',
    '',
    'function solar(nodes: readonly SolarNode[]): FunctionalComponent<SVGAttributes> {',
    "  return (_props, { attrs }) => h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', ...attrs }, renderNodes(nodes))",
    '}',
    '',
  ];
  for (const [exportName, solarId] of MANIFEST) {
    const entry = dataset.icons?.[solarId];
    if (!entry?.body) throw new Error(`Missing Solar icon: ${solarId} (for ${exportName})`);
    const parsed = parseSvgBody(entry.body, solarId);
    lines.push(`export const ${exportName} = solar(${JSON.stringify(parsed)})`);
  }
  return `${lines.join('\n')}\n`;
}

const checkOnly = process.argv.includes('--check');
const generated = renderOutput();

if (checkOnly) {
  let existing = '';
  try {
    existing = readFileSync(outputPath, 'utf8');
  } catch {
    console.error('frontend/components/icons/solar.ts is missing. Run: node scripts/generate-solar-icons.mjs');
    process.exit(1);
  }
  if (existing !== generated) {
    console.error('frontend/components/icons/solar.ts is out of date. Run: node scripts/generate-solar-icons.mjs');
    process.exit(1);
  }
  console.log(`Verified ${MANIFEST.length} generated Solar icon components.`);
} else {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generated, 'utf8');
  console.log(`Generated ${MANIFEST.length} Solar icon components -> frontend/components/icons/solar.ts`);
}
