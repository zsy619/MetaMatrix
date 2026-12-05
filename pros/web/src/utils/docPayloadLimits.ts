/**
 * 文档载荷大小上限，与后端 `internal/service/documents.go` 的 `maxCanvasBytes` 对齐。
 *
 * 之前只有服务端把关：内容超限时整篇保存被 413 拒掉，
 * 用户看到的是「保存失败」，但不知道是「文档太大」，
 * 也不清楚已经写进去的内容有没有丢。前端先算一次字节数，
 * 超限就本地拦下并说清楚，避免反复请求必然失败的保存。
 */
export const MAX_DOC_PAYLOAD_BYTES = 2 * 1024 * 1024

export const DOC_PAYLOAD_TOO_LARGE_MESSAGE =
  `内容超过 ${Math.round(MAX_DOC_PAYLOAD_BYTES / 1024 / 1024)}MB 上限，已停止自动保存。请删减正文或拆分文档后再保存。`

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null

/** 兜底的 UTF-8 字节数（不依赖 Buffer，浏览器与 Worker 都能用）。 */
function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 1
        continue
      }
      bytes += 3
    } else bytes += 3
  }
  return bytes
}

/** 估算载荷序列化后的字节数（UTF-8）。 */
export function payloadSizeBytes(payload: unknown): number {
  if (payload == null) return 0
  let text: string
  if (typeof payload === 'string') {
    text = payload
  } else {
    try {
      text = JSON.stringify(payload)
    } catch {
      return 0
    }
  }
  if (!text) return 0
  if (encoder) return encoder.encode(text).length
  return utf8Bytes(text)
}

export function payloadTooLarge(payload: unknown): boolean {
  return payloadSizeBytes(payload) > MAX_DOC_PAYLOAD_BYTES
}

/** 别名，便于在已有 `payloadTooLarge` 变量的地方直接引用。 */
export const isPayloadTooLarge = payloadTooLarge
