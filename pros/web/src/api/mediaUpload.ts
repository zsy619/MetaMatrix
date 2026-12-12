import { getToken } from './http'
import { hashMediaFile } from '../utils/hashMediaFile'
import {
  MEDIA_CHUNK_THRESHOLD,
  MEDIA_PART_SIZE_BYTES,
  attachmentUploadTooLarge,
} from '../utils/uploadLimits'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'
/**
 * Files larger than this use prepare/part/finish.
 * The threshold sits below the 8MB gateway body limit (nginx / Caddy),
 * so a whole-file request never gets rejected with 413.
 */
export { MEDIA_CHUNK_THRESHOLD }
const PART_SIZE = MEDIA_PART_SIZE_BYTES

export type StoredMedia = {
  id: string
  insertedPath: string
  previewUrl: string
  sha256: string
  created: boolean
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export type UploadDeps = {
  fetch?: FetchLike
  token?: string | null
  hash?: (file: Blob) => Promise<string>
  mediaType?: string
  /** 知识库项目：上传时按项目白名单校验。 */
  projectId?: string
}

export async function uploadMediaFile(file: File, deps: UploadDeps = {}): Promise<StoredMedia> {
  // 超过系统统一上限（100MB）直接中文提示，不发任何请求。
  const tooLarge = attachmentUploadTooLarge(file.size)
  if (tooLarge) throw new Error(tooLarge)
  const token = deps.token === undefined ? getToken() : deps.token
  if (!token) throw new Error('未登录，不能上传到素材库')
  const fetchImpl = deps.fetch || fetch
  const sha256 = await (deps.hash || hashMediaFile)(file)
  const checked = await requestJson(fetchImpl, token, '/media/check', {
    method: 'POST',
    body: JSON.stringify({ sha256, mediaType: deps.mediaType || '' }),
  })
  if (checked.exists && checked.id && checked.insertedPath) {
    return {
      id: String(checked.id),
      insertedPath: String(checked.insertedPath),
      previewUrl: String(checked.previewUrl || checked.insertedPath),
      sha256,
      created: false,
    }
  }
  if (file.size > MEDIA_CHUNK_THRESHOLD) {
    return uploadChunks(fetchImpl, token, file, deps.mediaType || '', deps.projectId)
  }
  const body = new FormData()
  body.append('file', file)
  if (deps.mediaType) body.append('mediaType', deps.mediaType)
  if (deps.projectId) body.append('projectId', deps.projectId)
  const saved = await requestJson(fetchImpl, token, '/media/upload', { method: 'POST', body })
  return toStored(saved, sha256)
}

async function uploadChunks(
  fetchImpl: FetchLike,
  token: string,
  file: File,
  mediaType: string,
  projectId?: string,
): Promise<StoredMedia> {
  const prepared = await requestJson(fetchImpl, token, '/media/upload/chunk/prepare', {
    method: 'POST',
    body: JSON.stringify({
      originalName: file.name || 'file',
      mediaType,
      mimeType: file.type || '',
      sizeBytes: file.size,
      partSize: PART_SIZE,
      ...(projectId ? { projectId } : {}),
    }),
  })
  const uploadId = String(prepared.uploadId || '')
  if (!uploadId) throw new Error('分片会话没有返回')
  const partSize = Number(prepared.partSize) || PART_SIZE
  await sendMissing(fetchImpl, token, uploadId, file, partSize)
  const status = await requestJson(fetchImpl, token, `/media/upload/chunk/${uploadId}`, { method: 'GET' })
  const missing = Array.isArray(status.missing) ? status.missing.map(Number) : []
  if (missing.length) await sendParts(fetchImpl, token, uploadId, file, partSize, missing)
  const saved = await requestJson(fetchImpl, token, `/media/upload/chunk/${uploadId}/finish`, { method: 'POST' })
  return toStored(saved, String(saved.sha256 || ''))
}

async function sendMissing(fetchImpl: FetchLike, token: string, uploadId: string, file: File, partSize: number) {
  const count = Math.max(1, Math.ceil(file.size / partSize))
  const indexes = Array.from({ length: count }, (_, i) => i)
  await sendParts(fetchImpl, token, uploadId, file, partSize, indexes)
}

async function sendParts(
  fetchImpl: FetchLike,
  token: string,
  uploadId: string,
  file: File,
  partSize: number,
  indexes: number[],
) {
  for (const index of indexes) {
    const start = index * partSize
    const blob = file.slice(start, Math.min(file.size, start + partSize))
    await requestJson(fetchImpl, token, `/media/upload/chunk/${uploadId}/part?index=${index}`, {
      method: 'POST',
      body: blob,
    })
  }
}

async function requestJson(fetchImpl: FetchLike, token: string, path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json')
  const res = await fetchImpl(`${API}${path}`, { ...init, headers })
  const text = await res.text()
  const parsed = parseJsonBody(text)
  if (!res.ok) throw new Error(errorMessage(res.status, text, parsed))
  if (parsed.malformed) throw new Error('上传失败：服务器返回了无法解析的响应，请稍后重试。')
  return parsed.data
}

type ParsedBody = { data: Record<string, unknown>; malformed: boolean }

/** 网关/代理可能返回 HTML 或纯文本，这里不再让 JSON.parse 的异常冒到界面上。 */
function parseJsonBody(text: string): ParsedBody {
  const trimmed = text.trim()
  if (!trimmed) return { data: {}, malformed: false }
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return { data: {}, malformed: true }
  try {
    const value = JSON.parse(trimmed) as unknown
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return { data: value as Record<string, unknown>, malformed: false }
    }
    return { data: {}, malformed: true }
  } catch {
    return { data: {}, malformed: true }
  }
}

/** 请求体过大时网关会返回纯文本（如 nginx 413 页面、Caddy "request body too large"）。 */
function isBodyTooLarge(status: number, text: string): boolean {
  if (status === 413) return true
  return /request entity too large|payload too large|body too large|too large/i.test(text)
}

/** 把纯文本响应压成一句能读懂的原因（去掉 HTML 标签、截断）。 */
function plainTextSnippet(text: string): string {
  const stripped = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped.length > 120 ? `${stripped.slice(0, 120)}…` : stripped
}

function errorMessage(status: number, text: string, parsed: ParsedBody): string {
  const data = parsed.data
  const message = typeof data.message === 'string' ? data.message.trim() : ''
  if (message) return message
  const error = typeof data.error === 'string' ? data.error.trim() : ''
  if (error) return error
  if (isBodyTooLarge(status, text)) return '文件过大：超出服务器允许的单次上传大小限制，请压缩后再上传。'
  // 只有非 JSON 的响应才把原文摘要给用户看；JSON 错误体没有 message 时给通用提示。
  if (parsed.malformed) {
    const snippet = plainTextSnippet(text)
    if (snippet) return `上传失败：${snippet}`
  }
  return `上传失败 (${status})`
}

function toStored(data: Record<string, unknown>, sha256: string): StoredMedia {
  const id = String(data.id || '')
  const insertedPath = String(data.insertedPath || (id ? `/media/${id}` : ''))
  if (!id || !insertedPath.startsWith('/media/')) throw new Error('素材响应缺少内部路径')
  if (insertedPath.includes('..') || insertedPath.includes('\\')) throw new Error('素材路径不合法')
  return {
    id,
    insertedPath,
    previewUrl: String(data.previewUrl || insertedPath),
    sha256: String(data.sha256 || sha256),
    created: Boolean(data.created),
  }
}
