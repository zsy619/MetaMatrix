/** 导出前整理正文，避免临时地址、筛选和分栏里的分页符被原样写进文件。 */

export const PENDING_MEDIA_NOTE = '（仍在上传，导出时已略过）'

const PENDING_URL = /^(blob:)/i

export function isPendingMediaUrl(src: string): boolean {
  return PENDING_URL.test(String(src || '').trim())
}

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

export function prepareExportHtml(html: string): string {
  if (typeof document === 'undefined') return html
  const root = document.createElement('div')
  root.innerHTML = html || ''
  replacePendingMedia(root)
  omitFilteredRows(root)
  liftPageBreaks(root)
  paintExportMarks(root)
  fillVideoPosters(root)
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
