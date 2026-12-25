// Generates offline, CSP-safe Vue icon components from @iconify-json/f7 (Apple SF Symbols-style).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(root, 'node_modules/@iconify-json/f7/icons.json');
const outputPath = resolve(root, 'frontend/components/icons/solar.ts');

const MANIFEST = [
  // Outline / default icons — 76
  ['AdjustmentsHorizontalIcon', 'slider-horizontal-3'],
  ['ArrowDownIcon', 'arrow-down'],
  ['ArrowDownOnSquareIcon', 'arrow-down-doc'],
  ['ArrowDownTrayIcon', 'arrow-down-to-line'],
  ['ArrowLeftIcon', 'arrow-left'],
  ['ArrowPathIcon', 'arrow-2-circlepath'],
  ['ArrowRightIcon', 'arrow-right'],
  ['ArrowTopRightOnSquareIcon', 'arrow-up-right-square'],
  ['ArrowUpIcon', 'arrow-up'],
  ['ArrowUpOnSquareIcon', 'square-arrow-up'],
  ['ArrowUpTrayIcon', 'arrow-up-to-line'],
  ['ArrowUturnLeftIcon', 'arrow-uturn-left'],
  ['ArrowUturnRightIcon', 'arrow-uturn-right'],
  ['ArrowsPointingOutIcon', 'arrow-up-left-arrow-down-right'],
  ['ArrowsRightLeftIcon', 'arrow-left-right'],
  ['Bars3BottomLeftIcon', 'line-horizontal-3-decrease'],
  ['BeakerIcon', 'wand-stars'],
  ['BookOpenIcon', 'book'],
  ['BookmarkIcon', 'bookmark'],
  ['CheckCircleIcon', 'checkmark-circle'],
  ['CheckIcon', 'checkmark'],
  ['ChevronDownIcon', 'chevron-down'],
  ['ChevronLeftIcon', 'chevron-left'],
  ['ChevronRightIcon', 'chevron-right'],
  ['ChevronUpIcon', 'chevron-up'],
  ['ClipboardDocumentCheckIcon', 'doc-checkmark'],
  ['ClockIcon', 'clock'],
  ['CodeBracketIcon', 'chevron-left-slash-chevron-right'],
  ['Cog6ToothIcon', 'gear-alt'],
  ['DocumentDuplicateIcon', 'doc-on-doc'],
  ['DocumentPlusIcon', 'doc-append'],
  ['DocumentTextIcon', 'doc-text'],
  ['EllipsisHorizontalIcon', 'ellipsis'],
  ['EllipsisVerticalIcon', 'ellipsis-vertical'],
  ['ExclamationCircleIcon', 'exclamationmark-circle'],
  ['ExclamationTriangleIcon', 'exclamationmark-triangle'],
  ['EyeIcon', 'eye'],
  ['FolderIcon', 'folder'],
  ['FolderPlusIcon', 'folder-badge-plus'],
  ['GlobeAltIcon', 'globe'],
  ['HandThumbDownIcon', 'hand-thumbsdown'],
  ['HeartIcon', 'heart'],
  ['HomeIcon', 'house'],
  ['InformationCircleIcon', 'info-circle'],
  ['LinkIcon', 'link'],
  ['LinkSlashIcon', 'link-circle'],
  ['MagnifyingGlassIcon', 'search'],
  ['MapIcon', 'compass'],
  ['MapPinIcon', 'placemark'],
  ['MinusCircleIcon', 'minus-circle'],
  ['MinusIcon', 'minus'],
  ['MusicalNoteIcon', 'music-note'],
  ['PanelLeftCloseIcon', 'sidebar-left'],
  ['PanelLeftOpenIcon', 'sidebar-left'],
  ['PencilIcon', 'pencil'],
  ['PencilSquareIcon', 'square-pencil'],
  ['PhotoIcon', 'photo-on-rectangle'],
  ['PlayIcon', 'play'],
  ['PlusIcon', 'plus'],
  ['QuestionMarkCircleIcon', 'question-circle'],
  ['ScaleIcon', 'checkmark-seal'],
  ['ShieldCheckIcon', 'checkmark-shield'],
  ['SparklesIcon', 'sparkles'],
  ['Square3Stack3DIcon', 'square-stack-3d-up'],
  ['Squares2X2Icon', 'square-grid-2x2'],
  ['StopIcon', 'stop'],
  ['SwatchIcon', 'paintbrush'],
  ['TagIcon', 'tag'],
  ['TrashIcon', 'trash'],
  ['UserIcon', 'person'],
  ['UsersIcon', 'person-2'],
  ['ViewColumnsIcon', 'rectangle-split-3x1'],
  ['ViewfinderCircleIcon', 'viewfinder'],
  ['WifiIcon', 'wifi'],
  ['XCircleIcon', 'xmark-circle'],
  ['XMarkIcon', 'xmark'],
  // Active solid-fill icons — 7
  ['BookOpenActiveIcon', 'book-fill'],
  ['ClipboardDocumentCheckActiveIcon', 'doc-checkmark-fill'],
  ['Cog6ToothActiveIcon', 'gear-alt-fill'],
  ['DocumentTextActiveIcon', 'doc-text-fill'],
  ['HeartSolidIcon', 'heart-fill'],
  ['HomeActiveIcon', 'house-fill'],
  ['PhotoActiveIcon', 'photo-fill-on-rectangle-fill'],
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
  const defaultW = dataset.width ?? 56;
  const defaultH = dataset.height ?? 56;
  const lines = [
    '// Generated by scripts/generate-solar-icons.mjs from @iconify-json/f7. Do not edit manually.',
    "import { h, type FunctionalComponent, type SVGAttributes, type VNode } from 'vue'",
    '',
    'type IconNode = readonly [tag: string, attrs: Record<string, string>, children?: readonly IconNode[]]',
    '',
    'function renderNodes(nodes: readonly IconNode[]): VNode[] {',
    '  return nodes.map(([tag, attrs, children]) => h(tag, attrs, children ? renderNodes(children) : undefined))',
    '}',
    '',
    'function icon(nodes: readonly IconNode[], viewBox: string): FunctionalComponent<SVGAttributes> {',
    "  return (_props, { attrs }) => h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox, fill: 'currentColor', 'aria-hidden': 'true', ...attrs }, renderNodes(nodes))",
    '}',
    '',
  ];
  for (const [exportName, iconId] of MANIFEST) {
    const entry = dataset.icons?.[iconId];
    if (!entry?.body) throw new Error(`Missing F7 icon: ${iconId} (for ${exportName})`);
    const w = entry.width ?? defaultW;
    const h = entry.height ?? defaultH;
    const parsed = parseSvgBody(entry.body, iconId);
    lines.push(`export const ${exportName} = icon(${JSON.stringify(parsed)}, '0 0 ${w} ${h}')`);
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
  console.log(`Verified ${MANIFEST.length} generated F7 icon components.`);
} else {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generated, 'utf8');
  console.log(`Generated ${MANIFEST.length} F7 icon components -> frontend/components/icons/solar.ts`);
}
