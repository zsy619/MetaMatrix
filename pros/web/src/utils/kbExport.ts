/** 知识库整库导出：保留文件夹结构的目录包、静态站点、合法的 EPUB。 */
import JSZip from 'jszip'
import type { KbState } from './kbHundred'

export type ExportDoc = { id: string; title: string; html: string; markdown?: string }

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').trim().slice(0, 80)
  return cleaned || '未命名'
}

/** 文档所在文件夹的路径段（从根到叶）。 */
export function folderPathOf(state: KbState, docId: string): string[] {
  const out: string[] = []
  let cur = state.folders.find((f) => f.id === state.placement[docId])
  const seen = new Set<string>()
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    out.unshift(safeFileName(cur.name))
    cur = cur.parentId ? state.folders.find((f) => f.id === cur!.parentId) : undefined
  }
  return out
}

function uniquePath(used: Set<string>, path: string): string {
  if (!used.has(path)) {
    used.add(path)
    return path
  }
  const dot = path.lastIndexOf('.')
  const stem = dot > path.lastIndexOf('/') ? path.slice(0, dot) : path
  const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : ''
  for (let i = 2; ; i += 1) {
    const next = `${stem} (${i})${ext}`
    if (!used.has(next)) {
      used.add(next)
      return next
    }
  }
}

/** 整库目录包：每篇一个 .md（无 markdown 时退回 html），放在与知识库一致的文件夹里。 */
export function libraryFiles(docs: ExportDoc[], state: KbState): Record<string, string> {
  const used = new Set<string>()
  const files: Record<string, string> = {}
  const manifest: { id: string; title: string; path: string }[] = []
  for (const doc of docs) {
    const ext = doc.markdown !== undefined ? 'md' : 'html'
    const path = uniquePath(used, [...folderPathOf(state, doc.id), `${safeFileName(doc.title)}.${ext}`].join('/'))
    files[path] = doc.markdown ?? doc.html
    manifest.push({ id: doc.id, title: doc.title, path })
  }
  files['manifest.json'] = JSON.stringify({ exportedFrom: 'MetaMatrix', count: manifest.length, docs: manifest }, null, 2)
  return files
}

const SITE_CSS =
  'body{font:16px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:860px;margin:0 auto;padding:24px;color:#1f2329}nav{margin-bottom:24px}a{color:#3390ec}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #dee0e3;padding:6px 10px}'

function page(title: string, body: string, rootPrefix: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(title)}</title><link rel="stylesheet" href="${rootPrefix}style.css"></head><body><nav><a href="${rootPrefix}index.html">目录</a></nav><article><h1>${escapeXml(title)}</h1>${body}</article></body></html>`
}

/** 静态站点：index.html 按文件夹分组列出，每篇一个页面，页面内容由调用方先行清洗过。 */
/** 静态站导出体积粗估（条 32）：超阈值时调用方应提示或改分批。 */
export const STATIC_SITE_WARN_BYTES = 32 * 1024 * 1024

export function estimateStaticSiteBytes(docs: ExportDoc[]): number {
  let n = 4096 // index + css 基线
  for (const doc of docs) {
    n += (doc.title?.length || 0) * 2 + (doc.html?.length || 0) * 2 + 256
  }
  return n
}

export function staticSiteFiles(docs: ExportDoc[], state: KbState, siteTitle = '知识库'): Record<string, string> {
  const estimated = estimateStaticSiteBytes(docs)
  // 条 32：浏览器拼装静态站有内存上限；约超 128MB 直接拒绝，避免整页卡死。
  if (estimated > STATIC_SITE_WARN_BYTES * 4) {
    throw new Error(
      `静态站导出体积过大（约 ${Math.max(1, Math.round(estimated / (1024 * 1024)))}MB），请缩小文档范围后再试`,
    )
  }
  const used = new Set<string>()
  const files: Record<string, string> = { 'style.css': SITE_CSS }
  const groups = new Map<string, { title: string; href: string }[]>()
  for (const doc of docs) {
    const dir = folderPathOf(state, doc.id)
    const path = uniquePath(used, [...dir, `${safeFileName(doc.title)}.html`].join('/'))
    files[path] = page(doc.title, doc.html, '../'.repeat(path.split('/').length - 1))
    const key = dir.join(' / ') || '根目录'
    const list = groups.get(key) ?? []
    list.push({ title: doc.title, href: path.split('/').map(encodeURIComponent).join('/') })
    groups.set(key, list)
  }
  const sections = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'zh'))
    .map(
      ([group, items]) =>
        `<h2>${escapeXml(group)}</h2><ul>${items.map((i) => `<li><a href="${i.href}">${escapeXml(i.title)}</a></li>`).join('')}</ul>`,
    )
    .join('')
  files['index.html'] = page(siteTitle, sections, '')
  return files
}

/** 合法 EPUB 3：mimetype 在最前且不压缩，带 nav 目录、每篇一章、转义后的标题。 */
export function epubFiles(title: string, chapters: { title: string; html: string }[]): Record<string, string> {
  const items = chapters.map((c, i) => ({ ...c, id: `c${i + 1}`, href: `chapter${i + 1}.xhtml` }))
  const xhtml = (t: string, body: string) =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escapeXml(t)}</title></head><body>${body}</body></html>`
  const files: Record<string, string> = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml':
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/nav.xhtml': xhtml(
      '目录',
      `<nav epub:type="toc"><h1>目录</h1><ol>${items.map((c) => `<li><a href="${c.href}">${escapeXml(c.title)}</a></li>`).join('')}</ol></nav>`,
    ),
    'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bid">urn:metamatrix:${escapeXml(safeFileName(title))}</dc:identifier><dc:title>${escapeXml(title)}</dc:title><dc:language>zh-CN</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${items.map((c) => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${items.map((c) => `<itemref idref="${c.id}"/>`).join('')}</spine></package>`,
  }
  for (const c of items) files[`OEBPS/${c.href}`] = xhtml(c.title, `<h1>${escapeXml(c.title)}</h1>${c.html}`)
  return files
}

export async function zipFiles(files: Record<string, string>): Promise<Blob> {
  const zip = new JSZip()
  // mimetype 必须是第一个条目且不压缩，EPUB 阅读器靠它识别格式。
  if ('mimetype' in files) zip.file('mimetype', files.mimetype!, { compression: 'STORE' })
  for (const [path, content] of Object.entries(files)) {
    if (path !== 'mimetype') zip.file(path, content)
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

export type ExportJob = {
  id: string
  name: string
  total: number
  done: number
  status: 'running' | 'done' | 'failed'
  error?: string
}

export function startExportJob(id: string, name: string, total: number): ExportJob {
  return { id, name, total, done: 0, status: total === 0 ? 'done' : 'running' }
}

export function advanceExportJob(job: ExportJob, by = 1, error?: string): ExportJob {
  if (error) return { ...job, status: 'failed', error }
  const done = Math.min(job.total, job.done + by)
  return { ...job, done, status: done >= job.total ? 'done' : 'running' }
}
