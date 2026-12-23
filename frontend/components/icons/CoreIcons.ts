import { defineComponent, h, type PropType } from 'vue'

const baseAttrs = {
  viewBox: '0 0 24 24',
  fill: 'none',
  'aria-hidden': 'true',
} as const

const strokeAttrs = {
  stroke: 'currentColor',
  'stroke-width': 1.65,
  'stroke-linecap': 'round' as const,
  'stroke-linejoin': 'round' as const,
}

function makeSimpleIcon(name: string, renderBody: () => ReturnType<typeof h> | Array<ReturnType<typeof h>>) {
  return defineComponent({
    name,
    setup() {
      return () => h('svg', baseAttrs, renderBody())
    },
  })
}

function makeActiveIcon(
  name: string,
  renderInactive: () => ReturnType<typeof h> | Array<ReturnType<typeof h>>,
  renderActive: () => ReturnType<typeof h> | Array<ReturnType<typeof h>>,
) {
  return defineComponent({
    name,
    props: {
      active: { type: Boolean as PropType<boolean>, default: false },
    },
    setup(props) {
      return () => h('svg', baseAttrs, props.active ? renderActive() : renderInactive())
    },
  })
}

/** 极简文学缎带 S 字标，无底框，配合主题强调色使用。 */
export const SthMark = makeSimpleIcon('SthMark', () => [
  h('path', {
    d: 'M15.8 7.05c-.9-1.15-2.25-1.8-3.85-1.8-2.65 0-4.4 1.38-4.4 3.35 0 2.02 1.72 2.86 4.48 3.44 2.75.58 4.42 1.44 4.42 3.48 0 2.06-1.82 3.53-4.62 3.53-1.86 0-3.42-.72-4.43-2.02',
    stroke: 'currentColor',
    'stroke-width': 2.25,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }),
  h('path', {
    d: 'M18.65 5.4c.12 1.05.55 1.48 1.6 1.6-1.05.12-1.48.55-1.6 1.6-.12-1.05-.55-1.48-1.6-1.6 1.05-.12 1.48-.55 1.6-1.6Z',
    fill: 'currentColor',
  }),
])

/** 今天（拱门小屋）。 */
export const IconToday = makeActiveIcon(
  'IconToday',
  () => [
    h('path', {
      d: 'M4.25 10.75L11.35 4.4a1 1 0 0 1 1.3 0l7.1 6.35',
      ...strokeAttrs,
    }),
    h('path', {
      d: 'M6.25 9.25v9A1.75 1.75 0 0 0 8 20h8a1.75 1.75 0 0 0 1.75-1.75v-9',
      ...strokeAttrs,
    }),
    h('path', {
      d: 'M10.25 20v-4.25a1.75 1.75 0 0 1 3.5 0V20',
      ...strokeAttrs,
    }),
  ],
  () => [
    h('path', {
      d: 'M11.15 3.85a1.3 1.3 0 0 1 1.7 0l7.2 6.35a1 1 0 0 1-.66 1.75H18.5v6.3a2 2 0 0 1-2 2H14v-4.5a2 2 0 0 0-4 0v4.5H7.5a2 2 0 0 1-2-2v-6.3h-.89a1 1 0 0 1-.66-1.75l7.2-6.35Z',
      fill: 'currentColor',
    }),
  ],
)

/** 记录（圆角便签卡与双行镂空）。 */
export const IconRecords = makeActiveIcon(
  'IconRecords',
  () => [
    h('rect', {
      x: 5,
      y: 3.75,
      width: 14,
      height: 16.5,
      rx: 3,
      ...strokeAttrs,
    }),
    h('path', {
      d: 'M8.75 9.25h6.5M8.75 13.25h4.25',
      ...strokeAttrs,
    }),
  ],
  () => [
    h('path', {
      d: 'M8 3.5h8A3.25 3.25 0 0 1 19.25 6.75v10.5A3.25 3.25 0 0 1 16 20.5H8a3.25 3.25 0 0 1-3.25-3.25V6.75A3.25 3.25 0 0 1 8 3.5Zm1.25 5a.75.75 0 0 0 0 1.5h5.5a.75.75 0 0 0 0-1.5h-5.5Zm0 4.25a.75.75 0 0 0 0 1.5h3.25a.75.75 0 0 0 0-1.5H9.25Z',
      fill: 'currentColor',
      'fill-rule': 'evenodd',
      'clip-rule': 'evenodd',
    }),
  ],
)

/** 作品（舒展双页开卷）。 */
export const IconBooks = makeActiveIcon(
  'IconBooks',
  () => [
    h('path', {
      d: 'M12 6.25c-1.85-1.4-4.55-1.85-7.25-1.45a1.25 1.25 0 0 0-1.05 1.23v11.15a1.2 1.2 0 0 0 1.38 1.18c2.45-.36 4.95.08 6.92 1.39m0-13.5c1.85-1.4 4.55-1.85 7.25-1.45a1.25 1.25 0 0 1 1.05 1.23v11.15a1.2 1.2 0 0 1-1.38 1.18c-2.45-.36-4.95.08-6.92 1.39m0-13.5v13.5',
      ...strokeAttrs,
    }),
  ],
  () => [
    h('path', {
      d: 'M11.25 5.95c-1.7-1.2-4.25-1.6-6.7-1.23A1.5 1.5 0 0 0 3.25 6.2v11.1a1.45 1.45 0 0 0 1.68 1.43c2.25-.33 4.5.06 6.32 1.22V5.95Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M12.75 5.95c1.7-1.2 4.25-1.6 6.7-1.23a1.5 1.5 0 0 1 1.3 1.48v11.1a1.45 1.45 0 0 1-1.68 1.43c-2.25-.33-4.5.06-6.32 1.22V5.95Z',
      fill: 'currentColor',
    }),
  ],
)

/** 图库（单框圆角画幅，避免重叠线框噪点）。 */
export const IconGallery = makeActiveIcon(
  'IconGallery',
  () => [
    h('rect', {
      x: 3.75,
      y: 4.75,
      width: 16.5,
      height: 14.5,
      rx: 3.25,
      ...strokeAttrs,
    }),
    h('circle', {
      cx: 8.75,
      cy: 9.5,
      r: 1.25,
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M4.25 16.4l4.55-3.9a1.65 1.65 0 0 1 2.22.07l4.63 4.43',
      ...strokeAttrs,
    }),
    h('path', {
      d: 'M13.5 14.95l1.85-1.65a1.5 1.5 0 0 1 2.04.04l2.36 2.26',
      ...strokeAttrs,
    }),
  ],
  () => [
    h('path', {
      d: 'M7 4.5h10a3.5 3.5 0 0 1 3.5 3.5v8a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 16V8A3.5 3.5 0 0 1 7 4.5Zm1.75 6.3a1.45 1.45 0 1 0 0-2.9 1.45 1.45 0 0 0 0 2.9ZM3.5 15.1l4.9-4.15a1.65 1.65 0 0 1 2.18.06l3.32 3.04 1.4-1.22a1.45 1.45 0 0 1 1.94.04l3.26 3.03v1.9l-4.2-3.88-1.88 1.62a.95.95 0 0 1-1.28-.02l-3.65-3.34-6 5.07V15.1Z',
      fill: 'currentColor',
      'fill-rule': 'evenodd',
      'clip-rule': 'evenodd',
    }),
  ],
)

export const IconBack = makeSimpleIcon('IconBack', () => [
  h('path', {
    d: 'M15 5.5L8.5 12L15 18.5',
    stroke: 'currentColor',
    'stroke-width': 1.85,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }),
])

export const IconChevronRight = makeSimpleIcon('IconChevronRight', () => [
  h('path', {
    d: 'M9.5 6.5L15 12l-5.5 5.5',
    stroke: 'currentColor',
    'stroke-width': 1.75,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }),
])

export const IconClose = makeSimpleIcon('IconClose', () => [
  h('path', {
    d: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
    stroke: 'currentColor',
    'stroke-width': 1.75,
    'stroke-linecap': 'round',
  }),
])

export const IconSearch = makeSimpleIcon('IconSearch', () => [
  h('circle', { cx: 11, cy: 11, r: 6.75, ...strokeAttrs }),
  h('path', { d: 'M16 16l4 4', ...strokeAttrs }),
])

/** 极简六齿设置齿轮。 */
export const IconSettings = makeActiveIcon(
  'IconSettings',
  () => [
    h('circle', { cx: 12, cy: 12, r: 2.9, ...strokeAttrs }),
    h('path', {
      d: 'M10.15 4.2a1.9 1.9 0 0 1 3.7 0l.23 1.2a6.9 6.9 0 0 1 1.63.94l1.14-.4a1.9 1.9 0 0 1 1.85 3.2l-.91.8a6.9 6.9 0 0 1 0 1.88l.91.8a1.9 1.9 0 0 1-1.85 3.2l-1.14-.4a6.9 6.9 0 0 1-1.63.94l-.23 1.2a1.9 1.9 0 0 1-3.7 0l-.23-1.2a6.9 6.9 0 0 1-1.63-.94l-1.14.4a1.9 1.9 0 0 1-1.85-3.2l.91-.8a6.9 6.9 0 0 1 0-1.88l-.91-.8a1.9 1.9 0 0 1 1.85-3.2l1.14.4a6.9 6.9 0 0 1 1.63-.94l.23-1.2Z',
      ...strokeAttrs,
    }),
  ],
  () => [
    h('path', {
      d: 'M10.15 4.2a1.9 1.9 0 0 1 3.7 0l.23 1.2a6.9 6.9 0 0 1 1.63.94l1.14-.4a1.9 1.9 0 0 1 1.85 3.2l-.91.8a6.9 6.9 0 0 1 0 1.88l.91.8a1.9 1.9 0 0 1-1.85 3.2l-1.14-.4a6.9 6.9 0 0 1-1.63.94l-.23 1.2a1.9 1.9 0 0 1-3.7 0l-.23-1.2a6.9 6.9 0 0 1-1.63-.94l-1.14.4a1.9 1.9 0 0 1-1.85-3.2l.91-.8a6.9 6.9 0 0 1 0-1.88l-.91-.8a1.9 1.9 0 0 1 1.85-3.2l1.14.4a6.9 6.9 0 0 1 1.63-.94l.23-1.2ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
      fill: 'currentColor',
      'fill-rule': 'evenodd',
      'clip-rule': 'evenodd',
    }),
  ],
)

export const IconCompose = makeSimpleIcon('IconCompose', () => [
  h('path', {
    d: 'M12.25 4.5H7.5A3 3 0 0 0 4.5 7.5v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-4.75',
    ...strokeAttrs,
  }),
  h('path', {
    d: 'M18.35 4.35a1.75 1.75 0 0 1 2.48 2.47L12.6 15.05l-3.35.87.87-3.35 8.23-8.22Z',
    ...strokeAttrs,
  }),
])

export const IconTasks = makeActiveIcon(
  'IconTasks',
  () => [
    h('path', { d: 'M4.75 8.25l1.75 1.75L9.75 6.75', ...strokeAttrs }),
    h('path', { d: 'M12.75 8.5h6.5', ...strokeAttrs }),
    h('path', { d: 'M4.75 15.75l1.75 1.75 3.25-3.25', ...strokeAttrs }),
    h('path', { d: 'M12.75 16h6.5', ...strokeAttrs }),
  ],
  () => [
    h('path', {
      d: 'M4.75 8.25l1.75 1.75L9.75 6.75M12.75 8.5h6.5M4.75 15.75l1.75 1.75 3.25-3.25M12.75 16h6.5',
      stroke: 'currentColor',
      'stroke-width': 2.15,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  ],
)

export const IconLink = makeSimpleIcon('IconLink', () => [
  h('path', {
    d: 'M10.25 13.75a3.75 3.75 0 0 0 5.3 0l2.7-2.7a3.75 3.75 0 0 0-5.3-5.3l-1.1 1.1',
    ...strokeAttrs,
  }),
  h('path', {
    d: 'M13.75 10.25a3.75 3.75 0 0 0-5.3 0l-2.7 2.7a3.75 3.75 0 0 0 5.3 5.3l1.1-1.1',
    ...strokeAttrs,
  }),
])

export const IconModels = makeSimpleIcon('IconModels', () => [
  h('path', {
    d: 'M12 4c.58 4.25 3.75 7.42 8 8-4.25.58-7.42 3.75-8 8-.58-4.25-3.75-7.42-8-8 4.25-.58 7.42-3.75 8-8Z',
    ...strokeAttrs,
  }),
])

export const IconAppearance = makeSimpleIcon('IconAppearance', () => [
  h('path', { d: 'M4.25 17.75L8.5 6.5l4.25 11.25M5.65 14.1h5.7', ...strokeAttrs }),
  h('path', { d: 'M15.1 12.15c.55-.85 1.45-1.25 2.45-1.25 1.35 0 2.2.8 2.2 2.1v4.75', ...strokeAttrs }),
  h('path', {
    d: 'M19.75 14.55h-2.1c-1.45 0-2.4.7-2.4 1.75 0 .98.78 1.58 1.9 1.58 1.25 0 2.25-.72 2.6-1.73',
    ...strokeAttrs,
  }),
])

export const IconWifi = makeSimpleIcon('IconWifi', () => [
  h('path', { d: 'M4.25 9.6a11.2 11.2 0 0 1 15.5 0', ...strokeAttrs }),
  h('path', { d: 'M7.2 12.85a7 7 0 0 1 9.6 0', ...strokeAttrs }),
  h('path', { d: 'M10.1 16.05a2.8 2.8 0 0 1 3.8 0', ...strokeAttrs }),
  h('circle', { cx: 12, cy: 18.7, r: 1, fill: 'currentColor' }),
])

export const IconGlobe = makeSimpleIcon('IconGlobe', () => [
  h('circle', { cx: 12, cy: 12, r: 8, ...strokeAttrs }),
  h('path', { d: 'M4.35 12h15.3', ...strokeAttrs }),
  h('ellipse', { cx: 12, cy: 12, rx: 3.45, ry: 8, ...strokeAttrs }),
])

export const IconPlus = makeSimpleIcon('IconPlus', () => [
  h('path', {
    d: 'M12 5.25v13.5M5.25 12h13.5',
    stroke: 'currentColor',
    'stroke-width': 1.85,
    'stroke-linecap': 'round',
  }),
])

export const IconArrowUp = makeSimpleIcon('IconArrowUp', () => [
  h('path', {
    d: 'M12 18.5V6M6.75 11.25L12 6l5.25 5.25',
    stroke: 'currentColor',
    'stroke-width': 2.05,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }),
])

export const IconCheck = makeSimpleIcon('IconCheck', () => [
  h('path', {
    d: 'M5.25 12.5l4.35 4.35 9.15-9.7',
    stroke: 'currentColor',
    'stroke-width': 2.1,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }),
])
