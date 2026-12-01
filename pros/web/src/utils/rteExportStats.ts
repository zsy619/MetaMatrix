/**
 * 导出前的篇幅预估。
 *
 * 导出菜单里直接给用户「多少字、多少图、多少表、约几页」，
 * 免得导完才发现少了一半。口径集中在这里，避免各处各写一套。
 */

export interface ExportStats {
  /** 正文字数（不含空白）。 */
  chars: number
  /** 图片数量。 */
  images: number
  /** 表格数量。 */
  tables: number
  /** 段落数。 */
  paragraphs: number
  /** 预计页数（按 A4 正文估算）。 */
  pages: number
}

/** A4 单页正文约容的中文字数。 */
export const CHARS_PER_PAGE = 900
/** 一张图约折半页。 */
export const PAGES_PER_IMAGE = 0.5
/** 一个表格约折四分之一页。 */
export const PAGES_PER_TABLE = 0.25

export function estimatePages(chars: number, images: number, tables: number): number {
  const text = Math.max(0, chars) / CHARS_PER_PAGE
  const img = Math.max(0, images) * PAGES_PER_IMAGE
  const tbl = Math.max(0, tables) * PAGES_PER_TABLE
  return Math.max(1, Math.ceil(text + img + tbl))
}

export function buildExportStats(input: {
  chars?: number
  images?: number
  tables?: number
  paragraphs?: number
}): ExportStats {
  const chars = Math.max(0, input.chars ?? 0)
  const images = Math.max(0, input.images ?? 0)
  const tables = Math.max(0, input.tables ?? 0)
  return {
    chars,
    images,
    tables,
    paragraphs: Math.max(0, input.paragraphs ?? 0),
    pages: estimatePages(chars, images, tables),
  }
}

/** 导出菜单里的一行摘要，例如「约 3 页 · 1,240 字 · 8 图 · 2 表」。 */
export function formatExportStats(stats: ExportStats): string {
  const parts: string[] = [`约 ${stats.pages} 页`, `${stats.chars} 字`]
  if (stats.images) parts.push(`${stats.images} 图`)
  if (stats.tables) parts.push(`${stats.tables} 表`)
  return parts.join(' · ')
}
