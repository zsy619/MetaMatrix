/**
 * 分享页的导出执行器。
 *
 * 分享页没有编辑器实例，正文是一段净化后的 HTML 字符串，
 * 所以这里直接调用「吃 HTML 字符串」的导出器：
 * - Markdown：`htmlToMarkdown`
 * - 单文件 HTML：`buildSingleFileHtml`（远程图片转 data URI）
 * - Word：`buildDocxBlob`
 * - EPUB：`buildEpub`
 * - PDF：`buildPdfFromElement`（需要真实 DOM 元素，栅格化后分页）
 */
import type { ShareExportFormat } from '../api/shareExportPolicy'
import { buildDocxBlob } from './rteExportDocx'
import { buildEpub } from './rteExportEpub'
import { buildSingleFileHtml } from './rteExportHtmlSingle'
import { htmlToMarkdown } from './rteExportMd'
import { buildPdfFromElement } from './rteExportPdf'
import { shareExportFileName } from './shareExportOptions'

export type ShareExportInput = {
  /** 净化后的正文 HTML。 */
  html: string
  title: string
  format: ShareExportFormat
  /** PDF 需要真实 DOM 元素（分享页正文容器）。 */
  element?: HTMLElement | null
}

export type ShareExportResult = {
  blob: Blob
  filename: string
}

/** 执行一次分享页导出。 */
export async function runShareExport(input: ShareExportInput): Promise<ShareExportResult> {
  const title = String(input.title || '').trim() || '未命名文档'
  const filename = shareExportFileName(title, input.format)
  switch (input.format) {
    case 'md': {
      const markdown = htmlToMarkdown(input.html || '')
      return {
        blob: new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
        filename,
      }
    }
    case 'html': {
      const { html } = await buildSingleFileHtml(input.html || '', { title })
      return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), filename }
    }
    case 'docx': {
      const blob = await buildDocxBlob({ title, bodyHtml: input.html || '' })
      return { blob, filename }
    }
    case 'epub': {
      const { blob } = await buildEpub(input.html || '', { title })
      return { blob, filename }
    }
    case 'pdf': {
      if (!input.element) {
        throw new Error('PDF 导出需要正文元素')
      }
      const blob = await buildPdfFromElement(input.element, { title })
      return { blob, filename }
    }
    default:
      throw new Error(`不支持的导出格式：${input.format}`)
  }
}

/** 触发浏览器下载。 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // 交给浏览器开始下载后再回收。
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
