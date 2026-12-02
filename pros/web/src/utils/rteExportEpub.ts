/**
 * EPUB 3 导出。
 *
 * 长文档投喂阅读器（微信读书、iBooks、KOReader）时用得上：
 * 带目录（nav.xhtml）、带 NCX 兼容目录、带内联样式表，图片作为独立资源打包进 zip。
 *
 * 依赖仓库已有的 jszip，不新增 npm 包。
 */
import JSZip from 'jszip'
import type { Editor } from '@tiptap/core'
import { fetchImageBlob } from './rteExportHtmlSingle'
import {
  applyExportCleanOptions,
  DEFAULT_EXPORT_CLEAN_OPTIONS,
  prepareExportHtml,
  type ExportCleanOptions,
} from './rteExportPrep'

export interface EpubOptions {
  title?: string
  author?: string
  language?: string
  /** 书标识，默认按标题 + 时间生成 */
  identifier?: string
  /** 剔除批注 / 版本 / 在场信息 */
  clean?: ExportCleanOptions
  /** 是否把远程图片打包进 zip，默认 true */
  inlineImages?: boolean
  /** 并发抓取图片数，默认 6 */
  concurrency?: number
  /** 单张图片抓取超时（毫秒），默认 15000 */
  timeoutMs?: number
  signal?: AbortSignal
  onProgress?: (progress: {
    phase: string
    completed: number
    total: number
    percent: number
  }) => void
}

export interface EpubResult {
  blob: Blob
  /** 章节数 */
  chapters: number
  /** 打进 zip 的图片数 */
  images: number
}

/** EPUB 内联样式表；与单文件 HTML 共用一套观感。 */
const EPUB_CSS = `
body { margin: 0 5%; line-height: 1.7; font-family: serif; }
h1, h2, h3, h4 { line-height: 1.35; page-break-after: avoid; }
p { margin: 0 0 0.9em; text-indent: 0; }
img, svg { max-width: 100%; height: auto; }
table { border-collapse: collapse; width: 100%; font-size: 0.92em; }
th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; }
pre { white-space: pre-wrap; word-wrap: break-word; font-size: 0.88em; }
blockquote { margin: 0 0 1em; padding-left: 1em; border-left: 3px solid #ccc; color: #444; }
hr { border: none; border-top: 1px solid #ccc; }
`

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function extensionOfMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
  }
  return map[String(mime || '').toLowerCase()] || 'png'
}

/** 生成一个可用的书标识。 */
function makeIdentifier(title: string): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  return `urn:uuid:metamatrix-${stamp}-${Math.abs(hashText(title)).toString(16)}`
}

function hashText(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0
  }
  return hash
}

/** 把节点序列化成合法 XHTML（自闭合标签、实体转义都由 XMLSerializer 处理）。 */
function serializeXhtml(nodes: Node[]): string {
  const serializer = new XMLSerializer()
  return nodes
    .map((node) => {
      const text = serializer.serializeToString(node)
      // XMLSerializer 会带上 HTML 命名空间，XHTML 里保留即可。
      return text.replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '')
    })
    .join('')
}

type Chapter = { title: string; nodes: Node[] }

/** 按一级标题切章；没有一级标题时按二级标题切；再没有就整篇一章。 */
function splitChapters(root: HTMLElement): Chapter[] {
  const children = [...root.childNodes]
  const level = root.querySelector('h1') ? 'h1' : root.querySelector('h2') ? 'h2' : ''
  if (!level) {
    return [{ title: '', nodes: children }]
  }
  const chapters: Chapter[] = []
  let current: Chapter | null = null
  for (const node of children) {
    const isHeading =
      node instanceof HTMLElement && node.tagName.toLowerCase() === level
    if (isHeading) {
      current = { title: (node.textContent || '').trim(), nodes: [node] }
      chapters.push(current)
      continue
    }
    if (!current) {
      current = { title: '', nodes: [] }
      chapters.push(current)
    }
    current.nodes.push(node)
  }
  return chapters.length ? chapters : [{ title: '', nodes: children }]
}

/**
 * 把正文打包成 EPUB。
 *
 * 步骤：整理正文 → 剔除噪音 → 切章 → 抓图片进 zip → 写 mimetype / container / opf / nav / ncx / 章节。
 */
export async function buildEpub(html: string, options: EpubOptions = {}): Promise<EpubResult> {
  const title = (options.title || '').trim() || '未命名文档'
  const clean: ExportCleanOptions = options.clean ?? DEFAULT_EXPORT_CLEAN_OPTIONS
  const prepared = prepareExportHtml(html || '', clean)
  const root = document.createElement('div')
  root.innerHTML = prepared
  applyExportCleanOptions(root, clean)
  root.querySelectorAll('script').forEach((node) => node.remove())

  const zip = new JSZip()
  const oebps = zip.folder('OEBPS')
  if (!oebps) throw new Error('EPUB 打包目录创建失败')

  // 图片：抓下来放进 zip，章节里改成相对路径。
  let imageCount = 0
  const images = [...root.querySelectorAll('img')]
  if (options.inlineImages !== false && images.length) {
    const pending = images.filter((img) => {
      const src = (img.getAttribute('src') || '').trim()
      return src && !/^data:/i.test(src) && !/^blob:/i.test(src)
    })
    options.onProgress?.({ phase: 'inline', completed: 0, total: pending.length, percent: 10 })
    let done = 0
    let cursor = 0
    const workers = Array.from(
      { length: Math.max(1, Math.min(options.concurrency ?? 6, pending.length)) },
      async () => {
        for (;;) {
          const index = cursor
          cursor += 1
          if (index >= pending.length) return
          const img = pending[index]!
          const src = img.getAttribute('src') || ''
          let url = src
          try {
            url = new URL(src, document.baseURI).href
          } catch {
            /* 解析不了就按原样试一次 */
          }
          const blob = await fetchImageBlob(url, {
            timeoutMs: options.timeoutMs ?? 15000,
            signal: options.signal,
          })
          if (blob) {
            imageCount += 1
            const name = `images/img-${imageCount}.${extensionOfMime(blob.type)}`
            oebps.file(name, blob)
            img.setAttribute('src', name)
          }
          done += 1
          options.onProgress?.({
            phase: 'inline',
            completed: done,
            total: pending.length,
            percent: 10 + Math.round((done / pending.length) * 60),
          })
        }
      },
    )
    await Promise.all(workers)
  }

  const chapters = splitChapters(root)
  const chapterFiles: Array<{ id: string; href: string; title: string }> = []
  chapters.forEach((chapter, index) => {
    const id = `chapter-${index + 1}`
    const href = `${id}.xhtml`
    const heading = chapter.title || (index === 0 ? title : `第 ${index + 1} 节`)
    const body = serializeXhtml(chapter.nodes)
    const xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(
      options.language || 'zh-CN',
    )}">
<head>
<meta charset="utf-8" />
<title>${escapeXml(heading)}</title>
<link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
<section epub:type="chapter">
${body}
</section>
</body>
</html>
`
    oebps.file(href, xhtml)
    chapterFiles.push({ id, href, title: heading })
  })
  oebps.file('style.css', EPUB_CSS)

  const identifier = options.identifier || makeIdentifier(title)
  const navItems = chapterFiles
    .map(
      (item) =>
        `      <li><a href="${item.href}">${escapeXml(item.title || item.href)}</a></li>`,
    )
    .join('\n')
  oebps.file(
    'nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(
      options.language || 'zh-CN',
    )}">
<head><meta charset="utf-8" /><title>目录</title></head>
<body>
<nav epub:type="toc" id="toc">
  <h1>目录</h1>
  <ol>
${navItems}
  </ol>
</nav>
</body>
</html>
`,
  )

  const ncxPoints = chapterFiles
    .map(
      (item, index) =>
        `    <navPoint id="np-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>${escapeXml(item.title || item.href)}</text></navLabel>
      <content src="${item.href}" />
    </navPoint>`,
    )
    .join('\n')
  oebps.file(
    'toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(identifier)}" />
  </head>
  <docTitle><text>${escapeXml(title)}</text></docTitle>
  <navMap>
${ncxPoints}
  </navMap>
</ncx>
`,
  )

  const manifestItems = chapterFiles
    .map(
      (item) =>
        `    <item id="${item.id}" href="${item.href}" media-type="application/xhtml+xml" />`,
    )
    .join('\n')
  const spineItems = chapterFiles
    .map((item) => `    <itemref idref="${item.id}" />`)
    .join('\n')
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(identifier)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:language>${escapeXml(options.language || 'zh-CN')}</dc:language>
    ${options.author ? `<dc:creator>${escapeXml(options.author)}</dc:creator>` : ''}
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />
    <item id="css" href="style.css" media-type="text/css" />
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>
`,
  )

  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`,
  )
  // mimetype 必须是 zip 里的第一个条目，且不能压缩。
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' })
  return { blob, chapters: chapters.length, images: imageCount }
}

/** 从编辑器直接导出 EPUB。 */
export async function exportEpub(editor: Editor, options: EpubOptions = {}): Promise<EpubResult> {
  return buildEpub(editor.getHTML() || '', options)
}
