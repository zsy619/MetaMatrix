import { h, type Component } from 'vue'

/**
 * 知乎专栏工具栏线稿图标。
 * viewBox 仍为 0 0 24 24，但路径按「可视墨水 ≈20×20」绘制（边距约 2px），
 * 避免 Lucide 式大留白导致 24px 槽位里看起来只有 ~14px。
 * width/height 用 24 而非 1em，避免父级 font-size:0 时图标坍缩。
 */
function svgIcon(paths: string[], viewBox = '0 0 24 24'): Component {
  return {
    name: 'RteSvgIcon',
    inheritAttrs: false,
    render() {
      return h(
        'svg',
        {
          viewBox,
          width: 24,
          height: 24,
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.7,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          xmlns: 'http://www.w3.org/2000/svg',
          'aria-hidden': 'true',
          focusable: 'false',
          ...(this.$attrs || {}),
        },
        paths.map((d) => h('path', { d })),
      )
    },
  }
}

function svgIconNodes(nodes: ReturnType<typeof h>[], viewBox = '0 0 24 24'): Component {
  return {
    name: 'RteSvgIconNodes',
    inheritAttrs: false,
    render() {
      return h(
        'svg',
        {
          viewBox,
          width: 24,
          height: 24,
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.7,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          xmlns: 'http://www.w3.org/2000/svg',
          'aria-hidden': 'true',
          focusable: 'false',
          ...(this.$attrs || {}),
        },
        nodes,
      )
    },
  }
}

/* —— 字形尽量铺满 2..22，对齐知乎 closeup 约 19px 墨高 —— */
export const IconBold = svgIcon([
  'M5 3h9a4.5 4.5 0 0 1 0 9H5z',
  'M5 12h10a4.5 4.5 0 0 1 0 9H5z',
])
export const IconItalic = svgIcon(['M15 3H9', 'M19 21h-6', 'M13.5 3l-5 18'])
export const IconUnderline = svgIcon([
  'M5 3v8a7 7 0 0 0 14 0V3',
  'M3 21h18',
])
export const IconStrike = svgIcon(['M4 12h16', 'M16.5 6.5a4.5 4.5 0 0 0-9 .6', 'M7.5 17.5a4.5 4.5 0 0 0 9-.6'])
export const IconCode = svgIcon(['M8 7L3 12l5 5', 'M16 7l5 5-5 5', 'M13.5 5l-3 14'])
export const IconCodeInline = svgIcon(['M9 7L5 12l4 5', 'M15 7l4 5-4 5'])
export const IconFormula = svgIcon([
  'M4 4h7',
  'M7.5 4v16',
  'M4 20h7',
  'M14 7c2.2-3.2 5.5-3.2 5.5 0S18 10.2 16.2 12 14 15.5 14 17',
  'M19.5 17s1.2 2.2 0 3.3-3.3 1.1-4.4 0',
])
export const IconHeading = svgIcon(['M4 3v18', 'M4 12h12', 'M16 3v18'])
export const IconAlign = svgIcon(['M3 5h18', 'M3 12h12', 'M3 19h16'])
export const IconColorText = svgIcon(['M7 16.5L12 4l5 12.5', 'M8.6 13h6.8'])
export const IconQuote = svgIcon([
  'M6 9h3.5v8H4.5v-5.5A4 4 0 0 1 6 9z',
  'M16 9h3.5v8H16v-5.5A4 4 0 0 1 17.5 9z',
])
export const IconFootnote = svgIcon([
  'M5 3h10l4 4v14H5z',
  'M15 3v4h4',
  'M8 13h8',
  'M8 17h5',
])

export const IconUndo = svgIcon([
  'M9 15L3 9l6-6',
  'M3 9h10a8 8 0 1 1 0 16h-2',
])
export const IconRedo = svgIcon([
  'M15 15l6-6-6-6',
  'M21 9H11a8 8 0 1 0 0 16h2',
])
export const IconClear = svgIcon([
  'M4 20h16',
  'M7 16.5l10-10',
  'M11 6.5l2.5-2.5 5.5 5.5-2.5 2.5',
  'M7 16.5l3-1.8',
])
export const IconList = svgIcon([
  'M8 5h13',
  'M8 12h13',
  'M8 19h13',
  'M3.5 5h.01',
  'M3.5 12h.01',
  'M3.5 19h.01',
])
export const IconListOrdered = svgIcon([
  'M10 6h11',
  'M10 12h11',
  'M10 18h11',
  'M3.2 7.4V4.4H5.2',
  'M3.2 10.2h2.4L3.2 13h2.6',
  'M3.2 16h2.5c.8 0 1.3.5 1.3 1.1S6.5 18.2 5.6 18.2H3.4',
  'M4.6 18.2l1.6 2',
])
export const IconListTask = svgIcon([
  'M10 6h11',
  'M10 12h11',
  'M10 18h11',
  'M3.2 4.8h3.4v3.4H3.2z',
  'M3.5 12.1l1.3 1.3 2.3-2.6',
  'M3.2 16.2h3.4v3.4H3.2z',
])
export const IconHighlight = svgIcon([
  'M8 19l-2.5 2.5',
  'M14.5 3.5l6 6',
  'M12.5 5.5l-8 8 3.5 3.5 8-8z',
  'M4 20.5h7',
])
export const IconImage = svgIconNodes([
  h('rect', { x: 2.5, y: 4, width: 19, height: 16, rx: 2 }),
  h('circle', { cx: 8.5, cy: 9.5, r: 1.7 }),
  h('path', { d: 'M2.5 16.5l5.5-4.5 4 3.2 3.2-2.2 6.3 4.5' }),
])
export const IconVideo = svgIconNodes([
  h('rect', { x: 2.5, y: 5, width: 14, height: 14, rx: 2 }),
  h('path', { d: 'M16.5 9.5l5-3v11l-5-3z' }),
])
export const IconAudio = svgIcon([
  'M4 10v4h3l4 3V7L7 10H4z',
  'M15.5 9.2a3.2 3.2 0 0 1 0 5.6',
  'M17.6 7a6 6 0 0 1 0 10',
])
export const IconOptimize = svgIcon([
  'M12 3.2l1.5 4.1L17.6 8.8l-4.1 1.5L12 14.4l-1.5-4.1L6.4 8.8l4.1-1.5L12 3.2z',
  'M18 14.8l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z',
])
export const IconLinkButton = svgIconNodes([
  h('rect', { x: 3, y: 7, width: 18, height: 10, rx: 5 }),
  h('path', { d: 'M8 12h5.5' }),
  h('path', { d: 'M12 9.5L15 12l-3 2.5' }),
])
export const IconComment = svgIconNodes([
  h('path', {
    d: 'M20 12.2c0 3.5-3.6 6.3-8 6.3-.9 0-1.7-.13-2.5-.37L5 19.8l1.2-3.1C4.8 15.4 4 13.9 4 12.2 4 8.7 7.6 6 12 6s8 2.7 8 6.2Z',
  }),
  h('path', { d: 'M8.5 11h7' }),
  h('path', { d: 'M8.5 14h4' }),
])
export const IconCopy = svgIconNodes([
  h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2.5 }),
  h('path', { d: 'M15 6.6A2.6 2.6 0 0 0 12.4 4H6.6A2.6 2.6 0 0 0 4 6.6v5.8A2.6 2.6 0 0 0 6.6 15' }),
])
export const IconChainPlus = svgIcon([
  'M9 14a4 4 0 0 0 5.7 0l1.3-1.3a4 4 0 0 0-5.7-5.7l-.7.7',
  'M15 10a4 4 0 0 0-5.7 0L8 11.3a4 4 0 0 0 5.7 5.7l.7-.7',
  'M19.5 3.5v4',
  'M21.5 5.5h-4',
])
export const IconExternalLink = svgIcon([
  'M18 13.5v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2h5',
  'M14.5 4.5h5v5',
  'M19.5 4.5L11 13',
])
export const IconUnlink = svgIcon([
  'M9.5 13.5a4.5 4.5 0 0 0 6.36 0l1.2-1.2a4.5 4.5 0 0 0-6.36-6.36l-.7.7',
  'M14.5 10.5a4.5 4.5 0 0 0-6.36 0l-1.2 1.2a4.5 4.5 0 0 0 6.36 6.36l.7-.7',
  'M4.5 4.5l15 15',
])
export const IconMagic = svgIcon([
  'M11.5 3.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5 1.5-4Z',
  'M18 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z',
  'M5.5 3l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4L3.6 5l1.4-.5Z',
])
export const IconFirstIndent = svgIcon([
  'M9 6h11',
  'M4 12h16',
  'M4 18h16',
])
export const IconLink = svgIcon([
  'M9.5 13.5a5.5 5.5 0 0 0 7.78 0l1.55-1.55a5.5 5.5 0 0 0-7.78-7.78L9.5 5.72',
  'M14.5 10.5a5.5 5.5 0 0 0-7.78 0L5.17 12.05a5.5 5.5 0 0 0 7.78 7.78L14.5 18.28',
])
export const IconTable = svgIconNodes([
  h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }),
  h('path', { d: 'M3 9.5h18' }),
  h('path', { d: 'M3 15h18' }),
  h('path', { d: 'M9.5 3v18' }),
])
export const IconAttach = svgIcon([
  'M15 6.5l-7.2 7.2a3.2 3.2 0 0 0 4.53 4.53l7.5-7.5a4.8 4.8 0 1 0-6.79-6.79L5.5 11.5',
])
export const IconImport = svgIcon([
  'M12 2.5v11',
  'M7.5 9l4.5 4.5L16.5 9',
  'M4.5 17.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2',
])
export const IconExport = svgIcon([
  'M12 13.5V2.5',
  'M7.5 7l4.5-4.5L16.5 7',
  'M4.5 17.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2',
])
export const IconExportHtml = svgIconNodes([
  h('path', { d: 'M6 2.5h8l5 5V21a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14 2.5V8h5.5' }),
  h('path', { d: 'M9.2 17.2L8 13h1.6l.7 2.6.7-2.6H12L10.8 17.2z' }),
])
export const IconExportText = svgIconNodes([
  h('path', { d: 'M6 2.5h8l5 5V21a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14 2.5V8h5.5' }),
  h('path', { d: 'M8 13h8' }),
  h('path', { d: 'M8 17h5.5' }),
])
export const IconExportPng = svgIconNodes([
  h('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }),
  h('circle', { cx: 9, cy: 10, r: 1.6 }),
  h('path', { d: 'M21 16l-5-5-4 4-2-2-5 5' }),
])
/**
 * 「更多」三点。
 * 原来是 filled 实心圆（stroke:none），与全站 1.7px 描边线稿不同源；
 * 统一改成描边圆点（stroke-width 1.7 + round），保证整条功能区只有一套绘制语言。
 */
export const IconMore: Component = {
  name: 'IconMore',
  inheritAttrs: false,
  render() {
    return h(
      'svg',
      {
        viewBox: '0 0 24 24',
        width: 24,
        height: 24,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': 'true',
        focusable: 'false',
        ...(this.$attrs || {}),
      },
      [
        h('circle', { cx: 5.5, cy: 12, r: 1.6 }),
        h('circle', { cx: 12, cy: 12, r: 1.6 }),
        h('circle', { cx: 18.5, cy: 12, r: 1.6 }),
      ],
    )
  },
}
export const IconHr = svgIcon(['M3 12h18'])
export const IconDocument = svgIconNodes([
  h('path', { d: 'M6 2.5h8l5 5V21a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14 2.5V8h5.5' }),
  h('path', { d: 'M8.5 13h7' }),
  h('path', { d: 'M8.5 17h5' }),
])
export const IconConnection = svgIcon([
  'M9.5 13.5a5.5 5.5 0 0 0 7.78 0l1.55-1.55a5.5 5.5 0 1 0-7.78-7.78L9.8 5.5',
  'M14.5 10.5a5.5 5.5 0 0 0-7.78 0L5.17 12.05a5.5 5.5 0 1 0 7.78 7.78L14.2 18.5',
])

/** 表格弹窗 · 行数：圆角方框 + 水平分隔线 */
export const IconTableRows: Component = {
  name: 'IconTableRows',
  inheritAttrs: false,
  render() {
    return h(
      'svg',
      {
        viewBox: '0 0 24 24',
        width: 24,
        height: 24,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': 'true',
        focusable: 'false',
        ...(this.$attrs || {}),
      },
      [
        h('rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 2.5 }),
        h('path', { d: 'M4 10h16' }),
        h('path', { d: 'M4 14.5h16' }),
      ],
    )
  },
}

/** 表格弹窗 · 列数：圆角方框 + 垂直分隔线 */
export const IconTableCols: Component = {
  name: 'IconTableCols',
  inheritAttrs: false,
  render() {
    return h(
      'svg',
      {
        viewBox: '0 0 24 24',
        width: 24,
        height: 24,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': 'true',
        focusable: 'false',
        ...(this.$attrs || {}),
      },
      [
        h('rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 2.5 }),
        h('path', { d: 'M10 4v16' }),
        h('path', { d: 'M14.5 4v16' }),
      ],
    )
  },
}

export const IconForm = svgIconNodes([
  h('rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 2 }),
  h('path', { d: 'M7 8.5h10' }),
  h('circle', { cx: 7.5, cy: 12.5, r: 1.2 }),
  h('path', { d: 'M10.5 12.5h6.5' }),
  h('rect', { x: 6.3, y: 15.3, width: 2.4, height: 2.4, rx: 0.4 }),
  h('path', { d: 'M10.5 16.5h6.5' }),
])
export const IconFormRadio = svgIconNodes([
  h('circle', { cx: 7, cy: 8, r: 2.2 }),
  h('circle', { cx: 7, cy: 8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
  h('path', { d: 'M11.5 8h7' }),
  h('circle', { cx: 7, cy: 16, r: 2.2 }),
  h('path', { d: 'M11.5 16h7' }),
])
export const IconFormCheckbox = svgIconNodes([
  h('rect', { x: 4.5, y: 5.5, width: 5, height: 5, rx: 1 }),
  h('path', { d: 'M5.7 8l1.2 1.2 2.1-2.4' }),
  h('path', { d: 'M12 8h7' }),
  h('rect', { x: 4.5, y: 13.5, width: 5, height: 5, rx: 1 }),
  h('path', { d: 'M12 16h7' }),
])
export const IconFormText = svgIconNodes([
  h('rect', { x: 3.5, y: 7, width: 17, height: 10, rx: 2 }),
  h('path', { d: 'M7 12h8' }),
  h('path', { d: 'M7 15h5' }),
])

/** 文档模板：纸张 + 横线 */
export const IconTemplate = svgIconNodes([
  h('path', { d: 'M7 3.5h7.5L19.5 8v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14.5 3.5V8h4.5' }),
  h('path', { d: 'M9 12h6' }),
  h('path', { d: 'M9 15.5h6' }),
])

export const IconFontSize = svgIcon([
  'M4 20h6',
  'M7 20V8',
  'M4.5 8h5',
  'M13 20h7',
  'M16.5 20V11',
  'M13.5 11h6',
])
export const IconFontFamily = svgIcon([
  'M5 19h4',
  'M7 19V6',
  'M4 6h6',
  'M13 19l3.2-10L19.5 19',
  'M14.1 15.5h4.2',
])
export const IconLineHeight = svgIcon([
  'M4 6h16',
  'M4 12h10',
  'M4 18h16',
  'M18 9l2 3-2 3',
])

export const IconSubscript = svgIcon([
  'M4 5l7 7',
  'M11 5L4 12',
  'M14 16h6',
  'M17 16v5',
  'M14.5 21h5',
])
export const IconSuperscript = svgIcon([
  'M4 14l7 7',
  'M11 14L4 21',
  'M14 4h6',
  'M17 4v5',
  'M14.5 9h5',
])

export const IconFormatPainter = svgIcon([
  'M8 3h6l2 6H8z',
  'M9 9v8a2 2 0 0 0 4 0v-2',
  'M5 21h6',
])
export const IconIndent = svgIcon([
  'M4 6h16',
  'M10 12h10',
  'M4 18h16',
  'M4 9l3 3-3 3',
])
export const IconOutdent = svgIcon([
  'M4 6h16',
  'M10 12h10',
  'M4 18h16',
  'M7 9L4 12l3 3',
])
export const IconEmoji = svgIconNodes([
  h('circle', { cx: 12, cy: 12, r: 9 }),
  h('path', { d: 'M8.5 10h.01' }),
  h('path', { d: 'M15.5 10h.01' }),
  h('path', { d: 'M8.2 14.5c1.2 1.4 2.5 2 3.8 2s2.6-.6 3.8-2' }),
])
export const IconSpecialChars = svgIconNodes([
  h('rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 2.5 }),
  h('path', { d: 'M8 9.5h3.2M9.6 9.5V15' }),
  h('path', { d: 'M13.2 15V9.5h2.2a1.6 1.6 0 0 1 0 3.2H13.2' }),
])
export const IconPrint = svgIcon([
  'M7 8V3.5h10V8',
  'M7 17H5.5A2.5 2.5 0 0 1 3 14.5v-4A2.5 2.5 0 0 1 5.5 8h13A2.5 2.5 0 0 1 21 10.5v4a2.5 2.5 0 0 1-2.5 2.5H17',
  'M7 14.5h10V21H7z',
])
export const IconExportPdf = svgIconNodes([
  h('path', { d: 'M7 3.5h7.5L19.5 8v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14.5 3.5V8h4.5' }),
  h('path', { d: 'M8.5 13h7' }),
  h('path', { d: 'M8.5 16.5h5' }),
])
export const IconExportDocx = svgIconNodes([
  h('path', { d: 'M7 3.5h7.5L19.5 8v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14.5 3.5V8h4.5' }),
  h('path', { d: 'M9 14l1.5 4L12 14l1.5 4L15 14' }),
])
export const IconColumns = svgIcon([
  'M4 4h6v16H4z',
  'M14 4h6v16h-6z',
])
export const IconPastePlain = svgIcon([
  'M9 4h6v3H9z',
  'M7 7h10v14H7z',
  'M10 12h4',
  'M10 15h4',
])
export const IconPageBreak = svgIcon([
  'M4 8h16',
  'M4 16h16',
  'M8 11h2',
  'M12 11h2',
  'M16 11h2',
])
export const IconSpacing = svgIcon([
  'M4 7h16',
  'M4 17h16',
  'M8 10v4',
  'M16 10v4',
  'M6 12h4',
  'M14 12h4',
])
export const IconWordStats = svgIcon([
  'M5 4h14v16H5z',
  'M8 8h8',
  'M8 12h8',
  'M8 16h5',
])

export const IconCallout = svgIconNodes([
  h('rect', { x: '3', y: '4', width: '18', height: '16', rx: '2' }),
  h('path', { d: 'M12 8v5', 'stroke-linecap': 'round' }),
  h('circle', { cx: '12', cy: '16', r: '0.8', fill: 'currentColor', stroke: 'none' }),
])
export const IconShortcuts = svgIcon([
  'M4 6h16',
  'M4 12h10',
  'M4 18h16',
  'M16 10l4 2-4 2',
])
export const IconOutline = svgIcon([
  'M4 6h12',
  'M4 12h16',
  'M4 18h10',
  'M18 5v4',
])
export const IconFind = svgIcon([
  'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z',
  'M15.5 15.5L21 21',
])
export const IconQr = svgIcon([
  'M4 4h6v6H4z',
  'M14 4h6v6h-6z',
  'M4 14h6v6H4z',
  'M14 14h2.2v2.2H14z',
  'M18 14h2v2h-2z',
  'M14 18h2v2h-2z',
  'M18 18h2v2h-2z',
])

/** Telegram 风格：单行紧凑图标条。 */
export const IconToolbarTelegram = svgIcon([
  'M4 7h16',
  'M4 12h11',
  'M4 17h7',
])
/** 完整功能区：标签页 + 分组卡片。 */
export const IconToolbarRibbon = svgIcon([
  'M3.5 5.5h17v3.6h-17z',
  'M5.5 11.6h4v6.9h-4z',
  'M11 11.6h4v6.9h-4z',
  'M16.5 11.6h2v6.9h-2z',
])


/* ==========================================================================
   Telegram 风格补充图标（单色线稿）
   规格与既有 svgIcon 助手完全一致：viewBox 0 0 24 24、stroke-width 1.7、
   圆头圆角、fill none、宽高 24（不随父级 font-size 变化）。
   用途：替换 Ribbon 里原先用「汉字 / Emoji」当图标的按钮，保证整条功能区
   只有一套绘制语言（全部为 currentColor 描边线稿）。
   ========================================================================== */

/** 纸样（纸张设置）。 */
export const IconPaperSample = svgIconNodes([
  h('path', { d: 'M6 2.5h8l5 5V21a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z' }),
  h('path', { d: 'M14 2.5V8h5.5' }),
  h('rect', { x: 8, y: 12.5, width: 8, height: 6, rx: 1 }),
])

/** 参考线（页面边界 / 辅助线）。 */
export const IconGuide = svgIconNodes([
  h('rect', { x: 4.5, y: 3, width: 15, height: 18, rx: 2 }),
  h('path', { d: 'M8 7.5h8' }),
  h('path', { d: 'M8 12h8' }),
  h('path', { d: 'M8 16.5h5' }),
])

/** 印出链接（打印时输出网址）。 */
export const IconPrintLink = svgIconNodes([
  h('path', { d: 'M7 8.5V3.5h10v5' }),
  h('rect', { x: 3.5, y: 8.5, width: 17, height: 7.5, rx: 2 }),
  h('path', { d: 'M7 15.5v5h10v-5' }),
  h('path', { d: 'M10 12.2h4' }),
])

/** 揭晓（折叠 / 隐藏文字）。 */
export const IconEye = svgIconNodes([
  h('path', { d: 'M2.6 12S6 6.2 12 6.2 21.4 12 21.4 12 18 17.8 12 17.8 2.6 12 2.6 12z' }),
  h('circle', { cx: 12, cy: 12, r: 2.8 }),
])

/** 首字下沉。 */
export const IconDropCap = svgIconNodes([
  h('path', { d: 'M3.5 18.5L8 6.5l4.5 12' }),
  h('path', { d: 'M5.4 14.6h5.2' }),
  h('path', { d: 'M15 8.5h5.5M15 12h5.5M15 15.5h3.5' }),
])

/** Markdown。 */
export const IconMarkdown = svgIconNodes([
  h('path', { d: 'M2.6 16.5v-9h2.9l3 4.6 3-4.6h2.6v9' }),
  h('path', { d: 'M17.5 4.5v9' }),
  h('path', { d: 'M14.4 10.4l3.1 3.1 3.1-3.1' }),
])

/** 整理（清理杂项）。 */
export const IconTidy = svgIconNodes([
  h('path', { d: 'M3.5 20.5l7.2-7.2' }),
  h('path', { d: 'M12.4 4.1l1.1 2.4 2.6.3-2 1.8.6 2.6-2.3-1.3-2.3 1.3.6-2.6-2-1.8 2.6-.3z' }),
  h('path', { d: 'M18.6 3.2v3M20.1 4.7h-3' }),
])

/** 半角。 */
export const IconHalfWidth = svgIconNodes([
  h('path', { d: 'M7.5 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h1.5' }),
  h('path', { d: 'M16.5 4.5H18A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-1.5' }),
  h('rect', { x: 9.5, y: 7.5, width: 5, height: 9, rx: 1 }),
  h('path', { d: 'M12 7.5v9' }),
])

/** 全角。 */
export const IconFullWidth = svgIconNodes([
  h('path', { d: 'M7.5 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h1.5' }),
  h('path', { d: 'M16.5 4.5H18A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-1.5' }),
  h('rect', { x: 9, y: 7, width: 6, height: 10, rx: 1 }),
  h('path', { d: 'M9 12h6' }),
])

/** 中英文之间加空格。 */
export const IconCjkSpace = svgIconNodes([
  h('rect', { x: 2.6, y: 8, width: 6, height: 8, rx: 1 }),
  h('rect', { x: 15.4, y: 8, width: 6, height: 8, rx: 1 }),
  h('path', { d: 'M10.2 12h3.6' }),
])

/** 收紧空格。 */
export const IconSqueezeSpace = svgIconNodes([
  h('path', { d: 'M9.5 5.5L5 12l4.5 6.5' }),
  h('path', { d: 'M14.5 5.5L19 12l-4.5 6.5' }),
])

/** 斑马纹（表格隔行底色）。 */
export const IconZebra = svgIconNodes([
  h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }),
  h('path', { d: 'M3.5 9.5h17M3.5 14.5h17' }),
  h('path', { d: 'M8.5 4.5v15M15.5 4.5v15' }),
])

/** 均分列。 */
export const IconEqualColumns = svgIconNodes([
  h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }),
  h('path', { d: 'M12 4.5v15' }),
])

/** 求和（表格公式）。 */
export const IconSigma = svgIcon(['M17.5 5H7l5.5 7-5.5 7h10.5'])

/** 升序。 */
export const IconSortAsc = svgIconNodes([
  h('path', { d: 'M6.5 20V5' }),
  h('path', { d: 'M3 8.5L6.5 5 10 8.5' }),
  h('path', { d: 'M12.5 8h8M12.5 12h8M12.5 16h5' }),
])

/** 冻结表头。 */
export const IconFreezeHeader = svgIconNodes([
  h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }),
  h('path', { d: 'M3.5 9.5h17' }),
  h('rect', { x: 9.6, y: 12.6, width: 4.8, height: 4, rx: 0.9 }),
  h('path', { d: 'M10.6 12.6v-1.3a1.4 1.4 0 0 1 2.8 0v1.3' }),
])

/** 冻结首列。 */
export const IconFreezeColumn = svgIconNodes([
  h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }),
  h('path', { d: 'M9 4.5v15' }),
  h('rect', { x: 4.8, y: 11.6, width: 3.4, height: 3.6, rx: 0.8 }),
  h('path', { d: 'M5.7 11.6v-1a0.9 0.9 0 0 1 1.8 0v1' }),
])

/* —— 图表一级分类图标（替换原先的 Emoji） —— */

/** 基础：折线图。 */
export const IconChartBasic = svgIconNodes([
  h('path', { d: 'M4 3.5v16.5h16.5' }),
  h('path', { d: 'M7 15.5l3.6-4.2 3 2.6 4.9-6.4' }),
])

/** 统计：柱状图。 */
export const IconChartStats = svgIconNodes([
  h('path', { d: 'M4 3.5v16.5h16.5' }),
  h('path', { d: 'M7.6 16.5v-4.2M12 16.5V8.6M16.4 16.5v-6.4' }),
])

/** 关系：节点连线。 */
export const IconChartRelation = svgIconNodes([
  h('circle', { cx: 12, cy: 5.8, r: 2.3 }),
  h('circle', { cx: 5.6, cy: 17.4, r: 2.3 }),
  h('circle', { cx: 18.4, cy: 17.4, r: 2.3 }),
  h('path', { d: 'M10.6 7.7L7 15.6M13.4 7.7l3.6 7.9M7.9 17.4h8.2' }),
])

/** 层级：树状结构。 */
export const IconChartHierarchy = svgIconNodes([
  h('rect', { x: 9, y: 3, width: 6, height: 5, rx: 1 }),
  h('rect', { x: 3, y: 16, width: 6, height: 5, rx: 1 }),
  h('rect', { x: 15, y: 16, width: 6, height: 5, rx: 1 }),
  h('path', { d: 'M12 8v4M6 16v-2.2h12V16' }),
])

/** 地理：地图定位。 */
export const IconChartGeo = svgIconNodes([
  h('path', { d: 'M12 21.2s6-5.4 6-9.6a6 6 0 1 0-12 0c0 4.2 6 9.6 6 9.6z' }),
  h('circle', { cx: 12, cy: 11.4, r: 2.2 }),
])

/** 金融：K 线。 */
export const IconChartFinance = svgIconNodes([
  h('path', { d: 'M4 3.5v16.5h16.5' }),
  h('path', { d: 'M8 7v7M8 16.5h4M8 14v2.5' }),
  h('path', { d: 'M15.5 9v9M15.5 11h3.5M15.5 15.5h3.5' }),
])

/** 坐标系：雷达 / 坐标轴。 */
export const IconChartCoordinate = svgIconNodes([
  h('circle', { cx: 12, cy: 12, r: 8.5 }),
  h('path', { d: 'M12 3.5v17M3.5 12h17' }),
  h('circle', { cx: 12, cy: 12, r: 2.4 }),
])

/** 组件：拼图。 */
export const IconChartComponent = svgIconNodes([
  h('path', {
    d: 'M9.6 3.5h4.8v2.2a1.8 1.8 0 1 0 3.6 0V3.5H20.5v4.8h-2.2a1.8 1.8 0 1 0 0 3.6h2.2v4.8h-4.8v-2.2a1.8 1.8 0 1 0-3.6 0v2.2H7.7v-4.8H9.9a1.8 1.8 0 1 0 0-3.6H7.7V3.5h1.9z',
  }),
])

/** 3D·GL：立方体。 */
export const IconChartGL = svgIconNodes([
  h('path', { d: 'M12 2.8l8.4 4.6v9.2L12 21.2 3.6 16.6V7.4L12 2.8z' }),
  h('path', { d: 'M3.6 7.4L12 12l8.4-4.6M12 12v9.2' }),
])

/** 图表一级分类 id → Telegram 风格图标。 */
export const chartGroupIconMap: Record<string, Component> = {
  basic: IconChartBasic,
  stats: IconChartStats,
  relation: IconChartRelation,
  hierarchy: IconChartHierarchy,
  geo: IconChartGeo,
  finance: IconChartFinance,
  coordinate: IconChartCoordinate,
  component: IconChartComponent,
  gl: IconChartGL,
}

/** 取图表一级分类图标；未知 id 回退到基础折线图。 */
export function chartGroupIcon(groupId: string): Component {
  return chartGroupIconMap[groupId] || IconChartBasic
}

export const toolbarIconMap: Record<string, Component> = {
  undo: IconUndo,
  redo: IconRedo,
  clear: IconClear,
  find: IconFind,
  qrcode: IconQr,
  formatPainter: IconFormatPainter,
  indent: IconIndent,
  outdent: IconOutdent,
  emoji: IconEmoji,
  specialChars: IconSpecialChars,
  print: IconPrint,
  exportPdf: IconExportPdf,
  exportDocx: IconExportDocx,
  columns: IconColumns,
  pastePlain: IconPastePlain,
  pageBreak: IconPageBreak,
  spacing: IconSpacing,
  wordStats: IconWordStats,
  callout: IconCallout,
  shortcuts: IconShortcuts,
  outline: IconOutline,
  heading: IconHeading,
  bold: IconBold,
  italic: IconItalic,
  underline: IconUnderline,
  strike: IconStrike,
  subscript: IconSubscript,
  superscript: IconSuperscript,
  codeInline: IconCodeInline,
  highlight: IconHighlight,
  color: IconColorText,
  align: IconAlign,
  fontSize: IconFontSize,
  fontFamily: IconFontFamily,
  lineHeight: IconLineHeight,
  list: IconList,
  listOrdered: IconListOrdered,
  listTask: IconListTask,
  quote: IconQuote,
  hr: IconHr,
  code: IconCode,
  note: IconFootnote,
  image: IconImage,
  video: IconVideo,
  audio: IconAudio,
  deepOptimize: IconOptimize,
  link: IconLink,
  linkButton: IconLinkButton,
  comment: IconComment,
  copy: IconCopy,
  chainPlus: IconChainPlus,
  externalLink: IconExternalLink,
  unlink: IconUnlink,
  magic: IconMagic,
  firstIndent: IconFirstIndent,
  formula: IconFormula,
  table: IconTable,
  attach: IconAttach,
  import: IconImport,
  export: IconExport,
  exportHtml: IconExportHtml,
  exportText: IconExportText,
  exportPng: IconExportPng,
  more: IconMore,
  tgStyle: IconToolbarTelegram,
  ribbonStyle: IconToolbarRibbon,
  importDoc: IconDocument,
  importLink: IconConnection,
  form: IconForm,
  formRadio: IconFormRadio,
  formCheckbox: IconFormCheckbox,
  formText: IconFormText,
  template: IconTemplate,
  paperSample: IconPaperSample,
  guide: IconGuide,
  printLink: IconPrintLink,
  eye: IconEye,
  dropCap: IconDropCap,
  markdown: IconMarkdown,
  tidy: IconTidy,
  halfWidth: IconHalfWidth,
  fullWidth: IconFullWidth,
  cjkSpace: IconCjkSpace,
  squeezeSpace: IconSqueezeSpace,
  zebra: IconZebra,
  equalColumns: IconEqualColumns,
  sigma: IconSigma,
  sortAsc: IconSortAsc,
  freezeHeader: IconFreezeHeader,
  freezeColumn: IconFreezeColumn,
}

export { IconDocument as Document, IconConnection as Connection, IconLink as LinkIcon }
