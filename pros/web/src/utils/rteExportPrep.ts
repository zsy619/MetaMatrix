/** 导出前整理正文，避免临时地址、筛选和分栏里的分页符被原样写进文件。 */

export const PENDING_MEDIA_NOTE = '（仍在上传，导出时已略过）'

const PENDING_URL = /^(blob:)/i

export function isPendingMediaUrl(src: string): boolean {
  return PENDING_URL.test(String(src || '').trim())
}

/**
 * 导出剔除选项。
 *
 * 对外分享的文档默认是「干净版」：不带批注锚点、不带版本修订高亮、
 * 不带在场人光标与昵称。需要保留时逐项打开。
 */
export interface ExportCleanOptions {
  /** 保留批注锚点（评论线程）与行内注释标记。默认 false。 */
  keepComments?: boolean
  /** 保留版本修订高亮。默认 false。 */
  keepRevisions?: boolean
  /** 保留在场人光标与昵称标签。默认 false。 */
  keepPresence?: boolean
}

/** 默认三项全部剔除，保证导出给外部的是干净版。 */
export const DEFAULT_EXPORT_CLEAN_OPTIONS: Required<ExportCleanOptions> = {
  keepComments: false,
  keepRevisions: false,
  keepPresence: false,
}

/** 剔除结果统计，用于导出提示里说明「去掉了什么」。 */
export interface ExportCleanStats {
  /** 去掉的批注锚点 / 注释标记数量 */
  comments: number
  /** 去掉的版本修订标记数量 */
  revisions: number
  /** 去掉的在场人元素数量 */
  presence: number
}

/** 批注锚点（评论线程）与行内注释标记。 */
const COMMENT_SELECTOR =
  'span[data-comment-thread], span[data-annotation], .rte-comment-anchor, .rte-annotation'
/** 协作光标与昵称标签（ProseMirror widget，不在 getHTML 里，只在 DOM 里）。 */
const PRESENCE_SELECTOR = '.collaboration-carets__caret, .collaboration-carets__label'
/** 版本修订高亮类名。 */
const REVISION_CLASSES = ['rte-rev-added', 'rte-rev-changed']

/** 图片导出跟编辑区纸色走，避免暗色正文有时被栅格成白底。 */
export function exportPaperColor(dark: boolean): string {
  return dark ? '#1d2129' : '#ffffff'
}

export function videoPosterDataUrl(label = '视频'): string {
  const text = escapeXml(String(label || '视频').slice(0, 12) || '视频')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">` +
    `<rect width="100%" height="100%" fill="#1d2129"/>` +
    `<text x="50%" y="54%" fill="#f5f5f7" font-size="28" font-family="sans-serif" text-anchor="middle">${text}</text>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] || ch)
}

/**
 * 导出前的正文整理。
 *
 * `options` 为空时保持历史行为（只做整理，不剔除任何内容）；
 * 传入剔除选项时才会去掉批注 / 版本 / 在场信息。
 */
export function prepareExportHtml(html: string, options?: ExportCleanOptions): string {
  if (typeof document === 'undefined') return html
  const root = document.createElement('div')
  root.innerHTML = html || ''
  replacePendingMedia(root)
  omitFilteredRows(root)
  liftPageBreaks(root)
  paintExportMarks(root)
  fillVideoPosters(root)
  if (options) applyExportCleanOptions(root, options)
  return root.innerHTML
}

function replacePendingMedia(root: HTMLElement) {
  root.querySelectorAll('img, video, audio, source').forEach((node) => {
    const src = node.getAttribute('src') || ''
    if (!isPendingMediaUrl(src)) return
    const note = document.createElement('p')
    note.setAttribute('data-export-pending', '1')
    note.textContent = PENDING_MEDIA_NOTE
    node.replaceWith(note)
  })
}

function omitFilteredRows(root: HTMLElement) {
  root.querySelectorAll('table').forEach((table) => {
    const hidden = [...table.querySelectorAll('tr')].filter((row) => row.getAttribute('data-rte-filter-hide') === '1')
    if (!hidden.length) return
    hidden.forEach((row) => row.remove())
    const note = document.createElement('p')
    note.setAttribute('data-export-filter', String(hidden.length))
    note.textContent = `（筛选未显示 ${hidden.length} 行）`
    table.insertAdjacentElement('afterend', note)
  })
}

function isPageBreak(node: Node): node is HTMLElement {
  return node instanceof HTMLElement &&
    (node.getAttribute('data-page-break') === 'true' || node.classList.contains('rte-page-break'))
}

/** 分栏里的分页符改成整页断开，并把断点后面的内容挪到栏外。 */
function liftPageBreaks(root: HTMLElement) {
  root.querySelectorAll('[data-type="columns"]').forEach((columns) => {
    const columnsEl = columns as HTMLElement
    ;[...columnsEl.children].forEach((col) => {
      if (col.getAttribute('data-type') !== 'column') return
      const kids = [...col.childNodes]
      const breakAt = kids.findIndex((kid) => isPageBreak(kid))
      if (breakAt < 0) return
      const br = kids[breakAt]!
      const after = kids.slice(breakAt + 1)
      columnsEl.after(br)
      if (!after.length) return
      const holder = document.createElement('div')
      after.forEach((node) => holder.appendChild(node))
      br.after(holder)
    })
  })
}

const CHIP_COLOR: Record<string, string> = {
  gray: '#4e5969',
  blue: '#1677ff',
  green: '#00b42a',
  orange: '#ff7d00',
  red: '#f53f3f',
  purple: '#722ed1',
}

function paintExportMarks(root: HTMLElement) {
  root.querySelectorAll('[data-type="status-chip"]').forEach((node) => {
    const tone = node.getAttribute('data-tone') || 'blue'
    const color = CHIP_COLOR[tone] || CHIP_COLOR.blue
    const prev = node.getAttribute('style') || ''
    const paint = `color:${color};border:1px solid ${color};border-radius:8px;padding:0 6px;`
    node.setAttribute('style', prev ? `${prev};${paint}` : paint)
  })
  root.querySelectorAll('[data-type="progress-bar"]').forEach((node) => {
    const percent = node.getAttribute('data-percent') || '0'
    const fill = node.querySelector('.rte-progress-bar-fill')
    if (fill instanceof HTMLElement) {
      const prev = fill.getAttribute('style') || ''
      fill.setAttribute('style', `${prev};background:#1677ff`)
    }
    node.setAttribute('data-export-progress', percent)
  })
}

function fillVideoPosters(root: HTMLElement) {
  root.querySelectorAll('video').forEach((video) => {
    if ((video.getAttribute('poster') || '').trim()) return
    video.setAttribute('poster', videoPosterDataUrl(video.getAttribute('data-label') || '视频'))
  })
}

/** 去掉元素外壳但保留内部文字：批注不该把被批注的正文一起删掉。 */
function unwrapElement(node: Element) {
  const parent = node.parentNode
  if (!parent) return
  while (node.firstChild) parent.insertBefore(node.firstChild, node)
  parent.removeChild(node)
}

/** 剔除批注锚点与行内注释标记，保留正文文字。 */
export function stripExportComments(root: HTMLElement): number {
  const nodes = [...root.querySelectorAll(COMMENT_SELECTOR)]
  nodes.forEach(unwrapElement)
  return nodes.length
}

/** 剔除版本修订高亮：正文保留，只去掉「新增 / 改写」的着色。 */
export function stripExportRevisions(root: HTMLElement): number {
  let count = 0
  // 图片组工具条上的「修订 A→B」是编辑期临时提示，导出时不保留。
  root.querySelectorAll('.rte-image-group-revision').forEach((node) => {
    node.remove()
    count += 1
  })
  root.querySelectorAll(REVISION_CLASSES.map((name) => `.${name}`).join(',')).forEach((node) => {
    node.classList.remove(...REVISION_CLASSES)
    count += 1
  })
  return count
}

/** 剔除在场人光标与昵称标签。 */
export function stripExportPresence(root: HTMLElement): number {
  const nodes = [...root.querySelectorAll(PRESENCE_SELECTOR)]
  nodes.forEach((node) => node.remove())
  return nodes.length
}

/**
 * 按选项剔除导出噪音。
 *
 * 字符串导出（HTML / Markdown / Word）走 DOM 级剔除；
 * 栅格化导出（PNG / PDF）直接截编辑区 DOM，用 `withExportCleanStyles` 注入临时样式 neutralize。
 */
export function applyExportCleanOptions(
  root: HTMLElement,
  options?: ExportCleanOptions,
): ExportCleanStats {
  const opts: Required<ExportCleanOptions> = {
    ...DEFAULT_EXPORT_CLEAN_OPTIONS,
    ...(options || {}),
  }
  const stats: ExportCleanStats = { comments: 0, revisions: 0, presence: 0 }
  if (!opts.keepComments) stats.comments = stripExportComments(root)
  if (!opts.keepRevisions) stats.revisions = stripExportRevisions(root)
  if (!opts.keepPresence) stats.presence = stripExportPresence(root)
  return stats
}

/**
 * 栅格化导出用的临时样式。
 *
 * 编辑区 DOM 里有评论高亮、修订着色、协作光标这些「只存在于视图层」的元素，
 * 截屏时会被一起拍进 PDF / PNG。这里用一段一次性 CSS 把它们 neutralize 掉。
 */
export function exportCleanStyleText(options?: ExportCleanOptions): string {
  const opts: Required<ExportCleanOptions> = {
    ...DEFAULT_EXPORT_CLEAN_OPTIONS,
    ...(options || {}),
  }
  const rules: string[] = []
  if (!opts.keepPresence) {
    rules.push(
      '.collaboration-carets__caret,.collaboration-carets__label{display:none !important;}',
    )
  }
  if (!opts.keepRevisions) {
    rules.push(
      '.rte-rev-added,.rte-rev-changed{background-color:transparent !important;' +
        'box-shadow:none !important;text-decoration:none !important;}',
      '.rte-image-group-revision{display:none !important;}',
    )
  }
  if (!opts.keepComments) {
    rules.push(
      '.rte-comment-anchor,.rte-annotation,span[data-annotation]{background:transparent !important;' +
        'background-image:none !important;border-bottom-color:transparent !important;' +
        'box-shadow:none !important;}',
    )
  }
  return rules.join('\n')
}

/** 临时样式节点 id，避免重复注入。 */
const EXPORT_CLEAN_STYLE_ID = 'rte-export-clean-styles'

/**
 * 在栅格化导出期间注入剔除样式，导出结束（无论成功失败）立即移除。
 *
 * html2canvas 会整体克隆 documentElement，注入到 head 的 <style> 会一起进克隆文档。
 */
export async function withExportCleanStyles<T>(
  options: ExportCleanOptions | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const css = exportCleanStyleText(options)
  if (typeof document === 'undefined' || !css) return run()
  const style = document.createElement('style')
  style.id = EXPORT_CLEAN_STYLE_ID
  style.textContent = css
  document.head.appendChild(style)
  try {
    return await run()
  } finally {
    style.remove()
  }
}
