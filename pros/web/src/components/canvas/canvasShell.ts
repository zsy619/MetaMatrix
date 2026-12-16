/**
 * 画布「外壳能力」：缩放 / 适应视图 / 导出图片 / 导出 SVG。
 *
 * 画布有 84 个模板、每个模板的 DOM 结构都不一样，
 * 所以这里只对外暴露「元素级」能力：给一个容器元素，就能算缩放、导图片。
 * 模板与数据一个字节都不动 → 存量 147 份画布零迁移。
 */

export interface Size {
  width: number
  height: number
}

export const CANVAS_ZOOM_MIN = 0.4
export const CANVAS_ZOOM_MAX = 2

/** 把缩放值夹在 [min, max] 内（非法值回落到 1）。 */
export function clampZoom(value: number, min = CANVAS_ZOOM_MIN, max = CANVAS_ZOOM_MAX): number {
  if (!Number.isFinite(value) || value <= 0) return 1
  return Math.min(max, Math.max(min, value))
}

/**
 * 「适应视图」：内容按比例缩放到刚好塞进可视区（留一点内边距）。
 * 内容比可视区小的时候不放大超过 max，避免糊成一片。
 */
export function fitScale(
  content: Size,
  viewport: Size,
  options: { padding?: number; max?: number; min?: number } = {},
): number {
  const padding = options.padding ?? 24
  const max = options.max ?? CANVAS_ZOOM_MAX
  const min = options.min ?? CANVAS_ZOOM_MIN
  const cw = Math.max(1, content.width)
  const ch = Math.max(1, content.height)
  const vw = Math.max(1, viewport.width - padding * 2)
  const vh = Math.max(1, viewport.height - padding * 2)
  return clampZoom(Math.min(vw / cw, vh / ch), min, max)
}

/** 量一个元素真正占多大：优先用 scrollWidth/scrollHeight（能算上溢出内容）。 */
export function measureContent(el: HTMLElement | null): Size {
  if (!el) return { width: 0, height: 0 }
  const width = Math.max(el.scrollWidth, el.offsetWidth)
  const height = Math.max(el.scrollHeight, el.offsetHeight)
  return { width, height }
}

/** 文件名安全化：去掉路径分隔符与控制字符。 */
export function safeFileName(name: string, fallback = '画布'): string {
  const clean = (name || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return clean || fallback
}

/** 页面样式表文本：导出 SVG 时要内联进 <style>，否则颜色全丢。 */
export function collectPageCss(doc: Document = document): string {
  const chunks: string[] = []
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList | null = null
    try {
      rules = sheet.cssRules
    } catch {
      // 跨域样式表读不到规则，跳过（不能因此中断导出）。
      continue
    }
    if (!rules) continue
    for (const rule of Array.from(rules)) {
      chunks.push(rule.cssText)
    }
  }
  return chunks.join('\n')
}

/**
 * 把容器里的 SVG 序列化成可下载的源码（带页面样式）。
 * 容器里没有 SVG 时返回 null（例如纯 HTML 模板）。
 */
export function buildSvgMarkup(root: HTMLElement | null, cssText?: string): string | null {
  const svg = root?.querySelector('svg')
  if (!svg || !root) return null
  const clone = svg.cloneNode(true) as SVGSVGElement
  const box = root.getBoundingClientRect()
  const width = Math.round(box.width) || svg.clientWidth || 800
  const height = Math.round(box.height) || svg.clientHeight || 600
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = cssText ?? collectPageCss()
  clone.insertBefore(style, clone.firstChild)
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`
}

/** 触发浏览器下载。 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export type CanvasExportFormat = 'png' | 'svg'

export interface CanvasExportOptions {
  format: CanvasExportFormat
  filename?: string
  scale?: number
  background?: string
  loadHtml2Canvas?: () => Promise<typeof import('html2canvas')['default']>
}

/**
 * 导出画布内容为图片（PNG）或矢量（SVG）。
 * 走 html2canvas：模板里 HTML + SVG 混合都能导，不挑模板。
 */
export async function exportCanvas(
  root: HTMLElement | null,
  options: CanvasExportOptions,
): Promise<void> {
  if (!root) throw new Error('画布还没加载出来，稍后再试。')
  const name = safeFileName(options.filename ?? '画布')
  if (options.format === 'svg') {
    const markup = buildSvgMarkup(root)
    if (!markup) throw new Error('这个模板是 HTML 排版，没有可导出的矢量图，请改用 PNG。')
    downloadBlob(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), `${name}.svg`)
    return
  }
  const load = options.loadHtml2Canvas ?? (() => import('html2canvas').then((m) => m.default))
  const html2canvas = await load()
  const canvas = await html2canvas(root, {
    scale: options.scale ?? 2,
    backgroundColor: options.background ?? '#ffffff',
    useCORS: true,
    logging: false,
  })
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('图片生成失败，请稍后重试。')
  downloadBlob(blob, `${name}.png`)
}
