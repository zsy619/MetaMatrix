/**
 * 图片压缩 Worker：用 createImageBitmap + OffscreenCanvas 做缩放与编码。
 * 主线程只发 File、收 dataURL，避免 canvas 编码阻塞输入。
 */
import { computeScaledSize, type CompressOptions, type CompressResult } from './rteImageCompress'

function blobToDataUrl(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer)
    let binary = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return `data:${blob.type};base64,${btoa(binary)}`
  })
}

self.onmessage = async (event: MessageEvent<{ file: File; opts?: CompressOptions }>) => {
  const file = event.data?.file
  const opts = event.data?.opts ?? {}
  if (!file) {
    ;(self as unknown as Worker).postMessage({ ok: false })
    return
  }
  try {
    const maxEdge = opts.maxEdge ?? 1600
    const quality = opts.quality ?? 0.82
    const mime = opts.mime ?? (file.type === 'image/png' ? 'image/png' : 'image/jpeg')
    const bitmap = await createImageBitmap(file)
    const { width, height } = computeScaledSize(bitmap.width, bitmap.height, maxEdge)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await canvas.convertToBlob({ type: mime, quality })
    const dataUrl = await blobToDataUrl(blob)
    const result: CompressResult & { ok: boolean } = { dataUrl, width, height, ok: true }
    ;(self as unknown as Worker).postMessage(result)
  } catch (error) {
    ;(self as unknown as Worker).postMessage({
      ok: false,
      message: error instanceof Error ? error.message : 'compress failed',
    })
  }
}
