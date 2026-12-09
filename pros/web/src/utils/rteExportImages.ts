/**
 * 导出用图片地址解析器。
 *
 * 文档里存的是稳定路径 `/media/{id}`（素材库），但 Word / PDF 导出需要的是
 * 可直接内嵌的字节：
 * - Word：必须拿到 data URL，docx 才能把图片写进 `word/media/`；
 * - PDF：栅格化时画的是 DOM，blob 地址可用，但分页时要按图片位置避让。
 *
 * 素材库路径不能直接用浏览器 fetch：它需要登录态与签名，
 * 所以统一走 `api/http.ts` 的既有管线（自动注入 Bearer、401 刷新），
 * 不在这里手写 Authorization。
 */

import { apiRequest, apiRequestBlob } from '../api/http'
import { mediaBlobs } from '../extensions/mediaHydrateState'

/** 单张图片内联上限（12MB）：再大就不适合塞进 docx / data URL。 */
export const MAX_INLINE_IMAGE_BYTES = 12 * 1024 * 1024

/** 素材库元信息（与后端 AssetView 对齐，只取导出需要的字段）。 */
interface MediaMeta {
  previewUrl?: string
  mimeType?: string
}

export interface ExportImageDeps {
  /** 跨域 / blob 地址取字节。 */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
  /** 取素材库元信息（含签名预览地址）。 */
  getMeta?: (path: string) => Promise<MediaMeta>
  /** 按签名预览地址取字节。 */
  getBlob?: (path: string) => Promise<Blob>
  /** 已 hydrate 的 blob 缓存：`/media/{id}` → blob 地址。 */
  blobCache?: Map<string, string>
}

function defaultDeps(): Required<Pick<ExportImageDeps, 'fetchImpl' | 'getMeta' | 'getBlob' | 'blobCache'>> {
  return {
    fetchImpl: (input, init) => fetch(input, init),
    getMeta: (path) => apiRequest<MediaMeta>(path),
    getBlob: async (path) => (await apiRequestBlob(path)).data,
    blobCache: mediaBlobs,
  }
}

/** 字节 → data URL。 */
export function bytesToDataUrl(bytes: Uint8Array, mime = 'image/png'): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return `data:${mime};base64,${btoa(binary)}`
}

/** 异步把 Blob 转成 data URL。 */
export async function blobToDataUrlAsync(blob: Blob): Promise<string | null> {
  if (!blob || !blob.size || blob.size > MAX_INLINE_IMAGE_BYTES) return null
  const mime = (blob.type || 'image/png').split(';')[0] || 'image/png'
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return bytesToDataUrl(bytes, mime)
}

function isInternalMediaPath(src: string): boolean {
  return /^\/media\/[0-9a-zA-Z-]+$/.test(src)
}

async function fetchToDataUrl(
  url: string,
  deps: Required<Pick<ExportImageDeps, 'fetchImpl'>>,
  timeoutMs: number,
): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await deps.fetchImpl(url, { signal: controller.signal, mode: 'cors' })
    if (!response.ok) return null
    const blob = await response.blob()
    return await blobToDataUrlAsync(blob)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 把一个图片地址解析成 data URL。
 *
 * 支持：`data:`（原样返回）、`blob:`、素材库 `/media/{id}`、`http(s)://` 外链。
 * 取不到字节时返回 null，调用方保留原地址（导出时退化成说明文字，不中断整篇导出）。
 */
export async function resolveImageDataUrl(
  src: string,
  options: { timeoutMs?: number } & Partial<ExportImageDeps> = {},
): Promise<string | null> {
  const raw = String(src || '').trim()
  if (!raw) return null
  if (/^data:/i.test(raw)) return raw

  const base = defaultDeps()
  const deps = {
    fetchImpl: options.fetchImpl || base.fetchImpl,
    getMeta: options.getMeta || base.getMeta,
    getBlob: options.getBlob || base.getBlob,
    blobCache: options.blobCache || base.blobCache,
  }
  const timeoutMs = options.timeoutMs ?? 8000

  // 1) blob 地址：编辑区里 hydrate 过的图片，直接取字节。
  if (/^blob:/i.test(raw)) {
    return fetchToDataUrl(raw, deps, timeoutMs)
  }

  // 2) 素材库稳定路径：先看会话缓存，再走「元信息 → 签名预览地址」。
  if (isInternalMediaPath(raw)) {
    const cached = deps.blobCache.get(raw)
    if (cached) {
      const inline = await fetchToDataUrl(cached, deps, timeoutMs)
      if (inline) return inline
    }
    try {
      const meta = await deps.getMeta(raw)
      const preview = String(meta?.previewUrl || '')
      if (!preview) return null
      const blob = await deps.getBlob(preview)
      return await blobToDataUrlAsync(blob)
    } catch {
      return null
    }
  }

  // 3) 外链：跨域取字节，失败保留原地址。
  if (/^https?:\/\//i.test(raw)) {
    return fetchToDataUrl(raw, deps, timeoutMs)
  }

  return null
}

/**
 * 把正文里的图片地址换成 data URL，让 docx / 单文件 HTML 能真正内嵌图片。
 *
 * 抓取失败（跨域、无权限、超时）时保留原 src，导出时退化成 alt 文字，不中断整篇导出。
 */
export async function inlineExportImages(
  root: HTMLElement,
  options: { limit?: number; timeoutMs?: number } & Partial<ExportImageDeps> = {},
): Promise<{ inlined: number; failed: number }> {
  const limit = options.limit ?? 24
  const images = Array.from(root.querySelectorAll('img'))
  let inlined = 0
  let failed = 0
  for (const img of images) {
    if (inlined >= limit) break
    const attr = img.getAttribute('src') || ''
    const mediaSrc = img.getAttribute('data-media-src') || ''
    // 素材库里正在加载的图片，src 是占位 data URI，真实地址在 data-media-src 上。
    const src = /^data:/i.test(attr) && mediaSrc ? mediaSrc : attr || mediaSrc
    if (!src || /^data:/i.test(src)) continue
    const dataUrl = await resolveImageDataUrl(src, options)
    if (dataUrl) {
      img.setAttribute('src', dataUrl)
      inlined += 1
    } else {
      failed += 1
    }
  }
  return { inlined, failed }
}
