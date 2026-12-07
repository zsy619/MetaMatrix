/**
 * 导出图片（PNG）的边距设置。
 *
 * PNG 是「正文截图」，没有纸张概念，直接截出来的图四边会贴着文字；
 * 这里提供 4 档边距（无 / 窄 / 标准 / 宽），导出时在位图外围补一圈底色留白。
 */

export type ExportImageMarginId = 'none' | 'narrow' | 'standard' | 'wide'

export interface ExportImageMarginPreset {
  id: ExportImageMarginId
  label: string
  /** 边距宽度（CSS 像素，导出时按同一像素值补白）。 */
  px: number
}

/** 边距档位；顺序即工具栏里的展示顺序。 */
export const EXPORT_IMAGE_MARGIN_PRESETS: readonly ExportImageMarginPreset[] = [
  { id: 'none', label: '无边距', px: 0 },
  { id: 'narrow', label: '窄', px: 16 },
  { id: 'standard', label: '标准', px: 32 },
  { id: 'wide', label: '宽', px: 64 },
]

/** 默认档位：给正文留一圈标准留白，导出图看起来像一张纸。 */
export const DEFAULT_EXPORT_IMAGE_MARGIN: ExportImageMarginId = 'standard'

/** 取某一档的边距像素；未知 id 退回默认档。 */
export function exportImageMarginPx(id: ExportImageMarginId | string | null | undefined): number {
  const preset = EXPORT_IMAGE_MARGIN_PRESETS.find((item) => item.id === id)
  if (preset) return preset.px
  return exportImageMarginPx(DEFAULT_EXPORT_IMAGE_MARGIN)
}

/** 取某一档的展示名（未知 id 退回默认档）。 */
export function exportImageMarginLabel(id: ExportImageMarginId | string | null | undefined): string {
  const preset = EXPORT_IMAGE_MARGIN_PRESETS.find((item) => item.id === id)
  if (preset) return preset.label
  return exportImageMarginLabel(DEFAULT_EXPORT_IMAGE_MARGIN)
}

/** 补边距后的画布尺寸。 */
export function paddedCanvasSize(
  width: number,
  height: number,
  marginPx: number,
): { width: number; height: number } {
  const margin = Math.max(0, Math.round(marginPx))
  return {
    width: Math.max(1, Math.round(width) + margin * 2),
    height: Math.max(1, Math.round(height) + margin * 2),
  }
}

/** 补边距后的像素数（用于预算校验）。 */
export function paddedPixelCount(
  width: number,
  height: number,
  marginPx: number,
  scale = 1,
): number {
  const size = paddedCanvasSize(width, height, marginPx)
  const safeScale = Math.max(0.01, scale)
  return Math.ceil(size.width * safeScale) * Math.ceil(size.height * safeScale)
}

/**
 * 在像素预算内取一个能用的边距。
 *
 * 边距会等比放大画布尺寸，长文档加边距可能把画布顶出预算；
 * 这时逐档收窄边距（步长 4px），实在放不下就退回无边距（0），不因此让整次导出失败。
 */
export function fitMarginToBudget(
  width: number,
  height: number,
  marginPx: number,
  maxPixels: number,
  step = 4,
): number {
  const margin = Math.max(0, Math.round(marginPx))
  if (margin === 0) return 0
  if (paddedPixelCount(width, height, margin) <= maxPixels) return margin
  const stride = Math.max(1, Math.round(step))
  for (let candidate = margin - stride; candidate > 0; candidate -= stride) {
    if (paddedPixelCount(width, height, candidate) <= maxPixels) return candidate
  }
  return 0
}

/**
 * 给位图补一圈底色留白。
 *
 * 返回新画布；原画布不变（调用方可能还要复用它）。
 */
export function padCanvasWithMargin(
  canvas: HTMLCanvasElement,
  marginPx: number,
  background = '#ffffff',
): HTMLCanvasElement {
  const margin = Math.max(0, Math.round(marginPx))
  if (margin === 0) return canvas
  const size = paddedCanvasSize(canvas.width, canvas.height, margin)
  const padded = document.createElement('canvas')
  padded.width = size.width
  padded.height = size.height
  const context = padded.getContext('2d')
  if (!context) return canvas
  context.fillStyle = background
  context.fillRect(0, 0, size.width, size.height)
  context.drawImage(canvas, margin, margin)
  return padded
}
