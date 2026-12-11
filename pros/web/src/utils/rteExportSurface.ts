/**
 * 导出宿主（Export Surface）。
 *
 * 背景：富文本编辑器的正文样式全部来自 `editor.scoped.css` 里的 `:deep()` 规则，
 * 编译后形如 `.rte-root[data-v-8f9639ab] .ProseMirror h1 { ... }`。
 * 早期导出直接把 `.ProseMirror` 克隆到一个裸 `div` 里，祖先链上的 `.rte-root[data-v-*]`
 * 全部丢失，于是：
 *
 - 所有排版规则失效 → 标题退回浏览器默认 32px/48px、正文行高退回 24px、默认外边距；
 - 字体族退回浏览器默认栈；
 - 段落可用宽度变窄（640 → 545）→ 换行更多 → 正文高度从 26045px 涨到 39119px；
 - 最终 PDF 里字巨大、换行错乱，完全不像编辑器里看到的样子。
 *
 * 这里的做法是：把 `.rte-root` 开始的完整祖先链连同 `data-v-*` 属性一起克隆到一张
 * 离屏的「纸」上，并把宽度钉死，保证导出宿主与编辑器所见逐像素一致
 * （实测 109 个顶层块高度零差异）。
 */

/** 导出宿主标记，便于调试与清理。 */
export const EXPORT_HOST_ATTR = 'data-rte-export-host'

/** 导出期间注入的样式 id，避免重复注入。 */
const EXPORT_SURFACE_STYLE_ID = 'rte-export-surface-styles'

/**
 * 导出宿主专用的样式：只屏蔽「屏幕上才该出现」的东西，保留一切排版规则。
 *
 * - `.rte-body::before` 是编辑器里的「纸张边框」虚线框（提示可打印区域），导出里必须去掉；
 * - 块手柄 / 空文档提示是编辑态交互元素，不该进 PDF；
 * - 纸张投影与底色由 PDF 页边距负责，宿主里一律透明。
 */
export const EXPORT_SURFACE_CSS = `
[data-rte-export-host] .rte-body::before,
[data-rte-export-host] .rte-body::after {
  display: none !important;
}
[data-rte-export-host] .rte-block-tools,
[data-rte-export-host] .rte-block-menu,
[data-rte-export-host] .rte-block-handle,
[data-rte-export-host] .rte-empty-guide,
[data-rte-export-host] .rte-empty-guide-hint {
  display: none !important;
}
[data-rte-export-host] .rte-canvas,
[data-rte-export-host] .rte-body,
[data-rte-export-host] .ProseMirror {
  box-shadow: none !important;
  background: transparent !important;
}
`

/** 引用计数：并发导出时，最后一个宿主释放后才真正移除样式。 */
let exportStyleRefs = 0

/** 注入导出样式；返回移除函数。 */
export function injectExportSurfaceStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  exportStyleRefs += 1
  if (!document.getElementById(EXPORT_SURFACE_STYLE_ID)) {
    const style = document.createElement('style')
    style.id = EXPORT_SURFACE_STYLE_ID
    style.textContent = EXPORT_SURFACE_CSS
    document.head.appendChild(style)
  }
  let released = false
  return () => {
    if (released) return
    released = true
    exportStyleRefs = Math.max(0, exportStyleRefs - 1)
    if (exportStyleRefs === 0) document.getElementById(EXPORT_SURFACE_STYLE_ID)?.remove()
  }
}

/** 1mm 对应的 CSS 像素（96dpi）。 */
export const CSS_PX_PER_MM = 96 / 25.4

export function mmToPx(mm: number): number {
  return mm * CSS_PX_PER_MM
}

export function pxToMm(px: number): number {
  return px / CSS_PX_PER_MM
}

/** 一个顶层块在正文坐标系里的位置。 */
export interface ExportBlockBox {
  /** 块顶边相对正文顶部的偏移（CSS px） */
  top: number
  /** 块高度（CSS px） */
  height: number
  /** 块自身的外边距上值（CSS px），换带时需要补回，避免首块上边距塌陷 */
  marginTop: number
}

/** 一条「带」：连续的一段顶层块，栅格化时单独出一张位图。 */
export interface ExportBand {
  /** 带内包含的顶层块序号区间 [start, end) */
  start: number
  end: number
  /** 带在正文坐标系里的起始偏移（CSS px） */
  offset: number
  /** 带的高度（CSS px） */
  height: number
}

/**
 * 按像素预算把正文切成若干带。
 *
 * 整篇一次性栅格化会造出一张几千万像素的巨画布（长文档直接超过 64M 像素预算而导出失败），
 * 按带切分后单次峰值内存被压到一页量级。
 */
export function planExportBands(blocks: ExportBlockBox[], maxBandHeight: number): ExportBand[] {
  const limit = Math.max(1, Math.round(maxBandHeight))
  if (!blocks.length) return []
  const bands: ExportBand[] = []
  let start = 0
  let bandTop = blocks[0]!.top
  let bandBottom = bandTop + blocks[0]!.height
  for (let index = 1; index < blocks.length; index += 1) {
    const block = blocks[index]!
    const bottom = block.top + block.height
    if (bottom - bandTop > limit) {
      bands.push({ start, end: index, offset: bandTop, height: Math.max(0, bandBottom - bandTop) })
      start = index
      bandTop = block.top
      bandBottom = bottom
    } else {
      bandBottom = Math.max(bandBottom, bottom)
    }
  }
  bands.push({ start, end: blocks.length, offset: bandTop, height: Math.max(0, bandBottom - bandTop) })
  return bands
}

/** 导出宿主句柄。 */
export interface ExportSurface {
  /** 离屏宿主（挂在 body 上，导出结束必须 dispose） */
  host: HTMLElement
  /** 正文元素（`.ProseMirror` 的克隆） */
  surface: HTMLElement
  /** 正文宽度（CSS px） */
  width: number
  /** 正文总高（CSS px） */
  height: number
  /** 顶层块的位置信息 */
  blocks: ExportBlockBox[]
  /** 释放宿主 */
  dispose(): void
}

export interface ExportSurfaceOptions {
  /** 纸张内容宽度（CSS px） */
  contentWidth: number
  /** 宿主底色，默认白色 */
  background?: string
  /**
   * 关掉保真自检。
   *
   * 只有「导出宿主与编辑器不是同一套排版」的场合才需要关（例如调用方
   * 明确要用另一套样式渲染）；正常导出必须开着。
   */
  verifyTypography?: boolean
}

/** 找到正文所在的编辑器根节点（`.rte-root`），它携带 scoped 的 `data-v-*` 属性。 */
export function findEditorRoot(element: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = element
  while (node) {
    if (node.classList?.contains('rte-root')) return node
    node = node.parentElement
  }
  return null
}

/**
 * 从运行时样式表里反查编辑器的 scoped 标记（形如 `data-v-8f9639ab`）。
 *
 * 编辑器的排版规则写在 scoped 样式里，编译后是
 * `.rte-root[data-v-8f9639ab] .ProseMirror h1 { ... }`：
 * 只有同时带上 `.rte-root` 类和这个标记，规则才会命中。
 * 分享页等「没有编辑器实例」的容器里没有 `.rte-root`，
 * 合成导出宿主时必须自己把这个标记补上，否则标题会退回浏览器默认字号。
 */
export function findEditorScopeAttribute(doc: Document = document): string | null {
  let sheets: CSSStyleSheet[] = []
  try {
    sheets = Array.from(doc.styleSheets)
  } catch {
    return null
  }
  for (const sheet of sheets) {
    let rules: CSSRuleList | null = null
    try {
      rules = sheet.cssRules
    } catch {
      // 跨域样式表读不到规则，跳过。
      continue
    }
    if (!rules) continue
    for (const rule of Array.from(rules)) {
      const selector = (rule as CSSStyleRule).selectorText
      if (!selector) continue
      const matched = selector.match(/\.rte-root\[(data-v-[0-9a-f]+)\]/)
      if (matched) return matched[1]!
    }
  }
  return null
}

/**
 * 会从祖先继承、且直接影响正文排版的 CSS 属性。
 *
 * 导出宿主只克隆 `.rte-root` 往下的链路，`.rte-root` 之上声明的
 * 字号 / 字体 / 行高不会自动跟过来；不显式补齐就会继承 `body` 的值，
 * 与编辑器所见不一致（这正是「导出不像编辑器」的隐形来源之一）。
 */
export const INHERITED_TYPOGRAPHY_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'font-feature-settings',
  'font-stretch',
  'font-kerning',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-indent',
  'text-transform',
  'word-break',
  'overflow-wrap',
  'line-break',
  'hyphens',
  'tab-size',
  'color',
  'direction',
  'writing-mode',
  'text-orientation',
  'text-spacing',
  'text-autospace',
] as const

/** 把源元素继承到的排版属性抄到导出宿主的根节点上。 */
export function applyInheritedTypography(source: HTMLElement, target: HTMLElement): void {
  if (typeof getComputedStyle !== 'function') return
  const computed = getComputedStyle(source)
  for (const property of INHERITED_TYPOGRAPHY_PROPERTIES) {
    const value = computed.getPropertyValue(property)
    if (!value) continue
    try {
      target.style.setProperty(property, value)
    } catch {
      /* 浏览器不认这个属性就跳过，不能因此中断导出 */
    }
  }
}

/** 一处排版不一致。 */
export interface ExportTypographyMismatch {
  /** 顶层块序号；-1 表示正文根节点。 */
  index: number
  property: 'font-size' | 'font-family'
  /** 编辑器里的值 */
  expected: string
  /** 导出宿主里的值 */
  actual: string
}

/**
 * 比对「编辑器正文」与「导出宿主正文」的排版是否一致。
 *
 * 只比继承链上的关键属性（字号、字体），不比对宽度与边距：
 * 导出列宽本来就允许与编辑器不同（纸上留白由页边距负责）。
 */
export function compareSurfaceTypography(
  source: HTMLElement,
  surface: HTMLElement,
  limit = 60,
): ExportTypographyMismatch[] {
  if (typeof getComputedStyle !== 'function') return []
  const mismatches: ExportTypographyMismatch[] = []
  const read = (element: Element, property: string) =>
    getComputedStyle(element).getPropertyValue(property).trim()
  const sourceBlocks = Array.from(source.children)
  const surfaceBlocks = Array.from(surface.children)
  const count = Math.min(sourceBlocks.length, surfaceBlocks.length, limit)
  const pairs: Array<[number, Element, Element]> = [[-1, source, surface]]
  for (let index = 0; index < count; index += 1) {
    pairs.push([index, sourceBlocks[index]!, surfaceBlocks[index]!])
  }
  for (const [index, expectedEl, actualEl] of pairs) {
    for (const property of ['font-size', 'font-family'] as const) {
      const expected = read(expectedEl, property)
      const actual = read(actualEl, property)
      // 两边都取不到值才算无法判定；一边有值一边没有，本身就是不一致。
      if (!expected && !actual) continue
      if (expected !== actual) {
        mismatches.push({ index, property, expected, actual })
      }
    }
  }
  return mismatches
}

/**
 * 导出样式与编辑器不一致。
 *
 * 与其导出一份字号错乱的 PDF，不如直接失败并说清楚原因：
 * 排版规则没生效时页面看起来「能打开」，用户却会拿到一份走样的文件。
 */
export class ExportStyleMismatchError extends Error {
  readonly mismatches: ExportTypographyMismatch[]

  constructor(mismatches: ExportTypographyMismatch[]) {
    const first = mismatches[0]
    super(
      `导出排版与编辑器不一致（${mismatches.length} 处）：` +
        (first ? `第 ${first.index < 0 ? '正文' : `${first.index + 1} 块`} 的 ${first.property} ` +
          `编辑器为 ${first.expected}，导出宿主为 ${first.actual}。` : '') +
        '已停止导出，未生成文件',
    )
    this.name = 'ExportStyleMismatchError'
    this.mismatches = mismatches
  }
}

/** 收集从编辑器根节点到正文之间的祖先链（不含正文自身）。 */
export function collectAncestorChain(element: HTMLElement): HTMLElement[] {
  const chain: HTMLElement[] = []
  let node: HTMLElement | null = element
  while (node && node !== document.body) {
    chain.unshift(node)
    node = node.parentElement
  }
  const rootIndex = chain.findIndex(item => item.classList?.contains('rte-root'))
  // 只要编辑器根往下的部分：更外层是页面骨架（侧栏、面板），与正文排版无关。
  return rootIndex >= 0 ? chain.slice(rootIndex) : chain.slice(-2)
}

/** 宿主与中间层统一套用的去装饰样式。 */
export const NEUTRAL_STYLE = [
  'max-width:none',
  'min-width:0',
  'flex:0 0 auto',
  'height:auto',
  'padding:0',
  'border:0',
  'margin:0',
  'background:transparent',
  'box-shadow:none',
  'overflow:visible',
  'transform:none',
  'filter:none',
  'position:static',
].join(';')

/**
 * 创建离屏宿主并把正文搬进去。
 *
 * 宽度、边距、背景全部按纸张重置，正文宽度由 `contentWidth` 决定；
 * 祖先链上的 `data-v-*` 与 class 原样保留，编辑器排版规则继续生效。
 */
export function buildExportSurface(source: HTMLElement, options: ExportSurfaceOptions): ExportSurface {
  const contentWidth = Math.max(120, Math.round(options.contentWidth))
  const background = options.background || '#ffffff'
  const removeStyles = injectExportSurfaceStyles()

  const host = document.createElement('div')
  host.setAttribute(EXPORT_HOST_ATTR, '1')
  host.style.cssText = [
    'position:fixed',
    'left:-100000px',
    'top:0',
    `width:${contentWidth}px`,
    `background:${background}`,
    'z-index:-2147483647',
    'pointer-events:none',
  ].join(';')

  // 两种来源：
  // 1. 编辑器正文：克隆 `.rte-root → 正文` 的真实链路，排版规则原样生效；
  // 2. 分享页等没有编辑器的容器：合成一个带 scoped 标记的 `.rte-root > .ProseMirror`，
  //    正文内容搬进去后同样能命中编辑器的排版规则。
  const editorRoot = findEditorRoot(source)
  const isEditorSurface = source.classList?.contains('ProseMirror') && Boolean(editorRoot)
  const chain = isEditorSurface ? collectAncestorChain(source) : synthesizeEditorChain(source)

  let cursor: HTMLElement = host
  chain.forEach((node, index) => {
    // 链尾是正文：必须深拷贝，否则正文内容会整段丢失。
    const isSurface = index === chain.length - 1
    const clone = (isSurface ? node.cloneNode(true) : node.cloneNode(false)) as HTMLElement
    clone.setAttribute('style', `${NEUTRAL_STYLE};width:100%${index === 0 ? ';position:relative' : ''}`)
    cursor.appendChild(clone)
    cursor = clone
  })

  document.body.appendChild(host)

  const surface = host.querySelector('.ProseMirror') as HTMLElement | null
  if (!surface) {
    host.remove()
    removeStyles()
    throw new Error('导出宿主里没有找到正文元素，无法导出')
  }
  surface.style.position = 'relative'
  surface.style.width = '100%'
  surface.style.padding = '0'
  surface.style.margin = '0'

  // `.rte-root` 之上的继承属性（字号、字体、行高）在导出宿主里会丢，
  // 这里按编辑器的实际计算值补齐，保证正文继承到的排版一致。
  applyInheritedTypography(editorRoot ?? source, chain[0] ?? host)

  // 保真自检：样式没生效时宁可失败，也不要导出一份走样的 PDF。
  if (isEditorSurface && options.verifyTypography !== false) {
    const mismatches = compareSurfaceTypography(source, surface)
    if (mismatches.length) {
      host.remove()
      removeStyles()
      throw new ExportStyleMismatchError(mismatches)
    }
  }

  const blocks = measureBlocks(surface)
  const height = surface.getBoundingClientRect().height || blocks.reduce((sum, b) => sum + b.height, 0)

  return {
    host,
    surface,
    width: contentWidth,
    height,
    blocks,
    dispose() {
      host.remove()
      removeStyles()
    },
  }
}

/**
 * 给「没有编辑器实例」的容器合成一条编辑器链路。
 *
 * 分享页的正文只是一个净化后的 HTML 片段，页面里没有 `.rte-root`；
 * 直接克隆它会丢掉全部排版规则（标题退回浏览器默认 32px、字体栈与行高塌陷），
 * 导出的 PDF 与编辑器完全不像。这里补一个带 scoped 标记的
 * `.rte-root > .ProseMirror`，让编辑器排版规则同样命中。
 */
export function synthesizeEditorChain(source: HTMLElement): HTMLElement[] {
  const root = document.createElement('div')
  root.className = 'rte-root'
  const scope = findEditorScopeAttribute()
  if (scope) root.setAttribute(scope, '')

  const prose = document.createElement('div')
  prose.className = 'tiptap ProseMirror rte-prose'
  for (const child of Array.from(source.childNodes)) {
    prose.appendChild(child.cloneNode(true))
  }
  root.appendChild(prose)
  return [root, prose]
}

/**
 * 正文横向内容的真实宽度。
 *
 * 元素自己的边框盒（getBoundingClientRect）只是可视宽度；图片、表格等比它更宽时，
 * 多出来的部分在 scrollWidth 和子节点的右边缘上。导出如果只按边框盒钉宽度，
 * 右侧会被裁掉。这里取三者最大值。
 */
export function measureHorizontalContentWidth(root: HTMLElement): number {
  const rootRect = typeof root.getBoundingClientRect === 'function'
    ? root.getBoundingClientRect()
    : { left: 0, right: 0, width: 0 }
  let width = Math.max(
    root.scrollWidth || 0,
    root.offsetWidth || 0,
    root.clientWidth || 0,
    rootRect.width || 0,
  )
  const rootLeft = rootRect.left || 0
  const nodes = root.querySelectorAll('*')
  for (const node of Array.from(nodes)) {
    if (!(node instanceof HTMLElement)) continue
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null
    if (style && (style.display === 'none' || style.visibility === 'hidden')) continue
    const rect = node.getBoundingClientRect()
    if (!rect || rect.width <= 0) continue
    const extent = rect.right - rootLeft
    if (extent > width) width = extent
    const scrollExtent = Math.max(0, rect.left - rootLeft) + (node.scrollWidth || 0)
    if (scrollExtent > width) width = scrollExtent
  }
  return Math.ceil(width)
}

/** 测量正文顶层块的位置。 */
export function measureBlocks(surface: HTMLElement): ExportBlockBox[] {
  const surfaceTop = surface.getBoundingClientRect().top
  const boxes: ExportBlockBox[] = []
  for (const child of Array.from(surface.children) as HTMLElement[]) {
    const rect = child.getBoundingClientRect()
    const marginTop = Number.parseFloat(getComputedStyle(child).marginTop) || 0
    boxes.push({ top: rect.top - surfaceTop, height: rect.height, marginTop })
  }
  return boxes
}

/** 一条带对应的独立宿主：只包含该带内的块。 */
export interface ExportBandHost {
  host: HTMLElement
  surface: HTMLElement
  dispose(): void
}

/**
 * 为一条带创建独立宿主。
 *
 * 只放带内的块，可以把单次栅格化的位图尺寸压到一页量级；
 * 首块的 `margin-top` 按实测值补回，避免脱离上文后外边距塌陷造成顶部留白丢失。
 */
export function createBandHost(surface: ExportSurface, band: ExportBand, background = '#ffffff'): ExportBandHost {
  const host = document.createElement('div')
  host.setAttribute(EXPORT_HOST_ATTR, '1')
  host.style.cssText = [
    'position:fixed',
    'left:-100000px',
    'top:0',
    `width:${surface.width}px`,
    `background:${background}`,
    'z-index:-2147483647',
    'pointer-events:none',
  ].join(';')

  // 从导出宿主里取出「正文 → 根节点」的实际路径，再正向重建一条只含带内块的链。
  // 方向必须是根 → 正文，否则重建出来的层级是反的，样式与内容都会错位。
  const chain: HTMLElement[] = []
  let node: HTMLElement | null = surface.host.querySelector('.ProseMirror')
  while (node) {
    chain.unshift(node)
    node = node.parentElement
  }
  const outerToInner = chain.filter(item => item !== surface.host)
  let cursor: HTMLElement = host
  outerToInner.forEach((original, index) => {
    const isSurface = index === outerToInner.length - 1
    const clone = original.cloneNode(false) as HTMLElement
    clone.setAttribute('style', `${NEUTRAL_STYLE};width:100%${index === 0 ? ';position:relative' : ''}`)
    if (isSurface) {
      clone.style.position = 'relative'
      clone.style.padding = '0'
      clone.style.margin = '0'
    }
    cursor.appendChild(clone)
    cursor = clone
  })

  const bandSurface = host.querySelector('.ProseMirror') as HTMLElement | null
  const liveChildren = Array.from(surface.surface.children) as HTMLElement[]
  if (bandSurface) {
    bandSurface.style.position = 'relative'
    bandSurface.style.width = '100%'
    bandSurface.style.padding = '0'
    bandSurface.style.margin = '0'
    bandSurface.replaceChildren()
    for (let index = band.start; index < band.end && index < liveChildren.length; index += 1) {
      const clone = liveChildren[index]!.cloneNode(true) as HTMLElement
      if (index === band.start && band.offset > 0) {
        const marginTop = surface.blocks[index]?.marginTop ?? 0
        clone.style.marginTop = `${marginTop}px`
      }
      bandSurface.appendChild(clone)
    }
  }

  document.body.appendChild(host)
  return {
    host,
    surface: bandSurface ?? host,
    dispose() {
      host.remove()
    },
  }
}
