// Generates offline, CSP-safe Vue icon components from @iconify-json/hugeicons.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(root, 'node_modules/@iconify-json/hugeicons/icons.json');
const outputPath = resolve(root, 'frontend/components/icons/solar.ts');

const MANIFEST = [
  // Outline / default icons — 76
  ['AdjustmentsHorizontalIcon', 'preference-horizontal'],
  ['ArrowDownIcon', 'arrow-down-02'],
  ['ArrowDownOnSquareIcon', 'file-download'],
  ['ArrowDownTrayIcon', 'download-04'],
  ['ArrowLeftIcon', 'arrow-left-02'],
  ['ArrowPathIcon', 'refresh'],
  ['ArrowRightIcon', 'arrow-right-02'],
  ['ArrowTopRightOnSquareIcon', 'link-square-02'],
  ['ArrowUpIcon', 'arrow-up-02'],
  ['ArrowUpOnSquareIcon', 'share-01'],
  ['ArrowUpTrayIcon', 'upload-04'],
  ['ArrowUturnLeftIcon', 'arrow-turn-backward'],
  ['ArrowUturnRightIcon', 'arrow-turn-forward'],
  ['ArrowsPointingOutIcon', 'arrow-expand'],
  ['ArrowsRightLeftIcon', 'arrow-left-right'],
  ['Bars3BottomLeftIcon', 'menu-02'],
  ['BeakerIcon', 'magic-wand-01'],
  ['BookOpenIcon', 'book-open-01'],
  ['BookmarkIcon', 'bookmark-02'],
  ['CheckCircleIcon', 'checkmark-circle-02'],
  ['CheckIcon', 'tick-02'],
  ['ChevronDownIcon', 'arrow-down-01'],
  ['ChevronLeftIcon', 'arrow-left-01'],
  ['ChevronRightIcon', 'arrow-right-01'],
  ['ChevronUpIcon', 'arrow-up-01'],
  ['ClipboardDocumentCheckIcon', 'task-done-01'],
  ['ClockIcon', 'clock-01'],
  ['CodeBracketIcon', 'code'],
  ['Cog6ToothIcon', 'settings-01'],
  ['DocumentDuplicateIcon', 'copy-01'],
  ['DocumentPlusIcon', 'file-add'],
  ['DocumentTextIcon', 'note-01'],
  ['EllipsisHorizontalIcon', 'more-horizontal'],
  ['EllipsisVerticalIcon', 'more-vertical'],
  ['ExclamationCircleIcon', 'alert-circle'],
  ['ExclamationTriangleIcon', 'alert-02'],
  ['EyeIcon', 'view'],
  ['FolderIcon', 'folder-01'],
  ['FolderPlusIcon', 'folder-add'],
  ['GlobeAltIcon', 'globe-02'],
  ['HandThumbDownIcon', 'thumbs-down'],
  ['HeartIcon', 'favourite'],
  ['HomeIcon', 'home-09'],
  ['InformationCircleIcon', 'information-circle'],
  ['LinkIcon', 'link-01'],
  ['LinkSlashIcon', 'unlink-01'],
  ['MagnifyingGlassIcon', 'search-01'],
  ['MapIcon', 'discover-circle'],
  ['MapPinIcon', 'location-01'],
  ['MinusCircleIcon', 'remove-circle'],
  ['MinusIcon', 'minus-sign'],
  ['MusicalNoteIcon', 'music-note-01'],
  ['PanelLeftCloseIcon', 'panel-left-open'],
  ['PanelLeftOpenIcon', 'panel-left-close'],
  ['PencilIcon', 'pencil-edit-01'],
  ['PencilSquareIcon', 'pencil-edit-02'],
  ['PhotoIcon', 'image-02'],
  ['PlayIcon', 'play'],
  ['PlusIcon', 'plus-sign'],
  ['QuestionMarkCircleIcon', 'help-circle'],
  ['ScaleIcon', 'checkmark-badge-01'],
  ['ShieldCheckIcon', 'security-check'],
  ['SparklesIcon', 'sparkles'],
  ['Square3Stack3DIcon', 'layers-01'],
  ['Squares2X2Icon', 'grid-view'],
  ['StopIcon', 'stop'],
  ['SwatchIcon', 'paint-board'],
  ['TagIcon', 'tag-01'],
  ['TrashIcon', 'delete-02'],
  ['UserIcon', 'user'],
  ['UsersIcon', 'user-multiple'],
  ['ViewColumnsIcon', 'layout-3-column'],
  ['ViewfinderCircleIcon', 'full-screen'],
  ['WifiIcon', 'wifi-01'],
  ['XCircleIcon', 'cancel-circle'],
  ['XMarkIcon', 'cancel-01'],
  // Active duotone / solid icons — 7
  ['BookOpenActiveIcon', 'book-open-01', 'duotone'],
  ['ClipboardDocumentCheckActiveIcon', 'task-done-01', 'bold'],
  ['Cog6ToothActiveIcon', 'settings-01', 'duotone-path1'],
  ['DocumentTextActiveIcon', 'note-01', 'duotone'],
  ['HeartSolidIcon', 'favourite', 'solid'],
  ['HomeActiveIcon', 'home-09', 'duotone'],
  ['PhotoActiveIcon', 'image-02', 'duotone-path2'],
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

function boostStrokeWidth(nodes, targetWidth) {
  for (const node of nodes) {
    const attrs = node[1];
    if (attrs['stroke-width'] === '1.5') attrs['stroke-width'] = targetWidth;
    if (node[2]) boostStrokeWidth(node[2], targetWidth);
  }
}

function findNthPath(nodes, targetIndex) {
  const container = nodes.length === 1 && nodes[0][0] === 'g' && nodes[0][2] ? nodes[0][2] : nodes;
  let seen = 0;
  for (const node of container) {
    if (node[0] === 'path') {
      seen += 1;
      if (seen === targetIndex) return node;
    }
  }
  return undefined;
}

function applyMode(nodes, mode, iconId) {
  if (!mode) return nodes;
  if (mode === 'duotone') {
    boostStrokeWidth(nodes, '1.8');
    let tinted = false;
    for (const node of nodes) {
      if (node[1].fill === 'none') {
        node[1].fill = 'currentColor';
        node[1]['fill-opacity'] = '0.16';
        tinted = true;
      }
    }
    if (!tinted) throw new Error(`${iconId}: duotone mode found no root node with fill="none"`);
    return nodes;
  }
  if (mode === 'duotone-path1' || mode === 'duotone-path2') {
    boostStrokeWidth(nodes, '1.8');
    const targetIndex = mode === 'duotone-path1' ? 1 : 2;
    const pathNode = findNthPath(nodes, targetIndex);
    if (!pathNode) throw new Error(`${iconId}: ${mode} mode could not find path #${targetIndex}`);
    pathNode[1].fill = 'currentColor';
    pathNode[1]['fill-opacity'] = '0.16';
    return nodes;
  }
  if (mode === 'bold') {
    boostStrokeWidth(nodes, '1.9');
    return nodes;
  }
  if (mode === 'solid') {
    let filled = false;
    for (const node of nodes) {
      if (node[1].fill === 'none') {
        node[1].fill = 'currentColor';
        filled = true;
      }
    }
    if (!filled) throw new Error(`${iconId}: solid mode found no root node with fill="none"`);
    return nodes;
  }
  throw new Error(`${iconId}: unknown icon mode "${mode}"`);
}

function renderOutput() {
  const dataset = JSON.parse(readFileSync(sourcePath, 'utf8'));
  const defaultW = dataset.width ?? 24;
  const defaultH = dataset.height ?? 24;
  const lines = [
    '// Generated by scripts/generate-solar-icons.mjs from @iconify-json/hugeicons. Do not edit manually.',
    "import { h, type FunctionalComponent, type SVGAttributes, type VNode } from 'vue'",
    '',
    'type IconNode = readonly [tag: string, attrs: Record<string, string>, children?: readonly IconNode[]]',
    '',
    'function renderNodes(nodes: readonly IconNode[]): VNode[] {',
    '  return nodes.map(([tag, attrs, children]) => h(tag, attrs, children ? renderNodes(children) : undefined))',
    '}',
    '',
    'function icon(nodes: readonly IconNode[], viewBox: string): FunctionalComponent<SVGAttributes> {',
    "  return (_props, { attrs }) => h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox, fill: 'none', 'aria-hidden': 'true', ...attrs }, renderNodes(nodes))",
    '}',
    '',
  ];
  for (const [exportName, iconId, mode] of MANIFEST) {
    const entry = dataset.icons?.[iconId];
    if (!entry?.body) throw new Error(`Missing Hugeicons icon: ${iconId} (for ${exportName})`);
    const w = entry.width ?? defaultW;
    const h = entry.height ?? defaultH;
    const parsed = applyMode(parseSvgBody(entry.body, iconId), mode, iconId);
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
  console.log(`Verified ${MANIFEST.length} generated Hugeicons icon components.`);
} else {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generated, 'utf8');
  console.log(`Generated ${MANIFEST.length} Hugeicons icon components -> frontend/components/icons/solar.ts`);
}
