import type html2canvasType from 'html2canvas'
import { jsPDF } from 'jspdf'
import { footerForPage, formatPageNumber, headerForPage, pageChromeIsEmpty, type PanelPageChrome } from './rtePageChrome'
import { pdfPageFormat, type RtePageSizeId } from './rtePageSize'
import {
  createPdfTextMeasurer,
  drawPdfRuns,
  measurePdfRuns,
  parseTtfCoverage,
  PDF_LATIN_FONT,
  splitPdfTextRuns,
  truncatePdfText,
  type PdfTextMeasurer,
} from './rtePdfFont'
import {
  buildExportSurface,
  collectAncestorChain,
  createBandHost,
  measureHorizontalContentWidth,
  mmToPx,
  NEUTRAL_STYLE,
  planExportBands,
} from './rteExportSurface'
import { installComputedStyleSanitizer } from './rteExportCssSanitize'

/**
 * 单个正文 Canvas 的像素预算。
 *
 * 64M 像素的一份 RGBA 像素数据约占用 256MB 内存；PDF 分页时还会短暂存在一页副本。
 * 预算的目的不是限制文档页数，而是在浏览器分配巨型位图之前明确失败，避免标签页崩溃。
 */
export const DEFAULT_EXPORT_PIXEL_BUDGET = 64_000_000

export type ExportProgressPhase = 'prepare' | 'rasterize' | 'paginate' | 'render' | 'finalize'

export type ExportProgress = {
  /** 当前阶段，调用方可据此显示「栅格化 / 分页 / 渲染」等真实状态。 */
  phase: ExportProgressPhase
  /** 当前阶段内已完成的数量；没有可拆分任务时为 0 或 1。 */
  completed: number
  /** 当前阶段总任务数；没有可拆分任务时为 1。 */
  total: number
  /** 整次导出的估算百分比，只根据已经完成的阶段推进，不伪造计时进度。 */
  percent: number
}

export type RasterizeExportOptions = {
  /** Canvas 相对 DOM 像素的缩放比例。 */
  scale?: number
  /** 正文 Canvas 允许的最大像素数，默认使用浏览器安全预算。 */
  maxPixels?: number
  /** 调用方取消信号；取消后绝不会返回可下载的成功结果。 */
  signal?: AbortSignal
  /** 阶段推进回调。 */
  onProgress?: (progress: ExportProgress) => void
  /** 兼容 html2canvas 的文档渲染尺寸，PDF 会传入正文完整尺寸。 */
  windowWidth?: number
  windowHeight?: number
  /**
   * 输出位图的 CSS 宽度。不传时 html2canvas 只用元素边框盒，
   * 向右溢出的内容会被画布右缘裁掉。PNG 导出会传入完整内容宽。
   */
  captureWidth?: number
  /** 画布底色。暗色编辑区导出图片时跟纸色，不要再被改成白。 */
  backgroundColor?: string
}

/** 像素预算错误必须与普通导出失败区分，且文案明确说明没有生成不完整文件。 */
export class ExportPixelBudgetError extends Error {
  readonly requiredPixels: number
  readonly maxPixels: number

  constructor(requiredPixels: number, maxPixels: number) {
    super(
      `导出内容约需 ${Math.ceil(requiredPixels)} 像素，超过 ${maxPixels} 像素的安全预算；` +
        '为避免浏览器崩溃已停止导出，未生成不完整文件',
    )
    this.name = 'ExportPixelBudgetError'
    this.requiredPixels = requiredPixels
    this.maxPixels = maxPixels
  }
}

/** 统一的取消错误；使用标准 name，调用方无需依赖某个错误类实现。 */
export function createExportAbortError(): Error {
  const error = new Error('导出已取消，未生成文件')
  error.name = 'AbortError'
  return error
}

export function throwIfExportAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createExportAbortError()
}

/**
 * 在创建 Canvas 前核算位图像素，Canvas 创建后再按真实尺寸复核。
 * 后一次复核可覆盖浏览器布局在栅格化期间发生变化的情况，不能靠静默缩放绕过预算。
 */
export function assertRasterPixelBudget(
  width: number,
  height: number,
  scale = 1,
  maxPixels = DEFAULT_EXPORT_PIXEL_BUDGET,
): void {
  const safeScale = Math.max(0.01, scale)
  const requiredPixels = Math.ceil(width * safeScale) * Math.ceil(height * safeScale)
  if (!Number.isFinite(requiredPixels) || requiredPixels > maxPixels) {
    throw new ExportPixelBudgetError(requiredPixels, maxPixels)
  }
}

/**
 * 在像素预算内挑一个可用的缩放比例。
 *
 * 长文档按 2 倍缩放整篇栅格化会直接超出预算（曾经 64M 上限下 2.4 万字文档导出失败），
 * 这里退而求其次：先降到 1 倍（DPI 打印级），只有 1 倍仍然超预算才报错。
 * 返回 null 表示 1 倍也放不下，调用方应给出明确失败提示。
 */
export function pickSafeRasterScale(
  width: number,
  height: number,
  requestedScale: number,
  maxPixels = DEFAULT_EXPORT_PIXEL_BUDGET,
): number | null {
  const safeWidth = Math.max(1, Math.ceil(width))
  const safeHeight = Math.max(1, Math.ceil(height))
  const requested = Math.max(0.01, requestedScale)
  const fits = (scale: number) => Math.ceil(safeWidth * scale) * Math.ceil(safeHeight * scale) <= maxPixels
  if (fits(requested)) return requested
  if (fits(1)) return 1
  return null
}

/** 把分页、文字层等长循环切成宏任务，让取消点击和进度绘制有机会进入主线程。 */
export async function yieldToExportMainThread(signal?: AbortSignal): Promise<void> {
  throwIfExportAborted(signal)
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  throwIfExportAborted(signal)
}

/**
 * 纯分页规划：不再设置 200 页硬上限，循环唯一的正常结束条件是正文高度全部消费完。
 * softBreak 仍可向上寻找空白行，因此保留现有软分页与表格续页所依赖的切片结构。
 */
export function planPdfSlices(options: {
  canvasHeight: number
  pagePx: number
  forcedBreaks?: number[]
  softBreak?: (startY: number, preferredEndY: number) => number
  /**
   * 需要「不切开」的纵向区间（位图像素）：图片、表格行的 top / bottom。
   *
   * 分页边界落在这个区间内部时，它会被切成两半。这里把边界挪到区间上沿，
   * 让整块挪到下一页；本身高于一页时无法避免，只能照常切开。
   */
  keepTogether?: Array<{ top: number; bottom: number }>
}): number[] {
  const canvasHeight = Math.max(0, Math.floor(options.canvasHeight))
  const pagePx = Math.max(1, Math.floor(options.pagePx))
  const forcedBreaks = [...(options.forcedBreaks || [])].sort((a, b) => a - b)
  // 「不切开」的区间按上沿升序，分页时只需看边界附近的那一块。
  const keepTogether = [...(options.keepTogether || [])].sort((a, b) => a.top - b.top)
  const slices: number[] = []
  let y = 0

  // 与原实现一致，末尾不足 2px 的栅格边缘不单独成页；其余所有高度必须被切片覆盖。
  while (y < canvasHeight - 2) {
    let sliceH = Math.min(pagePx, canvasHeight - y)
    const forced = forcedBreaks.find((at) => at > y + 40 && at < y + sliceH)
    if (forced) {
      // 显式分页符是用户的硬意图，即使落在图片上也不改。
      sliceH = forced - y
    } else if (options.softBreak && sliceH >= pagePx && y + sliceH < canvasHeight) {
      const softEnd = options.softBreak(y, y + sliceH)
      sliceH = Math.max(40, softEnd - y)
      sliceH = applyKeepTogether(y, sliceH, keepTogether, pagePx, canvasHeight)
    } else {
      sliceH = applyKeepTogether(y, sliceH, keepTogether, pagePx, canvasHeight)
    }

    // 外部软分页回调若返回非法位置，必须中止而不是让循环原地踏步或丢弃后续内容。
    if (!Number.isFinite(sliceH) || sliceH <= 0 || y + sliceH > canvasHeight) {
      throw new Error(`分页位置无效：第 ${slices.length + 1} 页，起始 y=${y}，切片高度=${sliceH}`)
    }
    slices.push(sliceH)
    y += sliceH
  }

  const consumedHeight = slices.reduce((total, height) => total + height, 0)
  if (consumedHeight > canvasHeight || canvasHeight - consumedHeight > 2) {
    throw new Error(`分页不完整：正文高度 ${canvasHeight}，已规划高度 ${consumedHeight}`)
  }
  return slices
}

/**
 * 让分页边界避开「不该被切开」的块（图片、表格行）。
 *
 * 图片被页边界横切是导出 PDF 最刺眼的问题：读者看到的是半张图；
 * 表格行被横切同样刺眼：一行数据的上半截在上一页，下半截在下一页。
 * 处理顺序：
 * 1. 块高于一页 → 放不下，只能切开（不做任何调整）；
 * 2. 块从本页开始、且整块在本页放得下 → 把本页切到块下沿，整块留在本页；
 * 3. 否则 → 把本页切到块上沿，整块挪到下一页。
 */
function applyKeepTogether(
  y: number,
  sliceH: number,
  blocks: Array<{ top: number; bottom: number }>,
  pagePx: number,
  canvasHeight: number,
): number {
  if (!blocks.length) return sliceH
  const boundary = y + sliceH
  // 区间按 top 升序且互不重叠，边界只可能落在其中一个内部；
  // 找到最后一个 top < boundary 的区间即可，不必整表扫描。
  const sorted = blocks
  for (let i = 0; i < sorted.length; i += 1) {
    const block = sorted[i]!
    if (block.top >= boundary - 1) break
    // 边界没落在这一块内部（这一块已经完全在本页内），继续看下一块。
    if (block.bottom <= boundary + 1) continue
    const blockHeight = block.bottom - block.top
    // 比一页还高：怎么切都会断，只能照常切。
    if (blockHeight > pagePx) continue
    // 这一块从上一页就开始了（跨页），本页无从补救。
    if (block.top < y) continue
    // 整块在本页放得下 → 切到块下沿，整块留在本页。
    if (block.bottom - y <= pagePx) {
      return Math.min(canvasHeight - y, block.bottom - y)
    }
    // 放不下 → 本页切到块上沿，整块挪到下一页。
    const pushToNext = block.top - y
    // 几乎贴着页首（挪过去只剩几像素）→ 切出一个空白页没有意义，保持原样。
    if (pushToNext < 40) return sliceH
    return pushToNext
  }
  return sliceH
}

/**
 * PNG 与 PDF 共用的预栅格化入口。html2canvas 本身不支持 AbortSignal，
 * 因此在调用前后都检查信号；即使底层任务稍后完成，也只会得到取消错误而不会触发下载。
 */
export async function rasterizeElementForExport(
  el: HTMLElement,
  options: RasterizeExportOptions = {},
  rasterizeImpl?: typeof html2canvasType,
): Promise<HTMLCanvasElement> {
  // html2canvas 约 1MB，按需加载：只有真的导出时才拉进来。
  const rasterize = rasterizeImpl ?? (await loadHtml2Canvas())
  const requestedScale = options.scale ?? 2
  const maxPixels = options.maxPixels ?? DEFAULT_EXPORT_PIXEL_BUDGET
  const signal = options.signal
  const report = (phase: ExportProgressPhase, completed: number, percent: number) => {
    options.onProgress?.({ phase, completed, total: 1, percent })
  }

  throwIfExportAborted(signal)
  report('prepare', 0, 0)
  const box = exportLayoutBox(el)
  const width = options.captureWidth && options.captureWidth >= MIN_EXPORT_WIDTH
    ? Math.max(box.width, Math.round(options.captureWidth))
    : box.width
  const height = Math.max(box.height, Math.ceil(el.scrollHeight || 0))
  // 预算内自动降采样：长文档整篇 2 倍栅格化会超预算，先退到 1 倍再试。
  const scale = pickSafeRasterScale(width, height, requestedScale, maxPixels)
  if (scale == null) {
    // 1 倍也放不下：抛出带具体数字的预算错误（此处必然抛出）。
    assertRasterPixelBudget(width, height, requestedScale, maxPixels)
    throw new ExportPixelBudgetError(width * height, maxPixels)
  }

  const windowWidth = options.windowWidth && options.windowWidth >= MIN_EXPORT_WIDTH ? options.windowWidth : width
  const windowHeight = options.windowHeight && options.windowHeight >= 24 ? options.windowHeight : height
  const captureWidth = width
  const paper = options.backgroundColor || '#ffffff'
  const rasterOptions: {
    backgroundColor: string
    scale: number
    useCORS: boolean
    logging: boolean
    windowWidth: number
    windowHeight: number
    ignoreElements: typeof skipBlankMedia
    width?: number
  } = {
    backgroundColor: paper,
    scale,
    useCORS: true,
    logging: false,
    windowWidth,
    windowHeight,
    ignoreElements: skipBlankMedia,
  }
  // 只有 PNG 显式要求完整横向内容时才钉画布宽度；PDF 仍让 html2canvas 按元素边框盒出图。
  if (options.captureWidth && options.captureWidth >= MIN_EXPORT_WIDTH) {
    rasterOptions.width = captureWidth
  }

  report('rasterize', 0, 10)
  // 栅格化期间接管计算样式：把 html2canvas 解析不了的现代 CSS 换成等价写法。
  const restoreStyles = installComputedStyleSanitizer()
  let canvas: HTMLCanvasElement
  try {
    canvas = await rasterize(el, rasterOptions)
  } finally {
    restoreStyles()
  }
  throwIfExportAborted(signal)
  if (canvas.width < 2 || canvas.height < 2) {
    const restoreStyles = installComputedStyleSanitizer()
    try {
      canvas = await rasterizeOnPaper(el, width, height, rasterize, rasterOptions)
    } finally {
      restoreStyles()
    }
    throwIfExportAborted(signal)
  }
  if (canvas.width < 2 || canvas.height < 2) {
    throw new Error('正文区域没有可排版的宽度，导出已停止，未生成文件')
  }
  assertRasterPixelBudget(canvas.width, canvas.height, 1, maxPixels)
  report('rasterize', 1, 90)
  return canvas
}

/** 可见区域宽度为 0 时，把正文放到一张固定宽度的纸上再截。 */
async function rasterizeOnPaper(
  el: HTMLElement,
  width: number,
  height: number,
  rasterize: typeof html2canvasType,
  options: Parameters<typeof html2canvasType>[1],
): Promise<HTMLCanvasElement> {
  // 兜底宿主必须保留正文所在的排版链路：直接克隆正文到裸 div 会让
  // 标题退回浏览器默认字号、行高塌陷，导出的 PDF 与编辑器完全不像。
  const host = buildFallbackHost(el, width, height, options?.backgroundColor || '#ffffff')
  try {
    return await rasterize(host, { ...options, windowWidth: width, windowHeight: Math.max(height, host.scrollHeight) })
  } finally {
    host.remove()
  }
}

/**
 * 零宽场景的兜底宿主：克隆正文所在的排版链路，宽度钉死在一张纸上。
 */
export function buildFallbackHost(
  el: HTMLElement,
  width: number,
  height: number,
  background = '#ffffff',
): HTMLElement {
  const host = document.createElement('div')
  host.setAttribute('data-rte-export-host', '1')
  host.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${width}px`,
    `min-height:${height}px`,
    `background:${background}`,
    'z-index:-1',
    'pointer-events:none',
  ].join(';')
  const chain = collectAncestorChain(el)
  let cursor: HTMLElement = host
  chain.forEach((node, index) => {
    const isSurface = index === chain.length - 1
    const clone = (isSurface ? node.cloneNode(true) : node.cloneNode(false)) as HTMLElement
    clone.setAttribute('style', `${NEUTRAL_STYLE};width:100%${index === 0 ? ';position:relative' : ''}`)
    cursor.appendChild(clone)
    cursor = clone
  })
  if (!host.querySelector('.ProseMirror')) {
    const fallback = document.createElement('div')
    fallback.className = 'tiptap ProseMirror rte-prose'
    fallback.setAttribute('style', `${NEUTRAL_STYLE};width:100%`)
    cursor.appendChild(fallback)
  }
  document.body.appendChild(host)
  return host
}

/** 正文区域至少要有这么宽，html2canvas 才不会做出宽度为 0 的画布。 */
const MIN_EXPORT_WIDTH = 32

/** 量出可栅格化的宽高。元素自己没宽度时，向上找父级，再退到一页纸的宽度。 */
export function exportLayoutBox(el: HTMLElement): { width: number; height: number } {
  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 0, height: 0 }
  let width = Math.ceil(Math.max(el.scrollWidth || 0, el.offsetWidth || 0, rect.width || 0, el.clientWidth || 0))
  let height = Math.ceil(Math.max(el.scrollHeight || 0, el.offsetHeight || 0, rect.height || 0, el.clientHeight || 0))
  let node: HTMLElement | null = el.parentElement
  while (width < MIN_EXPORT_WIDTH && node) {
    const box = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : { width: 0 }
    width = Math.ceil(Math.max(node.clientWidth || 0, box.width || 0))
    node = node.parentElement
  }
  if (width < MIN_EXPORT_WIDTH) width = 794
  if (height < 24) height = 48
  return { width, height }
}

/** 多个正文节点时取真正有宽度的那个，避免抓到隐藏的空编辑器。 */
export function pickExportSurface(root: ParentNode | null): HTMLElement | null {
  if (!root || typeof root.querySelectorAll !== 'function') return null
  const mirrors = [...root.querySelectorAll('.ProseMirror')].filter((node): node is HTMLElement => node instanceof HTMLElement)
  const ranked = mirrors
    .map((node) => ({
      node,
      width: Math.max(node.getBoundingClientRect?.().width || 0, node.scrollWidth || 0, node.clientWidth || 0),
    }))
    .sort((a, b) => b.width - a.width)
  if (ranked[0] && ranked[0].width > 0) return ranked[0].node
  const body = root.querySelector?.('.rte-body')
  if (body instanceof HTMLElement) return body
  return mirrors[0] ?? null
}

/**
 * 把正文搬到离屏宿主后整体栅格化（PNG 导出用）。
 *
 * 与 PDF 走同一套宿主：编辑器的 scoped 排版规则继续生效，
 * 导出结果与编辑器所见一致，不再出现「标题变默认 32px、行高塌陷」的走样。
 */
export async function rasterizeSurfaceForExport(
  source: HTMLElement,
  options: RasterizeExportOptions & { contentWidth?: number } = {},
  rasterizeImpl?: typeof html2canvasType,
): Promise<HTMLCanvasElement> {
  await waitForImagesReady(source)
  const liveImages = Array.from(source.querySelectorAll('img'))
  const liveImageSizes = liveImages.map((img) => {
    const rect = img.getBoundingClientRect()
    return { width: rect.width, height: rect.height }
  })
  const liveWidth = Math.max(
    Math.round(source.getBoundingClientRect?.().width || 0),
    Math.round(source.scrollWidth || 0),
    measureHorizontalContentWidth(source),
  )
  let contentWidth = Math.max(160, Math.round(options.contentWidth || liveWidth || 794))
  const surface = buildExportSurface(source, {
    contentWidth,
    background: options.backgroundColor || '#ffffff',
  })
  try {
    await waitForImagesReady(surface.surface)
    // 克隆进导出宿主后，百分比 max-width 可能失效，图片会按固有像素铺开，
    // 画布仍按编辑器可视宽度出图，右侧就被切掉。按编辑器里实际显示的尺寸钉住克隆图。
    const clonedImages = Array.from(surface.surface.querySelectorAll('img'))
    clonedImages.forEach((img, index) => {
      const live = liveImageSizes[index]
      if (!live || live.width < 1 || live.height < 1) return
      img.style.setProperty('width', `${live.width}px`, 'important')
      img.style.setProperty('height', `${live.height}px`, 'important')
      img.style.setProperty('max-width', 'none', 'important')
    })
    // 只钉 CSS 仍可能被栅格化按固有像素画出来。把克隆图换成「已经按显示尺寸画好」的画布，
    // 让固有像素等于编辑器里看到的尺寸。
    const checks = replaceClonedImagesWithDisplayCanvases(liveImages, clonedImages, liveImageSizes)
    // 烘焙失败时仍用克隆图做自检，避免「没有检查项」被当成通过。
    if (!checks.length && liveImages.length) {
      Array.from(surface.surface.querySelectorAll('img')).forEach((img, index) => {
        const live = liveImages[index]
        const size = liveImageSizes[index]
        if (!live || !size || size.width < 1 || size.height < 1) return
        checks.push({ node: img, source: live, width: size.width, height: size.height })
      })
    }
    await waitForImagesReady(surface.surface)
    // 克隆后的排版可能仍比宿主宽（图片、不换行文字向右溢出）。
    // 再量一次克隆，把宿主和 html2canvas 的画布都扩到完整横向内容。
    const clonedWidth = Math.max(
      surface.host.scrollWidth || 0,
      measureHorizontalContentWidth(surface.host),
      measureHorizontalContentWidth(surface.surface),
    )
    if (clonedWidth > contentWidth + 1) {
      contentWidth = Math.ceil(clonedWidth)
      surface.host.style.width = `${contentWidth}px`
    }
    const boxes = measureExportImageBoxes(surface.host, checks)
    let canvas = await rasterizeElementForExport(
      surface.host,
      {
        ...options,
        windowWidth: options.windowWidth ?? contentWidth,
        captureWidth: contentWidth,
      },
      rasterizeImpl,
    )
    let verdict = verifyExportedImages(canvas, surface.host, boxes)
    if (!verdict.ok && checks.length) {
      // 自检失败：再按显示尺寸钉一次替换后的画布，并按完整横向内容加宽后重栅格化。
      for (const check of checks) {
        pinDisplaySize(check.node, check.width, check.height)
      }
      const retryWidth = Math.max(
        contentWidth,
        Math.ceil(surface.host.scrollWidth || 0),
        Math.ceil(measureHorizontalContentWidth(surface.host)),
      )
      if (retryWidth > contentWidth + 1) {
        contentWidth = retryWidth
        surface.host.style.width = `${contentWidth}px`
      }
      const retryBoxes = measureExportImageBoxes(surface.host, checks)
      canvas = await rasterizeElementForExport(
        surface.host,
        {
          ...options,
          windowWidth: options.windowWidth ?? contentWidth,
          captureWidth: contentWidth,
        },
        rasterizeImpl,
      )
      verdict = verifyExportedImages(canvas, surface.host, retryBoxes)
    }
    if (!verdict.ok && checks.length) {
      // 重栅格化仍不一致时，把编辑器里的原图按显示框完整画回输出，再自检。
      const repairBoxes = measureExportImageBoxes(surface.host, checks)
      canvas = paintExpectedImagesOntoExport(canvas, surface.host, repairBoxes)
      verdict = verifyExportedImages(canvas, surface.host, repairBoxes)
    }
    if (!verdict.ok) {
      throw new Error(`导出图片自检未通过：${verdict.reason}`)
    }
    return canvas
  } finally {
    surface.dispose()
  }
}

interface ExportImageCheck {
  node: HTMLElement
  source: HTMLImageElement
  width: number
  height: number
}

interface ExportImageBox extends ExportImageCheck {
  left: number
  top: number
}

function pinDisplaySize(node: HTMLElement, width: number, height: number): void {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  node.style.setProperty('width', `${w}px`, 'important')
  node.style.setProperty('height', `${h}px`, 'important')
  node.style.setProperty('max-width', 'none', 'important')
  node.setAttribute('width', String(w))
  node.setAttribute('height', String(h))
}

/** 把导出克隆里的图片换成按编辑器显示尺寸绘制的画布。画不出时保留原图。 */
function replaceClonedImagesWithDisplayCanvases(
  liveImages: HTMLImageElement[],
  clonedImages: HTMLImageElement[],
  liveImageSizes: Array<{ width: number; height: number }>,
): ExportImageCheck[] {
  const checks: ExportImageCheck[] = []
  clonedImages.forEach((img, index) => {
    const live = liveImages[index]
    const size = liveImageSizes[index]
    if (!live || !size || size.width < 1 || size.height < 1 || !live.naturalWidth || !live.naturalHeight) return
    const canvas = document.createElement('canvas')
    const pixelWidth = Math.max(1, Math.round(size.width))
    const pixelHeight = Math.max(1, Math.round(size.height))
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    try {
      ctx.drawImage(live, 0, 0, pixelWidth, pixelHeight)
    } catch {
      return
    }
    // html2canvas 会再克隆一次节点。canvas 克隆不会复制位图，导出是白的。
    // 换成已经按显示尺寸缩小的图片，克隆后固有像素仍是显示尺寸。
    let dataUrl = ''
    try {
      dataUrl = canvas.toDataURL('image/png')
    } catch {
      return
    }
    if (!dataUrl.startsWith('data:image/png')) return
    const baked = document.createElement('img')
    baked.className = img.className
    baked.alt = img.alt || ''
    baked.src = dataUrl
    pinDisplaySize(baked, size.width, size.height)
    img.replaceWith(baked)
    checks.push({ node: baked, source: live, width: size.width, height: size.height })
  })
  return checks
}

function measureExportImageBoxes(host: HTMLElement, checks: ExportImageCheck[]): ExportImageBox[] {
  const hostRect = host.getBoundingClientRect()
  return checks.map((check) => {
    const rect = check.node.getBoundingClientRect()
    return {
      ...check,
      left: rect.left - hostRect.left,
      top: rect.top - hostRect.top,
    }
  })
}

function sampleCanvas(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8ClampedArray | null {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, dw)
  canvas.height = Math.max(1, dh)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  try {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  } catch {
    return null
  }
}

function meanAbsDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const n = Math.min(a.length, b.length)
  if (!n) return 255
  let sum = 0
  let count = 0
  for (let i = 0; i < n; i += 4) {
    sum += Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)
    count += 3
  }
  return count ? sum / count : 255
}

/**
 * 导出后自检：把输出里每张图的区域，和「按编辑器显示尺寸缩小后的原图」比对。
 * 若输出仍按原图像素绘制，右侧对不上，判定失败。
 */
function verifyExportedImages(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  boxes: ExportImageBox[],
): { ok: boolean; reason: string } {
  if (!boxes.length) return { ok: true, reason: '' }
  const hostWidth = Math.max(1, host.getBoundingClientRect().width || host.offsetWidth || 1)
  const hostHeight = Math.max(1, host.getBoundingClientRect().height || host.scrollHeight || 1)
  const scaleX = canvas.width / hostWidth
  const scaleY = canvas.height / hostHeight
  for (let index = 0; index < boxes.length; index += 1) {
    const box = boxes[index]!
    const x = Math.max(0, Math.round(box.left * scaleX))
    const y = Math.max(0, Math.round(box.top * scaleY))
    const w = Math.max(1, Math.round(box.width * scaleX))
    const h = Math.max(1, Math.round(box.height * scaleY))
    if (x >= canvas.width || y >= canvas.height) {
      return { ok: false, reason: `第 ${index + 1} 张图不在导出画面内` }
    }
    const cw = Math.min(w, canvas.width - x)
    const ch = Math.min(h, canvas.height - y)
    const actual = sampleCanvas(canvas, x, y, cw, ch, 48, 32)
    const expected = sampleCanvas(box.source, 0, 0, box.source.naturalWidth, box.source.naturalHeight, 48, 32)
    if (!actual || !expected) continue
    const diff = meanAbsDiff(actual, expected)
    if (diff > 14) {
      return { ok: false, reason: `第 ${index + 1} 张图与编辑器显示不一致（差异 ${diff.toFixed(1)}）` }
    }
    // 右侧单独比一次：整图被裁时，右侧会和原图右侧对不上，而左边仍可能相似。
    const rightActual = sampleCanvas(canvas, x + Math.floor(cw * 0.72), y, Math.max(1, Math.floor(cw * 0.28)), ch, 24, 32)
    const rightExpected = sampleCanvas(
      box.source,
      Math.floor(box.source.naturalWidth * 0.72),
      0,
      Math.max(1, Math.floor(box.source.naturalWidth * 0.28)),
      box.source.naturalHeight,
      24,
      32,
    )
    if (rightActual && rightExpected) {
      const rightDiff = meanAbsDiff(rightActual, rightExpected)
      if (rightDiff > 16) {
        return { ok: false, reason: `第 ${index + 1} 张图右侧与原图不一致（差异 ${rightDiff.toFixed(1)}）` }
      }
    }
  }
  return { ok: true, reason: '' }
}


/** 自检仍失败时，把原图完整画进导出图里对应的显示框，避免右侧被裁的结果被下载。 */
function paintExpectedImagesOntoExport(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  boxes: ExportImageBox[],
): HTMLCanvasElement {
  const hostWidth = Math.max(1, host.getBoundingClientRect().width || host.offsetWidth || 1)
  const hostHeight = Math.max(1, host.getBoundingClientRect().height || host.scrollHeight || 1)
  const scaleX = canvas.width / hostWidth
  const scaleY = canvas.height / hostHeight
  let needWidth = canvas.width
  let needHeight = canvas.height
  for (const box of boxes) {
    needWidth = Math.max(needWidth, Math.ceil((box.left + box.width) * scaleX))
    needHeight = Math.max(needHeight, Math.ceil((box.top + box.height) * scaleY))
  }
  let target = canvas
  const sourceCtx = canvas.getContext('2d')
  if (needWidth > canvas.width || needHeight > canvas.height) {
    const expanded = document.createElement('canvas')
    expanded.width = needWidth
    expanded.height = needHeight
    const expandedCtx = expanded.getContext('2d')
    if (!expandedCtx) return canvas
    let fill = '#ffffff'
    try {
      const pixel = sourceCtx?.getImageData(0, 0, 1, 1).data
      if (pixel) fill = `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`
    } catch {
      /* 读不到底色就用白底 */
    }
    expandedCtx.fillStyle = fill
    expandedCtx.fillRect(0, 0, expanded.width, expanded.height)
    expandedCtx.drawImage(canvas, 0, 0)
    target = expanded
  }
  const ctx = target.getContext('2d')
  if (!ctx) return target
  for (const box of boxes) {
    if (!box.source.naturalWidth || !box.source.naturalHeight) continue
    const x = Math.round(box.left * scaleX)
    const y = Math.round(box.top * scaleY)
    const w = Math.max(1, Math.round(box.width * scaleX))
    const h = Math.max(1, Math.round(box.height * scaleY))
    try {
      ctx.drawImage(box.source, 0, 0, box.source.naturalWidth, box.source.naturalHeight, x, y, w, h)
    } catch {
      /* 单张画不回去时留给后面的自检判定 */
    }
  }
  return target
}

function skipBlankMedia(node: Element): boolean {
  if (node instanceof HTMLCanvasElement) return node.width < 1 || node.height < 1
  if (node instanceof HTMLVideoElement) return node.videoWidth < 1 || node.offsetWidth < 1
  return false
}

/**
 * 等带内的图片解码完成。
 *
 * 分页要按图片的真实高度避让；高度没量出来（0）就等于没避让，
 * 图片照样会被页边界横切。失败不阻塞导出。
 */
async function waitForImagesReady(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'))
  await Promise.all(
    images.map(async (img) => {
      if (img.complete && img.naturalWidth) return
      try {
        await img.decode()
      } catch {
        /* 加载失败按 0 高度处理 */
      }
    }),
  )
}

/** 在接近分页处向上寻找「偏白」行，避免切到文字中间 */
function findSoftBreakY(
  ctx: CanvasRenderingContext2D,
  width: number,
  startY: number,
  endY: number,
  preferY: number,
): number {
  if (!Number.isFinite(width) || width < 1) return Math.max(startY + 40, preferY)
  const searchFrom = Math.max(startY, preferY - Math.floor((preferY - startY) * 0.12))
  const row = ctx.getImageData(0, 0, width, 1).data
  let best = preferY
  let bestScore = -1
  const step = Math.max(1, Math.floor((preferY - searchFrom) / 80))
  for (let y = preferY; y >= searchFrom; y -= step) {
    const data = ctx.getImageData(0, y, width, 1).data
    let white = 0
    const stride = 4 * 8 // sample every 8px
    for (let i = 0; i < data.length; i += stride) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const a = data[i + 3]
      if (a < 20 || (r > 245 && g > 245 && b > 245)) white += 1
    }
    const samples = Math.ceil(data.length / stride)
    const score = white / Math.max(1, samples)
    if (score >= 0.92 && score >= bestScore) {
      bestScore = score
      best = y
      if (score >= 0.99) break
    }
  }
  void row
  void endY
  return Math.max(startY + 40, best)
}

/**
 * 将编辑器 DOM 栅格化后写入多页 A4 PDF。
 * 按页切片 + 软分页（避开文字行），提升清晰度与翻页观感。
 */
async function rasterLine(text: string, widthPx: number, signal?: AbortSignal): Promise<HTMLCanvasElement | null> {
  throwIfExportAborted(signal)
  const line = text.trim()
  if (!line || widthPx < 8) return null
  const host = document.createElement('div')
  host.textContent = line
  host.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    `width:${Math.round(widthPx)}px`,
    'padding:0',
    'margin:0',
    'background:#fff',
    'color:#4e5969',
    'font:12px/1.4 system-ui,-apple-system,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif',
    'text-align:center',
    'white-space:nowrap',
    'overflow:hidden',
  ].join(';')
  document.body.appendChild(host)
  try {
    const rasterize = await loadHtml2Canvas()
    const canvas = await rasterize(host, { backgroundColor: '#ffffff', scale: 2, logging: false })
    throwIfExportAborted(signal)
    return canvas
  } catch (error) {
    // 字体降级可以忽略，但用户取消必须继续向上抛，不能伪装成一次成功导出。
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    return null
  } finally {
    host.remove()
  }
}

let cachedCjkFont = ''
/** 随包字体真正支持的码位；ASCII 不在其中，必须走内置 Helvetica。 */
let cachedCjkCoverage: Set<number> | null = null

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const size = 0x2000
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size))
  }
  return btoa(binary)
}

/** 载入子集中文字体，让 PDF 文字层里的汉字可以选中。失败时仍用默认字体，下次导出再试。 */
async function useCjkFont(pdf: jsPDF, signal?: AbortSignal): Promise<void> {
  try {
    throwIfExportAborted(signal)
    if (!cachedCjkFont) {
      const url = `${import.meta.env.BASE_URL}fonts/DroidSansFallback.ttf`
      const response = await fetch(url, { signal })
      throwIfExportAborted(signal)
      if (!response.ok) return
      const buffer = await response.arrayBuffer()
      cachedCjkCoverage = parseTtfCoverage(buffer)
      cachedCjkFont = bytesToBase64(new Uint8Array(buffer))
      throwIfExportAborted(signal)
    }
    pdf.addFileToVFS('DroidSansFallback.ttf', cachedCjkFont)
    pdf.addFont('DroidSansFallback.ttf', 'DroidSansFallback', 'normal', 'Identity-H')
    pdf.setFont('DroidSansFallback', 'normal')
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    cachedCjkFont = ''
    cachedCjkCoverage = null
  }
}

type TableHeadMark = { top: number; height: number; tableTop: number; tableBottom: number }

function stampContinuedTableHead(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  headers: TableHeadMark[],
  offset: number,
) {
  headers.forEach((header) => {
    const continues = header.tableBottom > offset + 8 && header.top < offset - 4 && header.tableTop < offset
    if (!continues) return
    const height = Math.max(1, Math.round(header.height))
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, height)
    ctx.drawImage(canvas, 0, Math.round(header.top), canvas.width, height, 0, 0, canvas.width, height)
  })
}

/**
 * 画页眉页脚。
 *
 * 随包中文字体没有 ASCII 码位，整串直接交给 Identity-H 会被截断，
 * 所以按字体分段绘制；没有度量器时退回单字体绘制。
 */
function paintChromeText(
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  measurer?: PdfTextMeasurer,
  coverage?: Set<number>,
) {
  const line = text.trim()
  if (!line) return
  if (measurer) {
    pdf.setTextColor(78, 89, 105)
    drawPdfRuns(pdf, measurer, splitPdfTextRuns(line, coverage), x, y, { fontSizePt: 9 })
    pdf.setTextColor(0, 0, 0)
    return
  }
  try {
    pdf.setFont('DroidSansFallback', 'normal')
  } catch {
    /* 字体没载入时用默认字体 */
  }
  pdf.setFontSize(9)
  pdf.setTextColor(78, 89, 105)
  try {
    pdf.text(line, x, y)
  } catch {
    /* 个别字符缺字时不让整份导出失败 */
  }
  pdf.setTextColor(0, 0, 0)
}

function drawStrip(
  pdf: jsPDF,
  img: HTMLCanvasElement | null,
  xMm: number,
  yMm: number,
  wMm: number,
) {
  if (!img || !img.width || !img.height) return
  const hMm = (img.height / img.width) * wMm
  pdf.addImage(img.toDataURL('image/png'), 'PNG', xMm, yMm, wMm, Math.max(3, hMm))
}

/** 一条书签：层级、标题、落在第几页（正文页，1 起）。 */
export interface PdfOutlineEntry {
  /** 标题层级 1-6 */
  level: number
  title: string
  /** 正文页码，1 起；不含目录页 */
  page: number
}

/** 正文里某个纵坐标落在第几页（0 起）。 */
function pageIndexOfY(yPx: number, slices: number[]): number {
  let cursor = 0
  for (let page = 0; page < slices.length; page += 1) {
    const height = slices[page]!
    if (yPx < cursor + height) return page
    cursor += height
  }
  return Math.max(0, slices.length - 1)
}

/**
 * 收集正文标题并映射到页码，用于生成 PDF 书签大纲与目录页。
 *
 * 纵坐标换算与 `canvasPageMarks` 用同一套比例，页码才不会和正文错位。
 */
export function collectPdfOutline(
  el: HTMLElement,
  slices: number[],
  canvasHeight: number,
): PdfOutlineEntry[] {
  if (!slices.length) return []
  const root = el.getBoundingClientRect()
  const scaleY = canvasHeight / Math.max(1, el.scrollHeight)
  const entries: PdfOutlineEntry[] = []
  const nodes = [...el.querySelectorAll('h1, h2, h3, h4, h5, h6')]
  for (const node of nodes) {
    if (!(node instanceof HTMLElement)) continue
    const title = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim()
    if (!title) continue
    const yPx = (node.getBoundingClientRect().top - root.top) * scaleY
    entries.push({
      level: Number(node.tagName.slice(1)) || 1,
      title: title.slice(0, 120),
      page: pageIndexOfY(yPx, slices) + 1,
    })
  }
  return entries
}

/** 按层级把书签写进 PDF 大纲（左侧导航树）。 */
export function applyPdfOutline(
  pdf: jsPDF,
  entries: PdfOutlineEntry[],
  pageOffset = 0,
): void {
  if (!entries.length) return
  const stack: Array<{ level: number; item: { children: unknown[] } }> = []
  for (const entry of entries) {
    while (stack.length && stack[stack.length - 1]!.level >= entry.level) stack.pop()
    const parent = stack.length ? stack[stack.length - 1]!.item : null
    const item = pdf.outline.add(parent, entry.title, { pageNumber: entry.page + pageOffset })
    stack.push({ level: entry.level, item })
  }
}

/** 目录页排版参数：行距 7mm，首页标题区 14mm。 */
const TOC_LINE_MM = 7
const TOC_TITLE_MM = 14
const TOC_FONT_PT = 11

interface TocRow {
  level: number
  title: string
  /** 正文页码（不含目录页偏移），渲染时再加偏移。 */
  page: number
}

/** 从正文里取出目录条目（标题与层级在渲染正文之前就能确定，页码稍后回填）。 */
function collectTocRows(surface: HTMLElement): TocRow[] {
  const rows: TocRow[] = []
  for (const node of [...surface.querySelectorAll('h1, h2, h3, h4, h5, h6')]) {
    if (!(node instanceof HTMLElement)) continue
    const title = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim()
    if (!title) continue
    rows.push({ level: Number(node.tagName.slice(1)) || 1, title: title.slice(0, 200), page: 1 })
  }
  return rows
}

/** 目录需要几页：首页让出标题区，其余页满行。 */
export function tocPageCount(rowCount: number, usableHeightMm: number): number {
  if (rowCount <= 0) return 0
  const firstPageRows = Math.max(1, Math.floor((usableHeightMm - TOC_TITLE_MM) / TOC_LINE_MM))
  if (rowCount <= firstPageRows) return 1
  const laterRows = Math.max(1, Math.floor(usableHeightMm / TOC_LINE_MM))
  return 1 + Math.ceil((rowCount - firstPageRows) / laterRows)
}

/**
 * 目录页：标题 + 条目 + 引导点 + 右对齐页码。
 *
 * 文字按字体分段绘制：随包中文字体没有 ASCII 码位，
 * 直接整串绘制会让「1. 覆盖范围」这类条目与页码一起消失。
 */
function drawTocPages(
  pdf: jsPDF,
  rows: TocRow[],
  opts: {
    title: string
    marginLeft: number
    marginTop: number
    usableW: number
    usableH: number
    pageCount: number
    pageOffset: number
    coverage?: Set<number>
    measurer: PdfTextMeasurer
  },
): void {
  const { measurer } = opts
  const pageNumberTexts = rows.map(row => String(Math.max(1, row.page + opts.pageOffset)))
  let index = 0
  for (let page = 0; page < opts.pageCount; page += 1) {
    pdf.setPage(page + 1)
    let y = opts.marginTop
    if (page === 0) {
      pdf.setTextColor(29, 33, 41)
      drawPdfRuns(
        pdf,
        measurer,
        splitPdfTextRuns(opts.title, opts.coverage),
        opts.marginLeft,
        y + 6,
        { fontSizePt: 18 },
      )
      y += TOC_TITLE_MM
    }
    pdf.setTextColor(78, 89, 105)
    const bottom = opts.marginTop + opts.usableH
    while (index < rows.length && y + TOC_LINE_MM <= bottom) {
      const row = rows[index]!
      const pageText = pageNumberTexts[index] ?? '1'
      const numberWidth = measurer.width(pageText, 'latin', TOC_FONT_PT)
      const indent = Math.min(24, (row.level - 1) * 6)
      const maxTitleWidth = Math.max(20, opts.usableW - indent - numberWidth - 10)
      const title = truncatePdfText(measurer, row.title, maxTitleWidth, TOC_FONT_PT, opts.coverage)
      const titleRuns = splitPdfTextRuns(title, opts.coverage)
      const titleWidth = measurePdfRuns(measurer, titleRuns, TOC_FONT_PT)
      drawPdfRuns(pdf, measurer, titleRuns, opts.marginLeft + indent, y, { fontSizePt: TOC_FONT_PT })
      // 引导点：标题与页码之间的空白用点填满。
      const dotStart = opts.marginLeft + indent + titleWidth + 2
      const dotEnd = opts.marginLeft + opts.usableW - numberWidth - 2
      if (dotEnd > dotStart) {
        const dotWidth = Math.max(0.4, measurer.width('.', 'latin', TOC_FONT_PT))
        const count = Math.floor((dotEnd - dotStart) / dotWidth)
        if (count > 0) {
          pdf.setFont(PDF_LATIN_FONT, 'normal')
          pdf.setFontSize(TOC_FONT_PT)
          pdf.setTextColor(170, 178, 190)
          pdf.text('.'.repeat(count), dotStart, y)
        }
      }
      drawPdfRuns(pdf, measurer, [{ text: pageText, font: 'latin' }], opts.marginLeft + opts.usableW, y, {
        align: 'right',
        fontSizePt: TOC_FONT_PT,
      })
      y += TOC_LINE_MM
      index += 1
    }
  }
  pdf.setTextColor(0, 0, 0)
}

export async function buildPdfFromElement(
  el: HTMLElement,
  opts?: {
    title?: string
    pageSize?: RtePageSizeId
    marginMm?: { top: number; right: number; bottom: number; left: number }
    chrome?: PanelPageChrome
    /** 与 PNG 共用同一位图预算，超出时明确失败，不降低分辨率或裁掉后续页面。 */
    maxPixels?: number
    /** 是否生成左侧书签大纲（按正文标题），默认 true。 */
    outline?: boolean
    /** 是否在正文前插入一页带页码的目录，默认 false。 */
    toc?: boolean
    /** 目录页标题，默认取文档标题。 */
    tocTitle?: string
    signal?: AbortSignal
    onProgress?: (progress: ExportProgress) => void
  },
): Promise<Blob> {
  const signal = opts?.signal
  const report = (phase: ExportProgressPhase, completed: number, total: number, percent: number) => {
    opts?.onProgress?.({ phase, completed, total, percent })
  }
  const maxPixels = opts?.maxPixels ?? DEFAULT_EXPORT_PIXEL_BUDGET

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: pdfPageFormat(opts?.pageSize || 'a4'),
  })
  if (opts?.title) {
    try {
      pdf.setProperties({ title: opts.title })
    } catch {
      /* 标题元数据失败不影响正文导出 */
    }
  }
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const marginTop = opts?.marginMm?.top ?? 10
  const marginRight = opts?.marginMm?.right ?? 10
  const marginBottom = opts?.marginMm?.bottom ?? 10
  const marginLeft = opts?.marginMm?.left ?? 10
  const usableW = pageWidth - marginLeft - marginRight
  const usableH = pageHeight - marginTop - marginBottom

  // 纸张内容区的像素尺寸。正文宽度不超过它：正文比纸张窄时按原宽度居中排版，
  // 这样换行与编辑器完全一致，观感不会被拉伸变形。
  const paperContentWidthPx = mmToPx(usableW)
  const paperContentHeightPx = mmToPx(usableH)
  const liveWidth = Math.round(el.getBoundingClientRect?.().width || el.scrollWidth || paperContentWidthPx)
  const contentWidth = Math.min(paperContentWidthPx, Math.max(160, liveWidth))

  // 整篇一次性栅格化会长文档直接超过像素预算（640×26045 在 scale2 下就要 6600 万像素），
  // 改为按「带」出图：每张位图只覆盖若干页，峰值内存被压到一页量级。
  const perBandPixels = Math.min(maxPixels, 24_000_000)
  let scale = Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 1.5))
  let bandHeightPx = Math.floor(perBandPixels / (contentWidth * scale * scale))
  if (bandHeightPx < paperContentHeightPx) {
    const fitted = Math.sqrt(perBandPixels / (contentWidth * paperContentHeightPx))
    scale = Math.max(1, Math.floor(fitted * 100) / 100)
    bandHeightPx = Math.floor(perBandPixels / (contentWidth * scale * scale))
  }

  const surface = buildExportSurface(el, { contentWidth, background: '#ffffff' })
  try {
    const bands = planExportBands(surface.blocks, bandHeightPx)
    const chrome = opts?.chrome && !pageChromeIsEmpty(opts.chrome) ? opts.chrome : null
    await useCjkFont(pdf, signal)
    const cjkReady = Boolean(cachedCjkFont)
    const coverage = cachedCjkCoverage ?? undefined
    const measurer = createPdfTextMeasurer(pdf)
    // 目录条目（标题与层级）在渲染正文前就能确定，页码稍后回填；
    // 目录页数必须先算准，正文页码要整体后移这么多页。
    const tocRows = opts?.toc ? collectTocRows(surface.surface) : []
    const pageOffset = tocPageCount(tocRows.length, usableH)
    if (pageOffset > 1) {
      // 先把目录页占位建出来，正文随后从第 pageOffset + 1 页开始写。
      for (let index = 1; index < pageOffset; index += 1) pdf.addPage()
    }

    const imgWmm = usableW * (contentWidth / paperContentWidthPx)
    const imgXmm = marginLeft + (usableW - imgWmm) / 2
    const pagePx = Math.max(1, Math.floor(paperContentHeightPx * scale))
    const mmPerCssPx = imgWmm / Math.max(1, contentWidth)
    const mmPerCanvasPx = mmPerCssPx / scale

    const outlineEntries: PdfOutlineEntry[] = []
    let bodyPage = 0

    if (!bands.length) {
      // 空正文：只出一页标题。
      pdf.setFontSize(18)
      pdf.text(opts?.title || '', marginLeft, marginTop + 6)
      report('finalize', 1, 1, 100)
      return pdf.output('blob')
    }

    for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
      const band = bands[bandIndex]!
      const bandHost = createBandHost(surface, band)
      let canvas: HTMLCanvasElement | null = null
      try {
        // 图片先解码完成：分页要按图片真实高度避让，
        // 高度量不出来（0）就等于没避让，图片照样被页边界横切。
        await waitForImagesReady(bandHost.host)
        report('rasterize', bandIndex, bands.length, Math.round(5 + (bandIndex / bands.length) * 40))
        const raster = await rasterizeElementForExport(bandHost.host, {
          scale,
          maxPixels,
          signal,
          windowWidth: contentWidth,
          backgroundColor: '#ffffff',
          onProgress: progress => {
            report(progress.phase, progress.completed, progress.total, Math.round(progress.percent * 0.45))
          },
        })
        throwIfExportAborted(signal)
        canvas = raster

        const ctx = raster.getContext('2d', { willReadFrequently: true })
        const marks = bandPageMarks(bandHost.surface, raster.height, scale)
        const slices = planPdfSlices({
          canvasHeight: raster.height,
          pagePx,
          forcedBreaks: marks.breaks,
          keepTogether: [...marks.images, ...marks.rows],
          softBreak: ctx
            ? (startY, preferredEndY) => findSoftBreakY(ctx, raster.width, startY, preferredEndY, preferredEndY)
            : undefined,
        })
        if (opts?.outline !== false) {
          outlineEntries.push(...bandOutlineEntries(bandHost.surface, slices, scale, bodyPage + 1))
        }
        const items = collectBandTextItems(bandHost.surface, slices, scale, {
          imgXmm,
          marginTop,
          mmPerCssPx,
          mmPerCanvasPx,
        })

        let offset = 0
        for (let index = 0; index < slices.length; index += 1) {
          const sliceH = slices[index]!
          await yieldToExportMainThread(signal)
          const pageCanvas = document.createElement('canvas')
          pageCanvas.width = raster.width
          pageCanvas.height = sliceH
          const pctx = pageCanvas.getContext('2d')
          if (!pctx) throw new Error(`无法创建 PDF 第 ${bodyPage + index + 1} 页画布，导出已停止`)
          pctx.fillStyle = '#ffffff'
          pctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height)
          pctx.drawImage(raster, 0, offset, raster.width, sliceH, 0, 0, raster.width, sliceH)
          stampContinuedTableHead(pctx, raster, marks.headers, offset)
          const imgData = pageCanvas.toDataURL('image/jpeg', 0.93)
          if (!imgData.startsWith('data:image/jpeg')) {
            throw new Error(`PDF 第 ${bodyPage + index + 1} 页图像编码失败，未生成不完整文件`)
          }
          const sliceHmm = sliceH * mmPerCanvasPx
          if (bodyPage + index > 0 || pageOffset > 0) pdf.addPage()
          pdf.addImage(imgData, 'JPEG', imgXmm, marginTop, imgWmm, sliceHmm)
          // 编码数据已交给 jsPDF，立即释放本页位图，避免正文位图与所有分页位图同时常驻。
          pageCanvas.width = 1
          pageCanvas.height = 1
          drawBandTextLayer(
            pdf,
            items,
            index,
            bodyPage + index + 1 + pageOffset,
            measurer,
            coverage,
          )
          offset += sliceH
        }
        bodyPage += slices.length
      } finally {
        bandHost.dispose()
        if (canvas) {
          canvas.width = 1
          canvas.height = 1
        }
      }
      report('render', bandIndex + 1, bands.length, Math.round(45 + ((bandIndex + 1) / bands.length) * 45))
    }

    // 页眉页脚在正文全部写完后统一补：总页数这时才确定，「第 X / Y 页」才是对的。
    if (chrome) {
      const total = bodyPage + pageOffset
      for (let index = 0; index < bodyPage; index += 1) {
        await yieldToExportMainThread(signal)
        const pageNo = index + 1 + pageOffset
        const header = headerForPage(chrome, pageNo)
        const footerLine = [
          footerForPage(chrome, pageNo),
          formatPageNumber(chrome.pageNumber, pageNo, total),
        ]
          .filter(Boolean)
          .join('    ')
        pdf.setPage(pageNo)
        if (cjkReady) {
          paintChromeText(pdf, header, marginLeft, 6, measurer, coverage)
          paintChromeText(pdf, footerLine, marginLeft, pageHeight - 6, measurer, coverage)
        } else {
          const headerImg = header ? await rasterLine(header, contentWidth, signal) : null
          const footerImg = footerLine ? await rasterLine(footerLine, contentWidth, signal) : null
          drawStrip(pdf, headerImg, marginLeft, Math.max(1, (marginTop - 6) / 2), usableW)
          if (footerImg) {
            const footerHmm = (footerImg.height / footerImg.width) * usableW
            drawStrip(
              pdf,
              footerImg,
              marginLeft,
              pageHeight - marginBottom + Math.max(1, (marginBottom - footerHmm) / 2),
              usableW,
            )
          }
        }
      }
    }

    if (pageOffset) {
      // 目录页在正文写完后再补画：这时页码才是准的。
      // 条目标题与层级在渲染正文前已取好，这里只回填页码。
      const rows = tocRows.map((row, index) => ({
        ...row,
        page: outlineEntries[index]?.page ?? row.page,
      }))
      drawTocPages(pdf, rows, {
        title: (opts?.tocTitle || opts?.title || '目录').trim(),
        marginLeft,
        marginTop,
        usableW,
        usableH,
        pageCount: pageOffset,
        pageOffset,
        coverage,
        measurer,
      })
    }
    applyPdfOutline(pdf, outlineEntries, pageOffset)

    report('finalize', 0, 1, 95)
    await yieldToExportMainThread(signal)
    const blob = pdf.output('blob')
    throwIfExportAborted(signal)
    report('finalize', 1, 1, 100)
    return blob
  } finally {
    surface.dispose()
  }
}

/** 一条带内的强制分页点与跨页表格续表头位置（坐标为位图像素）。 */
function bandPageMarks(surface: HTMLElement, canvasHeight: number, scale: number) {
  const root = surface.getBoundingClientRect()
  const breaks: number[] = []
  surface.querySelectorAll('.rte-page-break').forEach((node) => {
    if (!(node instanceof HTMLElement)) return
    const at = (node.getBoundingClientRect().top - root.top) * scale
    if (at > 40 && at < canvasHeight - 40) breaks.push(Math.round(at))
  })
  const headers: TableHeadMark[] = []
  surface.querySelectorAll('table').forEach((table) => {
    const row = table.querySelector('tr')
    const cells = row ? [...row.children] : []
    if (!row || !cells.length || !cells.every((cell) => cell.tagName === 'TH')) return
    if (cells.some((cell) => (cell as HTMLTableCellElement).rowSpan > 1)) return
    const tableRect = table.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    headers.push({
      top: (rowRect.top - root.top) * scale,
      height: Math.max(1, rowRect.height * scale),
      tableTop: (tableRect.top - root.top) * scale,
      tableBottom: (tableRect.bottom - root.top) * scale,
    })
  })
  // 图片的纵向区间：分页时用来避免把一张图切成两半。
  const images: Array<{ top: number; bottom: number }> = []
  surface.querySelectorAll('img').forEach((node) => {
    const rect = node.getBoundingClientRect()
    if (!rect.height) return
    const top = (rect.top - root.top) * scale
    const bottom = (rect.bottom - root.top) * scale
    if (bottom <= top) return
    images.push({ top, bottom })
  })
  // 表格行的纵向区间：分页时不要把一行数据拦腰切成两半。
  // 带跨行（rowspan）的表格结构复杂，切开行的语义会错，这类表格整表照常切。
  const rows = collectTableRowBlocks(surface, scale)
  return { breaks: breaks.sort((a, b) => a - b), headers, images, rows }
}

/**
 * 采集表格数据行的纵向区间（位图像素）。
 *
 * 分页时如果边界落在一行数据内部，这一行会被切成两半（上半截在上一页、
 * 下半截在下一页），读者看到的是一行被腰斩的数据。
 * 这里把这些区间交给分页规划，让边界避开行。
 *
 * 排除项：
 * - 表头行：续页重复由 stampContinuedTableHead 负责；
 * - 带 rowspan 的行：跨行结构切开的语义会错，这类行照常切；
 * - 高度为 0 的行（未渲染）：没有可避让的区间。
 */
export function collectTableRowBlocks(
  surface: HTMLElement,
  scale: number,
): Array<{ top: number; bottom: number }> {
  const root = surface.getBoundingClientRect()
  const rows: Array<{ top: number; bottom: number }> = []
  surface.querySelectorAll('table').forEach((table) => {
    table.querySelectorAll('tr').forEach((row) => {
      const cells = [...row.children]
      if (!cells.length) return
      if (cells.some((cell) => (cell as HTMLTableCellElement).rowSpan > 1)) return
      const isHead = cells.every((cell) => cell.tagName === 'TH')
      if (isHead) return
      const rect = row.getBoundingClientRect()
      if (!rect.height) return
      const top = (rect.top - root.top) * scale
      const bottom = (rect.bottom - root.top) * scale
      if (bottom <= top) return
      rows.push({ top, bottom })
    })
  })
  return rows
}

/** 带内标题 → 全局页码（正文页，1 起）。 */
function bandOutlineEntries(
  surface: HTMLElement,
  slices: number[],
  scale: number,
  pageBase: number,
): PdfOutlineEntry[] {
  const root = surface.getBoundingClientRect()
  const entries: PdfOutlineEntry[] = []
  for (const node of [...surface.querySelectorAll('h1, h2, h3, h4, h5, h6')]) {
    if (!(node instanceof HTMLElement)) continue
    const title = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim()
    if (!title) continue
    const yPx = (node.getBoundingClientRect().top - root.top) * scale
    entries.push({
      level: Number(node.tagName.slice(1)) || 1,
      title: title.slice(0, 120),
      page: pageBase + pageIndexOfY(yPx, slices),
    })
  }
  return entries
}

/** 可选中文字与可点击外链，坐标已换算到页面毫米。 */
interface BandTextItem {
  page: number
  xMm: number
  yMm: number
  maxWidthMm: number
  fontSizePt: number
  /** 行距（毫米）：文字层按行绘制，选中高亮才与位图里的行对齐。 */
  lineHeightMm: number
  text: string
}

/**
 * 把一个块级元素按浏览器实际排版拆成「行」。
 *
 * 文字层要能对齐位图里的行，选中高亮才不会错位。
 * 浏览器自己知道换行在哪（Range.getClientRects 每个行盒一个矩形），
 * 这里先取行盒，再用二分查找把「行的字符区间」求出来，
 * 最后按全局偏移顺序拼回原文，阅读顺序与原文一致。
 */
export function splitElementIntoLines(
  node: HTMLElement,
): { text: string; rect: DOMRect; fontSizePx: number }[] {
  interface Segment {
    node: Text
    start: number
    end: number
    text: string
    /** 该文本节点所属元素的字号（行内混排时不同片段字号可能不同）。 */
    fontSizePx: number
  }
  const segments: Segment[] = []
  let flat = ''
  const collect = (current: Node) => {
    for (const child of Array.from(current.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const value = child.nodeValue || ''
        if (value.trim()) {
          segments.push({
            node: child as Text,
            start: flat.length,
            end: flat.length + value.length,
            text: value,
            fontSizePx:
              Number.parseFloat(
                getComputedStyle(child.parentElement ?? node).fontSize,
              ) || 16,
          })
          flat += value
        }
        continue
      }
      collect(child)
    }
  }
  collect(node)
  if (!segments.length || !flat.trim()) return []

  const doc = node.ownerDocument
  const range = doc.createRange()

  // 行盒：Range.getClientRects 按行盒返回矩形。
  // 元素自身的盒子会横跨多行（高度远大于行高），必须剔掉，否则行数算错。
  const lineHeightPx =
    Number.parseFloat(getComputedStyle(node).lineHeight) ||
    Number.parseFloat(getComputedStyle(node).fontSize) * 1.5 || 24
  const bands: { top: number; bottom: number }[] = []
  try {
    range.selectNodeContents(node)
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.height <= 0 || rect.width <= 0) continue
      if (rect.height > lineHeightPx * 1.8) continue
      const existing = bands.find(
        band => Math.abs(band.top - rect.top) <= Math.max(2, lineHeightPx * 0.4),
      )
      if (existing) {
        existing.top = Math.min(existing.top, rect.top)
        existing.bottom = Math.max(existing.bottom, rect.bottom)
      } else {
        bands.push({ top: rect.top, bottom: rect.bottom })
      }
    }
  } catch {
    /* happy-dom 等环境没有完整 Range 实现时退回单行 */
  }
  bands.sort((a, b) => a.top - b.top)
  if (!bands.length) {
    const rect = node.getBoundingClientRect()
    return [
      {
        text: flat.replace(/\s+/g, ' ').trim(),
        rect,
        fontSizePx:
          Number.parseFloat(getComputedStyle(node).fontSize) || 16,
      },
    ]
  }

  // 每行：由「每个文本片段落在哪些行」二分得到片段内的行区间，
  // 再按行聚合、片段按文档顺序拼接，阅读顺序即原文顺序。
  interface BandFragment {
    bandIndex: number
    text: string
    left: number
    right: number
    fontSizePx: number
  }
  const bandFragments: BandFragment[][] = bands.map(() => [])

  for (const segment of segments) {
    const segmentTop = (local: number): number | null => {
      try {
        range.setStart(segment.node, local)
        range.setEnd(segment.node, Math.min(local + 1, segment.text.length))
        const rect = range.getBoundingClientRect()
        return rect.height > 0 ? rect.top : null
      } catch {
        return null
      }
    }
    const bounds: number[] = []
    for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
      const band = bands[bandIndex]!
      const threshold = band.top - lineHeightPx * 0.4
      // 二分找该片段里第一个「顶边不小于 threshold」的字符下标。
      let low = 0
      let high = segment.text.length
      while (low < high) {
        const mid = (low + high) >> 1
        const top = segmentTop(mid)
        if (top !== null && top >= threshold) high = mid
        else low = mid + 1
      }
      bounds.push(low)
    }
    for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
      const start = bounds[bandIndex]!
      const end = bandIndex + 1 < bounds.length ? bounds[bandIndex + 1]! : segment.text.length
      if (end <= start) continue
      const slice = segment.text.slice(start, end)
      if (!slice.trim()) continue
      try {
        range.setStart(segment.node, start)
        range.setEnd(segment.node, end)
        const rect = range.getBoundingClientRect()
        bandFragments[bandIndex]!.push({
          bandIndex,
          text: slice,
          left: rect.left,
          right: rect.right,
          fontSizePx: segment.fontSizePx,
        })
      } catch {
        /* 忽略单个片段的测量失败 */
      }
    }
  }

  const lines: { text: string; rect: DOMRect; fontSizePx: number }[] = []
  for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
    const bucket = bandFragments[bandIndex]!
    if (!bucket.length) continue
    const band = bands[bandIndex]!
    const text = bucket
      .map(fragment => fragment.text)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (!text) continue
    const left = Math.min(...bucket.map(fragment => fragment.left))
    const right = Math.max(...bucket.map(fragment => fragment.right))
    lines.push({
      text,
      rect: new DOMRect(left, band.top, Math.max(1, right - left), band.bottom - band.top),
      fontSizePx: bucket[0]!.fontSizePx,
    })
  }
  return lines
}

interface BandLinkItem {
  page: number
  xMm: number
  yMm: number
  wMm: number
  hMm: number
  url: string
}

/**
 * 收集一条带里的可选中文字与可点击外链。
 *
 * 全部换算到「页面毫米」，与图片层共用同一套比例，文字才会落在图上正确的位置。
 */
function collectBandTextItems(
  surface: HTMLElement,
  slices: number[],
  scale: number,
  geom: { imgXmm: number; marginTop: number; mmPerCssPx: number; mmPerCanvasPx: number },
): { texts: BandTextItem[]; links: BandLinkItem[] } {
  const root = surface.getBoundingClientRect()
  const texts: BandTextItem[] = []
  const links: BandLinkItem[] = []
  const pageOf = (yPx: number) => {
    let cursor = 0
    for (let page = 0; page < slices.length; page += 1) {
      const height = slices[page]!
      if (yPx < cursor + height) return { page, y: yPx - cursor }
      cursor += height
    }
    return null
  }
  const textSelector = 'p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, figcaption'
  for (const node of [...surface.querySelectorAll(textSelector)]) {
    if (!(node instanceof HTMLElement)) continue
    // 只取叶子块：li > p 这类嵌套由最内层负责，避免同一段文字被写两遍。
    if (node.querySelector(textSelector)) continue
    const lineHeightPx =
      Number.parseFloat(getComputedStyle(node).lineHeight) ||
      Math.round((Number.parseFloat(getComputedStyle(node).fontSize) || 16) * 1.5)
    for (const line of splitElementIntoLines(node)) {
      const found = pageOf((line.rect.top - root.top) * scale)
      if (!found) continue
      const fontSizePx = line.fontSizePx
      texts.push({
        page: found.page,
        xMm: geom.imgXmm + (line.rect.left - root.left) * geom.mmPerCssPx,
        yMm: geom.marginTop + found.y * geom.mmPerCanvasPx + 1,
        maxWidthMm: Math.max(10, line.rect.width * geom.mmPerCssPx),
        fontSizePt: Math.max(6, fontSizePx * geom.mmPerCssPx * (72 / 25.4)),
        lineHeightMm: Math.max(1.5, lineHeightPx * geom.mmPerCssPx),
        text: line.text.slice(0, 500),
      })
    }
  }
  for (const node of [...surface.querySelectorAll('a[href]')]) {
    if (!(node instanceof HTMLAnchorElement)) continue
    const href = node.href
    if (!/^https?:|^mailto:|^tel:/i.test(href)) continue
    const rect = node.getBoundingClientRect()
    const found = pageOf((rect.top - root.top) * scale)
    if (!found) continue
    links.push({
      page: found.page,
      xMm: geom.imgXmm + (rect.left - root.left) * geom.mmPerCssPx,
      yMm: geom.marginTop + found.y * geom.mmPerCanvasPx,
      wMm: Math.max(4, rect.width * geom.mmPerCssPx),
      hMm: Math.max(3, rect.height * geom.mmPerCssPx),
      url: href,
    })
  }
  return { texts, links }
}

/** 把一条带的文字层与链接层写到指定页上。 */
function drawBandTextLayer(
  pdf: jsPDF,
  items: { texts: BandTextItem[]; links: BandLinkItem[] },
  pageIndex: number,
  pageNumber: number,
  measurer: PdfTextMeasurer,
  coverage?: Set<number>,
): void {
  const texts = items.texts.filter(item => item.page === pageIndex)
  const links = items.links.filter(item => item.page === pageIndex)
  if (!texts.length && !links.length) return
  pdf.setPage(pageNumber)
  if (texts.length) {
    for (const item of texts) {
      // 按字体分流成多段再逐段绘制：整串交给单一字体时，
      // 遇到该字体没有的码位（ASCII 数字落在 CJK 子集之外）会被整串截断，
      // 于是「第 30 章」只剩「第」。逐段绘制后拉丁字符走 Helvetica，汉字走随包字体。
      const runs = splitPdfTextRuns(item.text, coverage)
      if (!runs.length) continue
      drawPdfRuns(pdf, measurer, runs, item.xMm, item.yMm, {
        fontSizePt: item.fontSizePt,
        renderingMode: 'invisible',
      })
    }
  }
  for (const link of links) {
    pdf.link(link.xMm, link.yMm, link.wMm, link.hMm, { url: link.url })
  }
}
/** html2canvas 按需加载，进程内只加载一次。 */
let html2canvasLoader: Promise<typeof html2canvasType> | null = null
function loadHtml2Canvas(): Promise<typeof html2canvasType> {
  html2canvasLoader ??= import('html2canvas').then((mod) => mod.default)
  return html2canvasLoader
}
