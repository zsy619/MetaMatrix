import { ref, type Ref, type ShallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { feishuClipboardDocument } from '../../../utils/rteRound7'
import { buildDocxBlob } from '../../../utils/rteExportDocx'
import { htmlToMarkdown, withExternalLinkRel } from '../../../utils/rteExportMd'
import { withHeadingNumbers } from '../../../utils/rteHeadingExport'
import { buildExportHtmlWithCharts } from '../../../utils/rteExportChartSnapshots'
import { escapeHtml } from '../../../utils/itemsHtml'
import type { PageMargin, PageMarginBox } from '../../../utils/rtePageMargin'
import type { PanelPageChrome } from '../../../utils/rtePageChrome'
import type { RtePageSizeId } from '../../../utils/rtePageSize'
import {
  RTE_AFTER_EXPORT_EVENT,
  RTE_BEFORE_EXPORT_EVENT,
} from '../../../extensions/echartsBlock'
import { DEFAULT_EXPORT_PIXEL_BUDGET, pickExportSurface } from '../../../utils/rteExportPdf'
import { exportFileBasename } from '../../../utils/rteExportName'
import {
  applyExportCleanOptions,
  DEFAULT_EXPORT_CLEAN_OPTIONS,
  exportPaperColor,
  prepareExportHtml,
  withExportCleanStyles,
  type ExportCleanOptions,
} from '../../../utils/rteExportPrep'
import { exportSingleFileHtml } from '../../../utils/rteExportHtmlSingle'
import { exportEpub } from '../../../utils/rteExportEpub'
import {
  DEFAULT_EXPORT_IMAGE_MARGIN,
  exportImageMarginPx,
  fitMarginToBudget,
  padCanvasWithMargin,
  type ExportImageMarginId,
} from '../../../utils/rteExportImageMargin'

/** 导出菜单与 HTML / 文本 / Markdown / PNG / PDF / Word。 */
export function useExport(deps: {
  editor: ShallowRef<Editor | undefined>
  title: Ref<string>
  rootEl: Ref<HTMLElement | null>
  pageSize: { value: RtePageSizeId }
  pageSizeMeta: { value: { paper: boolean } }
  pageMargin: { value: PageMargin }
  pageScreenMargin: { value: PageMarginBox }
  pageChrome: { value: PanelPageChrome }
  closeMore: () => void
  /** 标题自动编号打开时，只在 Markdown / Word 副本里写编号。 */
  headingNumbers?: () => boolean
  onAudit?: (detail: string) => void
}) {
const exportMenuOpen = ref(false)
const exportBusy = ref(false)
/**
 * 导出剔除选项：默认三项全剔（批注 / 版本标记 / 在场人），对外是干净版。
 * 菜单里的开关通过 `setExportCleanOption` 改。
 */
const exportCleanOptions = ref<Required<ExportCleanOptions>>({ ...DEFAULT_EXPORT_CLEAN_OPTIONS })
/** PDF 是否生成左侧书签大纲（按正文标题）。 */
const exportPdfOutline = ref(true)
/** PDF 是否在正文前插入一页带页码的目录。 */
const exportPdfToc = ref(false)
/** 导出图片（PNG）的边距档位。 */
const exportImageMargin = ref<ExportImageMarginId>(DEFAULT_EXPORT_IMAGE_MARGIN)
/** PNG / PDF 的真实阶段进度；工具栏或其他调用方可直接订阅，不使用计时器伪造百分比。 */
const exportProgress = ref(0)
const exportPhase = ref('')
const exportStatus = ref<'idle' | 'running' | 'cancelling' | 'success' | 'error' | 'cancelled'>('idle')
let activeExportController: AbortController | null = null

function updateExportProgress(progress: { phase: string; percent: number }) {
  exportPhase.value = progress.phase
  exportProgress.value = Math.max(0, Math.min(100, Math.round(progress.percent)))
}

function beginRasterExport(): AbortController {
  const controller = new AbortController()
  activeExportController = controller
  exportProgress.value = 0
  exportPhase.value = 'prepare'
  exportStatus.value = 'running'
  return controller
}

/** 取消只针对支持 AbortSignal 的 PNG / PDF；取消后 catch 分支不会触发下载或成功提示。 */
function cancelExport() {
  const controller = activeExportController
  if (!controller || controller.signal.aborted) return
  exportStatus.value = 'cancelling'
  controller.abort()
  ElMessage.info('正在取消导出，未完成的文件不会下载')
}

function isExportCancelled(error: unknown, controller: AbortController): boolean {
  return controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')
}

function rasterExportErrorMessage(error: unknown): string {
  // 像素预算、分页完整性等错误包含可执行的具体原因，不能只显示一句笼统的“失败”。
  return error instanceof Error && error.message ? error.message : '未知导出错误'
}

function closeExportMenu() {
  exportMenuOpen.value = false
}

/** 改一项导出剔除开关。 */
function setExportCleanOption(key: keyof ExportCleanOptions, value: boolean) {
  exportCleanOptions.value = { ...exportCleanOptions.value, [key]: value }
}

/** 设置导出图片的边距档位。 */
function setExportImageMargin(id: ExportImageMarginId) {
  exportImageMargin.value = id
}

function onExportMenu() {
  exportMenuOpen.value = true
  deps.closeMore()
}

function imageGroupHtmlForDocx(html: string): string {
  if (typeof DOMParser === 'undefined' || !html.includes('image-group')) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('[data-type="image-group"]').forEach((group) => {
    const layout = group.getAttribute('data-layout')
    const images = [...group.querySelectorAll('img')]
    if (images.length < 2) return
    const cell = (img: Element, rowspan = 1) => {
      const td = doc.createElement('td')
      if (rowspan > 1) td.rowSpan = rowspan
      td.appendChild(img.cloneNode(true))
      return td
    }
    const table = doc.createElement('table')
    if ((layout === '12' || layout === '21') && images.length >= 3) {
      const top = doc.createElement('tr')
      const bottom = doc.createElement('tr')
      if (layout === '12') {
        top.appendChild(cell(images[0]!, 2))
        top.appendChild(cell(images[1]!))
        bottom.appendChild(cell(images[2]!))
      } else {
        top.appendChild(cell(images[0]!))
        top.appendChild(cell(images[2]!, 2))
        bottom.appendChild(cell(images[1]!))
      }
      table.append(top, bottom)
    } else {
      const row = doc.createElement('tr')
      images.forEach((img) => row.appendChild(cell(img)))
      table.appendChild(row)
    }
    group.replaceWith(table)
  })
  return doc.body.innerHTML
}

function exportBodyHtml(html: string): string {
  const prepared = prepareExportHtml(html, exportCleanOptions.value)
  const numbered = deps.headingNumbers?.() ? withHeadingNumbers(prepared) : prepared
  return imageGroupHtmlForDocx(numbered)
}

/** 只做剔除，不动其它导出整理逻辑：给「导出 HTML」这种轻量路径用。 */
function applyCleanOnly(html: string): string {
  if (typeof document === 'undefined') return html
  const root = document.createElement('div')
  root.innerHTML = html || ''
  applyExportCleanOptions(root, exportCleanOptions.value)
  return root.innerHTML
}

function currentExportName(): string {
  return exportFileBasename(deps.title.value || '')
}

function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function copyAsFeishuHtml() {
  closeExportMenu()
  deps.closeMore()
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  const title = (deps.title.value || '').trim()
  const html = feishuClipboardDocument(ed.getHTML() || '', title)
  const textBody = ed.getText({ blockSeparator: '\n' }) || ''
  const plain = title ? `${title}\n\n${textBody}` : textBody
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        }),
      ])
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(html)
    } else {
      throw new Error('clipboard unavailable')
    }
    deps.onAudit?.('复制 HTML')
    ElMessage.success('已复制为可粘贴的 HTML')
  } catch (err) {
    console.error(err)
    try {
      await navigator.clipboard.writeText(html)
      deps.onAudit?.('复制 HTML 源码')
      ElMessage.success('已复制 HTML 源码')
    } catch {
      ElMessage.error('复制失败，请检查浏览器剪贴板权限')
    }
  }
}

async function exportAsHtml() {
  closeExportMenu()
  deps.closeMore()
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  const title = (deps.title.value || '').trim() || '未命名文档'
  // 图表块先换成白底快照图，避免导出成占位文案。
  const body = applyCleanOnly(
    await buildExportHtmlWithCharts({
      editorHtml: ed.getHTML(),
      root: deps.rootEl.value,
    }),
  )
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6;color:#1d2129;max-width:800px;margin:32px auto;padding:0 16px;}
img,video{max-width:100%;height:auto;}
table{border-collapse:collapse;width:100%;}
th,td{border:1px solid #e5e6eb;padding:6px 8px;}
.rte-export-chart{margin:16px 0;}
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${withExternalLinkRel(body)}
</body>
</html>
`
  triggerDownloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${currentExportName()}.html`)
  deps.onAudit?.('HTML')
  ElMessage.success('已导出 HTML')
}

function exportAsPlainText() {
  closeExportMenu()
  deps.closeMore()
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  const title = (deps.title.value || '').trim()
  const textBody = ed.getText({ blockSeparator: '\n' }) || ''
  const content = title ? `${title}\n\n${textBody}` : textBody
  triggerDownloadBlob(
    new Blob([content], { type: 'text/plain;charset=utf-8' }),
    `${currentExportName()}.txt`,
  )
  deps.onAudit?.('纯文本')
  ElMessage.success('已导出纯文本')
}

async function exportAsPng() {
  closeExportMenu()
  deps.closeMore()
  if (exportBusy.value) return
  const root = deps.rootEl.value
  const el = pickExportSurface(root)
  if (!el) {
    ElMessage.warning('未找到可导出的正文区域')
    return
  }
  exportBusy.value = true
  const controller = beginRasterExport()
  root?.classList.add('rte-printing')
  // 图表块在这里换成白底静态快照，导出结束后还原。
  window.dispatchEvent(new CustomEvent(RTE_BEFORE_EXPORT_EVENT))
  let filterNote: HTMLParagraphElement | null = null
  try {
    // 重型栅格化与 PDF 模块仅在真正导出时加载，保持编辑器首屏的动态拆包策略。
    const {
      rasterizeSurfaceForExport,
      throwIfExportAborted,
      yieldToExportMainThread,
    } = await import('../../../utils/rteExportPdf')
    throwIfExportAborted(controller.signal)
    const hiddenRows = el.querySelectorAll('tr[data-rte-filter-hide="1"]').length
    if (hiddenRows) {
      filterNote = document.createElement('p')
      filterNote.textContent = `（筛选未显示 ${hiddenRows} 行）`
      el.appendChild(filterNote)
    }
    // 栅格化期间注入一次性剔除样式：协作光标、修订高亮、评论底色不进画面。
    const paper = exportPaperColor(!!deps.rootEl.value?.classList.contains('is-dark-editor'))
    const canvas = await withExportCleanStyles(exportCleanOptions.value, () =>
      rasterizeSurfaceForExport(el, {
        scale: 2,
        signal: controller.signal,
        onProgress: updateExportProgress,
        backgroundColor: paper,
      }),
    )
    filterNote?.remove()
    filterNote = null
    // 边距按栅格化的实际比例换算成位图像素；预算不够时自动收窄，不因此让导出失败。
    const cssWidth = Math.max(160, Math.round(el.getBoundingClientRect?.().width || 0))
    const rasterScale = cssWidth > 0 && canvas.width > 0 ? canvas.width / cssWidth : 1
    const marginPx = fitMarginToBudget(
      canvas.width,
      canvas.height,
      Math.round(exportImageMarginPx(exportImageMargin.value) * (rasterScale || 1)),
      DEFAULT_EXPORT_PIXEL_BUDGET,
    )
    const output = padCanvasWithMargin(canvas, marginPx, paper)
    updateExportProgress({ phase: 'render', percent: 92 })
    await yieldToExportMainThread(controller.signal)
    const dataUrl = output.toDataURL('image/png')
    if (!dataUrl.startsWith('data:image/png')) throw new Error('PNG 图像编码失败，未生成文件')
    throwIfExportAborted(controller.signal)
    // 编码完成后仍让出一次主线程，确保此时发出的取消也不会落入成功下载分支。
    await yieldToExportMainThread(controller.signal)
    const link = document.createElement('a')
    link.download = `${currentExportName()}.png`
    link.href = dataUrl
    link.click()
    updateExportProgress({ phase: 'finalize', percent: 100 })
    exportStatus.value = 'success'
    deps.onAudit?.('图片')
    ElMessage.success('已导出图片')
  } catch (err) {
    if (isExportCancelled(err, controller)) {
      exportStatus.value = 'cancelled'
      ElMessage.info('已取消图片导出，未生成文件')
    } else {
      exportStatus.value = 'error'
      console.error(err)
      ElMessage.error(`导出图片失败：${rasterExportErrorMessage(err)}`)
    }
  } finally {
    filterNote?.remove()
    window.dispatchEvent(new CustomEvent(RTE_AFTER_EXPORT_EVENT))
    root?.classList.remove('rte-printing')
    if (activeExportController === controller) activeExportController = null
    exportBusy.value = false
  }
}

async function exportAsPdf() {
  closeExportMenu()
  deps.closeMore()
  if (exportBusy.value) return
  const root = deps.rootEl.value
  const el = pickExportSurface(root)
  if (!el) {
    ElMessage.warning('未找到可导出的正文区域')
    return
  }
  exportBusy.value = true
  const controller = beginRasterExport()
  root?.classList.add('rte-printing')
  window.dispatchEvent(new CustomEvent(RTE_BEFORE_EXPORT_EVENT))
  try {
    const title = (deps.title.value || '').trim() || '未命名文档'
    const marginMm = deps.pageScreenMargin.value
    // 保持动态导入，且把同一取消信号贯穿栅格化、分页、文字层与最终下载。
    const { buildPdfFromElement, throwIfExportAborted } = await import('../../../utils/rteExportPdf')
    throwIfExportAborted(controller.signal)
    const blob = await withExportCleanStyles(exportCleanOptions.value, () =>
      buildPdfFromElement(el, {
        title,
        pageSize: deps.pageSize.value,
        marginMm,
        chrome: deps.pageChrome.value,
        outline: exportPdfOutline.value,
        toc: exportPdfToc.value,
        signal: controller.signal,
        onProgress: updateExportProgress,
      }),
    )
    throwIfExportAborted(controller.signal)
    triggerDownloadBlob(blob, `${currentExportName()}.pdf`)
    updateExportProgress({ phase: 'finalize', percent: 100 })
    exportStatus.value = 'success'
    deps.onAudit?.('PDF')
    ElMessage.success('已导出 PDF')
  } catch (err) {
    if (isExportCancelled(err, controller)) {
      exportStatus.value = 'cancelled'
      ElMessage.info('已取消 PDF 导出，未生成文件')
    } else {
      exportStatus.value = 'error'
      console.error(err)
      ElMessage.error(`导出 PDF 失败：${rasterExportErrorMessage(err)}`)
    }
  } finally {
    window.dispatchEvent(new CustomEvent(RTE_AFTER_EXPORT_EVENT))
    root?.classList.remove('rte-printing')
    if (activeExportController === controller) activeExportController = null
    exportBusy.value = false
  }
}

async function exportAsDocx() {
  closeExportMenu()
  deps.closeMore()
  if (exportBusy.value) return
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  exportBusy.value = true
  try {
    const title = (deps.title.value || '').trim() || '未命名文档'
    // 图表块先换成白底快照图，Word 里是内嵌图片，不是占位文案。
    const bodyHtml = exportBodyHtml(
      await buildExportHtmlWithCharts({
        editorHtml: ed.getHTML() || '',
        root: deps.rootEl.value,
      }),
    )
    const bodyText = ed.getText({ blockSeparator: '\n' }) || ''
    const blob = await buildDocxBlob({ title, bodyHtml, bodyText })
    triggerDownloadBlob(blob, `${currentExportName()}.docx`)
    deps.onAudit?.('Word')
    ElMessage.success('已导出 Word')
  } catch (err) {
    console.error(err)
    ElMessage.error('导出 Word 失败')
  } finally {
    exportBusy.value = false
  }
}

async function exportAsMarkdown() {
  closeExportMenu()
  deps.closeMore()
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  const title = (deps.title.value || '').trim()
  // 图表块先换成白底快照图，Markdown 里是 ![]() 图片，不是占位文案。
  const html = exportBodyHtml(
    await buildExportHtmlWithCharts({
      editorHtml: ed.getHTML() || '',
      root: deps.rootEl.value,
    }),
  )
  const mdBody = htmlToMarkdown(html)
  const md = title ? `# ${title}\n\n${mdBody}` : mdBody
  triggerDownloadBlob(
    new Blob([md], { type: 'text/markdown;charset=utf-8' }),
    `${currentExportName()}.md`,
  )
  deps.onAudit?.('Markdown')
  ElMessage.success('已导出 Markdown')
}

/**
 * 导出单文件 HTML：样式和图片全部内联，一个文件带走，可直接邮件 / IM 转发。
 */
async function exportAsSingleFileHtml() {
  closeExportMenu()
  deps.closeMore()
  if (exportBusy.value) return
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  exportBusy.value = true
  try {
    const title = (deps.title.value || '').trim() || '未命名文档'
    const { blob, stats } = await exportSingleFileHtml(ed, {
      title,
      root: deps.rootEl.value,
      clean: exportCleanOptions.value,
      onProgress: updateExportProgress,
    })
    triggerDownloadBlob(blob, `${currentExportName()}.html`)
    updateExportProgress({ phase: 'finalize', percent: 100 })
    deps.onAudit?.('单文件 HTML')
    const failed = stats.failed ? `，${stats.failed} 张图片未能内联` : ''
    ElMessage.success(`已导出单文件 HTML（${stats.inlined} 张图片已内联${failed}）`)
  } catch (err) {
    console.error(err)
    ElMessage.error('导出单文件 HTML 失败')
  } finally {
    exportBusy.value = false
  }
}

/** 导出 EPUB：带目录，适合投喂阅读器。 */
async function exportAsEpub() {
  closeExportMenu()
  deps.closeMore()
  if (exportBusy.value) return
  const ed = deps.editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  exportBusy.value = true
  try {
    const title = (deps.title.value || '').trim() || '未命名文档'
    const result = await exportEpub(ed, { title, clean: exportCleanOptions.value })
    triggerDownloadBlob(result.blob, `${currentExportName()}.epub`)
    deps.onAudit?.('EPUB')
    ElMessage.success(`已导出 EPUB（${result.chapters} 章）`)
  } catch (err) {
    console.error(err)
    ElMessage.error('导出 EPUB 失败')
  } finally {
    exportBusy.value = false
  }
}

  return {
    exportMenuOpen,
    exportBusy,
    exportProgress,
    exportPhase,
    exportStatus,
    /** 导出剔除选项（批注 / 版本标记 / 在场人），默认全剔。 */
    exportCleanOptions,
    /** 改一项导出剔除开关。 */
    setExportCleanOption,
    /** PDF 是否生成书签大纲。 */
    exportPdfOutline,
    /** PDF 是否插入目录页。 */
    exportPdfToc,
    /** 导出图片（PNG）的边距档位。 */
    exportImageMargin,
    /** 设置导出图片的边距档位。 */
    setExportImageMargin,
    cancelExport,
    closeExportMenu,
    onExportMenu,
    copyAsFeishuHtml,
    exportAsHtml,
    exportAsSingleFileHtml,
    exportAsEpub,
    exportAsPlainText,
    exportAsMarkdown,
    exportAsPng,
    exportAsPdf,
    exportAsDocx,
  }
}
