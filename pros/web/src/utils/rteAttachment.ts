import { getToken } from '../api/http'
import { attachmentUploadTooLarge } from './uploadLimits'
import { mediaApiBase, mediaFetchUrl } from './mediaPath'
import { previewDocx } from './rteOfficePreview'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** 能写进文档的附件地址：素材库路径或 http(s) 链接。 */
export function attachmentInsertHref(src: string): string | null {
  const value = src.trim()
  if (!value || /^(data|blob):/i.test(value)) return null
  if (/^\/media\/[0-9a-zA-Z-]+$/.test(value)) return value
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (url.username || url.password) return null
      return url.toString()
    } catch {
      return null
    }
  }
  return null
}

export type AttachmentKind =
  | 'image'
  | 'pdf'
  | 'text'
  | 'docx'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'audio'
  | 'video'
  | 'file'

export function attachmentKind(name: string, mime: string): AttachmentKind {
  const fileName = name.toLowerCase()
  const type = mime.toLowerCase()
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(fileName)) return 'image'
  if (type === 'application/pdf' || fileName.endsWith('.pdf')) return 'pdf'
  if (type.includes('wordprocessingml') || fileName.endsWith('.docx')) return 'docx'
  if (type === 'application/msword' || fileName.endsWith('.doc') || fileName.endsWith('.docm')) return 'doc'
  if (
    type.includes('spreadsheet')
    || type.includes('excel')
    || /\.(xlsx|xlsm|xls)$/.test(fileName)
  ) {
    return 'sheet'
  }
  // pptx / pptm / ppt：pptx 能逐页预览，旧版 ppt 只能下载。
  if (
    type.includes('presentation')
    || type.includes('powerpoint')
    || /\.(pptx|pptm|ppt)$/.test(fileName)
  ) {
    return 'slides'
  }
  if (type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/.test(fileName)) return 'audio'
  if (type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv|mkv|avi)$/.test(fileName)) return 'video'
  if (
    type.startsWith('text/')
    || type === 'application/json'
    || /\.(txt|md|markdown|json|csv|log|rtf)$/.test(fileName)
  ) {
    return 'text'
  }
  return 'file'
}

export function attachmentDisplayName(name: string, href = ''): string {
  const cleaned = name.replace(/^📎\s*/, '').trim()
  if (cleaned) return cleaned.slice(0, 180)
  try {
    const path = new URL(href, 'https://attachment.local').pathname
    const base = decodeURIComponent(path.split('/').pop() || '')
    if (base) return base.slice(0, 180)
  } catch {
    /* 用默认名 */
  }
  return '附件'
}

/** 下载名去掉路径字符，避免浏览器把斜杠当成目录。 */
export function attachmentDownloadName(name: string, href = ''): string {
  const base = attachmentDisplayName(name, href)
  const safe = base.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180)
  return safe || '附件'
}

/** 链接文字没有扩展名时，用地址里的扩展名决定怎么预览。 */
export function attachmentKindFor(name: string, href: string, mime: string): AttachmentKind {
  const fromName = attachmentKind(name, mime)
  if (fromName !== 'file') return fromName
  let path = href
  try {
    path = decodeURIComponent(new URL(href, 'https://attachment.local').pathname)
  } catch {
    path = href.split('?')[0] || href
  }
  return attachmentKind(path, '')
}

/** Markdown 文件：文本类附件里要单独渲染，不能只当纯文本显示。 */
export function isMarkdownAttachment(name: string, mime = ''): boolean {
  const fileName = (name || '').toLowerCase()
  const type = (mime || '').toLowerCase()
  if (type === 'text/markdown' || type === 'text/x-markdown') return true
  return /\.(md|markdown|mdown|mkd)$/.test(fileName)
}

/**
 * 取服务端转换好的 Office 预览（PDF）。
 *
 * 服务端用 LibreOffice 把 docx / xlsx / pptx 转成 PDF，版式与原文件一致，
 * 这就是「1:1 预览」。服务器没装转换器时接口返回 501，这里返回 null，
 * 由调用方回落到浏览器端解析（简化预览）。
 */
export async function fetchOfficePreviewPdf(
  href: string,
  deps: { fetch?: FetchLike; token?: string | null } = {},
): Promise<Blob | null> {
  const result = await fetchOfficePreview(href, deps)
  return result.blob
}

/** 原样预览不可用的原因。前端据此给出准确提示，而不是一律「简化预览」。 */
export type OfficePreviewReason =
  | 'ok'
  | 'unsupported'
  | 'converter-missing'
  | 'convert-failed'
  | 'error'

export interface OfficePreviewResult {
  blob: Blob | null
  reason: OfficePreviewReason
  message: string
}

/**
 * 取服务端转换好的 Office 预览（PDF），并说明失败原因。
 *
 * - ok：拿到 PDF，版式与原文件一致（1:1 原样预览）。
 * - converter-missing：服务器没装转换器（501 office_preview_unavailable）。
 * - convert-failed：文档本身转换失败（501 office_preview_failed）。
 * - unsupported：该格式不支持 Office 预览（415）。
 */
export async function fetchOfficePreview(
  href: string,
  deps: { fetch?: FetchLike; token?: string | null } = {},
): Promise<OfficePreviewResult> {
  const id = mediaIdFromPath(href)
  if (!id) return { blob: null, reason: 'unsupported', message: '不是素材库附件' }
  const token = deps.token === undefined ? getToken() : deps.token
  if (!token) return { blob: null, reason: 'error', message: '未登录，无法请求原样预览' }
  const fetchImpl = deps.fetch || fetch
  const url = mediaPreviewUrl(id)
  if (!url) return { blob: null, reason: 'unsupported', message: '不是素材库附件' }
  try {
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) {
      const code = await res
        .clone()
        .json()
        .then((data: { code?: string; message?: string }) => data)
        .catch(() => ({}) as { code?: string; message?: string })
      if (res.status === 415) {
        return { blob: null, reason: 'unsupported', message: code.message || '该格式不支持原样预览' }
      }
      if (code.code === 'office_preview_failed') {
        return { blob: null, reason: 'convert-failed', message: code.message || '文档转换失败' }
      }
      return {
        blob: null,
        reason: 'converter-missing',
        message: code.message || '服务器未开启 Office 1:1 转换',
      }
    }
    const type = (res.headers.get('content-type') || '').toLowerCase()
    if (!type.includes('application/pdf')) {
      return { blob: null, reason: 'convert-failed', message: '预览接口没有返回 PDF' }
    }
    return { blob: await res.blob(), reason: 'ok', message: '' }
  } catch {
    return { blob: null, reason: 'error', message: '请求原样预览失败' }
  }
}

/** 从 /media/{id} 里取出素材 id。 */
export function mediaIdFromPath(href: string): string | null {
  const raw = (href || '').split('?')[0] || ''
  const match = /^\/media\/([0-9a-zA-Z-]+)$/.exec(raw)
  return match ? match[1] : null
}

/** Office 预览接口地址（预览走 /api 域，和素材取图保持一致）。 */
export function mediaPreviewUrl(id: string): string | null {
  if (!/^[0-9a-zA-Z-]+$/.test(id)) return null
  return `${mediaApiBase()}/media/preview/${id}`
}

/** 预览超过这个大小就不再整文件读进内存。 */
export const ATTACHMENT_PREVIEW_BYTES = 8 * 1024 * 1024

export function attachmentPreviewTooLarge(size: number, limit = ATTACHMENT_PREVIEW_BYTES): boolean {
  return size > limit
}

/** 文本按 UTF-8 读。没有 BOM 且出现乱码时，再试国标编码。大文件只读开头。 */
export async function attachmentText(blob: Blob, maxBytes = 256 * 1024): Promise<string> {
  const clipped = blob.size > maxBytes
  const source = clipped ? blob.slice(0, maxBytes) : blob
  const bytes = new Uint8Array(await source.arrayBuffer())
  const utf8Offset = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  const utf8 = new TextDecoder('utf-8').decode(bytes.subarray(utf8Offset)).replace(/^\uFEFF/, '')
  const tail = clipped ? '\n…（文件较大，只预览开头）' : ''
  const bad = (utf8.match(/\uFFFD/g) || []).length
  if (!bad || utf8Offset) return utf8 + tail
  try {
    const gbk = new TextDecoder('gb18030').decode(bytes)
    const gbkBad = (gbk.match(/\uFFFD/g) || []).length
    if (gbkBad < bad) return gbk.replace(/^\uFEFF/, '') + tail
  } catch {
    /* 环境不支持国标编码时仍用 UTF-8 */
  }
  return utf8 + tail
}

const DANGEROUS_ATTACHMENT_EXT = new Set(['svg', 'html', 'htm', 'js', 'mjs', 'xhtml'])

/** 编辑器里上传附件：超大文件和网页脚本不收，Word、Excel、PDF、图片和文本可以。 */
export function rteAttachmentUploadReject(name: string, mime: string, size: number): string | null {
  // 上传到素材库的附件走系统统一的 100MB 上限。
  const tooLarge = attachmentUploadTooLarge(size)
  if (tooLarge) return tooLarge
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  const type = mime.toLowerCase()
  if (
    DANGEROUS_ATTACHMENT_EXT.has(ext)
    || type === 'image/svg+xml'
    || type === 'text/html'
    || type.includes('javascript')
  ) {
    return '为安全起见，不接受网页脚本或 SVG。请改用 PNG、PDF、Word 或 Excel。'
  }
  return null
}

/** 正文里的附件链接：带附件样式，或文字以回形针开头。 */
export function isAttachmentAnchor(href: string, text: string, className = ''): boolean {
  if (!attachmentInsertHref(href)) return false
  if (className.split(/\s+/).includes('rte-attachment-link')) return true
  if (text.replace(/^\s+/, '').startsWith('📎')) return true
  const kind = attachmentKindFor(text, href, '')
  if (
    kind === 'pdf'
    || kind === 'docx'
    || kind === 'doc'
    || kind === 'sheet'
    || kind === 'slides'
    || kind === 'audio'
    || kind === 'video'
  ) return true
  const path = href.split('?')[0]?.toLowerCase() || ''
  return /\.(csv|tsv|pptx?|pptm|ppsx|rtf|od[tps]|pages|numbers|key|epub|mobi|azw3?|fb2|djvu|cb[zr]|7z|rar|wps|et|dps|zip|iso|tgz|gz|bz2|xz|tar|zst|cab|lz4|lzma|dmg|apk|deb|rpm|msi|pkg|appx|ipa|aab|jar|war|ear|crx|xpi|vsix|nupkg|whl|gem|crate|egg|conda|snap|appimage|flatpak|phar|xapk|apks|msix|appxbundle|msixbundle|asar|snupkg|vhdx|vhd|ova|vmdk|qcow2|vdi|vpc|msu|msp|run|bin|sqsh|sfs)$/.test(path)
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        quoted = !quoted
      }
      continue
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

/** 引号里的换行留在同一个单元格，不提前拆成下一行。 */
function splitRecords(source: string): string[] {
  const records: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === '"') {
      current += char
      if (quoted && source[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        quoted = !quoted
      }
      continue
    }
    if (char === '\n' && !quoted) {
      if (current.trim()) records.push(current)
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) records.push(current)
  return records
}

function padRows(rows: string[][]): string[][] {
  const width = Math.max(0, ...rows.map((row) => row.length))
  if (width < 2) return []
  return rows.map((row) => Array.from({ length: width }, (_, index) => row[index] || ''))
}

/** CSV 或 TSV 预览成表格。正文里偶尔出现的逗号、JSON 不拆成表。 */
export function attachmentTable(text: string, name = ''): string[][] {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const records = splitRecords(source)
  if (!records.length) return []
  const fileName = name.toLowerCase()
  const sample = records[0] || ''
  const tabularName = fileName.endsWith('.csv') || fileName.endsWith('.tsv')
  const commaWidth = splitDelimitedLine(sample, ',').length
  const semiWidth = splitDelimitedLine(sample, ';').length
  const tabWidth = splitDelimitedLine(sample, '\t').length
  let delimiter = ''
  if (fileName.endsWith('.tsv') || (sample.includes('\t') && tabWidth >= commaWidth && tabWidth >= semiWidth && tabWidth >= 2)) {
    delimiter = '\t'
  } else if (fileName.endsWith('.csv') && semiWidth > commaWidth) {
    delimiter = ';'
  } else if (tabularName || (!fileName.endsWith('.json') && !fileName.endsWith('.md') && !fileName.endsWith('.markdown') && commaWidth >= 2)) {
    delimiter = ','
  }
  if (!delimiter) return []
  const rows = padRows(records.map((line) => splitDelimitedLine(line, delimiter)))
  if (!rows.length) return []
  if (!tabularName) {
    if (rows.length < 2) return []
    const width = rows[0]?.length || 0
    const matched = rows.filter((row) => row.length === width).length
    if (matched < 2) return []
  }
  return rows
}

export type LoadedAttachment = {
  name: string
  mime: string
  href: string
  blob: Blob
  kind: AttachmentKind
}

type MediaMeta = {
  previewUrl?: string
  originalName?: string
  mimeType?: string
}

/** 按链接取回附件字节。素材库地址会先换签名预览地址。 */
export async function loadAttachment(
  href: string,
  nameHint = '',
  deps: { fetch?: FetchLike; token?: string | null } = {},
): Promise<LoadedAttachment> {
  const link = attachmentInsertHref(href)
  if (!link) throw new Error('附件地址不是可打开的链接')
  const fetchImpl = deps.fetch || fetch
  if (link.startsWith('/media/')) {
    const token = deps.token === undefined ? getToken() : deps.token
    if (!token) throw new Error('请登录后预览附件')
    const metaUrl = mediaFetchUrl(link)
    if (!metaUrl) throw new Error('附件地址不合法')
    const metaRes = await fetchImpl(metaUrl, { headers: { Authorization: `Bearer ${token}` } })
    if (!metaRes.ok) throw new Error('附件不存在或已失效')
    const meta = (await metaRes.json()) as MediaMeta
    const preview = mediaFetchUrl(String(meta.previewUrl || ''))
    if (!preview) throw new Error('附件缺少预览地址')
    const fileRes = await fetchImpl(preview, { headers: { Authorization: `Bearer ${token}` } })
    if (!fileRes.ok) throw new Error('附件读取失败')
    const blob = await fileRes.blob()
    const name = attachmentDisplayName(meta.originalName || nameHint, link)
    const mime = meta.mimeType || blob.type || ''
    return { name, mime, href: link, blob, kind: attachmentKindFor(name, link, mime) }
  }
  const res = await fetchImpl(link)
  if (!res.ok) throw new Error('附件读取失败')
  const blob = await res.blob()
  const name = attachmentDisplayName(nameHint, link)
  const mime = blob.type || ''
  return { name, mime, href: link, blob, kind: attachmentKindFor(name, link, mime) }
}

/** 从 docx 里抽出正文，不带字段代码和段落属性。 */
export async function docxPlainText(blob: Blob): Promise<string> {
  const html = await previewDocx(blob)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function downloadAttachment(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = attachmentDownloadName(name)
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
